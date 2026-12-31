// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, type Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import * as Y from 'yjs';
import { CellSelection, TableMap, isInTable, selectedRect } from '@tiptap/pm/tables';
import { FrameSelection } from './frameSelection';
import { whenPaged } from './extensions/pageBreaks';
import { holdPaper } from './extensions/scrollAnchor';
import { tellGone } from '../collab/gone.svelte';
import { sectionOpeners } from '../utils/sectionOpener';
import { followed, partsLost } from './yjsGone';
import { findSpan, keepSpan, placeIn, redraws, textIn, ySync, type Span, type YState } from './yjsPlaces';

// What a dialog edits, kept from its opening to its OK through every change of the document,
// so OK writes into that object and no other. docs/architecture/collab.md, "Caret".

/** The editor a view belongs to, for node views that know only the view. */
export const editorOf = (view: EditorView): Editor => (view.dom as HTMLElement & { editor: Editor }).editor;

type Change = { transaction: Transaction; appendedTransactions?: Transaction[] };

abstract class Held {
  protected at: number | null;
  private theirs = false;

  constructor(readonly editor: Editor, at: number, private readonly onGone: (theirs: boolean) => void) {
    this.at = at;
    editor.on('transaction', this.follow);
    editor.on('destroy', this.closed);
  }

  /** Where it is; null while it is deleted, or its editor (a header's) closed. */
  get pos(): number | null { return this.editor.isDestroyed ? null : this.at; }

  /** The same for OK: null means write nothing, and a line says so if others deleted it. */
  take(): number | null {
    if (this.pos === null && (this.theirs || this.editor.isDestroyed)) tellGone();
    return this.pos;
  }

  release(): void {
    this.editor.off('transaction', this.follow);
    this.editor.off('destroy', this.closed);
  }

  /** Its place behind `t`; `y` where that is the shared document's redraw. */
  protected abstract through(t: Transaction, at: number | null, y: YState | null): number | null;
  /** Whether it still is what it was; keeps what finds it again. */
  protected abstract settle(at: number, redrawn: boolean): boolean;

  private closed = () => { this.onGone(false); };

  private follow = ({ transaction, appendedTransactions = [] }: Change) => {
    const all = [transaction, ...appendedTransactions];
    if (!all.some((t) => t.docChanged)) return;
    const was = this.at;
    let at = was;
    for (const t of all) at = this.through(t, at, redraws(t) ? ySync(this.editor.state) : null);
    this.at = at !== null && this.settle(at, redraws(transaction)) ? at : null;
    if (was === null || this.at !== null) return;
    this.theirs = redraws(transaction, true);
    this.onGone(this.theirs);
  };
}

/** The node at a position: by its own element of the shared document, else by mapping. */
export class HeldNode extends Held {
  private item: Y.Item | null = null;
  private node: PMNode | null;

  constructor(editor: Editor, pos: number, onGone: (theirs: boolean) => void = () => {}) {
    super(editor, pos, onGone);
    this.node = editor.state.doc.nodeAt(pos);
    if (this.node) this.find(); else this.at = null;
  }

  private find(): void {
    const y = ySync(this.editor.state);
    this.item = null;
    if (!y) return;
    for (const [type, node] of y.binding.mapping) {
      if (node === this.node && type._item && !type._item.deleted && placeIn(y, type._item) === this.at) { this.item = type._item; return; }
    }
  }

  protected settle(at: number, redrawn: boolean): boolean {
    const now = this.editor.state.doc.nodeAt(at);
    if (!now || now.type !== this.node?.type) return false;
    this.node = now;
    this.at = at;
    if (!redrawn || !this.item) this.find();
    return true;
  }

