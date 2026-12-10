import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';
import { FORCE_PAGE_RECALC, LAYOUT_ANSWER, decoMapping, isSplitPane } from './pageBreaks';

// Fitted text (DOCX w:fitText, the textStyle attrs fitTextWidth/fitTextId): the runs of one
// id take the given width, their letters spaced apart or drawn together evenly, the last
// one ending at the width. Measured in the live view; the spacing is a decoration.

export const fitTextKey = new PluginKey<DecorationSet>('fitText');

type Group = { from: number; to: number; widthPt: number; id: unknown };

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
      if (w && cur && cur.to === at && cur.widthPt === w && cur.id === id) { cur.to = at + child.nodeSize; return; }
      cur = w ? { from: at, to: at + child.nodeSize, widthPt: w, id } : null;
      if (cur) out.push(cur);
    });
    // A text box stands inline in its anchor's paragraph, its own paragraphs within it.
    return true;
  });
  return out;
}

// The letter spacing in px that makes a group as wide as asked, from its width as drawn
// under the spacing it has now. The width is the sum of its text's line pieces: a group
// wrapping (wider than its line or cell) or split by a page break is no wider for it.
function spacingOf(view: EditorView, g: Group, now: number, scale: number): number | null {
  const n = g.to - g.from;
  if (n < 2) return null;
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
  const natural = drawn - now * (n - 1);
  return Math.round(((g.widthPt * 96) / 72 - natural) / (n - 1) * 100) / 100;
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
                const now = live.find(g.from, g.to).find((d) => d.from === g.from)?.spec.px ?? 0;
                const px = spacingOf(view, g, now, scale);
                const keep = px == null ? null : Math.abs(px - now) < 0.05 ? now : px;
                if (keep) decos.push(Decoration.inline(g.from, g.to - 1, { style: `letter-spacing:${keep}px` }, { px: keep }));
              }
            } catch { return; }
            const was = live.find();
            if (was.length === decos.length && was.every((d, i) => d.from === decos[i].from && d.to === decos[i].to && d.spec.px === decos[i].spec.px)) return;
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
