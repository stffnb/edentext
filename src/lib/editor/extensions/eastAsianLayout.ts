// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';
import { FORCE_PAGE_RECALC, LAYOUT_ANSWER, decoMapping, isSplitPane } from './pageBreaks';
import { combineChars, normalizeTextRotation, textCombineIdOf, textCombineOf, textRotationOf, type TextCombine } from '../../utils/eastAsianLayout';
import { blockStyleOf, charStyleText } from './paragraphStyle';
import { SHEET_CHANGED } from './listMarker';
import { WORD_LAYOUT } from '../../storage/spacingModel';

// Two lines in one and rotated text (textCombine, textRotation, utils/eastAsianLayout.ts),
// a run's own or its styles': each is drawn by decorations, widths taken from the font with
// a canvas, so they never depend on how the run is drawn now and a pass settles at once.

export const eastAsianLayoutKey = new PluginKey<DecorationSet>('eastAsianLayout');

// A combined group is the adjacent text of one paragraph combined alike and of one group id
// (textCombineId, DOCX w:id; none counts as one), however its formatting changes inside, as
// both word processors draw it; a rotated run is one text node.
type Piece = { from: number; to: number; text: string };
type Run = { pieces: Piece[]; combine: TextCombine | null; id?: number | null; rot: 90 | 270 | null; fit: boolean };

type EaLayer = { textCombine?: unknown; textRotation?: unknown; textRotationFit?: unknown };
// The run's own value, else its character style's, else its paragraph style's.
function resolved(layers: (EaLayer | undefined)[]): { combine: TextCombine | null; rot: 90 | 270 | null; fit: boolean } {
  const combine = layers.map((l) => textCombineOf(l?.textCombine)).find((v) => v != null) || null;
  const rotLayer = layers.find((l) => textRotationOf(l?.textRotation) != null);
  return { combine, rot: normalizeTextRotation(rotLayer?.textRotation), fit: !!rotLayer?.textRotationFit };
}

function blockRuns(block: PmNode): Run[] {
  const out: Run[] = [];
  const paraText = new Map<PmNode, EaLayer>();
  const charText = new Map<string, EaLayer>();
  let open: Run | null = null;
  let openParent: PmNode | null = null;
  block.descendants((node, pos, parent) => {
    if (!node.isText) {
      if (!node.isInline) open = null;
      return true;
    }
    const a = node.marks.find((m) => m.type.name === 'textStyle')?.attrs;
    const cs = node.marks.find((m) => m.type.name === 'charStyle')?.attrs.name;
    let para = parent ? paraText.get(parent) : undefined;
    if (parent && !para) paraText.set(parent, (para = blockStyleOf(parent).text));
    let chr = typeof cs === 'string' && cs ? charText.get(cs) : undefined;
    if (typeof cs === 'string' && cs && !chr) charText.set(cs, (chr = charStyleText(cs)));
    const { combine, rot, fit } = resolved([a, chr, para]);
    const piece = { from: pos, to: pos + node.nodeSize, text: node.text ?? '' };
    const last = open?.pieces[open.pieces.length - 1];
    const id = combine ? textCombineIdOf(a?.textCombineId) : null;
    if (combine && open && openParent === parent && open.combine === combine && open.id === id && last?.to === pos) open.pieces.push(piece);
    else if (combine) { open = { pieces: [piece], combine, id, rot: null, fit: false }; openParent = parent; out.push(open); }
    else {
      open = null;
      if (rot) out.push({ pieces: [piece], combine: null, rot, fit });
    }
    return false;
  });
  return out;
}

// Made once: an engine without canvas (jsdom) answers null for good.
let canvas: CanvasRenderingContext2D | null | undefined;
// The run's font as its surroundings set it, outside this plugin's own box.
function fontOf(view: EditorView, pos: number): { ctx: CanvasRenderingContext2D; size: number; line: number } | null {
  const at = view.domAtPos(pos + 1, -1);
  let el: Element | null = at.node.nodeType === Node.TEXT_NODE ? at.node.parentElement : at.node as Element;
  while (el && el !== view.dom && el.matches('.ea-combine, .ea-rot')) el = el.parentElement;
  if (!el) return null;
  if (canvas === undefined) canvas = document.createElement('canvas').getContext('2d');
  if (!canvas) return null;
  const cs = getComputedStyle(el);
  const size = parseFloat(cs.fontSize);
  canvas.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const lh = parseFloat(cs.lineHeight);
  return { ctx: canvas, size, line: Number.isFinite(lh) ? lh : size * 1.15 };
}

