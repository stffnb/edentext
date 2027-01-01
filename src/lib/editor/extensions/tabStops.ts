// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension, type CommandProps } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import type { EditorState } from '@tiptap/pm/state';
import type { Node as PmNode } from '@tiptap/pm/model';
import { blockOfAll, decorationChanges } from '../decorationChanges';
import { ANSWERED_BLOCK, FORCE_PAGE_RECALC, LAYOUT_ANSWER, decoMapping, isSplitPane, isZoneSource, pageBreakKey } from './pageBreaks';
import { PX_PER_CM } from '../../storage/pageMargins';
import { blockFontSize } from '../../utils/fontSize';
import { firstLineCm, leftCm, rightCm } from './indent';
import { coordsAt } from './overlay';
import { fitWraps } from './paragraphFrame';
import { blockStyleOf, currentSheet } from './paragraphStyle';
import { DEFAULT_STYLE, headingStyleName, resolveStyle } from '../../styles/styleSheet';
import { levelTabsCm } from '../../utils/docxLevel';
import { drawnLabelAlign, numberingLevel, outlineLevelAt } from '../../styles/outlineNumbering';
import { styleSheet } from '../../styles/sheet.svelte';
import { WORD_LAYOUT } from '../../storage/spacingModel';
import { loadDocumentLanguage, loadDocumentLanguageTag, tagForLanguage, westLang } from '../../storage/documentLanguage';
import { decimalPlace, signOfLanguage, signOfText, type DecimalPlace } from '../../utils/decimalSign';

// Per-paragraph tab stops. CSS only has the fixed `tab-size` grid, so a tab that
// resolves to a stop is measured and given the exact advance as an inline margin.

export type TabAlign = 'left' | 'center' | 'right' | 'decimal';
// `sign`: the character a decimal stop lines up at where a file names another than point or comma.
export type TabStop = { pos: number; align: TabAlign; leader?: string | null; sign?: string };

const CODE: Record<TabAlign, string> = { left: 'l', center: 'c', right: 'r', decimal: 'd' };
const ALIGN: Record<string, TabAlign> = { l: 'left', c: 'center', r: 'right', d: 'decimal' };

// The fill characters a stop may repeat across its gap. Anything else a file names is
// dropped rather than approximated, so the gap simply stays blank.
export const LEADER_CHARS = ['.', '-', '_', '·'] as const;

export function normalizeLeader(ch: unknown): string | null {
  return typeof ch === 'string' && (LEADER_CHARS as readonly string[]).includes(ch) ? ch : null;
}

// Canonical attr form: one '<cm><align code><leader?>' per stop, ';'-separated
// ('6c;12r.;16d'), a decimal one's own sign behind it as '=<hex code>' ('16d=3a'). Positions are cm from the text margin the block starts at (the right
// one of a right-to-left block), the origin of both formats; 'l' and 'r' are its start and end.
export function parseTabStops(value: unknown): TabStop[] {
  if (typeof value !== 'string' || !value) return [];
  const out: TabStop[] = [];
  for (const part of value.split(';')) {
    const m = /^(-?\d*\.?\d+)([lcrd])([^\s=])?(?:=([0-9a-f]{1,5}))?$/.exec(part.trim());
    if (m) out.push({ pos: parseFloat(m[1]), align: ALIGN[m[2]], leader: normalizeLeader(m[3]), ...(m[4] && m[2] === 'd' ? { sign: String.fromCodePoint(parseInt(m[4], 16)) } : {}) });
  }
  return out.sort((a, b) => a.pos - b.pos);
}

export function formatTabStops(stops: TabStop[]): string | null {
  const byPos = new Map<number, TabStop>();
  for (const s of stops) {
    const pos = Math.round(s.pos * 100) / 100;
    if (pos >= 0) byPos.set(pos, { ...s, pos });
  }
  const out = [...byPos.values()].sort((a, b) => a.pos - b.pos)
    .map((s) => `${s.pos}${CODE[s.align]}${normalizeLeader(s.leader) ?? ''}${s.sign && s.align === 'decimal' ? `=${s.sign.codePointAt(0)!.toString(16)}` : ''}`);
  return out.length ? out.join(';') : null;
}

// The stops a header/footer starts on: LibreOffice's Header and Footer styles carry a
// centred one at half the text width and a right one at its edge (measured: 8.5cm and 17cm
// in a 17cm column), which is what a name\tcentre\tpage number layout rides on.
export function zoneDefaultStops(widthCm: number): string | null {
  if (!(widthCm > 0)) return null;
  return formatTabStops([
    { pos: widthCm / 2, align: 'center' },
    { pos: widthCm, align: 'right' },
  ]);
}

export type BlockRuler = { stops: TabStop[]; indent: number; indentRight: number; indentFirst: number };

// The stops of the block holding the cursor, plus the indents (cm) it is drawn with —
// everything the ruler needs to draw and edit one paragraph.
export function activeTabStops(state: EditorState): BlockRuler | null {
  const $from = state.selection.$from;
  for (let d = $from.depth; d >= 0; d--) {
    const node = $from.node(d);
    if (!node.isTextblock) continue;
    return { stops: blockStops(node), ...blockIndents(node) };
  }
  return null;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tabStops: {
      setTabStops: (stops: TabStop[]) => ReturnType;
    };
  }
}

export const tabStopsKey = new PluginKey<DecorationSet>('tabStops');

// Opens the Tabs dialog: dispatched on window by the ruler and the toolbar buttons alike,
// since the dialog is mounted outside both chromes (EventDialogs.svelte).
export const OPEN_TABS_DIALOG_EVENT = 'odf-open-tabs-dialog';

// A stop past the end of the line is drawn at the end of the line, as LibreOffice does:
// the Math Guide's footer style puts its right stop at 18cm in a 17cm column, and honoured
// literally that hangs the page number outside the page — or wraps the footer.
function clampStops(stops: TabStop[], widthCm: number): TabStop[] {
  if (!(widthCm > 0)) return stops;
  return stops.map((s) => (s.pos > widthCm ? { ...s, pos: widthCm } : s));
}

// A tab's advance is decided per line, so a block only needs measuring when it has
// stops of its own; a hanging indent implies one at the text position.
// The block's own stops, else its style's ('none' is a set without any).
export function blockStops(node: PmNode): TabStop[] {
  return parseTabStops(node.attrs.tabStops || blockStyleOf(node).para.tabStops);
}

// The block's own indents, else its style's.
function blockIndents(node: PmNode): Omit<BlockRuler, 'stops'> {
  const { indent, indentRight, indentFirst } = blockStyleOf(node).para, a = node.attrs, pt = parseFloat(blockFontSize(node));
  const all = { ...a, indent: a.indent ?? indent, indentRight: a.indentRight ?? indentRight, indentFirst: a.indentFirst ?? indentFirst };
  return { indent: leftCm(all, pt), indentRight: rightCm(all, pt), indentFirst: firstLineCm(all, pt) };
}

function stopsOf(node: PmNode): TabStop[] {
  const stops = blockStops(node);
  const { indent, indentFirst } = blockIndents(node);
  if (indentFirst < 0) {
    stops.push({ pos: indent, align: 'left' });
    stops.sort((a, b) => a.pos - b.pos);
  }
  return stops;
}

// Doc positions of every tab character in a textblock.
function tabPositions(node: PmNode, blockPos: number): number[] {
  const out: number[] = [];
  node.forEach((child, offset) => {
    const text = child.isText ? child.text ?? '' : '';
    for (let i = text.indexOf('\t'); i >= 0; i = text.indexOf('\t', i + 1)) {
      out.push(blockPos + 1 + offset + i);
    }
  });
  return out;
}

// Where the text behind a tab, or behind a label, ends for its stop: at the next tab, a
// manual line break or the block's end.
function segmentEnd(node: PmNode, blockPos: number, from: number): number {
  let end = blockPos + node.nodeSize - 1;
  node.forEach((child, offset) => {
    const at = blockPos + 1 + offset;
    const tab = child.isText ? (child.text ?? '').indexOf('\t', Math.max(0, from - at)) : -1;
    if (tab >= 0) end = Math.min(end, at + tab);
    else if (child.type.name === 'hardBreak' && at >= from) end = Math.min(end, at);
  });
  return end;
}

// `over`: px the segment behind the tab runs past the line end, at `end` (tabsOverMargin).
type TabWidth = { pos: number; width: number; leader: string | null; rtl?: boolean; over?: number; end?: number };
// The way (px) from the label of the block at `pos` to its text, where that is not the
// room its indent leaves it (labelGap).
// `inLine`: the text stands left of its indent, where no float can put it.
// `drop`: how far below its block's top the label of a leading band's text stands.
type LabelGap = { pos: number; end: number; gap: number; inLine: boolean; drop?: number };
// `breaks`: doc positions where a run of tabs has to start a new line.
export type TabLayout = { widths: TabWidth[]; breaks: number[]; labels: LabelGap[] };

