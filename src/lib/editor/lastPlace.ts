// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Where the user was in the document when the page was put away: a phone or tablet ends it in
// the background, and it opens again there instead of at the top.

import { Selection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { docDisk, docKey } from '../storage/docScope';
import { isTouch } from '../utils/phone';
import { readerPlace, toReaderPlace } from './extensions/scrollAnchor';

const KEY = docKey('edentext-caret');

/** The caret, and the first line in view with its height there; none at the top of the document. */
interface Place { caret: number; line?: { pos: number; top: number } }

function stored(): Place | null {
  try {
    const place = JSON.parse(docDisk.getItem(KEY) ?? 'null');
    return Number.isInteger(place?.caret) ? place : null;
  } catch { return null; }
}

/** The caret kept for this document, if it still lies in `size`. */
export function keptCaret(size: number): number | null {
  const caret = stored()?.caret ?? -1;
  return caret >= 0 && caret <= size ? caret : null;
}

/** Keeps the place whenever the page is put away; returns how to stop. */
export function keepPlace(view: () => EditorView | undefined): () => void {
  if (!isTouch()) return () => {};
  const keep = () => {
    const v = view();
    if (!v || v.isDestroyed || document.visibilityState === 'visible') return;
    try { docDisk.setItem(KEY, JSON.stringify({ caret: v.state.selection.head, line: readerPlace(v) ?? undefined })); } catch { /* full: it opens at the top */ }
  };
  document.addEventListener('visibilitychange', keep);
  return () => document.removeEventListener('visibilitychange', keep);
}

/** Goes to the kept place without taking the focus, which would open the screen keyboard. */
export function backToPlace(view: EditorView): void {
  const { doc } = view.state, place = isTouch() ? stored() : null;
  if (!place || keptCaret(doc.content.size) === null) return;
  view.dispatch(view.state.tr.setSelection(Selection.near(doc.resolve(place.caret))).setMeta('addToHistory', false));
  const { line } = place;
  if (line && line.pos >= 0 && line.pos <= doc.content.size) toReaderPlace(view, line);
}
