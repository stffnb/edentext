// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { CellSelection, TableMap } from '@tiptap/pm/tables';
import { absolutePositionToRelativePosition, relativePositionToAbsolutePosition, yUndoPluginKey } from '@tiptap/y-tiptap';
import * as Y from 'yjs';
import { selectCells, wholeColumns } from './extensions/tableParts';
import { FrameSelection } from './frameSelection';
import { followed } from './yjsGone';
import { placeIn, redraws, ySync, type YState } from './yjsPlaces';

// A selection of several cells, frames or stretches of text through another client's change:
// y-tiptap rebuilds the blocks changed and sets only a selection's two ends again. Each part is
// kept by its place in the shared document. docs/architecture/collab.md, "Caret".

type YNode = Y.XmlElement | Y.XmlText;

/** Selects again in `state` what was kept, `map` taking the shared document's positions to
 *  its own; null where none of it is left. */
export type Kept = (state: EditorState, y: YState, map: (pos: number) => number) => Transaction | null;

// The blocks of the document and where each starts; only from its block on is a position then
// counted, as a thousand finds counted from the top would take longer than the change itself.
function blocksOf(y: YState): { types: YNode[]; starts: number[] } {
  const types = y.type.toArray() as YNode[], starts: number[] = [];
  let at = 0;
  for (const type of types) { starts.push(at); at += (y.binding.mapping.get(type as never) as PMNode | undefined)?.nodeSize ?? 0; }
  return { types, starts };
}

/** Text positions as places in the shared document, and back: null for one that is gone. */
export function keepPlaces(y: YState, positions: readonly number[]): (y: YState) => (number | null)[] {
  const { types, starts } = blocksOf(y);
  let i = 0;
  const places = positions.map((pos) => {
    while (i + 1 < starts.length && starts[i + 1] < pos) i++;
    while (i > 0 && starts[i] >= pos) i--;
    return absolutePositionToRelativePosition(pos - starts[i] - 1, types[i] as never, y.binding.mapping as never) as Y.RelativePosition;
  });
  return (now) => {
    const { types, starts } = blocksOf(now), startOf = new Map(types.map((t, n) => [t as unknown, starts[n]]));
    return places.map((place) => {
      let top: Y.AbstractType<unknown> | null | undefined = Y.createAbsolutePositionFromRelativePosition(place, now.doc)?.type;
      while (top && !startOf.has(top)) top = top._item?.parent as typeof top;
      const off = top ? relativePositionToAbsolutePosition(now.doc, top as never, place, now.binding.mapping as never) : null;
      return off === null ? null : startOf.get(top)! + 1 + off;
    });
  };
}

/** The live element behind a shared place or item, through what rewrote it. */
function living(y: YState, id: Y.ID | null): Y.Item | null {
  const item = id && followed(y.doc, id).item;
  return item instanceof Y.Item && !item.deleted ? item : null;
}

const elementsIn = (item: Y.Item | null | undefined): Y.XmlElement[] => {
  const type = item?.content instanceof Y.ContentType ? item.content.type : null;
  return type instanceof Y.XmlElement ? (type.toArray() as YNode[]).filter((t) => t instanceof Y.XmlElement) : [];
};

/** The item of the node at `pos`. Beside text a position is the text's: there it is counted. */
function itemAt(y: YState, doc: PMNode, pos: number): Y.Item | null {
  const $pos = doc.resolve(pos);
  if (!$pos.parent.inlineContent) return living(y, (absolutePositionToRelativePosition(pos, y.type, y.binding.mapping as never) as Y.RelativePosition).item);
  let nth = 0;
  for (let i = 0; i < $pos.index(); i++) if (!$pos.parent.child(i).isText) nth++;
  return elementsIn(itemAt(y, doc, $pos.before()))[nth]?._item ?? null;
}

function keepFrames(y: YState, { positions, $from }: FrameSelection): Kept {
  const ids = positions.map((p) => itemAt(y, $from.doc, p)?.id ?? null);
  return (state, now, map) => {
    const at = ids.map((id) => living(now, id)).map((item) => item && placeIn(now, item));
    const sel = FrameSelection.of(state.doc, at.filter((p) => p !== null).map(map));
    return sel && state.tr.setSelection(sel);
  };
}

// Each cell of a table with its item: both trees walked once, as looking up every cell alone
// costs the square of a long table.
function eachCell(table: PMNode, item: Y.Item, fn: (offset: number, cell: Y.Item) => void): void {
  const rows = elementsIn(item);
  table.forEach((row, at, r) => {
    const cells = elementsIn(rows[r]?._item);
    row.forEach((_cell, off, c) => { if (cells[c]?._item) fn(at + 1 + off, cells[c]._item); });
  });
}

