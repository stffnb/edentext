// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { TableMap } from '@tiptap/pm/tables';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import * as Y from 'yjs';
import { movedRefs, rowsRead, type CellRef } from '../utils/tableFormula';
import { cutTables, wholeTable } from './extensions/tableParts';
import { hasRefs, mayMove, movesOf, tableRefsKey, type Place } from './extensions/tableRefs';
import { UNRECORDED } from './extensions/trackChanges';
import { REPAIR_ORIGIN } from './yjsRepair';

// A formula names cells by their place, which holds only in the rows its author saw. Each
// client keeps the shared cells every formula was written among and writes it anew where rows
// moved since: docs/architecture/collab-conflicts.md, "Formulas".

const key = new PluginKey('collabFormulas');

type Cell = { pos: number; off: number; node: PMNode; el: Y.XmlElement };
type Table = { node: PMNode; map: TableMap; cells: Cell[]; id: Y.XmlElement };
/** The cells of a table as they stood, each with its shared element. */
type Frame = { map: TableMap; cells: Pick<Cell, 'off' | 'node' | 'el'>[] };
type Seen = { frame: Frame; self: CellRef };
/** `texts`: where the cell last held each formula. `item`: the shared value `text` was
 *  read from, undefined where the shared doc does not hold it (a repair, a cell written anew). */
type Known = Seen & { text: string | null; item: Y.Item | null | undefined; texts: Map<string, Seen> };

// The tables with formulas and their shared cells; one a repair pads is left out.
function tablesOf(doc: PMNode, frag: Y.XmlFragment): Table[] {
  const found: { pos: number; node: PMNode; el: Y.XmlElement }[] = [];
  const walk = (node: PMNode, shared: Y.XmlFragment, start: number) => {
    let kids: unknown[] | null = null;
    node.forEach((child, off, i) => {
      if (child.isTextblock || child.isLeaf) return;
      const el = (kids ??= shared.toArray())[i];
      if (!(el instanceof Y.XmlElement) || el.nodeName !== child.type.name) return;
      if (child.type.name === 'table') found.push({ pos: start + off, node: child, el });
      else walk(child, el, start + off + 1);
    });
  };
  walk(doc, frag, 0);
  if (!found.some((t) => hasRefs(t.node))) return [];
  const cut = cutTables(doc), out: Table[] = [];
  for (const table of found) {
    const parts = cut.find((p) => p.some((part) => part.pos === table.pos));
    if (parts && parts[0].pos !== table.pos) continue;
    const pieces = parts ? parts.map((p) => found.find((t) => t.pos === p.pos)) : [table];
    const node = parts ? wholeTable(parts) : table.node, cells: Cell[] = [];
    if (!hasRefs(node)) continue;
    let off = 0, fits = true;
    for (const piece of pieces) {
      const rows = piece?.el.toArray() ?? [];
      fits &&= rows.length === piece?.node.childCount;
      if (!fits) break;
      let pos = piece!.pos + 1;
      piece!.node.forEach((row, _o, r) => {
        const els = (rows[r] as Y.XmlElement).toArray() as Y.XmlElement[];
        fits &&= els.length === row.childCount;
        if (fits) row.forEach((c, o, i) => { cells.push({ pos: pos + 1 + o, off: off + 1 + o, node: c, el: els[i] }); });
        pos += row.nodeSize;
        off += row.nodeSize;
      });
    }
    if (fits) out.push({ node, map: TableMap.get(node), cells, id: table.el });
  }
  return out;
}

// A table's cells by row, each row under the text typed in it.
function rowsOf(map: TableMap, cells: Frame['cells']): { text: string; cells: Frame['cells'] }[] {
  const rows: { text: string; cells: Frame['cells'] }[] = [];
  for (const c of cells) {
    const row = rows[map.findCell(c.off).top] ??= { text: '', cells: [] };
    row.cells.push(c);
    if (!formulaOf(c.node)) row.text += `${c.node.textContent}\n`;
  }
  return rows.filter(Boolean);
}

const formulaOf = (node: PMNode) => (node.attrs.formula as string | null) || null;
const itemOf = (el: Y.XmlElement): Y.Item | null => (el as unknown as { _map: Map<string, Y.Item> })._map.get('formula') ?? null;
const formOf = (formula: string) => rowsRead(formula, 0, 0).form;

/** Keeps the formulas of a session's tables on their cells while its clients move rows and
 *  columns: after an undo its client writes them, after another's update the repairer alone. */
