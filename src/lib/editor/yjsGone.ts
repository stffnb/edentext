// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
import * as Y from 'yjs';
import { relativePositionToAbsolutePosition } from '@tiptap/y-tiptap';
import type { Binding } from './yjsRepair';

// The caret when another client deletes the part it stands in: it goes to where that part was,
// never into another note, box or cell, and in a part that was a text of its own the typing
// stops. docs/architecture/collab.md, "Caret".

/** Parts that are texts of their own; a row or a table only holds a selection of cells. */
const OWN = new Set(['note', 'textBox', 'tableCell', 'tableHeader', 'tableRow', 'table']);
// How long a part may be away (deleted and put back at once) without a word.
const MOMENT = 500;
const TRAVEL = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

/** A deleted part's place; `note`: the note that lives on, `column`: the cell's in its row. */
type Place = { at: Y.RelativePosition; note: string | null; column: number; own: boolean };
export type Gone = { anchor: Place | null; head: Place | null; own: boolean; text: string; type: string; offset: number };

type YType = Y.AbstractType<unknown>;
const typeOf = (it: Y.Item | null) => (it?.content instanceof Y.ContentType ? it.content.type as YType : null);
const nameOf = (type: YType | null) => (type instanceof Y.XmlElement ? type.nodeName : '');
// A deleted element still holds its last id until Yjs drops its content, after the observers.
const idOf = (type: YType) => String(type._map.get('id')?.content.getContent()[0] ?? '');

export const followed = (doc: Y.Doc, id: Y.ID): { item: unknown; id: Y.ID } => {
  for (;;) {
    const item = Y.getItem(doc.store, id) as Y.Item;
    if (!(item instanceof Y.Item) || !item.redone) return { item, id };
    id = Y.createID(item.redone.client, item.redone.clock + id.clock - item.id.clock);
  }
};

// Before or behind `item`. In a paragraph the place is behind the last letter there was before
// it: with the part gone the texts on both sides become one, written into either of them.
function beside(item: Y.Item, behind: boolean, t: Y.Transaction): Y.RelativePosition {
  const parent = item.parent as YType;
  const there = (it: Y.Item) => it.countable && it.id.clock < (t.beforeState.get(it.id.client) ?? 0) && (!it.deleted || Y.isDeleted(t.deleteSet, it.id));
  const first = behind ? item : item.left;
  for (let left = first; left; left = left.left) {
    const text = typeOf(left);
    if (!(text instanceof Y.XmlText)) { if (left.deleted) continue; break; }
    let last: Y.Item | null = null;
    for (let it = text._start as Y.Item | null; it; it = it.right) if (there(it)) last = it;
    if (!last) continue;
    const { item: to, id } = followed(t.doc, Y.createID(last.id.client, last.id.clock + last.length - 1));
    if (to instanceof Y.Item && !to.deleted && (to.parent as YType)._item?.parent === parent) return Y.createRelativePositionFromJSON({ item: id, assoc: -1 });
  }
  let index = 0;
  for (let it = first; it; it = it.left) if (!it.deleted && it.countable) index += it.length;
  return Y.createRelativePositionFromTypeIndex(parent, index);
}

/** The outermost deleted element `type` is in, itself included. */
function outermost(type: YType, frag: YType): Y.Item | null {
  let top: Y.Item | null = null;
  for (let el: YType | null = type; el && el !== frag; el = el._item ? el._item.parent as YType : null) if (el._item?.deleted) top = el._item;
  return top;
}

// The note's anchor and paragraphs that are still there.
function living(frag: YType, id: string): { ref: Y.Item | null; note: boolean } {
  const out: { ref: Y.Item | null; note: boolean } = { ref: null, note: false };
  const walk = (type: YType) => {
    for (let it = type._start; it; it = it.right) {
      const el = it.deleted ? null : typeOf(it), name = nameOf(el);
      if (name === 'noteRef') { if (idOf(el!) === id) out.ref = it; }
      else if (name === 'note') out.note ||= idOf(el!) === id;
      else if (name) walk(el!);
    }
  };
  walk(frag);
  return out;
}