// An advance re-measured over its own margin lands a rounding step off (72.14 ↔ 72.15 px),
// which would re-dispatch, and so re-paginate, on every pass; half a pixel nobody sees.
const SAME_WIDTH_PX = 0.5;

export function sameLayout({ widths, breaks, labels }: TabLayout, live: Decoration[]): boolean {
  const tabs = live.filter((d) => d.spec.width !== undefined).sort((a, b) => a.from - b.from);
  const wraps = live.filter((d) => d.spec.key === 'tab-wrap').map((d) => d.from).sort((a, b) => a - b);
  const sorted = [...widths].sort((a, b) => a.pos - b.pos);
  const at = [...breaks].sort((a, b) => a - b);
  const gaps = live.filter((d) => d.spec.gap !== undefined).sort((a, b) => a.from - b.from);
  return gaps.length === labels.length
    && labels.every((l, i) => gaps[i].from === l.pos && gaps[i].spec.inLine === l.inLine
      && (gaps[i].spec.drop == null) === (l.drop == null) && Math.abs((gaps[i].spec.drop ?? 0) - (l.drop ?? 0)) < SAME_WIDTH_PX && Math.abs(gaps[i].spec.gap - l.gap) < SAME_WIDTH_PX)
    && tabs.length === sorted.length && wraps.length === at.length
    && sorted.every((w, i) => tabs[i].from === w.pos && (tabs[i].spec.leader ?? null) === (w.leader ?? null)
      && !tabs[i].spec.rtl === !w.rtl
      && Math.abs((tabs[i].spec.over ?? 0) - (w.over ?? 0)) < SAME_WIDTH_PX
      && Math.abs(tabs[i].spec.width - w.width) < SAME_WIDTH_PX)
    && at.every((p, i) => wraps[i] === p);
}

// Whether two decorations of one place set the same advance, but for the measuring's noise.
const NOISE_PX = 0.05;
function sameAdvance({ spec: a }: Decoration, { spec: b }: Decoration): boolean {
  const near = (k: string) => a[k] === b[k] || Math.abs(a[k] - b[k]) < NOISE_PX;
  return ['width', 'over', 'gap', 'drop'].every(near) && ['leader', 'rtl', 'inLine', 'key'].every((k) => a[k] === b[k]);
}

// Where the pen lands after a tab standing at x (cm from the line start): the first stop
// right of it, else the next multiple of the default interval.
export function nextStopCm(x: number, stops: number[], interval: number): number {
  const custom = stops.find((s) => s > x + 0.01);
  if (custom != null) return custom;
  return Math.floor(x / interval + 1e-9) * interval + interval;
}

// The text margin a block's stops are measured from: the left one, or the right one of a
// right-to-left block, where the pen runs leftwards.
type Origin = { x: number; rtl: boolean };

const cmFrom = (origin: Origin, clientX: number, scale: number): number =>
  (origin.rtl ? origin.x - clientX : clientX - origin.x) / scale / PX_PER_CM;

// The side a tab carries its advance on: before the tab, so the caret after it sits past the gap.
const advanceSide = (rtl: boolean) => (rtl ? 'marginRight' : 'marginLeft');

// `tab-set` marks a tab laid out zero-wide behind its gap, `tab-rtl` puts a right-to-left
// mark behind it (editor.css), `tab-leader` draws the fill.
const tabClass = (rtl: boolean, leader: boolean) =>
  ['tab-set', leader && 'tab-leader', rtl && 'tab-rtl'].filter(Boolean).join(' ');

const isRtl = (el: Element): boolean => getComputedStyle(el).direction === 'rtl';

// The pen a tab starts from (cm from the text margin): the left edge of its own margin
// box. coordsAtPos falls inside the tab's span wherever nothing precedes it on the line,
// so the advance a previous pass gave it is in that coordinate and each pass adds it again.
function tabPenCm(view: EditorView, tabPos: number, origin: Origin, scale: number): number {
  const dom = view.nodeDOM(tabPos);
  const el = dom instanceof Text ? dom.parentElement : null;
  if (origin.rtl) return cmFrom(origin, rtlPenX(view, tabPos, el, scale), scale);
  const carried = el ? (parseFloat(el.style.marginLeft) || 0) + (parseFloat(el.style.left) || 0) : 0;
  const left = carried
    ? (el as HTMLElement).getBoundingClientRect().left - carried * scale
    : coordsAt(view, tabPos, -1).left;
  return cmFrom(origin, left, scale) - alignShiftCm(view, tabPos, scale);
}

// How far centring or right-aligning has moved the tab's line. Word sets a line on its stops
// from the start edge and moves it afterwards, so the pen is read without it.
function alignShiftCm(view: EditorView, tabPos: number, scale: number): number {
  const block = view.domAtPos(tabPos, 1).node.parentElement?.closest<HTMLElement>(BLOCKS);
  const cs = block ? getComputedStyle(block) : null;
  if (!block || !cs || !/center|right|end/.test(cs.textAlign) || block.querySelector('img, .textbox-node')) return 0;
  const at = coordsAt(view, tabPos, -1), range = document.createRange();
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let left = Infinity, first: DOMRect | null = null;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    range.selectNodeContents(n);
    const own = n.parentElement!.style, gap = own.tabSize === '0' ? parseFloat(own.marginLeft) || 0 : 0;
    for (const rect of range.getClientRects()) {
      first ??= rect;
      if (onOneLine(rect, at)) left = Math.min(left, rect.left - gap * scale);
    }
  }
  if (!first || left === Infinity) return 0;
  const indent = onOneLine(first, at) ? parseFloat(cs.textIndent) || 0 : 0;
  const edge = block.getBoundingClientRect().left + (parseFloat(cs.paddingLeft) + indent) * scale;
  return Math.max(0, left - edge) / scale / PX_PER_CM;
}

// The same pen in a right-to-left block: the right edge of the tab's margin box, read off
// the tab itself, since the text before it may be a left-to-right run ending elsewhere.
function rtlPenX(view: EditorView, tabPos: number, el: HTMLElement | null, scale: number): number {
  if (el && el.style.tabSize === '0') {
    return rtlTabBox(el).right + (parseFloat(el.style.marginRight || '0') || 0) * scale;
  }
  const { node, offset } = view.domAtPos(tabPos, 1);
  if (!(node instanceof Text)) return coordsAt(view, tabPos, -1).right;
  const range = document.createRange();
  range.setStart(node, offset);
  range.setEnd(node, Math.min(offset + 1, node.length));
  return range.getBoundingClientRect().right;
}

// The box of the tab glyph in its own span. Not the span's, which comes in several boxes
// where the bidi order splits it, the margin then lying between them.
function rtlTabBox(el: HTMLElement): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(el);
  return range.getClientRects().length ? range.getBoundingClientRect() : el.getBoundingClientRect();
}

// The advance the tab glyph itself still takes: WebKit gives a tab with `tab-size:0` the
// width of a space rather than none, so without it the segment behind the last stop runs
// past the margin and wraps.
function tabGlyphPx(el: Element | null | undefined, scale: number, rtl = false): number {
  return el instanceof HTMLElement && el.style.tabSize === '0'
    ? (rtl ? rtlTabBox(el) : el.getBoundingClientRect()).width / scale : 0;
}