const px = (v: number) => Math.round(v * 100) / 100;

// Where LibreOffice may break two lines in one: after a space or a hyphen, or beside a
// Chinese, Japanese or Korean character (formatting.md says why only there).
const CJK = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/u;
const breaksAt = (a: string, b: string) => /[\s\-\u2010]/u.test(a) || CJK.test(a) || CJK.test(b);

// Two lines in one: the group's text breaks where the wider half is narrowest, each piece
// in one line at half size; margins move the second line back under the first (editor.css
// .ea-l1/.ea-l2 raise and lower them), so the group takes the width of the wider line.
// The OOXML text lays the text out equally between the lines, so the Word layout breaks
// anywhere; otherwise only at a break opportunity, a word without one staying in the first.
function combineDecos(view: EditorView, r: Run, set: Decoration[]): string | null {
  const anywhere = !!view.dom.closest(WORD_LAYOUT);
  // Every character's offset in the document and its advance in its own run's font.
  const chars: { pos: number; w: number; ch: string }[] = [];
  for (const p of r.pieces) {
    const f = fontOf(view, p.from);
    if (!f) return null;
    let prev = 0, prefix = '', off = 0;
    for (const ch of Array.from(p.text)) {
      prefix += ch;
      const w = f.ctx.measureText(prefix).width;
      chars.push({ pos: p.from + off, w: w - prev, ch });
      prev = w;
      off += ch.length;
    }
  }
  if (!chars.length) return null;
  const total = chars.reduce((s, c) => s + c.w, 0);
  let split = chars.length, best = total, acc = 0;
  for (let i = 1; i < chars.length; i++) {
    acc += chars[i - 1].w;
    const wider = Math.max(acc, total - acc);
    if (wider < best && (anywhere || breaksAt(chars[i - 1].ch, chars[i].ch))) { best = wider; split = i; }
  }
  const l1 = chars.slice(0, split).reduce((s, c) => s + c.w, 0) / 2;
  const l2 = total / 2 - l1;
  const w = Math.ceil((best / 2) * 100) / 100 + 0.5;
  const at = split < chars.length ? chars[split].pos : Infinity;
  const pieces: { from: number; to: number; line: 1 | 2 }[] = [];
  for (const p of r.pieces) {
    if (at > p.from && at < p.to) pieces.push({ from: p.from, to: at, line: 1 }, { from: at, to: p.to, line: 2 });
    else pieces.push({ ...p, line: at <= p.from ? 2 : 1 });
  }
  const a1 = (w - l1) / 2, a2 = (w - l2) / 2;
  const hasL2 = pieces.some((p) => p.line === 2);
  pieces.forEach((p, i) => {
    const style: string[] = [];
    if (i === 0) style.push(`margin-left:${px(a1)}px`);
    if (p.line === 2 && pieces[i - 1]?.line === 1) style.push(`margin-left:${px(a2 - a1 - l1)}px`);
    if (i === pieces.length - 1) style.push(`margin-right:${px(hasL2 ? w - a2 - l2 : w - a1 - l1)}px`);
    set.push(Decoration.inline(p.from, p.to, { class: `ea-combine ea-l${p.line}`, ...(style.length ? { style: style.join(';') } : {}) }));
    // No line may break inside the group: a word joiner holds its pieces together.
    if (i > 0) set.push(Decoration.widget(p.from, joiner, { side: -1, key: 'ea-wj', ignoreSelection: true }));
  });
  const [open, close] = combineChars(r.combine!);
  const from = r.pieces[0].from, to = r.pieces[r.pieces.length - 1].to;
  if (open) set.push(Decoration.widget(from, bracket(open), { side: 1, key: `ea-open${open}`, ignoreSelection: true }));
  if (close) set.push(Decoration.widget(to, bracket(close), { side: -1, key: `ea-close${close}`, ignoreSelection: true }));
  return `${from}c${w}:${pieces.map((p) => `${p.from}-${p.to}`).join('/')}${open}`;
}

const bracket = (c: string) => () => {
  const s = document.createElement('span');
  s.className = 'ea-bracket';
  s.contentEditable = 'false';
  s.textContent = c;
  return s;
};
const joiner = () => {
  const s = document.createElement('span');
  s.contentEditable = 'false';
  s.textContent = '\u2060';
  return s;
};

