// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { outline } from './outline';

// View ▸ Outline (docs/architecture/views.md): only the body's headings show (a columns
// section's included), each with a
// toggle folding the chapters below it. A view of the body: decorations only, nothing
// reaches the document; the folds are positions mapped through every edit.
export type OutlineViewState = { on: boolean; folded: number[]; decos: DecorationSet };
type OutlineMeta = { on?: boolean; toggle?: number };

export const outlineViewKey = new PluginKey<OutlineViewState>('outlineView');

export function setOutlineView(tr: Transaction, on: boolean): Transaction {
  return tr.setMeta(outlineViewKey, { on } satisfies OutlineMeta).setMeta('addToHistory', false);
}

function toggleDom(pos: number, folded: boolean, hasChildren: boolean): () => HTMLElement {
  return () => {
    const el = document.createElement('span');
    el.className = 'pm-outline-toggle';
    el.contentEditable = 'false';
    el.dataset.pos = String(pos);
    el.dataset.state = hasChildren ? (folded ? 'folded' : 'open') : 'leaf';
    return el;
  };
}

// Every body block but a heading is hidden, and so is everything inside a fold. A
// multi-column section's blocks are the body's too: its headings show, in one column
// (`pm-outline-columns`), and the section itself hides once none of them shows.
export function outlineDecorations(doc: PMNode, folded: number[]): DecorationSet {
  const entries = outline(doc);
  const index = new Map(entries.map((e, i) => [e.pos, i]));
  const shut = new Set(folded);
  const decos: Decoration[] = [];
  // Chapters nest, so one running end covers every fold the walk is inside.
  let hiddenUntil = -1;
  const hide = (node: PMNode, pos: number) =>
    decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'pm-outline-hidden' }, { outlineHidden: true }));
  const block = (node: PMNode, pos: number): boolean => {
    const i = index.get(pos);
    if (i === undefined || pos < hiddenUntil) { hide(node, pos); return false; }
    const entry = entries[i];
    const hasChildren = !!entries[i + 1] && entries[i + 1].pos < entry.end;
    const isFolded = shut.has(pos);
    if (isFolded) hiddenUntil = entry.end;
    decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'pm-outline-heading' }));
    decos.push(Decoration.widget(pos + 1, toggleDom(pos, isFolded, hasChildren), {
      side: -1, ignoreSelection: true, key: `outline-${pos}-${isFolded}-${hasChildren}`,
    }));
    return true;
  };
  doc.forEach((node, pos) => {
    if (node.type.name !== 'columns') { block(node, pos); return; }
    let shown = false;
    node.forEach((child, at) => { if (block(child, pos + 1 + at)) shown = true; });
    if (shown) decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'pm-outline-columns' }));
    else hide(node, pos);
  });
  return DecorationSet.create(doc, decos);
}

export const OutlineView = Extension.create({
  name: 'outlineView',

  addProseMirrorPlugins() {
    return [
      new Plugin<OutlineViewState>({
        key: outlineViewKey,
        state: {
          init: () => ({ on: false, folded: [], decos: DecorationSet.empty }),
          apply(tr, value) {
            const meta = tr.getMeta(outlineViewKey) as OutlineMeta | undefined;
            if (!meta && !tr.docChanged) return value;
            const on = meta?.on ?? value.on;
            let folded = tr.docChanged
              ? value.folded.map((p) => tr.mapping.mapResult(p, 1)).filter((r) => !r.deleted).map((r) => r.pos)
              : value.folded;
            if (meta?.toggle !== undefined) {
              folded = folded.includes(meta.toggle) ? folded.filter((p) => p !== meta.toggle) : [...folded, meta.toggle];
            }
            folded = folded.filter((p) => tr.doc.nodeAt(p)?.type.name === 'heading');
            return { on, folded, decos: on ? outlineDecorations(tr.doc, folded) : DecorationSet.empty };
          },
        },
        props: {
          // The block holding the caret shows: typing into a hidden one split it at every key.
          // In a columns block, both the block holding it and the section around it.
          decorations: (state) => {
            const decos = outlineViewKey.getState(state)?.decos;
            if (!decos) return decos;
            const { $from } = state.selection;
            const starts = $from.depth ? Array.from({ length: Math.min(2, $from.depth) }, (_, d) => $from.before(d + 1)) : [$from.pos];
            const own = starts.flatMap((start) => decos.find(start, start + 1, (spec) => spec.outlineHidden).filter((d) => d.from === start));
            return own.length ? decos.remove(own) : decos;
          },
          handleDOMEvents: {
            mousedown(view, event) {
              const el = (event.target as HTMLElement | null)?.closest?.('.pm-outline-toggle') as HTMLElement | null;
              if (!el || el.dataset.state === 'leaf') return false;
              event.preventDefault();
              view.dispatch(view.state.tr.setMeta(outlineViewKey, { toggle: Number(el.dataset.pos) } satisfies OutlineMeta).setMeta('addToHistory', false));
              return true;
            },
          },
        },
      }),
    ];
  },
});
