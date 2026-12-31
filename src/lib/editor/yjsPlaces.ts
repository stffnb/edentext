// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Node as PMNode } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import * as Y from 'yjs';
import { absolutePositionToRelativePosition, relativePositionToAbsolutePosition, ySyncPluginKey } from '@tiptap/y-tiptap';

// Places kept through another client's changes. y-tiptap redraws every block from the first
// changed one to the last, so mapping a position through that finds it deleted; its place in
// the shared document holds. docs/architecture/collab.md, "Caret".

export type YState = { doc: Y.Doc; type: Y.XmlFragment; binding: { mapping: Map<Y.AbstractType<unknown>, unknown> } };

export function ySync(state: EditorState): YState | null {
  const y = ySyncPluginKey.getState(state) as YState | undefined;
  return y?.binding && y.type && y.doc ? y : null;
}

/** The binding's redraw: another client's change, or one's own undo unless `theirs`. */
export function redraws(tr: Transaction, theirs = false): boolean {
  const y = tr.getMeta(ySyncPluginKey) as { isChangeOrigin?: boolean; isUndoRedoOperation?: boolean } | undefined;
  return !!y?.isChangeOrigin && !(theirs && y.isUndoRedoOperation);
}

const abs = (y: YState, rel: Y.RelativePosition): number | null =>
  relativePositionToAbsolutePosition(y.doc, y.type, rel, y.binding.mapping as never);

/** An element's own place. */
export const placeIn = (y: YState, item: Y.Item): number | null => abs(y, Y.createRelativePositionFromJSON({ item: item.id }));

export type Span = { from: Y.RelativePosition; to: Y.RelativePosition; text: string };

export const textIn = (doc: PMNode, from: number, to: number) => (from < 0 || to > doc.content.size ? '' : doc.textBetween(from, to, '\n', '\ufffc'));

/** A stretch of text by its own first and last letter, so what is typed beside it stays out. */
export function keepSpan(y: YState, doc: PMNode, from: number, to: number): Span | null {
  const at = (pos: number, assoc: number) => {
    const rel = absolutePositionToRelativePosition(pos, y.type, y.binding.mapping as never) as Y.RelativePosition;
    const p = Y.createAbsolutePositionFromRelativePosition(rel, y.doc);
    return p ? Y.createRelativePositionFromTypeIndex(p.type, p.index, assoc) : rel;
  };
  try { return { from: at(from, 0), to: at(to, -1), text: textIn(doc, from, to) }; } catch { return null; }
}

/** Where that text is now, `doc` being what the binding shows; null while none of it is there. */
export function findSpan(y: YState, doc: PMNode, { from, to, text }: Span): [number, number] | null {
  const a = abs(y, from), b = abs(y, to);
  if (a === null || b === null) return null;
  if (b > a) return [a, b];
  // Another client's undo writes the letters anew, right where they were.
  for (const at of [a, a - text.length]) if (text && textIn(doc, at, at + text.length) === text) return [at, at + text.length];
  return null;
}

/** A plugin view that calls `fn` before each change of the shared document made elsewhere. */
export function beforeRedraw(view: EditorView, fn: () => void): { update: () => void; destroy: () => void } {
  let doc: Y.Doc | null = null;
  const heard = (t: Y.Transaction) => { if (t.origin !== ySyncPluginKey) fn(); };
  const hook = () => {
    const now = ySync(view.state)?.doc ?? null;
    if (now === doc) return;
    doc?.off('beforeTransaction', heard);
    doc = now;
    doc?.on('beforeTransaction', heard);
  };
  hook();
  return { update: hook, destroy: () => { doc?.off('beforeTransaction', heard); } };
}
