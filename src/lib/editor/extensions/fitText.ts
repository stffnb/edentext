// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';
import { FORCE_PAGE_RECALC, LAYOUT_ANSWER, decoMapping, isSplitPane } from './pageBreaks';

// Fitted text (DOCX w:fitText, the textStyle attrs fitTextWidth/fitTextId): the runs of one
// id take the given width as one unbreakable piece, clipped by a cell too narrow for it. Wider
// than the text, its letters are spaced apart, the last one ending at the width; narrower, its
// glyphs are drawn narrower (as a glyph width), never overlapping. Measured in the live view.

export const fitTextKey = new PluginKey<DecorationSet>('fitText');

type Group = { from: number; to: number; last: number; widthPt: number; id: unknown };

// Adjacent text runs fitted to one width under one id (or none) form a group.
function groupsOf(doc: PmNode): Group[] {
  const out: Group[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let cur: Group | null = null;
    node.forEach((child, offset) => {
      const at = pos + 1 + offset;
      const a = child.isText ? child.marks.find((m) => m.type.name === 'textStyle')?.attrs : null;
      const w = typeof a?.fitTextWidth === 'number' && a.fitTextWidth > 0 ? a.fitTextWidth : null;
      const id = a?.fitTextId ?? null;
      if (w && cur && cur.to === at && cur.widthPt === w && cur.id === id) { cur.last = at; cur.to = at + child.nodeSize; return; }
      cur = w ? { from: at, to: at + child.nodeSize, last: at, widthPt: w, id } : null;
      if (cur) out.push(cur);
    });
    // A text box stands inline in its anchor's paragraph, its own paragraphs within it.
    return true;
  });
  return out;
}

type Fit = { px: number; scale: number };

// The spacing in px or the glyph scale that makes a group as wide as asked, from its width as
// drawn under the fit it has now (every letter spaced, the last one's taken back by a margin):
// the sum of its text's line pieces, so a group split by a page break is no wider for it.
function fitOf(view: EditorView, g: Group, now: Fit, scale: number): Fit | null {
  const n = g.to - g.from;
  if (n < 1) return null;
  const outer = document.createRange();
  const s = view.domAtPos(g.from), e = view.domAtPos(g.to);
  outer.setStart(s.node, s.offset);
  outer.setEnd(e.node, e.offset);
  const piece = document.createRange();
  const root = outer.commonAncestorContainer;
  const walker = document.createTreeWalker(root.nodeType === Node.TEXT_NODE ? root.parentNode ?? root : root, NodeFilter.SHOW_TEXT);
  let drawn = 0;
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (!outer.intersectsNode(t)) continue;
    piece.selectNodeContents(t);
    if (t === outer.startContainer) piece.setStart(t, outer.startOffset);
    if (t === outer.endContainer) piece.setEnd(t, outer.endOffset);
    for (const r of Array.from(piece.getClientRects())) drawn += r.width;
  }
  drawn /= scale;
  if (!drawn) return null;
  const natural = drawn / now.scale - now.px * n;
  const want = (g.widthPt * 96) / 72;
  if (want < natural) return { px: 0, scale: Math.round((want / natural) * 1000) / 1000 };
  return { px: n < 2 ? 0 : Math.round(((want - natural) / (n - 1)) * 100) / 100, scale: 1 };
}

export const FitText = Extension.create({
  name: 'fitText',

  addProseMirrorPlugins() {
    let rafId: number | null = null;
    let forced = 0;
    let seenForced = 0;
    // A pass measures the spacing the previous one set; one more checks it, and a bound
    // per outside change keeps a layout that does not settle from looping.
    let passes = 0;
    const MAX_PASSES = 3;
    return [
      new Plugin<DecorationSet>({
        key: fitTextKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, old) {
            const next = tr.getMeta(fitTextKey) as DecorationSet | undefined;
            if (next) return next;
            if (tr.getMeta(FORCE_PAGE_RECALC) && !tr.getMeta(LAYOUT_ANSWER)) forced++;
            return old.map(decoMapping(tr), tr.doc);
          },
        },
        props: {
          decorations: (state) => fitTextKey.getState(state),
        },
        view(view) {
          if (isSplitPane(view)) return {};
          const calculate = () => {
            rafId = null;
            const live = fitTextKey.getState(view.state) ?? DecorationSet.empty;
            const groups = groupsOf(view.state.doc);
            const dom = view.dom as HTMLElement;
            const scale = dom.offsetWidth ? dom.getBoundingClientRect().width / dom.offsetWidth : 1;
            if (!scale) return;
            const decos: Decoration[] = [];
            try {
              for (const g of groups) {
                const at = live.find(g.from, g.to).find((d) => d.from === g.from && d.spec.fit)?.spec.fit as Fit | undefined;
                const now = at ?? { px: 0, scale: 1 };
                const next = fitOf(view, g, now, scale);
                const fit = !next ? now : Math.abs(next.px - now.px) < 0.05 && Math.abs(next.scale - now.scale) < 0.002 ? now : next;
                const style = fit.scale < 1 ? `--fit-scale:${fit.scale}` : fit.px ? `letter-spacing:${fit.px}px` : '';
                decos.push(Decoration.inline(g.from, g.to, { class: fit.scale < 1 ? 'fit-text fit-scale' : 'fit-text', ...(style ? { style } : {}) }, { fit }));
                if (fit.px) decos.push(Decoration.inline(g.last, g.to, { style: `margin-right:${-fit.px}px` }, { px: fit.px }));
              }
            } catch { return; }
            const was = live.find();
            const key = (ds: Decoration[]) => ds.map((d) => `${d.from}-${d.to}:${d.spec.px ?? ''}:${d.spec.fit?.px ?? ''}/${d.spec.fit?.scale ?? ''}`).sort().join();
            if (key(was) === key(decos)) return;
            view.dispatch(view.state.tr
              .setMeta(fitTextKey, DecorationSet.create(view.state.doc, decos))
              .setMeta(FORCE_PAGE_RECALC, true)
              .setMeta(LAYOUT_ANSWER, true)
              .setMeta('addToHistory', false));
            if (++passes < MAX_PASSES) schedule();
          };
          const schedule = () => {
            if (rafId !== null) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(calculate);
          };
          schedule();
          // A web font arriving changes every width measured before it.
          const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
          const refresh = () => { passes = 0; schedule(); };
          fonts?.addEventListener?.('loadingdone', refresh);
          return {
            update(_v, prev) {
              if (prev.doc === view.state.doc && forced === seenForced) return;
              seenForced = forced;
              passes = 0;
              schedule();
            },
            destroy() {
              if (rafId !== null) cancelAnimationFrame(rafId);
              fonts?.removeEventListener?.('loadingdone', refresh);
            },
          };
        },
      }),
    ];
  },
});