// A run of tabs wider than the line continues on the next one, as LibreOffice lays it out
// (Chromium hangs the leftover tabs instead). Walked from the pen BEFORE the run — the one
// thing a break of ours can't move — so the answer holds with the break already in place.
function runBreaks(view: EditorView, blockEl: HTMLElement, tabs: number[], stops: TabStop[], scale: number, origin: Origin, fromMargin: boolean): number[] {
  // Only a run of two or more can outgrow a line, and reading the block's geometry
  // forces a reflow — so the ordinary single tab costs nothing here.
  const runs: [number, number][] = [];
  for (let i = 0; i < tabs.length; ) {
    let end = i + 1;
    while (end < tabs.length && tabs[end] === tabs[end - 1] + 1) end++;
    if (end - i > 1) runs.push([i, end]);
    i = end;
  }
  if (!runs.length) return [];

  const cs = getComputedStyle(blockEl);
  const interval = (parseFloat(cs.tabSize) || PX_PER_CM * 1.25) / PX_PER_CM;
  // The line's own width, not the rounded clientWidth (see the stop layout below).
  const box = blockEl.getBoundingClientRect();
  const lineCm = (box.width / (scale || 1) - parseFloat(cs.paddingLeft || '0') - parseFloat(cs.paddingRight || '0')) / PX_PER_CM;
  if (!(interval > 0) || !(lineCm > 0)) return [];
  // Stops are measured from the text margin, the grid from the line start (gridShift).
  const offsetCm = cmFrom(origin, origin.rtl ? box.right : box.left, scale)
    + parseFloat((origin.rtl ? cs.paddingRight : cs.paddingLeft) || '0') / PX_PER_CM;
  const stopCms = stops.map((s) => s.pos - offsetCm);
  const shift = fromMargin ? offsetCm : 0;
  const nextOf = (x: number) => nextStopCm(x + shift, stopCms.map((s) => s + shift), interval) - shift;
  const out: number[] = [];

  for (const [i, end] of runs) {
    let x = tabPenCm(view, tabs[i], origin, scale) - offsetCm;
    for (let j = i; j < end; j++) {
      let next = nextOf(x);
      // Never before the run's own first tab: that pen is what the walk starts from, so
      // moving it would make the next pass decide differently.
      if (next > lineCm + 0.01 && j > i) {
        out.push(tabs[j]);
        x = 0;
        next = nextOf(0);
      }
      x = next;
    }
  }
  return out;
}

// A Word document's default grid counts from the text margin, CSS's from the block's own
// edge: the interval (cm) where the two part, 0 where they fall together. Right to left it
// always counts, as Firefox does not end a left-to-right run at a tab it draws itself.
function gridShift(el: HTMLElement, origin: Origin, scale: number): number {
  const cs = getComputedStyle(el);
  const interval = (parseFloat(cs.tabSize) || 0) / PX_PER_CM;
  if (!(interval > 0)) return 0;
  const box = el.getBoundingClientRect();
  const from = cmFrom(origin, origin.rtl ? box.right : box.left, scale)
    + (parseFloat(origin.rtl ? cs.paddingRight : cs.paddingLeft) || 0) / PX_PER_CM;
  return origin.rtl || Math.abs(from - Math.round(from / interval) * interval) > 0.02 ? interval : 0;
}

// What justifying the tab's line adds to the spaces before it (cm): the pen without it is
// where the tab starts once the line no longer wraps, so a pass does not undo the last.
function stretchBeforeCm(blockEl: HTMLElement, tab: Text, offset: number, scale: number): number {
  if (getComputedStyle(blockEl).textAlign !== 'justify') return 0;
  const texts: Text[] = [];
  const walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    texts.push(n as Text);
    if (n === tab) break;
  }
  const range = document.createRange();
  let left = Infinity, extra = 0;
  for (const text of texts.reverse()) {
    const cs = text.parentElement ? getComputedStyle(text.parentElement) : null;
    const natural = cs ? spacePx(cs) + (parseFloat(cs.letterSpacing) || 0) + (parseFloat(cs.wordSpacing) || 0) : 0;
    for (let i = (text === tab ? offset : text.length) - 1; i >= 0; i--) {
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      const rect = range.getBoundingClientRect();
      if (!rect.width) continue;
      if (rect.left > left + 0.5) return extra / PX_PER_CM; // the line above
      left = rect.left;
      if (text.data[i] === ' ') extra += Math.max(0, rect.width / scale - natural);
    }
  }
  return extra / PX_PER_CM;
}

// The default stop right of the pen where CSS passes over it: one nearer than 0.5ch. Half
// the font size covers that. Behind another tab the pen stands on a stop, read with a slack.
export function passedStopCm(pen: number, interval: number, fontCm: number, behindTab: boolean): number {
  const next = interval > 0 ? nextStopCm(pen + (behindTab ? 0.01 : 0.001), [], interval) : NaN;
  return next - pen < fontCm / 2 ? next : NaN;
}

// In a cell or a text box the stops count from where its text begins.
function holderOrigin(el: HTMLElement, rtl: boolean, scale: number): Origin {
  const cs = getComputedStyle(el), rect = el.getBoundingClientRect(), side = rtl ? 'Right' : 'Left';
  const edge = ((parseFloat(cs[`padding${side}`]) || 0) + (parseFloat(cs[`border${side}Width`]) || 0)) * scale;
  return { x: rtl ? rect.right - edge : rect.left + edge, rtl };
}

// In columns they count from the edge of the column the block starts in.
function columnOrigin(columns: HTMLElement, el: HTMLElement, rtl: boolean, scale: number): Origin {
  const cs = getComputedStyle(columns), first = holderOrigin(columns, rtl, scale), count = parseInt(cs.columnCount, 10);
  if (!(count > 1)) return first;
  const inner = columns.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
  const step = ((inner + (parseFloat(cs.columnGap) || 0)) / count) * scale;
  const box = el.getClientRects()[0] ?? el.getBoundingClientRect();
  const at = Math.max(0, Math.floor((rtl ? first.x - box.right : box.left - first.x) / step + 0.01));
  return { x: first.x + (rtl ? -at : at) * step, rtl };
}

// A section with side margins of its own insets its top-level blocks (editor.css), and
// its stops count from that inset margin.
function sectionOrigin(dom: HTMLElement, blockEl: Node | null, origin: Origin, scale: number): Origin {
  let top = blockEl instanceof HTMLElement ? blockEl : null;
  const own = top?.closest<HTMLElement>('td, th, .textbox-content');
  if (own && dom.contains(own)) return holderOrigin(own, origin.rtl, scale);
  const columns = top?.closest<HTMLElement>('.columns-node');
  if (top && columns && dom.contains(columns)) return columnOrigin(columns, top, origin.rtl, scale);
  while (top && top.parentElement !== dom) top = top.parentElement;
  const inset = top ? parseFloat(getComputedStyle(top).getPropertyValue(origin.rtl ? '--sec-inset-right' : '--sec-inset-left')) || 0 : 0;
  return inset ? { ...origin, x: origin.x + (origin.rtl ? -inset : inset) * scale } : origin;
}

// The width of the space every label's text ends in, by its font.
const spaces = new Map<string, number>();
let canvas: CanvasRenderingContext2D | null = null;
function spacePx(cs: CSSStyleDeclaration): number {
  const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  let width = spaces.get(font);
  if (width === undefined) {
    canvas ??= document.createElement('canvas').getContext('2d');
    if (canvas) canvas.font = font;
    spaces.set(font, width = canvas?.measureText(' ').width ?? 0);
  }
  return width;
}

// What a numbered block's label may run to besides the block's own stops: its level's (cm
// from the text margin), and whether its text ends in a space. null where no tab follows it.
function labelStops(node: PmNode, el: HTMLElement): { level: number[]; heading: boolean; space: boolean } | null {
  const item = el.parentElement;
  if (item?.tagName === 'LI') {
    const list = item.parentElement;
    if (!list || item.firstElementChild !== el || list.hasAttribute('data-marker-suffix')) return null;
    return { level: levelTabsCm(list.getAttribute('data-docx-level')), heading: false, space: true };
  }
  if (node.type.name !== 'heading' || el.closest('li, .textbox-node')?.matches('li')) return null;
  const own = outlineLevelAt(styleSheet().outline, numberingLevel(node.attrs));
  if (own?.tabCm == null) return null;
  return { level: own.tabCm === (own.indentCm ?? 0) ? [] : [own.tabCm], heading: true, space: /^$|\s$/.test(own.suffix) };
}

// A glyph's baseline below the middle of its line, in em: what every text font comes to.
const BASELINE_EM = 0.34;
const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10';

// Where the label of an item opening with a frame stands (editor.css, [data-band-led]): on
// the baseline of the first line, which runs above the band or below it, or on the next page.
function labelDrop(el: HTMLElement, scale: number): number {
  const top = el.getBoundingClientRect().top, em = (e: Element, pseudo?: string) => parseFloat(getComputedStyle(e, pseudo).fontSize) || 0;
  let base: number | null = null;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), range = document.createRange();
  for (let n = walker.nextNode(); n && base == null; n = walker.nextNode()) {
    const on = n.parentElement!;
    if (!n.nodeValue?.trim() || on.closest(BLOCKS) !== el || on.closest('[data-page-break-spacer]')) continue;
    range.selectNodeContents(n);
    const r = Array.from(range.getClientRects()).find((b) => b.width > 0);
    if (r) base = ((r.top + r.bottom) / 2 - top) / scale + BASELINE_EM * em(on);
  }
  const cs = getComputedStyle(el), own = em(el);
  // Nothing but the band: the one line is the block's last.
  base ??= el.offsetHeight - (parseFloat(cs.paddingBottom) || 0) - (parseFloat(cs.lineHeight) || own * 1.15) / 2 + BASELINE_EM * own;
  return Math.round((base - (0.5 + BASELINE_EM) * em(el, '::before')) * 100) / 100;
}