  protected through(t: Transaction, at: number | null, y: YState | null): number | null {
    if (!y) {
      if (at === null) return null;
      // Replaced where it stands (its attributes set anew) it is still the one.
      const before = t.mapping.map(at, -1), behind = t.mapping.mapResult(at, 1);
      return !behind.deletedAfter ? behind.pos : behind.pos > before ? before : null;
    }
    const item = this.item && followed(y.doc, this.item.id).item;
    if (item instanceof Y.Item && !item.deleted) { this.item = item; return placeIn(y, item); }
    // Written anew: moved or repaired, there are as many like it as before; or it was deleted
    // and another client's undo brings it back.
    const was = this.like(t.before), now = this.like(t.doc);
    this.item = null;
    if (at === null) return !was.length && now.length === 1 ? now[0] : null;
    return was.length === now.length ? now[was.indexOf(at)] ?? null : null;
  }

  private like(doc: PMNode): number[] {
    const at: number[] = [], { node } = this;
    if (node) doc.descendants((n, pos) => { if (n.type === node.type && n.eq(node)) at.push(pos); });
    return at;
  }
}

/** A mouse drag that changes the node at `pos`, held while others edit: `move` for each step,
 *  `end` once, with where the node is at the release; null if it was deleted, which ends the drag.
 *  The page stands still under the pointer until its new layout does. */
export function dragHeld(view: EditorView, pos: number, move: (e: MouseEvent) => void, end: (pos: number | null) => void) {
  const win = view.dom.ownerDocument.defaultView ?? window, free = holdPaper(view.dom);
  const hold = (at: number) => new HeldNode(editorOf(view), at, (theirs) => { stop(); if (theirs) tellGone(); });
  let held = hold(pos);
  const step = (e: MouseEvent) => { if (e.buttons) move(e); else stop(); };
  const stop = (): void => {
    win.removeEventListener('mousemove', step);
    win.removeEventListener('mouseup', stop);
    end(held.pos);
    held.release();
    whenPaged(view, free);
  };
  win.addEventListener('mousemove', step);
  win.addEventListener('mouseup', stop);
  return {
    get pos() { return held.pos; },
    /** For a drag that writes the node anew as it goes: `write` tells where it then is. */
    rewrite(write: () => number) { held.release(); held = hold(write()); },
  };
}

/** A stretch of text as it reads: by its own letters, else by mapping. */
export class HeldText extends Held {
  private readonly text: string;
  private span: Span | null;

  constructor(editor: Editor, from: number, to: number) {
    super(editor, from, () => {});
    const { doc } = editor.state, y = ySync(editor.state);
    this.text = textIn(doc, from, to);
    this.span = y && keepSpan(y, doc, from, to);
  }

  /** The stretch for OK, as `take`. */
  range(): { from: number; to: number } | null {
    const from = this.take();
    return from === null ? null : { from, to: from + this.text.length };
  }

  protected settle(at: number, redrawn: boolean): boolean {
    const { state } = this.editor, y = ySync(state), to = at + this.text.length;
    if (textIn(state.doc, at, to) !== this.text) return false;
    // Letters an undo wrote anew have places of their own.
    if (y && redrawn) this.span = keepSpan(y, state.doc, at, to) ?? this.span;
    return true;
  }

  protected through(t: Transaction, at: number | null, y: YState | null): number | null {
    if (y && this.span) return findSpan(y, t.doc, this.span)?.[0] ?? null;
    return at === null ? null : t.mapping.map(at, 1);
  }
}

/** For a dialog that acts on the selection: whether what it opened on is still there. `own`:
 *  only the loss of a note, box or cell counts, not that of a paragraph in it; `text`: also
 *  that of the whole selected text. */
export function holdSelection(editor: Editor, by?: 'own' | 'text'): () => boolean {
  const own = by === 'own', lost = partsLost(editor, own), marked = by === 'text' && !editor.state.selection.empty;
  return () => {
    const there = !editor.isDestroyed && partsLost(editor, own) === lost && !(marked && editor.state.selection.empty);
    if (!there) tellGone();
    return there;
  };
}