function placeOf(binding: Binding, rel: Y.RelativePosition, $was: ResolvedPos, whole: boolean, t: Y.Transaction): Place | null {
  const frag = binding.type as unknown as YType;
  const at = Y.createAbsolutePositionFromRelativePosition(rel, binding.doc);
  if (!at) return null;
  let type = at.type as YType;
  // A selected picture, box or cell is itself the part.
  if (whole && rel.item) {
    const it = followed(binding.doc, rel.item).item;
    if (it instanceof Y.Item && it.deleted) type = typeOf(it) ?? type;
  }
  let top = outermost(type, frag), own = whole, note: YType | null = null;
  for (let el: YType | null = type, inside = !!top; el && el !== frag; el = el._item ? el._item.parent as YType : null) {
    if (nameOf(el) === 'note') note = el;
    if (inside) own ||= OWN.has(nameOf(el));
    if (el._item === top) inside = false;
  }
  let id: string | null = null, behind = false;
  if (note) {
    let ref: Y.Item | null = null;
    id = idOf(note);
    Y.iterateDeletedStructs(t, t.deleteSet, (s) => {
      const el = s instanceof Y.Item ? typeOf(s) : null;
      if (nameOf(el) === 'noteRef' && idOf(el!) === id) ref = s as Y.Item;
    });
    if (!top && !ref) return null;
    const lives = living(frag, id);
    // The anchor went, and the note with it, or it will: a paragraph new in it stays alone.
    if (!lives.ref && ref) { top = outermost(typeOf(ref)!, frag); own = true; }
    else if (lives.ref && !lives.note) { top = lives.ref; own = behind = true; }
    else if (top) own = false;
  }
  if (!top) return null;
  let column = 0;
  for (let d = $was.depth; d > 0; d--) if ($was.node(d).type.name === 'tableRow') { column = $was.index(d); break; }
  return { at: beside(top, behind, t), note: id, column, own };
}

// How often others deleted the part an editor's selection stood in, in text or a text of its own.
const losses = new WeakMap<Editor, { text: number; own: number }>();
export const partsLost = (editor: Editor, own: boolean): number => losses.get(editor)?.[own ? 'own' : 'text'] ?? 0;

/** Counts a loss for the dialogs that act on the selection; half a selection is none. */
export function noteLost(editor: Editor, gone: Gone | null): void {
  if (!gone?.anchor || !gone.head) return;
  const was = losses.get(editor) ?? { text: 0, own: 0 };
  losses.set(editor, { text: was.text + 1, own: was.own + (gone.own ? 1 : 0) });
}

/** Where the caret's part was, if `t` deleted it; `moved`: its text now stands elsewhere. */
export function partGone(binding: Binding, state: EditorState, t: Y.Transaction, moved: (text: string) => boolean): Gone | null {
  const sel = binding.beforeTransactionSelection;
  if (t.local || !sel || !t.deleteSet.clients.size || sel.type === 'all') return null;
  const { $anchor, $head } = state.selection, text = $head.parent.textContent;
  const end = (rel: Y.RelativePosition | null, $was: ResolvedPos) =>
    (rel && !moved($was.parent.textContent) ? placeOf(binding, rel, $was, sel.type !== 'text', t) : null);
  const anchor = end(sel.anchor, $anchor), head = sel.type === 'node' ? anchor : end(sel.head, $head);
  if (!anchor && !head) return null;
  return { anchor, head, own: !!anchor && !!head && (anchor.own || head.own), text, type: $head.parent.type.name, offset: $head.parentOffset };
}

// The caret's place nearest to `pos`: there where text is, else in the block behind or before
// it, and on outward. A table is not entered from outside, a note only by its own id.
function nearest(doc: PMNode, pos: number, { note, column }: Place): number {
  const $pos = doc.resolve(pos);
  if ($pos.parent.inlineContent) return pos;
  const enter = (n: PMNode, at: number, back: boolean): number | null => {
    const name = n.type.name;
    if (name === 'table' || name === 'noteSection' || (name === 'note' && String(n.attrs.id) !== note)) return null;
    if (n.isTextblock) return at + 1 + (back ? n.content.size : 0);
    const kids: [PMNode, number][] = [];
    n.forEach((c, o) => kids.push([c, at + 1 + o]));
    const tried = name === 'tableRow' ? kids.slice(0, column + 1).reverse() : back ? kids.reverse() : kids;
    for (const [c, p] of tried) { const found = enter(c, p, back); if (found !== null) return found; }
    return null;
  };
  for (let d = $pos.depth; d >= 0; d--) {
    const parent = $pos.node(d), index = $pos.index(d);
    let after = index + (d === $pos.depth ? 0 : 1), before = index - 1;
    while (after < parent.childCount || before >= 0) {
      for (const [i, back] of [[after++, false], [before--, true]] as const) {
        const found = i >= 0 && i < parent.childCount ? enter(parent.child(i), $pos.posAtIndex(i, d), back) : null;
        if (found !== null) return found;
      }
    }
  }
  return pos;
}