// A label is followed by a tab: to the next of the block's own stops, its level's, its
// indent where the label hangs out of it, else the default grid. The label's box is as wide
// as its indent leaves room (editor.css), so only a label outgrowing that, or a stop on
// the way, needs a gap of its own.
function labelGap(view: EditorView, node: PmNode, pos: number, el: HTMLElement, origin: Origin, scale: number, fromMargin: boolean): LabelGap | null {
  const label = labelStops(node, el);
  if (!label) return null;
  const before = getComputedStyle(el, '::before');
  const width = parseFloat(before.width);
  if (before.content === 'none' || !(width >= 0)) return null;
  const align = label.heading ? drawnLabelAlign(outlineLevelAt(styleSheet().outline, numberingLevel(node.attrs))) : null;
  if (align === 'center' || (!label.heading && el.parentElement!.parentElement!.matches('[data-marker-align="center"]'))) return null;
  const right = label.heading ? align === 'right' : !!el.parentElement!.parentElement!.matches('[data-marker-align="right"]');
  const set = el.hasAttribute('data-label-gap');
  const own = blockStops(node);
  const room = parseFloat(before.minWidth) || 0;
  // The ordinary item: a label within its room and no stop to catch it earlier.
  if (!set && !right && !own.length && !label.level.length && room > 0 && width <= room + SAME_WIDTH_PX) return null;
  const cs = getComputedStyle(el);
  // Centred or far-aligned, the label stands in the line; its way is a start-aligned one's.
  const aligned = ['center', 'end', origin.rtl ? 'left' : 'right'].includes(cs.textAlign);
  const indentPx = parseFloat(cs.textIndent) || 0;
  const hangPx = label.heading ? 0 : listHangPx(el);
  if (right && hangPx > 0 && !own.length && !label.level.length) return null;
  const rect = el.getBoundingClientRect();
  const side = origin.rtl ? 'Right' : 'Left';
  const text = cmFrom(origin, origin.rtl ? rect.right : rect.left, scale)
    + ((parseFloat(cs[`padding${side}`]) || 0) + (parseFloat(cs[`border${side}Width`]) || 0)) / PX_PER_CM;
  const floated = !right && before.cssFloat !== 'none';
  const startPx = (floated || (aligned && !label.heading) ? 0 : indentPx) - hangPx;
  const start = text + startPx / PX_PER_CM;
  const boxEnd = right ? start : start + width / PX_PER_CM;
  const end = right || !label.space ? boxEnd : Math.max(start, boxEnd - spacePx(before) / PX_PER_CM);
  const stops = [...own.map((s) => s.pos), ...label.level].sort((a, b) => a - b);
  // Where the text stands without a gap: at the indent, or at a heading level's own stop.
  const plain = label.heading && label.level.length ? label.level[0] : text;
  // The indent is a stop of its own, but in an ODF document the level's stop takes its place.
  const indentStop = fromMargin || label.heading || !label.level.length;
  if ((indentStop || label.level[0] < text) && plain > start + 0.01 && (right || width <= (plain - start) * PX_PER_CM + SAME_WIDTH_PX)
    && !stops.some((s) => s > start + 0.01 && s < plain - 0.01)) return null;
  const interval = (parseFloat(cs.tabSize) || PX_PER_CM * 1.25) / PX_PER_CM;
  const grid = fromMargin ? 0 : text;
  const next = nextStopCm(end - grid, [...stops, ...(indentStop ? [text] : [])].sort((a, b) => a - b).map((s) => s - grid), interval) + grid;
  if (next > cmFrom(origin, origin.rtl ? rect.left : rect.right, scale)) return null;
  const inLine = right || next < text - 0.01;
  const float = !inLine && !aligned && (floated || el.dataset.labelGap === 'in-line');
  const stop = own.find((s) => s.align !== 'left' && Math.abs(s.pos - next) < 0.01);
  const back = stop ? Math.min(alignedSegment(view, node, pos, stop, pos + 1, segmentEnd(node, pos, pos + 1), origin, scale).back, (next - end) * PX_PER_CM) : 0;
  const gap = (next - boxEnd) * PX_PER_CM - back - (float ? indentPx : 0);
  return { pos, end: pos + node.nodeSize, gap: Math.round(gap * 100) / 100, inLine };
}

// How far (px) the text from `from` to `end` reaches back over the stop it is centred on,
// ends at or has its decimal separator at, and its width. Both as on one line: wrapped, it
// lacks the space at the wrap, and an advance that much too wide would keep it wrapped.
type Segment = { back: number; width: number };
function alignedSegment(view: EditorView, node: PmNode, pos: number, stop: TabStop, from: number, end: number, origin: Origin, scale: number): Segment {
  if (end <= from) return { back: 0, width: 0 };
  const read = (): Segment => ({ back: alignedBack(view, node, pos, stop, from, end, origin, scale), width: rangeWidth(view, from, end) / scale });
  const el = view.nodeDOM(pos);
  if (!(el instanceof HTMLElement) || linesOf(view, from, end).length < 2) return read();
  // The height stays, or a view scrolled to the end would move.
  const { minHeight } = el.style, height = `${el.offsetHeight}px`;
  return unobserved(view, () => {
    el.toggleAttribute('data-one-line', true);
    el.style.minHeight = height;
    try { return read(); } finally {
      el.removeAttribute('data-one-line');
      el.style.minHeight = minHeight;
    }
  });
}

function alignedBack(view: EditorView, node: PmNode, pos: number, stop: TabStop, from: number, end: number, origin: Origin, scale: number): number {
  const mark = stop.align === 'decimal' ? decimalPos(node, pos, from, end, stop.sign) : null;
  const alignEnd = mark?.at ?? end;
  // A number reads left to right in either direction, so what lies before its
  // separator in the text need not lie before it on a right-to-left line.
  const back = origin.rtl && mark && alignEnd < end ? rtlSeparatorInset(view, from, mark, end) / scale
    : alignEnd > from ? rangeWidth(view, from, alignEnd) / scale : 0;
  return stop.align === 'center' ? back / 2 : back;
}

// Where a line of a header or footer ends beside a frame it wraps round (px on screen), by
// the spacer paragraphFrame.ts keeps there; null with none beside it.
function spacerEdge(root: HTMLElement, at: Extent, rtl: boolean, scale: number): number | null {
  for (const el of root.querySelectorAll<HTMLElement>(`[data-frame-spacer="${rtl ? 'left' : 'right'}"]`)) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const top = r.top + (parseFloat(getComputedStyle(el).shapeOutside.slice('inset('.length)) || 0) * scale;
    if (at.bottom > top + 1 && at.top < r.bottom - 1) return rtl ? r.right : r.left;
  }
  return null;
}

// The list's hanging indent in px, read off the label's own box.
function listHangPx(el: HTMLElement): number {
  const hang = getComputedStyle(el).getPropertyValue('--list-hang').trim();
  return (parseFloat(hang) || 0) * (hang.endsWith('cm') ? PX_PER_CM : 1);
}

// The labelled blocks a pass read, in document order.
type LabelPass = { doc: PmNode; read: { node: PmNode; gap: LabelGap | null }[] };

// Whether two documents differ in the text of their blocks alone, so every label but the
// changed blocks' stands: typing in a long list must not read each item's label.
function sameBlocks(a: PmNode, b: PmNode): boolean {
  if (a === b) return true;
  if (!a.sameMarkup(b)) return false;
  if (a.isTextblock) return !holdsBlocks(a) && !holdsBlocks(b);
  if (a.childCount !== b.childCount) return false;
  for (let i = 0; i < a.childCount; i++) if (!sameBlocks(a.child(i), b.child(i))) return false;
  return true;
}

function holdsBlocks(block: PmNode): boolean {
  for (let i = 0; i < block.childCount; i++) if (block.child(i).childCount) return true;
  return false;
}