/** The same for what is found by an id of its own (a note, a comment). */
export function holdFound(editor: Editor, find: () => boolean): () => boolean {
  return () => {
    const there = !editor.isDestroyed && find();
    if (!there) tellGone();
    return there;
  };
}

/** The open context menu's hold on what it was opened on. `there` tells whether an entry may
 *  act, and first selects the picked objects again if the selection has left them. */
export type MenuHold = { there: () => boolean; release: () => void };
export function holdMenu(editor: Editor): MenuHold {
  const { selection } = editor.state, several = selection instanceof FrameSelection, cells = selection instanceof CellSelection;
  if (!several && !cells && !(selection instanceof NodeSelection)) return { there: holdSelection(editor, 'text'), release: () => {} };
  const held = (several ? selection.positions : cells ? [selection.$anchorCell.pos, selection.$headCell.pos] : [selection.from]).map((pos) => new HeldNode(editor, pos));
  return {
    there() {
      const at = held.map((h) => h.take());
      if (!at.every((pos) => pos !== null)) return false;
      const { doc, selection: now, tr } = editor.state;
      const picked = several ? new FrameSelection(doc, at) : cells ? CellSelection.create(doc, at[0], at[1]) : NodeSelection.create(doc, at[0]);
      if (!now.eq(picked)) editor.view.dispatch(tr.setSelection(picked));
      return true;
    },
    release: () => held.forEach((h) => h.release()),
  };
}

/** A hold on section `index`: by its page setup's own id (`uidOf`), else by the block that
 *  opens it. `now` is its number, null once it is gone; the first one always is there. */
export type SectionHold = { now: () => number | null; release: () => void };
export function holdSection(editor: Editor, index: number, uidOf: (index: number) => string | undefined): SectionHold {
  const opener = index > 0 ? sectionOpeners(editor.state.doc)[index - 1] : null;
  if (!opener) return { now: () => index, release: () => {} };
  const uid = uidOf(index), held = new HeldNode(editor, opener.pos);
  return {
    now() {
      const openers = sectionOpeners(editor.state.doc);
      const at = openers.findIndex((o, i) => (uid ? uidOf(i + 1) === uid : o.pos === held.pos));
      return at < 0 ? null : at + 1;
    },
    release: () => held.release(),
  };
}

/** A panel's hold on the cell it opened in. It closes with the last caret in its table: a
 *  line then says why, as at OK. */
export function holdCell(editor: Editor | null): { there: () => boolean; closed: () => void } {
  const there = editor && holdSelection(editor, 'own');
  let done = false;
  return {
    there: () => (done = !!there?.()),
    closed: () => { if (!done && there) there(); },
  };
}

/** A sort panel's hold on its table and that table's columns, each by its cell in the first row. */
export function holdColumns(editor: Editor | null): { now: (columns: number[]) => number[] | null; closed: () => void } {
  if (!editor || !isInTable(editor.state)) return { now: (columns) => columns, closed: () => {} };
  const { map, tableStart } = selectedRect(editor.state), { width } = map;
  const table = new HeldNode(editor, tableStart - 1);
  const cells = map.map.slice(0, width).map((at, i) => ({ held: new HeldNode(editor, tableStart + at), by: i - map.colCount(at) }));
  let done = false;
  return {
    now(columns) {
      const at = table.take();
      if (at === null) return null;
      const grid = TableMap.get(editor.state.doc.nodeAt(at)!), row = cells.some((c) => c.held.pos !== null);
      const now = columns.map((c) => {
        if (c < 0 || (!row && grid.width === width)) return c;
        const pos = cells[c].held.pos;
        return pos === null ? null : grid.colCount(pos - at - 1) + cells[c].by;
      });
      done = now.every((c) => c !== null);
      if (!done) tellGone();
      return done ? now as number[] : null;
    },
    closed() {
      if (!done) table.take();
      for (const held of [table, ...cells.map((c) => c.held)]) held.release();
    },
  };
}