function keepCells(y: YState, sel: CellSelection, whole: boolean): Kept | null {
  const { $anchorCell, $headCell } = sel, start = $anchorCell.start(-1), item = itemAt(y, $anchorCell.doc, start - 1);
  if (!item) return null;
  const picked = new Set<number>(), ids: Y.ID[] = [];
  sel.forEachCell((_cell, pos) => picked.add(pos - start));
  let anchor: Y.ID | null = null, head: Y.ID | null = null;
  eachCell($anchorCell.node(-1), item, (off, cell) => {
    if (!picked.has(off)) return;
    ids.push(cell.id);
    if (off === $anchorCell.pos - start) anchor = cell.id;
    if (off === $headCell.pos - start) head = cell.id;
  });
  const map = TableMap.get($anchorCell.node(-1));
  const a = map.findCell($anchorCell.pos - start), h = map.findCell($headCell.pos - start);
  const up = h.top < a.top, back = h.left < a.left;
  return (state, now, toDoc) => {
    const left = new Set(ids.map((id) => living(now, id)).filter((cell) => cell !== null));
    // The cells of one table: a flow may have cut it between them (`columns-tables.md`).
    const lead = living(now, anchor) ?? [...left][0];
    const table = (lead?.parent as Y.XmlElement | undefined)?._item?.parent as Y.XmlElement | undefined;
    const place = table?._item && placeIn(now, table._item);
    const pos = place == null ? -1 : toDoc(place), node = pos < 0 ? null : state.doc.nodeAt(pos);
    if (!table || node?.type.name !== 'table') return null;
    const grid = TableMap.get(node), at = new Map<Y.Item, number>();
    eachCell(node, table._item!, (off, cell) => { if (left.has(cell)) at.set(cell, off); });
    if (!at.size) return null;
    const ends = [anchor, head].map((id) => { const cell = living(now, id); return cell ? at.get(cell) : undefined; });
    if (ends[0] === undefined || ends[1] === undefined) {
      // A corner went: what is left of the block, from the same side to the same side.
      const rects = [...at.values()].map((off) => grid.findCell(off));
      const top = Math.min(...rects.map((r) => r.top)), bottom = Math.max(...rects.map((r) => r.bottom)) - 1;
      const first = Math.min(...rects.map((r) => r.left)), last = Math.max(...rects.map((r) => r.right)) - 1;
      const corner = (low: boolean, far: boolean) => grid.map[(low ? bottom : top) * grid.width + (far ? last : first)];
      ends[0] = corner(up, back);
      ends[1] = corner(!up, !back);
    }
    const [$a, $h] = ends.map((off) => state.doc.resolve(pos + 1 + off!));
    return selectCells(state.tr, $a, $h, whole);
  };
}

const keptKey = new PluginKey<Kept | null>('keptSelection');

/** Keeps those selections through others' changes, and gives them back with this client's undo
 *  of an edit made on them. `own` keeps what only its caller knows. */
export function keptSelection(own: (state: EditorState, y: YState) => Kept | null): Plugin {
  let before: Kept | null = null, seen: EditorState | null = null;
  const keep = (state: EditorState): Kept | null => {
    const y = ySync(state), sel = state.selection;
    if (!y) return null;
    try {
      if (sel instanceof CellSelection) return keepCells(y, sel, wholeColumns(state));
      return sel instanceof FrameSelection ? keepFrames(y, sel) : own(state, y);
    } catch { return null; }
  };
  const putBack = (state: EditorState, kept: Kept, map = (pos: number) => pos) => {
    const y = ySync(state);
    try { return y && kept(state, y, map); } catch { return null; }
  };
  return new Plugin({
    key: keptKey,
    // The selection a change starts from, for the undo step it opens; what plugins append to
    // the change starts from a document not shared yet.
    state: {
      init: (): Kept | null => null,
      apply: (tr, value, old) => (tr.docChanged && !tr.getMeta('appendedTransaction') ? (old.selection.empty ? null : keep(old)) : value),
    },
    view(view) {
      let doc: Y.Doc | null = null, manager: Y.UndoManager | null = null;
      const remote = (t: Y.Transaction) => { if (!t.local && seen !== view.state) before = keep(seen = view.state); };
      const added = ({ stackItem }: { stackItem: { meta: Map<unknown, unknown> } }) => {
        const kept = keptKey.getState(view.state);
        if (kept && !manager?.undoing && !manager?.redoing) stackItem.meta.set(keptKey, kept);
      };
      const popped = ({ stackItem, type }: { stackItem: { meta: Map<unknown, unknown> }; type: string }) => {
        const kept = stackItem.meta.get(keptKey) as Kept | undefined;
        const tr = type === 'undo' && kept && !view.isDestroyed ? putBack(view.state, kept) : null;
        if (tr) view.dispatch(tr);
      };
      const hook = () => {
        const y = ySync(view.state), um = (yUndoPluginKey.getState(view.state) as { undoManager?: Y.UndoManager } | undefined)?.undoManager ?? null;
        if (y?.doc !== doc) {
          doc?.off('beforeTransaction', remote);
          doc = y?.doc ?? null;
          doc?.on('beforeTransaction', remote);
        }
        if (um !== manager) {
          manager?.off('stack-item-added', added);
          manager?.off('stack-item-popped', popped);
          manager = um;
          manager?.on('stack-item-added', added);
          manager?.on('stack-item-popped', popped);
        }
      };
      hook();
      return {
        update: hook,
        destroy: () => {
          doc?.off('beforeTransaction', remote);
          manager?.off('stack-item-added', added);
          manager?.off('stack-item-popped', popped);
        },
      };
    },
    appendTransaction: (trs, _old, state) => {
      const at = trs.findIndex((tr) => redraws(tr, true)), kept = before;
      if (at < 0 || !kept) return null;
      before = null;
      // Repairs appended since the redraw moved what the shared document places.
      return putBack(state, kept, (pos) => trs.slice(at + 1).reduce((p, tr) => tr.mapping.map(p), pos));
    },
  });
}
