// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { DecorationSet } from '@tiptap/pm/view';
import type { Node as PmNode, Mark, Fragment, Slice } from '@tiptap/pm/model';
import { blockDecorations, type BlockDeco } from '../blockDecorations';
import { blockStyleOf, charStyleText, currentSheet } from './paragraphStyle';
import { SHEET_CHANGED } from './listMarker';
import { parseBorderAttr } from './tableCellBorders';
import { normalizeTextScale } from './textEffects';
import { inkClass, normalizeColor } from '../../utils/color';
import { markLine, styleLine, THICK_LINE, type StyleLine, type TextProps } from '../../styles/styleSheet';

// A paragraph or character style's glyph width, raise, superscript, box, highlight,
// underline and strikethrough (TextProps), drawn on its text by inline decorations rather
// than on the block or the style's span: each piece of text gets one box of what the run,
// else its character style, else its paragraph style says, so a run's own value is absolute
// and it can switch a style's off, as in both formats. Under one, the run's own CSS stands
// down (editor.css); a run's own underline or strike mark still draws its own line. Inline
// nodes showing text (fields, references, note anchors) take the same box as their text.
// A run's own width is drawn here too, one box per word, so a scaled run wraps.

export const runBoxKey = new PluginKey<DecorationSet>('runBox');

type Layer = Pick<TextProps, 'textScale' | 'textPosition' | 'textBorder' | 'textBorderPadding' | 'highlight' | 'vertAlign' | 'underline' | 'strike'>;
const KEYS = ['textScale', 'textPosition', 'textBorder', 'highlight', 'vertAlign', 'underline', 'strike'] as const;
const hasAny = (t: Layer) => KEYS.some((k) => t[k] != null);

// The inline leaves that show text, so a style's lines, box and highlight run through them
// as both word processors draw them; pictures, formulas and markers stay out.
export const TEXT_ATOMS = new Set(['dateTimeField', 'placeholderField', 'foreignField', 'docInfoField', 'variableField',
  'conditionalText', 'mergeField', 'contentControl', 'crossRef', 'sequenceField', 'bibliographyEntry', 'noteRef',
  'ruby', 'pageNumber', 'pageCount', 'chapterField']);
// A note anchor is a superscript of its own: a style's raise would compound with it.
const NO_RAISE = new Set(['noteRef']);

// What a piece draws; an empty value draws nothing of its kind.
type Box = { scale: number; pos: number; va: string; sp: boolean; border: string; pad: number; bg: string; under: StyleLine | null; strike: StyleLine | null };

// A run's own words-only underline: its mark draws no line, the pieces here do.
const isWords = (m: Mark) => m.type.name === 'underline' && m.attrs.lineWords === true;
const scaled = (v: unknown) => (normalizeTextScale(v) ?? 100) !== 100;
// A run mark drawn here even where no style draws anything: words-only underline, own width.
const ownBoxed = (m: Mark) => isWords(m) || (m.type.name === 'textStyle' && scaled(m.attrs.textScale));

function boxOf(marks: readonly Mark[], chr: Layer, para: Layer, raise = true): Box | null {
  const ownWords = marks.find(isWords);
  const own = marks.find((m) => m.type.name === 'textStyle')?.attrs ?? {};
  const ownScale = scaled(own.textScale);
  if (!ownWords && !ownScale && !hasAny(chr) && !hasAny(para)) return null;
  const sub = marks.some((m) => m.type.name === 'subscript'), sup = marks.some((m) => m.type.name === 'superscript');
  const pick = <K extends keyof Layer>(k: K): Layer[K] => chr[k] ?? para[k];
  // Width, raise and superscript are drawn together, as one box can only be placed once.
  // A run's own width too, so a scaled run is cut into words and wraps between them.
  const sp = raise && (ownScale || [chr, para].some((l) => l.textScale != null || l.textPosition != null || l.vertAlign != null));
  const scale = (normalizeTextScale(own.textScale ?? pick('textScale')) ?? 100) / 100;
  const pos = Number(own.textPosition ?? pick('textPosition')) || 0;
  const va = sup ? 'superscript' : sub ? 'subscript' : own.textPosition != null ? 'baseline' : pick('vertAlign') ?? 'baseline';
  // A run's own box or highlight (or its 'none') is drawn by its own span or mark.
  const ownBox = own.textBorder != null, ownBg = marks.some((m) => m.type.name === 'highlight');
  const b = ownBox ? null : parseBorderAttr(pick('textBorder') ?? null);
  const border = b && b !== 'none' ? `${b.widthPt}pt ${b.line} ${b.color}` : '';
  const pad = border ? Number(chr.textBorder != null ? chr.textBorderPadding : para.textBorderPadding) || 0 : 0;
  const bg = ownBg ? '' : normalizeColor(pick('highlight')) ?? '';
  // A run's own line mark draws itself; its off attr leaves the style's undrawn.
  const has = (name: string) => marks.some((m) => m.type.name === name);
  const under = ownWords ? markLine(ownWords.attrs, 'underline')
    : !has('underline') && own.noUnderline !== true ? styleLine(pick('underline')) : null;
  const strike = !has('strike') && own.noStrike !== true ? styleLine(pick('strike')) : null;
  if (!sp && !border && !bg && !under && !strike) return null;
  return { scale, pos, va, sp, border, pad, bg, under, strike };
}

