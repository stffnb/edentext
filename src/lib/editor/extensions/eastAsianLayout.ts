import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';
import { FORCE_PAGE_RECALC, LAYOUT_ANSWER, decoMapping, isSplitPane } from './pageBreaks';
import { combineChars, isTextCombine, normalizeTextRotation, type TextCombine } from '../../utils/eastAsianLayout';

// Two lines in one and rotated text (textCombine, textRotation, utils/eastAsianLayout.ts):
// each run is drawn by a decoration, its widths taken from the font with a canvas, so
// they never depend on how the run is drawn now and a pass settles at once.

export const eastAsianLayoutKey = new PluginKey<DecorationSet>('eastAsianLayout');

type Run = { from: number; to: number; text: string; combine: TextCombine | null; rot: 90 | 270 | null; fit: boolean };

function runsOf(doc: PmNode): Run[] {
  const out: Run[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText) return true;
    const a = node.marks.find((m) => m.type.name === 'textStyle')?.attrs;
    const combine = isTextCombine(a?.textCombine) ? a.textCombine : null;
    const rot = normalizeTextRotation(a?.textRotation);
    if (combine || rot) out.push({ from: pos, to: pos + node.nodeSize, text: node.text ?? '', combine, rot, fit: !!a?.textRotationFit });
    return false;
  });
  return out;
}

// Made once: an engine without canvas (jsdom) answers null for good.
let canvas: CanvasRenderingContext2D | null | undefined;
// The run's font as its surroundings set it, outside this plugin's own box.
function fontOf(view: EditorView, pos: number): { ctx: CanvasRenderingContext2D; size: number; line: number } | null {
  const at = view.domAtPos(pos + 1);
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

// The narrowest box holding the run at half size in two lines.
function combineWidth(ctx: CanvasRenderingContext2D, text: string): number {
  const chars = Array.from(text);
  const total = ctx.measureText(text).width;
  let best = total;
  for (let i = 1; i < chars.length; i++) {
    const left = ctx.measureText(chars.slice(0, i).join('')).width;
    best = Math.min(best, Math.max(left, total - left));
  }
  return Math.ceil((best / 2) * 100) / 100 + 0.5;
}

function decorate(view: EditorView): { set: Decoration[]; key: string } {
  const set: Decoration[] = [];
  const keys: string[] = [];
  for (const r of runsOf(view.state.doc)) {
    const f = fontOf(view, r.from);
    if (!f) continue;
    if (r.combine) {
      const w = combineWidth(f.ctx, r.text);
      set.push(Decoration.inline(r.from, r.to, { class: 'ea-combine', style: `width:${w}px` }, { w }));
      const [open, close] = combineChars(r.combine);
      const bracket = (c: string) => () => {
        const s = document.createElement('span');
        s.className = 'ea-bracket';
        s.contentEditable = 'false';
        s.textContent = c;
        return s;
      };
      if (open) set.push(Decoration.widget(r.from, bracket(open), { side: 1, key: `ea-open${open}`, ignoreSelection: true }));
      if (close) set.push(Decoration.widget(r.to, bracket(close), { side: -1, key: `ea-close${close}`, ignoreSelection: true }));
      keys.push(`${r.from}c${w}${open}`);
    } else if (r.rot) {
      // Compressed, the run is squeezed along its length into one em, the line keeping its
      // height; a 90° run is turned about the top of its box and moved back into it.
      const len = f.ctx.measureText(r.text).width;
      const zoom = r.fit && len > f.size ? Math.round((f.size / len) * 1000) / 1000 : 1;
      const style = zoom < 1
        ? `height:${f.size}px;transform-origin:50% 0;transform:${r.rot === 90 ? `translateY(${f.size}px) rotate(180deg) ` : ''}scaleY(${zoom})`
        : '';
      set.push(Decoration.inline(r.from, r.to, { class: `ea-rot ea-rot-${r.rot}`, ...(style ? { style } : {}) }));
      keys.push(`${r.from}r${r.rot}${zoom}`);
    }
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
            if (tr.getMeta(FORCE_PAGE_RECALC) && !tr.getMeta(LAYOUT_ANSWER)) forced++;
            return next ?? old.map(decoMapping(tr), tr.doc);
          },
        },
        props: {
          decorations: (state) => eastAsianLayoutKey.getState(state),
        },
        view(view) {
          if (isSplitPane(view)) return {};
          const calculate = () => {
            rafId = null;
            let out: { set: Decoration[]; key: string };
            try { out = decorate(view); } catch { return; }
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
          return {
            update(_v, prev) {
              if (prev.doc === view.state.doc && forced === seenForced) return;
              seenForced = forced;
              schedule();
            },
            destroy() {
              if (rafId !== null) cancelAnimationFrame(rafId);
              fonts?.removeEventListener?.('loadingdone', schedule);
            },
          };
        },
      }),
    ];
  },
});