export function attachFormulas(editor: Editor, ydoc: Y.Doc, frag: Y.XmlFragment, repairs: () => boolean) {
  const known = new Map<Y.XmlElement, Known>(), frames = new WeakMap<Y.XmlElement, Frame>();
  let read = new WeakSet<PMNode>(), undoing = false;
  // The cells whose formula waits for the repairer's: what they hold now is not to be kept.
  const waiting = new Set<Y.XmlElement>();

  // The element a deleted one lives on in: an undo restored it, or a move wrote it anew.
  const alive = (el: Y.XmlElement): Y.XmlElement | null => {
    let it: Y.Item | Y.GC | null = el._item;
    for (let n = 0; it instanceof Y.Item && it.deleted && it.redone && n < 1000; n++) it = Y.getItem(ydoc.store, it.redone) as Y.Item | Y.GC;
    const type = it instanceof Y.Item && !it.deleted && it.content instanceof Y.ContentType ? it.content.type : null;
    return type instanceof Y.XmlElement ? type : null;
  };
  // The elements a frame's cells live on in. A row written anew without a link (beside an equal
  // one, or put back by another's undo) is the one of the same text nothing else leads to.
  const nowIn = (frame: Frame, { map, cells }: Table): Map<Y.XmlElement, Y.XmlElement> => {
    const out = new Map<Y.XmlElement, Y.XmlElement>(), here = new Set(cells.map((c) => c.el));
    for (const { el } of frame.cells) {
      const now = alive(el);
      if (now && here.delete(now)) out.set(el, now);
    }
    if (out.size === frame.cells.length) return out;
    const left = rowsOf(map, cells).filter((r) => r.text.trim() && r.cells.every((c) => here.has(c.el)));
    for (const row of rowsOf(frame.map, frame.cells)) {
      if (!row.text.trim() || row.cells.some((c) => out.has(c.el))) continue;
      const i = left.findIndex((r) => r.text === row.text && r.cells.length === row.cells.length);
      if (i >= 0) left.splice(i, 1)[0].cells.forEach((c, n) => out.set(row.cells[n].el, c.el));
    }
    return out;
  };
  // Moves what is known of a table's cells to the elements they were written anew as.
  const knownOf = (table: Table): void => {
    if (table.cells.every((c) => !formulaOf(c.node) || known.has(c.el))) return;
    const pass = (el: Y.XmlElement, now: Y.XmlElement | null | undefined) => {
      const k = known.get(el);
      if (k && now && !known.has(now)) known.set(now, { ...k, item: undefined });
    };
    const gone = new Set<Frame>();
    for (const [el, k] of [...known]) {
      if (!el._item?.deleted) continue;
      const now = alive(el);
      if (now) pass(el, now); else gone.add(k.frame);
    }
    for (const frame of [...gone].reverse()) for (const [el, now] of nowIn(frame, table)) pass(el, now);
  };

  const remember = () => {
    if (undoing) return;
    for (const table of tablesOf(editor.state.doc, frag)) {
      const { node, map, cells, id } = table;
      if (read.has(node)) continue;
      read.add(node);
      knownOf(table);
      let frame = frames.get(id);
      if (!frame || frame.cells.length !== cells.length || frame.cells.some((c, i) => c.el !== cells[i].el) || frame.map.width !== map.width) {
        frames.set(id, frame = { map, cells });
      } else Object.assign(frame, { map, cells });
      for (const { node: cell, off, el } of cells) {
        const text = formulaOf(cell), k = known.get(el);
        if ((!text && !k) || waiting.has(el)) continue;
        const { top, left } = map.findCell(off), seen = { frame, self: { row: top, col: left } };
        const texts = k?.texts ?? new Map<string, Seen>();
        if (text) texts.set(text, seen);
        known.set(el, { ...seen, text, item: (el.getAttribute('formula') ?? null) === text ? itemOf(el) : undefined, texts });
      }
    }
  };

  // Whether the author of `item` had read the value `was`.
  const follows = (item: Y.Item | null, was: Y.Item | null | undefined): boolean => {
    if (!was) return was === null;
    for (let it: Y.Item | Y.GC | null = item, n = 0; it instanceof Y.Item && it.origin && n < 1000; n++) {
      const { client, clock } = it.origin;
      if (client === was.id.client && clock >= was.id.clock && clock < was.id.clock + was.length) return true;
      it = Y.getItem(ydoc.store, it.origin) as Y.Item | Y.GC;
    }
    return false;
  };

  // Writes the formulas anew that a change to the shared doc left reading other cells.
  const settle = (tr: Transaction, undone: boolean): boolean => {
    waiting.clear();
    for (const table of tablesOf(tr.doc, frag)) {
      const { map, cells } = table;
      knownOf(table);
      let places: Map<Y.XmlElement, Place> | null = null;
      const moves = new Map<Frame, ReturnType<typeof movesOf>>();
      const now = (text: string, { frame, self }: Seen): string => {
        places ??= new Map(cells.map(({ el, off, pos }) => {
          const { top, left, right } = map.findCell(off);
          return [el, { table: 0, row: top, col: left, pos, width: right - left }];
        }));
        let to = moves.get(frame);
        if (!to) {
          const kept = new Map<number, Place>(), lives = nowIn(frame, table);
          for (const c of frame.cells) {
            const el = lives.get(c.el), place = el && places.get(el);
            if (place) kept.set(c.off, place);
          }
          moves.set(frame, to = movesOf(frame.map, kept, 0));
        }
        return movedRefs(text, to, self);
      };
      for (const { node, pos, el } of cells) {
        const k = known.get(el), text = formulaOf(node), item = itemOf(el);
        if (!k || (!text && !undone)) continue;
        const like = k.text != null && (!text || formOf(text) === formOf(k.text));
        const seen = undone && text ? k.texts.get(text) : undefined;
        let want = text;
        if (seen) want = now(text!, seen);
        else if (undone) {
          const moved = like ? now(k.text!, k) : k.text;
          if (like && (text || moved !== k.text)) want = moved;
        } else if (like && (item === k.item || !follows(item, k.item))) want = now(k.text!, k);
        if (want !== text && !(want?.includes('#REF!') && text && !text.includes('#REF!'))) {
          tr.setNodeAttribute(pos, 'formula', want);
          waiting.add(el);
        }
      }
    }
    return tr.docChanged;
  };

  const plugin = new Plugin({
    key,
    appendTransaction(trs, _old, state) {
      const sync = trs.map((t) => t.getMeta(ySyncPluginKey) as { isChangeOrigin?: boolean; isUndoRedoOperation?: boolean } | undefined);
      if (!sync.some((m) => m?.isChangeOrigin) || sync.some((m) => m?.isUndoRedoOperation)) return null;
      const tr = state.tr;
      if (!settle(tr, false) || !repairs()) return null;
      waiting.clear();
      return tr;
    },
  });
  const write = (undone: boolean) => {
    const tr = editor.state.tr;
    if (settle(tr, undone)) editor.view.dispatch(tr.setMeta(tableRefsKey, true).setMeta(UNRECORDED, true).setMeta('addToHistory', false));
    waiting.clear();
  };

  const before = (t: Y.Transaction) => { if (t.origin !== ySyncPluginKey && t.origin !== REPAIR_ORIGIN) remember(); };
  const after = (t: Y.Transaction) => { if (t.origin === REPAIR_ORIGIN) read = new WeakSet(); };
  const edited = ({ transaction: tr, appendedTransactions }: { transaction: Transaction; appendedTransactions: Transaction[] }) => {
    if (!tr.getMeta(ySyncPluginKey) && [tr, ...appendedTransactions].some((t) => t.docChanged && mayMove(t))) remember();
  };
  const editing = ({ transaction: tr }: { transaction: Transaction }) => { if (!tr.getMeta(ySyncPluginKey) && tr.docChanged && mayMove(tr)) remember(); };
  ydoc.on('beforeTransaction', before);
  ydoc.on('afterTransaction', after);
  editor.on('beforeTransaction', editing);
  editor.on('transaction', edited);
  return {
    plugin, key,
    /** Runs this client's undo or redo, which brings formulas back as they once read. */
    undo<T>(run: () => T): T {
      remember();
      undoing = true;
      try {
        const step = run();
        if (step) write(true);
        return step;
      } finally { undoing = false; }
    },
    /** Another client may have left this one its repairs. */
    repair: () => { if (waiting.size && repairs()) write(false); },
    detach() {
      ydoc.off('beforeTransaction', before);
      ydoc.off('afterTransaction', after);
      editor.off('beforeTransaction', editing);
      editor.off('transaction', edited);
    },
  };
}