const lineCss = (l: StyleLine, kinds: string): string[] => [`text-decoration-line:${kinds}`,
  ...(l.style ? [`text-decoration-style:${l.style}`] : []), ...(l.color ? [`text-decoration-color:${l.color}`] : []),
  ...(l.bold ? [`text-decoration-thickness:${THICK_LINE}`] : [])];
const sameLine = (a: StyleLine, b: StyleLine) => a.style === b.style && a.color === b.color && !!a.bold === !!b.bold;

const sameEdge = (a: Box | null, b: Box | null) => !!a && !!b && !!a.border && a.border === b.border && a.pad === b.pad;

function attrsOf(b: Box, open: boolean, close: boolean): Record<string, string> {
  const cls = ['rb'];
  const style: string[] = [];
  if (b.sp) {
    cls.push('rb-sp');
    if (b.va !== 'baseline') cls.push(b.va === 'superscript' ? 'rb-sup' : 'rb-sub');
    // A scaled box's own lengths are zoomed with it, so its raise is divided back.
    if (b.scale !== 1) { cls.push('rb-scale'); style.push(`--rb-scale:${b.scale}`); }
    if (b.pos) style.push(`vertical-align:${Math.round((b.pos / b.scale) * 1000) / 1000}pt`);
  }
  if (b.border) {
    cls.push('rb-border');
    style.push(`border:${b.border}`, `padding:${b.pad}pt`, `--run-edge:${parseFloat(b.border) + b.pad}pt`);
    // Plain black is an automatic line, which the allBlack theme draws light (editor.css).
    if (b.border.endsWith(' #000000')) cls.push('rb-auto-border');
    // Adjacent pieces in one box draw it as one, as LibreOffice merges a run's borders.
    // By width: Chromium writes two sides of `none` out as CSS it does not read back (print).
    if (!open) style.push('border-inline-start-width:0', 'padding-inline-start:0');
    if (!close) style.push('border-inline-end-width:0', 'padding-inline-end:0');
  }
  if (b.bg) { style.push(`background-color:${b.bg}`); cls.push(inkClass(b.bg)); }
  if ([b.under, b.strike].some((l) => l && normalizeColor(l.color) === '#000000')) cls.push('rb-auto-line');
  // Two lines of one shape share the piece; a strike of another shape gets a span of its own.
  if (b.under && b.strike && sameLine(b.under, b.strike)) style.push(...lineCss(b.under, 'underline line-through'));
  else if (b.under) style.push(...lineCss(b.under, 'underline'));
  else if (b.strike) style.push(...lineCss(b.strike, 'line-through'));
  return { class: cls.filter(Boolean).join(' '), ...(style.length ? { style: style.join(';') } : {}) };
}
const ownStrike = (b: Box) => (b.under && b.strike && !sameLine(b.under, b.strike) ? b.strike : null);

// A scaled box is one inline-block, so it is cut after each word's spaces: the line can
// still break between words.
function words(text: string): [number, number][] {
  const out: [number, number][] = [];
  const re = /\s*\S+\s*|\s+/g;
  for (let m; (m = re.exec(text));) out.push([m.index, m.index + m[0].length]);
  return out;
}