// The document's runs, each top-level block's kept by its node (offsets from its start) until
// the block or the styles change: nearly every block of a long document has none.
type RunCache = WeakMap<PmNode, Run[]>;
function runsOf(doc: PmNode, cache: RunCache): Run[] {
  const out: Run[] = [];
  doc.forEach((block, pos) => {
    let own = cache.get(block);
    if (!own) cache.set(block, (own = blockRuns(block)));
    for (const r of own) out.push({ ...r, pieces: r.pieces.map((p) => ({ ...p, from: p.from + pos + 1, to: p.to + pos + 1 })) });
  });
  return out;
}

function decorate(view: EditorView, cache: RunCache): { set: Decoration[]; key: string } {
  const set: Decoration[] = [];
  const keys: string[] = [];
  for (const r of runsOf(view.state.doc, cache)) {
    if (r.combine) {
      const k = combineDecos(view, r, set);
      if (k) keys.push(k);
      continue;
    }
    const { from, to, text } = r.pieces[0];
    const f = fontOf(view, from);
    if (!f || !r.rot) continue;
    // Compressed (ODF text-rotation-scale line-height), the run is squeezed along its length
    // into one em, the line keeping its height; a 90° run is turned about the top of its box
    // and moved back into it. The Word layout draws a compressed run like any other (probed).
    const len = f.ctx.measureText(text).width;
    const word = !!view.dom.closest(WORD_LAYOUT);
    const zoom = r.fit && !word && len > f.size ? Math.round((f.size / len) * 1000) / 1000 : 1;
    const style = zoom < 1
      ? `height:${f.size}px;transform-origin:50% 0;transform:${r.rot === 90 ? `translateY(${f.size}px) rotate(180deg) ` : ''}scaleY(${zoom})`
      : '';
    set.push(Decoration.inline(from, to, { class: `ea-rot ea-rot-${r.rot}`, ...(style ? { style } : {}) }));
    keys.push(`${from}r${r.rot}${zoom}`);
  }
  return { set, key: keys.join() };
}

export const EastAsianLayout = Extension.create({
  name: 'eastAsianLayout',

  addProseMirrorPlugins() {
    let rafId: number | null = null;
    let drawn = '';
    // A style or page change arrives as a forced recalc and may change a run's font.
    let forced = 0;
    let seenForced = 0;
    return [
      new Plugin<DecorationSet>({
        key: eastAsianLayoutKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, old) {
            const next = tr.getMeta(eastAsianLayoutKey) as DecorationSet | undefined;
            if ((tr.getMeta(FORCE_PAGE_RECALC) && !tr.getMeta(LAYOUT_ANSWER)) || tr.getMeta(SHEET_CHANGED)) forced++;
            return next ?? old.map(decoMapping(tr), tr.doc);
          },
        },
        props: {
          decorations: (state) => eastAsianLayoutKey.getState(state),
        },
        view(view) {
          if (isSplitPane(view)) return {};
          let runs: RunCache = new WeakMap();
          const calculate = () => {
            rafId = null;
            watch();
            let out: { set: Decoration[]; key: string };
            try { out = decorate(view, runs); } catch { return; }
            if (out.key === drawn) return;
            drawn = out.key;
            view.dispatch(view.state.tr
              .setMeta(eastAsianLayoutKey, DecorationSet.create(view.state.doc, out.set))
              .setMeta(FORCE_PAGE_RECALC, true)
              .setMeta(LAYOUT_ANSWER, true)
              .setMeta('addToHistory', false));
          };
          const schedule = () => {
            if (rafId !== null) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(calculate);
          };
          schedule();
          // A web font arriving changes every width measured before it.
          const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
          fonts?.addEventListener?.('loadingdone', schedule);
          // The spacing model picks where two lines in one may break (combineDecos); the view
          // may reach its page only after it is made, so the watch starts on a later pass.
          const model = typeof MutationObserver !== 'undefined' ? new MutationObserver(schedule) : null;
          let watched: Element | null = null;
          const watch = () => {
            const paper = view.dom.closest?.('.paper') ?? null;
            if (!model || paper === watched) return;
            model.disconnect();
            watched = paper;
            if (paper) model.observe(paper, { attributes: true, attributeFilter: ['data-spacing-model', 'data-rules-outside'] });
          };
          watch();
          return {
            update(_v, prev) {
              if (prev.doc === view.state.doc && forced === seenForced) return;
              if (forced !== seenForced) runs = new WeakMap();
              seenForced = forced;
              schedule();
            },
            destroy() {
              if (rafId !== null) cancelAnimationFrame(rafId);
              fonts?.removeEventListener?.('loadingdone', schedule);
              model?.disconnect();
            },
          };
        },
      }),
    ];
  },
});