function measure(view: EditorView, last: LabelPass | null): TabLayout & { pass: LabelPass } {
  const dom = view.dom as HTMLElement;
  fitWraps(dom);
  const tipRect = dom.getBoundingClientRect();
  // From the width, not the height: offsetWidth/Height are rounded, and a one-line
  // header/footer zone is short enough for that rounding to be half a percent.
  const scale = dom.offsetWidth ? tipRect.width / dom.offsetWidth : 1;
  const pass: LabelPass = { doc: view.state.doc, read: [] };
  if (!scale) return { widths: [], breaks: [], labels: [], pass };
  const known = last && sameBlocks(last.doc, view.state.doc) ? last.read : null;
  // x = 0 is the text margin (.tiptap's padding edge) on the side a block starts at.
  const tipStyle = getComputedStyle(dom);
  const ltr: Origin = { x: tipRect.left + parseFloat(tipStyle.paddingLeft || '0') * scale, rtl: false };
  const rtl: Origin = { x: tipRect.right - parseFloat(tipStyle.paddingRight || '0') * scale, rtl: true };
  // Only a document that names a direction pays for reading each block's.
  const mixed = dom.closest('[dir]')?.getAttribute('dir') === 'rtl' || !!dom.querySelector('[dir]');
  // A Word document's stops hold past the right indent and margin (LibreOffice's
  // TabOverMargin, probed); elsewhere a stop past the line end is drawn at it.
  const overMargin = !!dom.closest(WORD_LAYOUT);
  const out: TabWidth[] = [];
  const breaks: number[] = [];
  const labels: LabelGap[] = [];
  const labelled = !!styleSheet().outline?.length;
  const spaced = !!dom.querySelector('[data-frame-spacer]');

  view.state.doc.descendants((node, pos, parent) => {
    if (!node.isTextblock) return true;
    if (parent?.type.name === 'listItem' ? parent.firstChild === node : labelled && node.type.name === 'heading') {
      const old = known?.[pass.read.length];
      let gap: LabelGap | null = null;
      const led = parent?.type.name === 'listItem' && node.firstChild?.attrs.wrap && view.nodeDOM(pos);
      if (led instanceof HTMLElement && led.hasAttribute('data-band-led') && getComputedStyle(led, '::before').position === 'absolute') {
        gap = { pos, end: pos + node.nodeSize, gap: 0, inLine: false, drop: labelDrop(led, scale) };
      } else if (old?.node === node) gap = old.gap && { ...old.gap, pos, end: pos + node.nodeSize };
      else {
        const el = view.nodeDOM(pos);
        if (el instanceof HTMLElement) gap = labelGap(view, node, pos, el, sectionOrigin(dom, el, mixed && isRtl(el) ? rtl : ltr, scale), scale, overMargin);
      }
      pass.read.push({ node, gap });
      if (gap) labels.push(gap);
    }
    const tabs = tabPositions(node, pos);
    if (!tabs.length) return true;
    const blockEl = view.nodeDOM(pos);
    const origin = sectionOrigin(dom, blockEl, mixed && blockEl instanceof HTMLElement && isRtl(blockEl) ? rtl : ltr, scale);
    const blockRect = blockEl instanceof HTMLElement ? blockEl.getBoundingClientRect() : null;
    const lineEnd = blockRect ? cmFrom(origin, origin.rtl ? blockRect.left : blockRect.right, scale) - 0.03 : NaN;
    const clamped = blockRect ? clampStops(stopsOf(node), lineEnd) : stopsOf(node);
    if (blockEl instanceof HTMLElement) breaks.push(...runBreaks(view, blockEl, tabs, clamped, scale, origin, overMargin));
    // A stop at the line end (within the clamp's slack) stays clamped; only one past it holds.
    const stops = overMargin && !origin.rtl && blockRect ? stopsOf(node).map((s, i) => (s.pos > lineEnd + 0.03 ? s : clamped[i])) : clamped;
    const grid = overMargin && blockEl instanceof HTMLElement ? gridShift(blockEl, origin, scale) : 0;
    const near = overMargin && !grid && !origin.rtl && blockEl instanceof HTMLElement ? (parseFloat(getComputedStyle(blockEl).tabSize) || 0) / PX_PER_CM : 0;
    if (!stops.length && !grid && !near) return true;

    // Where the pen stands (cm from the text margin) after the tab before this one.
    // Carrying it along the line is what makes one pass self-consistent: read from the DOM
    // instead and each tab measures the advance the previous pass gave the one before it.
    let pen: number | null = null;
    let line: Extent | null = null, edge: number | null = null;
    for (let t = 0; t < tabs.length; t++) {
      const tabPos = tabs[t];
      // Side -1 measures at the end of the content BEFORE the tab. A new line — a hard
      // break, or a wrap — starts the pen over at what the DOM shows there.
      const start = coordsAt(view, tabPos, -1);
      let read = false; // off the DOM as it stands
      const sameLine: boolean = !!line && onOneLine(start, line);
      // An advance too wide for the room beside a frame moves the whole line below it.
      const free = spaced && !t ? withoutAdvance(view, tabPos, origin, scale, tabs) : null;
      if (free) pen = free.pen;
      else if (pen == null || !line || !onOneLine(start, line)) {
        const bare = pushedWord(view, tabPos, pos + 1, start) ? withoutAdvance(view, tabPos, origin, scale) : null;
        const up: number | null = bare && !onOneLine(bare.at, start) ? (pen != null && line && onOneLine(bare.at, line) ? pen : bare.pen) : null;
        const fits = up != null && !((stops.find((s) => s.pos > up + 0.01)?.pos ?? 0) > lineEnd + 0.03);
        read = !fits;
        pen = fits ? up : tabPenCm(view, tabPos, origin, scale);
      }
      let from: number = pen as number;
      line = start;
      if (spaced && !sameLine) edge = spacerEdge(dom, free?.at ?? start, origin.rtl, scale);
      const end = edge == null ? lineEnd : Math.min(lineEnd, cmFrom(origin, edge, scale) - 0.03);
      // Custom stops replace the default grid to their left; past the last one the CSS
      // grid already does the right thing, so that tab stays undecorated — and the pen
      // has to be read off the DOM again at the next one.
      const own = stops.find((s) => s.pos > from + 0.01);
      const tabDom = view.nodeDOM(tabPos);
      let next: number = own || !grid ? NaN : nextStopCm(from, [], grid);
      const { node: text, offset } = view.domAtPos(tabPos, 1);
      if (!own && near && text instanceof Text && text.parentElement) {
        const natural = read ? from - stretchBeforeCm(blockEl as HTMLElement, text, offset, scale) : from;
        next = passedStopCm(natural, near, parseFloat(getComputedStyle(text.parentElement).fontSize) / PX_PER_CM, tabs[t - 1] === tabPos - 1);
        if (next < end) from = natural;
      }
      const stop: TabStop | null = own ?? (next < end ? { pos: next, align: 'left' } : null);
      if (!stop) { pen = null; continue; }
      const glyph = tabGlyphPx(tabDom instanceof Text ? tabDom.parentElement : null, scale, origin.rtl);
      let width = (stop.pos - from) * PX_PER_CM - glyph;

      const segEnd = segmentEnd(node, pos, tabPos + 1);
      const seg = stop.align !== 'left' ? alignedSegment(view, node, pos, stop, tabPos + 1, segEnd, origin, scale)
        : { back: 0, width: segEnd > tabPos + 1 ? rangeWidth(view, tabPos + 1, segEnd) / scale : 0 };
      width -= seg.back;
      pen = stop.pos + (seg.width - seg.back) / PX_PER_CM;
      // Only an aligned segment is held on its line; a start stop's may wrap on.
      const past = stop.align === 'left' ? 0 : Math.round(Math.max(0, pen - end) * PX_PER_CM * 100) / 100;
      // Past the line end it moves back to it, as LibreOffice has it: in a Word document only
      // the digits behind a separator, all else is drawn past it, but never onto a frame.
      const over = end < lineEnd || stops === clamped || (stop.align === 'decimal' && stop.pos <= lineEnd + 0.03) ? 0 : past;
      if (past && !over) { width -= past; pen = end; }
      out.push({
        // A gap narrower than the glyph pulls the tab back over it.
        pos: tabPos, width: Math.max(stop.align === 'left' ? -glyph : 0, Math.round(width * 100) / 100), leader: normalizeLeader(stop.leader),
        ...(origin.rtl ? { rtl: true } : {}), ...(over > 0 ? { over, end: segEnd } : {}),
      });
    }
    return true; // on to the text boxes in it
  });
  return { widths: out, breaks, labels, pass };
}

// Whether two boxes stand on one line: text of another size, raised or lowered has its top
// elsewhere on it, but their middles stay within half the taller one.
type Extent = { top: number; bottom: number };
function onOneLine(a: Extent, b: Extent): boolean {
  return Math.abs(a.top + a.bottom - b.top - b.bottom) < Math.max(a.bottom - a.top, b.bottom - b.top, 2);
}