function blockBoxes(block: PmNode): BlockDeco[] {
  const out: BlockDeco[] = [];
  const chars = new Map<string, Layer>();
  const visit = (tb: PmNode, base: number) => {
    const para = blockStyleOf(tb).text as Layer;
    const pieces: { from: number; to: number; box: Box }[] = [];
    tb.forEach((node, off) => {
      const atom = !node.isText;
      if (atom && !TEXT_ATOMS.has(node.type.name)) return;
      const cs = node.marks.find((m) => m.type.name === 'charStyle')?.attrs.name;
      let chr: Layer = {};
      if (typeof cs === 'string' && cs) {
        if (!chars.has(cs)) chars.set(cs, charStyleText(cs) as Layer);
        chr = chars.get(cs)!;
      }
      const box = boxOf(node.marks, chr, para, !NO_RAISE.has(node.type.name));
      if (!box) return;
      const from = base + off;
      if (atom) pieces.push({ from, to: from + node.nodeSize, box });
      else if (box.scale !== 1) for (const [a, b] of words(node.text ?? '')) pieces.push({ from: from + a, to: from + b, box });
      // Words only: the spaces between them keep everything but the underline.
      else if (box.under?.words) {
        const bare = { ...box, under: null };
        for (const m of (node.text ?? '').matchAll(/\s+|\S+/g)) {
          pieces.push({ from: from + m.index, to: from + m.index + m[0].length, box: /\S/.test(m[0]) ? box : bare });
        }
      } else pieces.push({ from, to: from + node.nodeSize, box });
    });
    pieces.forEach((p, i) => {
      const prev = pieces[i - 1], next = pieces[i + 1];
      const open = !(prev && prev.to === p.from && sameEdge(prev.box, p.box));
      const close = !(next && next.from === p.to && sameEdge(next.box, p.box));
      out.push({ from: p.from, to: p.to, attrs: attrsOf(p.box, open, close), inline: true });
      const st = ownStrike(p.box);
      if (st) out.push({ from: p.from, to: p.to, attrs: { nodeName: 'span', style: lineCss(st, 'line-through').join(';') }, inline: true });
    });
  };
  if (block.isTextblock) visit(block, 1);
  // Into a textblock too: a text box stands inline in its anchor's paragraph.
  block.descendants((node, pos) => {
    if (node.isTextblock) visit(node, pos + 2);
    return true;
  });
  return out;
}

// Whether any style of the sheet draws one of these, so a document without one costs nothing.
function anyBoxed(): boolean {
  const s = currentSheet();
  return [...Object.values(s.paragraph), ...Object.values(s.character ?? {})].some((st) => hasAny(st.text as Layer));
}
// Whether a document or a change's new content holds such a mark.
function holdsOwnBox(node: PmNode | Fragment): boolean {
  let found = false;
  node.descendants((n) => { found ||= n.marks.some(ownBoxed); return !found; });
  return found;
}

/** What the page draws on the text of `doc`, by document position (the static print page too). */
export function runBoxes(doc: PmNode): { from: number; to: number; attrs: Record<string, string> }[] {
  const out: BlockDeco[] = [];
  if (anyBoxed() || holdsOwnBox(doc)) {
    doc.forEach((block, pos) => { for (const d of blockBoxes(block)) out.push({ ...d, from: pos + d.from, to: pos + d.to }); });
  }
  return out;
}
function addsOwnBox(tr: Transaction): boolean {
  return tr.steps.some((step) => {
    const st = step as unknown as { mark?: Mark; slice?: Slice };
    return (st.mark && ownBoxed(st.mark)) || (st.slice != null && holdsOwnBox(st.slice.content));
  });
}

export const RunBox = Extension.create({
  name: 'runBox',

  addProseMirrorPlugins() {
    let cache = new WeakMap<PmNode, BlockDeco[]>();
    let on = false;
    const build = (doc: PmNode) => (on ? DecorationSet.create(doc, blockDecorations(doc, cache, blockBoxes)) : DecorationSet.empty);
    return [new Plugin<DecorationSet>({
      key: runBoxKey,
      state: {
        init: (_, state) => {
          on = anyBoxed() || holdsOwnBox(state.doc);
          return build(state.doc);
        },
        apply: (tr, old) => {
          if (tr.getMeta(SHEET_CHANGED)) {
            cache = new WeakMap();
            on = anyBoxed() || holdsOwnBox(tr.doc);
            return build(tr.doc);
          }
          if (!tr.docChanged) return old;
          if (!on && addsOwnBox(tr)) on = true;
          return build(tr.doc);
        },
      },
      props: { decorations: (state) => runBoxKey.getState(state) },
    })];
  },
});