/** Puts the caret of `tr`, whose document `tr.before` is the binding's, where the part was. */
export function settleCaret(tr: Transaction, binding: Binding, gone: Gone): void {
  const at = (place: Place | null, kept: number) => {
    if (!place) return tr.mapping.map(kept);
    const pos = relativePositionToAbsolutePosition(binding.doc, binding.type, place.at, binding.mapping);
    return nearest(tr.doc, pos === null ? tr.doc.content.size : Math.min(tr.mapping.map(pos, -1), tr.doc.content.size), place);
  };
  const { anchor, head } = tr.selection;
  tr.setSelection(TextSelection.between(tr.doc.resolve(at(gone.anchor, anchor)), tr.doc.resolve(at(gone.head, head))));
}

/** Leaves the keys with nobody until an arrow takes the text up at its caret; a letter alone
 *  goes nowhere. */
export function idleKeys(editor: Editor) {
  const page = editor.view.dom.ownerDocument;
  const idle = () => !page.activeElement || page.activeElement === page.body;
  const resume = (e: KeyboardEvent) => { if (TRAVEL.has(e.key) && idle() && !editor.isDestroyed) editor.view.focus(); };
  const listen = (on: boolean) => {
    page.removeEventListener('keydown', resume, true);
    page.removeEventListener('focusin', focused, true);
    if (on) { page.addEventListener('keydown', resume, true); page.addEventListener('focusin', focused, true); }
  };
  const focused = () => { listen(false); };
  return {
    idle,
    begin() {
      listen(true);
      // WebKit goes on typing at the page's selection without the focus.
      page.getSelection()?.removeAllRanges();
    },
    end() { listen(false); },
  };
}

/** Ends the typing where a part of its own went, and takes it up again if that is back at once. */
export function stopTyping(editor: Editor, told: () => void) {
  let left: Gone | null = null, timer: ReturnType<typeof setTimeout> | undefined, fields: typeof timer;
  const page = editor.view.dom.ownerDocument;
  const keys = idleKeys(editor), { idle } = keys;
  const found = (gone: Gone) => {
    const at: number[] = [];
    if (gone.text) editor.state.doc.descendants((n, pos) => { if (n.type.name === gone.type && n.textContent === gone.text) at.push(pos + 1); });
    return at.length === 1 ? at[0] : null;
  };
  const back = (gone: Gone): boolean => {
    const at = found(gone);
    if (at === null) return false;
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at + gone.offset)));
    return true;
  };
  // A comment's box goes with its comment or text; what was typed in it is kept for an undo.
  const watchField = () => {
    const field = page.activeElement;
    if (!field?.matches('textarea, input')) return;
    clearTimeout(fields);
    fields = setTimeout(() => { if (!field.isConnected && idle()) told(); }, MOMENT);
  };
  return {
    /** Before each redraw for another client; `gone`: it took the caret's part. */
    heard(gone: Gone | null) {
      watchField();
      if (!gone && !left) return;
      queueMicrotask(() => {
        if (editor.isDestroyed) return;
        if (gone && editor.view.hasFocus() && editor.isEditable) {
          if (back(gone)) return;
          clearTimeout(timer);
          left = gone;
          editor.view.dom.blur();
          keys.begin();
          timer = setTimeout(() => { left = null; told(); }, MOMENT);
        } else if (left && idle() && back(left)) {
          clearTimeout(timer);
          left = null;
          editor.view.focus();
        }
      });
    },
    detach() { clearTimeout(timer); clearTimeout(fields); left = null; keys.end(); },
  };
}