// A word goes down a line with the tab behind it once the two outgrow the line, the advance
// of the last pass included: whether the tab at `tabPos` follows a line's first word.
function pushedWord(view: EditorView, tabPos: number, from: number, start: Extent): boolean {
  const el = view.nodeDOM(tabPos)?.parentElement;
  if (!el || el.style.tabSize !== '0') return false;
  const { doc } = view.state, charAt = (p: number) => doc.textBetween(p, p + 1, '', '\ufffc');
  let at = tabPos;
  while (at > from && /[^\s\ufffc]/.test(charAt(at - 1))) at--;
  if (at === tabPos || at === from || !/\s/.test(charAt(at - 1))) return false;
  return onOneLine(coordsAt(view, at, 1), start) && !onOneLine(coordsAt(view, at, -1), start);
}

// Where that word ends, and the pen there, without the advance: on the line before where it
// was the advance that pushed it down, which would otherwise keep it there for good.
function withoutAdvance(view: EditorView, tabPos: number, origin: Origin, scale: number, tabs = [tabPos]): { at: Extent; pen: number } {
  const side = advanceSide(origin.rtl);
  const els = tabs.map((p) => view.nodeDOM(p)?.parentElement).filter((el) => el?.style.tabSize === '0') as HTMLElement[];
  const own = els.map((el) => el.style[side]);
  return unobserved(view, () => {
    for (const el of els) el.style[side] = '0';
    try { return { at: coordsAt(view, tabPos, -1), pen: tabPenCm(view, tabPos, origin, scale) }; }
    finally { els.forEach((el, n) => { el.style[side] = own[n]; }); }
  });
}

// A style set for the measuring is no change of the text: the view must not read it as one.
function unobserved<T>(view: EditorView, read: () => T): T {
  const { domObserver } = view as unknown as { domObserver: { stop(): void; start(): void } };
  domObserver.stop();
  try { return read(); } finally { domObserver.start(); }
}

// Width of a doc range: the extent of each line it covers, added up. Not the sum of the
// rects: one comes from an inline element's box and one from the text in it, counting that
// text twice.
function rangeWidth(view: EditorView, from: number, to: number): number {
  return linesOf(view, from, to).reduce((sum, row) => sum + row.right - row.left, 0);
}

// The left and right end of each line a doc range covers.
function linesOf(view: EditorView, from: number, to: number): { left: number; right: number }[] {
  // Biased outwards, or the range swallows the tab's own span at either end.
  const a = view.domAtPos(from, 1);
  const b = view.domAtPos(to, -1);
  const range = document.createRange();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  const rows: { left: number; right: number; line: DOMRect }[] = [];
  for (const rect of Array.from(range.getClientRects())) {
    if (!rect.width) continue;
    const row = rows.find((l) => onOneLine(l.line, rect));
    if (!row) { rows.push({ left: rect.left, right: rect.right, line: rect }); continue; }
    row.left = Math.min(row.left, rect.left);
    row.right = Math.max(row.right, rect.right);
    if (rect.height > row.line.height) row.line = rect;
  }
  return rows;
}

// How far the separator, or the left end of a whole number, lies from the start (right) edge
// of its segment's line.
function rtlSeparatorInset(view: EditorView, from: number, { at, from: number }: DecimalPlace, to: number): number {
  const rectsOf = (a: number, b: number) => {
    const start = view.domAtPos(a, 1);
    const end = view.domAtPos(b, -1);
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    return Array.from(range.getClientRects());
  };
  const mark = number == null ? rectsOf(at, at + 1)[0] : rectsOf(number, at)[0];
  if (!mark) return 0;
  const row = rectsOf(from, to).filter((r) => r.width && onOneLine(r, mark));
  return row.length ? Math.max(0, Math.max(...row.map((r) => r.right)) - (number == null ? mark.right : mark.left)) : 0;
}

// The decimal sign of the document's language, as the ODT export has it.
const documentSign = (): string => signOfLanguage(loadDocumentLanguageTag() ?? tagForLanguage(loadDocumentLanguage()), '.');

// Where the segment lines up at a decimal stop, as document positions; only text counts.
function decimalPos(node: PmNode, blockPos: number, from: number, to: number, own?: string): DecimalPlace | null {
  let text = '';
  node.forEach((n) => { text += n.isText ? n.text : n.type.name === 'hardBreak' ? '\n' : '\uFFFC'.repeat(n.nodeSize); });
  const place = decimalPlace(text.slice(from - blockPos - 1, to - blockPos - 1), own, () =>
    signOfText(text, blockStops(node)) ?? (signOfLanguage(node.attrs.lang || blockStyleOf(node).text.lang, '') || documentSign()));
  return place && { at: from + place.at, ...(place.from == null ? {} : { from: from + place.from }) };
}

// A tab's own span, so it can carry an advance. Idempotent: the pass re-runs on every
// zoom or content change.
function wrapZoneTabs(para: HTMLElement): HTMLElement[] {
  const walker = document.createTreeWalker(para, NodeFilter.SHOW_TEXT);
  const found: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    // hasAttribute, not dataset: the marker's value is '', which reads as falsy — and a
    // tab wrapped again on every pass nests a span per pass, each with its own advance.
    if ((n.textContent ?? '').includes('\t') && !n.parentElement?.hasAttribute('data-zone-tab') && n.parentElement?.closest(BLOCKS) === para) found.push(n as Text);
  }
  for (const text of found) {
    let node: Text | null = text;
    while (node) {
      const at: number = (node.textContent ?? '').indexOf('\t');
      if (at < 0) break;
      const tab: Text = at ? node.splitText(at) : node;
      node = tab.length > 1 ? tab.splitText(1) : null;
      const span = document.createElement('span');
      span.dataset.zoneTab = '';
      tab.replaceWith(span);
      span.append(tab);
    }
  }
  return Array.from(para.querySelectorAll<HTMLElement>('span[data-zone-tab]')).filter((t) => t.closest(BLOCKS) === para);
}

// The text a tab aligns: up to the next tab, a manual break or the paragraph's end.
function textsBehind(tab: HTMLElement): Text[] {
  const out: Text[] = [];
  const walker = document.createTreeWalker(tab.closest(BLOCKS)!, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  walker.currentNode = tab.lastChild ?? tab;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n instanceof HTMLElement ? n.tagName === 'BR' || n.hasAttribute('data-zone-tab') : false) break;
    if (n instanceof Text) out.push(n);
  }
  return out;
}

// A field's or a formula's text lines nothing up (decimalPos).
const shownText = (t: Text): string =>
  (t.parentElement?.closest(`[contenteditable="false"], ${BLOCKS}`)?.matches('[contenteditable="false"]') ? '\uFFFC'.repeat(t.length) : t.data);

// The sign the paragraph's other amounts use, else its language's (decimalPos).
function zoneSign(para: HTMLElement): string {
  const walker = document.createTreeWalker(para, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let text = '';
  for (let n = walker.nextNode(); n; n = walker.nextNode()) text += n instanceof Text ? shownText(n) : n.nodeName === 'BR' ? '\n' : '';
  const style = zoneStyle(para);
  return signOfText(text, parseTabStops(para.getAttribute('data-tab-stops') || style.para.tabStops))
    ?? (signOfLanguage(westLang(para.getAttribute('lang')) || style.text.lang, '') || documentSign());
}

// Where the segment's decimal separator stands, or the end of a whole number, in the line's direction.
function separatorRect(texts: Text[], para: HTMLElement, rtl: boolean, own?: string): DOMRect | null {
  const place = decimalPlace(texts.map(shownText).join(''), own, () => zoneSign(para));
  if (!place) return null;
  const range = document.createRange();
  const put = (at: number, end: boolean) => {
    let left = at;
    const text = texts.find((t) => (left < t.length + (end ? 1 : 0) ? true : ((left -= t.length), false)))!;
    if (end) range.setEnd(text, left); else range.setStart(text, left);
  };
  put(place.from ?? place.at, false);
  put(place.from == null ? place.at + 1 : place.at, true);
  const r = range.getBoundingClientRect();
  return place.from == null ? r : new DOMRect(rtl ? r.left : r.right, r.top, 0, r.height);
}

// Text drawn past the line end takes no room there, or it would wrap: shown `px` further on.
function shiftBehind(tab: HTMLElement, px: number): void {
  for (const text of textsBehind(tab)) {
    let span = text.parentElement!;
    if (!span.hasAttribute('data-zone-over')) {
      span = document.createElement('span');
      span.dataset.zoneOver = '';
      span.style.position = 'relative';
      text.replaceWith(span);
      span.append(text);
    }
    span.style.left = `${px}px`;
  }
}

type ZoneJob = {
  para: HTMLElement; tabs: HTMLElement[]; wrapping: string; align: string;
  scale: number; origin: Origin; stops: TabStop[]; lineEnd: number; ends: number[]; grid: number;
};

function zoneStyle(para: HTMLElement) {
  const level = /^H(\d+)$/.exec(para.tagName)?.[1];
  return resolveStyle(currentSheet(), para.getAttribute('data-style') || (level ? headingStyleName(Number(level)) : DEFAULT_STYLE));
}

// A zone paragraph's own stops, else its style's, and the one a hanging indent implies (stopsOf).
function zoneStops(para: HTMLElement, cs: CSSStyleDeclaration, indentCm: number): TabStop[] {
  const stops = parseTabStops(para.getAttribute('data-tab-stops') || zoneStyle(para).para.tabStops);
  if (parseFloat(cs.textIndent) < 0) stops.push({ pos: indentCm, align: 'left' });
  return stops.sort((a, b) => a.pos - b.pos);
}

// An inactive header/footer zone is a cloned DOM no ProseMirror plugin reaches,
// so its tabs are measured straight on the DOM — same rule, from the start edge on, each
// advance applied before the next is read. Zones go together: a round's reads before its writes.
export function layOutZoneTabs(zones: HTMLElement[]): void {
  const jobs: ZoneJob[] = [];
  for (const root of zones.flatMap((z) => Array.from(z.querySelectorAll<HTMLElement>('.tiptap')))) fitWraps(root);
  for (const el of zones.flatMap((z) => Array.from(z.querySelectorAll<HTMLElement>('[data-zone-over]')))) el.style.left = '';
  const paras = zones.flatMap((z) => Array.from(z.querySelectorAll<HTMLElement>(BLOCKS))).filter((para) => para.textContent?.includes('\t'));
  // Every direction read before the first write: read per paragraph, each one restyles
  // what the paragraph before it changed.
  const dirs = paras.map(isRtl);
  paras.forEach((para, n) => {
    const tabs = wrapZoneTabs(para);
    const rtl = dirs[n];
    for (const t of tabs) {
      t.className = tabClass(rtl, false);
      t.removeAttribute('data-leader');
      t.style.cssText = 'tab-size:0';
    }
    // Measured with wrapping off: a segment that has already wrapped reads short by the
    // space its break swallowed, so the advance computed from it keeps it wrapped — a
    // footer stayed two lines over three pixels.
    const wrapping = para.style.whiteSpace;
    para.style.whiteSpace = 'pre';
    // Laid out from the start edge, whatever the paragraph's alignment: LibreOffice positions
    // the tabbed segments on the stops and only then shifts the whole line by what is
    // left over (probed — a right-aligned head with two stops starts at the left edge).
    const align = para.style.textAlign;
    para.style.textAlign = rtl ? 'right' : 'left';
    jobs.push({ para, tabs, wrapping, align, scale: 1, origin: { x: 0, rtl }, stops: [], lineEnd: NaN, ends: [], grid: 0 });
  });
  for (const job of jobs) {
    const { para } = job, rtl = job.origin.rtl;
    const root = para.closest<HTMLElement>('.tiptap') ?? para.parentElement!;
    const rect = para.getBoundingClientRect();
    job.scale = para.offsetWidth ? rect.width / para.offsetWidth : 1;
    const cs = getComputedStyle(para);
    // From the text margin, as in the opened zone, not from the paragraph's own indent.
    job.origin = sectionOrigin(root, para, holderOrigin(root, rtl, job.scale), job.scale);
    const pad = (side: 'Left' | 'Right') => (parseFloat(cs[`padding${side}`]) || 0) * job.scale;
    const start = cmFrom(job.origin, rtl ? rect.right - pad('Right') : rect.left + pad('Left'), job.scale);
    // The line's own width, not clientWidth: that is rounded up to whole px, and half a pixel
    // is enough to wrap the run a right-aligned stop puts at the end. One px of slack, since
    // a run ending exactly on the boundary wraps and a pixel short of it shows on nothing.
    job.lineEnd = cmFrom(job.origin, rtl ? rect.left + pad('Left') : rect.right - pad('Right'), job.scale) - 1 / PX_PER_CM;
    // Each tab's line as it stands before any advance, which could move it below the frame.
    job.ends = job.tabs.map((tab) => {
      const edge = spacerEdge(root, tab.getBoundingClientRect(), rtl, job.scale);
      return edge == null ? job.lineEnd : Math.min(job.lineEnd, cmFrom(job.origin, edge, job.scale) - 1 / PX_PER_CM);
    });
    const own = zoneStops(para, cs, start), clamped = clampStops(own, job.lineEnd);
    // As in the opened zone: a Word document's stop past the line end holds, and its default
    // stops are counted here, not by the browser (gridShift, passedStopCm).
    const word = !!para.closest(WORD_LAYOUT);
    job.stops = !rtl && word ? own.map((s, i) => (s.pos > job.lineEnd + 0.03 ? s : clamped[i])) : clamped;
    job.grid = word ? (parseFloat(cs.tabSize) || 0) / PX_PER_CM : 0;
  }
  for (let i = 0; jobs.some((j) => i < j.tabs.length); i++) {
    const round: ZoneAdvance[] = [], plain: HTMLElement[] = [];
    for (const job of jobs) {
      if (i >= job.tabs.length || !job.scale) continue;
      const advance = zoneTabAdvance(job, i);
      if (advance) round.push(advance);
      else if (!hangsAtEnd(job, i)) plain.push(job.tabs[i]);
    }
    for (const tab of plain) tab.style.tabSize = ''; // the browser's own grid
    for (const { tab, width, over, leader, rtl } of round) {
      tab.style[advanceSide(rtl)] = `${Math.round((width - over) * 100) / 100}px`;
      if (over) {
        tab.style.position = 'relative';
        tab.style.left = `${over}px`;
        shiftBehind(tab, over);
      }
      tab.className = tabClass(rtl, !!leader);
      if (leader) {
        tab.dataset.leader = leader;
        tab.style.setProperty('--leader-w', `${width}px`);
      }
    }
  }
  for (const { para, wrapping, align } of jobs) {
    para.style.whiteSpace = wrapping;
    para.style.textAlign = align;
  }
}

type ZoneAdvance = { tab: HTMLElement; width: number; over: number; leader: ReturnType<typeof normalizeLeader>; rtl: boolean };

// A last tab with no stop and no room left on the line takes none: Firefox does not let it
// hang past the end as the others do, but breaks the line before the word in front of it.
function hangsAtEnd({ para, tabs, scale, origin, lineEnd }: ZoneJob, i: number): boolean {
  if (i < tabs.length - 1 || textsBehind(tabs[i]).some((t) => t.data.trim())) return false;
  const cs = getComputedStyle(para), rect = para.getBoundingClientRect(), box = tabs[i].getBoundingClientRect();
  const start = cmFrom(origin, origin.rtl ? rect.right - parseFloat(cs.paddingRight) * scale : rect.left + parseFloat(cs.paddingLeft) * scale, scale);
  const x = cmFrom(origin, origin.rtl ? rtlTabBox(tabs[i]).right : box.left, scale);
  return start + nextStopCm(x - start, [], (parseFloat(cs.tabSize) || 0) / PX_PER_CM) > lineEnd;
}

// One tab's advance to its stop, read off the layout of the moment (the tabs before it
// already carry theirs); null where no stop is left on the line.
function zoneTabAdvance(job: ZoneJob, i: number): ZoneAdvance | null {
  const { para, tabs, stops, scale, origin, lineEnd, grid } = job;
  const tab = tabs[i], end = job.ends[i];
  const xCm = cmFrom(origin, origin.rtl ? rtlTabBox(tab).right : tab.getBoundingClientRect().left, scale);
  const behindTab = i > 0 && tab.previousSibling === tabs[i - 1];
  const next = grid > 0 ? nextStopCm(xCm + (behindTab ? 0.01 : 0.001), [], grid) : NaN;
  const stop: TabStop | null = stops.find((s) => s.pos > xCm + 0.01) ?? (next < end ? { pos: next, align: 'left' } : null);
  if (!stop) return null;
  const glyph = tabGlyphPx(tab, scale, origin.rtl);
  let width = (stop.pos - xCm) * PX_PER_CM - glyph, over = 0;
  if (stop.align !== 'left') {
    const texts = textsBehind(tab);
    const range = document.createRange();
    range.setStartAfter(tab);
    if (i + 1 < tabs.length) range.setEndBefore(tabs[i + 1]);
    else range.setEnd(para, para.childNodes.length);
    // The extent, not the sum: a range crossing inline elements yields a rect for the
    // element's box as well as for the text inside it. Its own line only — a zone ending
    // in a hard break has a rect on the next line, starting at the paragraph's left edge.
    const extent = () => {
      const rects = Array.from(range.getClientRects()).filter((r) => r.width);
      const own = rects.filter((r) => onOneLine(r, rects[0]));
      return own.length ? { left: Math.min(...own.map((r) => r.left)), right: Math.max(...own.map((r) => r.right)) } : null;
    };
    const line = extent();
    const seg = line ? (line.right - line.left) / scale : 0;
    let back = stop.align === 'center' ? seg / 2 : seg;
    const mark = stop.align === 'decimal' && line ? separatorRect(texts, para, origin.rtl, stop.sign) : null;
    if (mark && line) back = Math.max(0, origin.rtl ? line.right - mark.right : mark.left - line.left) / scale;
    width -= back;
    // What the stop leaves past the line end, as the plugin above has it.
    const past = Math.max(0, stop.pos + (seg - back) / PX_PER_CM - end) * PX_PER_CM;
    if (past && (end < lineEnd || stop.pos <= lineEnd + 0.03 && (stop.align === 'decimal' || !para.closest(WORD_LAYOUT) || origin.rtl))) width -= past;
    else over = Math.round(past * 100) / 100;
  }
  return { tab, width: Math.max(stop.align === 'left' ? -glyph : 0, Math.round(width * 100) / 100), over, leader: normalizeLeader(stop.leader), rtl: origin.rtl };
}

export const TabStops = Extension.create({
  name: 'tabStops',

  addOptions() {
    return { types: ['paragraph', 'heading'] as string[] };
  },

  addGlobalAttributes() {
    return [
      {
        types: [...this.options.types, 'note'],
        attributes: {
          tabStops: {
            default: null,
            parseHTML: (element: HTMLElement) => element.getAttribute('data-tab-stops') || null,
            renderHTML: (attributes: Record<string, unknown>) =>
              (attributes.tabStops ? { 'data-tab-stops': String(attributes.tabStops) } : {}),
          },
        },
      },
    ];
  },

  addCommands() {
    const types = this.options.types as string[];
    return {
      setTabStops: (stops: TabStop[]) => ({ state, tr, dispatch }: CommandProps) => {
        const value = formatTabStops(stops);
        let changed = false;
        for (const { $from, $to } of state.selection.ranges) state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
          if (!types.includes(node.type.name)) return;
          // The style's set is the style's again; none at all over a style's is 'none'.
          const styled = blockStyleOf(node).para.tabStops;
          const want = value ?? 'none';
          const own = want === (styled || 'none') ? null : want;
          if ((node.attrs.tabStops ?? null) === own) return;
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, tabStops: own });
          changed = true;
        });
        if (changed && dispatch) dispatch(tr);
        return changed;
      },
    };
  },

  addProseMirrorPlugins() {
    let rafId: number | null = null;
    // Each pass measures the layout the previous one produced, so a tab whose x moved
    // needs one more pass to settle (a stop can also rewrap the line). Bounded against
    // a two-layout ping-pong; reset per external change.
    let passes = 0;
    const MAX_PASSES = 6;
    // Layout changes (margins, orientation, zoom, styles) arrive as FORCE_PAGE_RECALC;
    // counted here because a transaction is gone by the time `update` runs. Our own
    // dispatch returns above the counter, so it can't re-trigger itself.
    let forced = 0;
    let seenForced = 0;
    // Those that may change a label's own width: not where a line only moved to another page.
    let restyled = 0;

    return [
      new Plugin<DecorationSet>({
        key: tabStopsKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, old) {
            const next = tr.getMeta(tabStopsKey) as DecorationSet | undefined;
            if (next) return next;
            // A pagination placement change moves lines, so the advances measured before
            // it are stale — and pagination settles over many frames on a long document,
            // long after two passes of ours have agreed on the layout of the moment.
            if (tr.getMeta(FORCE_PAGE_RECALC) || tr.getMeta(pageBreakKey)) forced++;
            if (tr.getMeta(FORCE_PAGE_RECALC)) restyled++;
            return old.map(decoMapping(tr), tr.doc);
          },
        },
        props: {
          decorations(state) {
            return tabStopsKey.getState(state);
          },
        },
        view(view) {
          // A zone source's clones lay out their own tabs (layOutZoneTabs) with the page's
          // field values.
          if (isSplitPane(view) || isZoneSource(view)) return {};
          // The first pass always dispatches, so a page recalc follows the load: without
          // it WebKit took ~9s over a long document's first spell highlights (cause unknown).
          let applied = false;
          let labelPass: LabelPass | null = null;
          let seenRestyled = 0;
          const calculate = () => {
            rafId = null;
            let layout: TabLayout = { widths: [], breaks: [], labels: [] };
            // coordsAtPos throws on a position the browser hasn't rendered yet; the
            // next change re-runs the pass anyway.
            try {
              const read = measure(view, labelPass);
              layout = read;
              labelPass = read.pass;
            } catch { return; }
            const { widths, breaks, labels } = layout;
            // Compared with the live set, which edits have mapped along: typing moves every
            // later tab's position but no advance, and a replaced document has mapped it empty.
            if (applied && sameLayout(layout, tabStopsKey.getState(view.state)?.find() ?? [])) return;
            applied = true;
            labelPass = null; // the gaps set below, or a tab's, may change what a label's box reads
            const decos: Decoration[] = widths.map((w) => {
              // The margin before the tab (left, or right in a right-to-left block): the gap
              // is the tab's own advance, so a caret placed after the tab has to sit past it.
              // On the far side it stayed at the old x until the next keystroke moved it.
              const advance = `tab-size:0;margin-${w.rtl ? 'right' : 'left'}:${Math.round((w.width - (w.over ?? 0)) * 100) / 100}px${w.over ? `;position:relative;left:${w.over}px` : ''}`;
              return Decoration.inline(w.pos, w.pos + 1, w.leader
                // The fill is a ::before clipped to the gap (editor.css), so the leader
                // stays out of the document's text.
                ? { style: `${advance};--leader-w:${w.width}px`, class: tabClass(!!w.rtl, true), 'data-leader': w.leader }
                : { style: advance, class: tabClass(!!w.rtl, false) },
                { width: w.width, leader: w.leader, ...(w.rtl ? { rtl: true } : {}), ...(w.over ? { over: w.over } : {}) });
            });
            // A segment past the line end is laid out short of it by its overrun, so the line
            // holds it, and drawn that much further on, its tab too: Firefox breaks the line at
            // a margin past its end, a negative one behind it notwithstanding.
            for (const w of widths) {
              if (w.over && w.end != null && w.end > w.pos + 1) decos.push(Decoration.inline(w.pos + 1, w.end, { style: `position:relative;left:${w.over}px` }));
            }
            // The tabs the line can't hold move to the next one, where the grid starts
            // over — which is what CSS does after a <br> anyway.
            for (const at of breaks) {
              decos.push(Decoration.widget(at, () => document.createElement('br'), { side: -1, key: 'tab-wrap' }));
            }
            for (const l of labels) {
              if (l.drop != null) {
                decos.push(Decoration.node(l.pos, l.end, { style: `--label-drop:${l.drop}px` }, { gap: 0, inLine: false, drop: l.drop }));
                continue;
              }
              decos.push(Decoration.node(l.pos, l.end, { 'data-label-gap': l.inLine ? 'in-line' : '', style: `--label-gap:${l.gap}px` }, { gap: l.gap, inLine: l.inLine }));
            }
            // What only measuring noise tells apart stays: the change is then the edited block's.
            const live = tabStopsKey.getState(view.state) ?? DecorationSet.empty;
            const { gone, added } = decorationChanges(live.find(), decos, sameAdvance);
            // The advances change line breaking, so pagination has to re-measure.
            view.dispatch(view.state.tr
              .setMeta(ANSWERED_BLOCK, blockOfAll(view.state.doc, [...gone, ...added]))
              .setMeta(tabStopsKey, live.remove(gone).add(view.state.doc, added))
              .setMeta(FORCE_PAGE_RECALC, true)
              .setMeta(LAYOUT_ANSWER, true)
              .setMeta('addToHistory', false));
            if (passes < MAX_PASSES) { passes++; schedule(); }
          };

          const schedule = () => {
            if (rafId !== null) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(calculate);
          };

          schedule();

          return {
            update(_v, prev) {
              if (prev.doc === view.state.doc && forced === seenForced) return;
              seenForced = forced;
              if (restyled !== seenRestyled) { seenRestyled = restyled; labelPass = null; }
              passes = 0;
              schedule();
            },
            destroy() {
              if (rafId !== null) cancelAnimationFrame(rafId);
            },
          };
        },
      }),
    ];
  },
});
