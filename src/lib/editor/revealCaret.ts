// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { EditorView } from '@tiptap/pm/view';
import { coordsAt, scrollPosIntoView, stickyCover } from './extensions/overlay';

const LIMIT_MS = 5000;
const waiting = new WeakMap<EditorView, object>();
const READER_MOVES = ['wheel', 'pointerdown', 'touchstart'] as const;
// WebKit lays the page out anew whenever a wheel listener comes or goes (half a second a key
// beside thousands of emphasis-mark spans): one set per window listens for good and counts.
let moves = 0;
const listening = new WeakSet<Window>();
const moved = () => { moves++; };
const listen = (win: Window) => {
  if (listening.has(win)) return;
  listening.add(win);
  for (const type of READER_MOVES) win.addEventListener(type, moved, { capture: true, passive: true });
};
// Before any document is open, when the layout it costs is nothing.
if (typeof window !== 'undefined') listen(window);

/**
 * Shows the caret once the pagination passes a transaction set going are done: a note, a
 * page break or a line pushed to the next page gets its place only from them, so the
 * transaction's own scroll aimed at where the caret stood before. A caret the reader moved
 * or a page they scrolled since is left alone; a caret in view is not scrolled to.
 * `laying` is true while a pass runs or is queued (`isPaginating`).
 */
export function revealCaretAfterLayout(view: EditorView, laying: () => boolean): void {
  const start = performance.now();
  const token = {};
  const win = view.dom.ownerDocument.defaultView;
  const head = view.state.selection.head;
  const since = moves;
  const end = () => {
    if (waiting.get(view) === token) waiting.delete(view);
  };
  const step = () => {
    if (waiting.get(view) !== token || moves !== since) return end();
    if (view.isDestroyed || view.state.selection.head !== head) return end();
    if (laying() && performance.now() - start < LIMIT_MS) { requestAnimationFrame(step); return; }
    end();
    // The page grid and a split view's other panes follow the caret themselves.
    if (view.someProp('handleScrollToSelection', (f) => f(view)) || !caretHidden(view, head)) return;
    scrollPosIntoView(view, head);
  };
  waiting.set(view, token);
  if (win) listen(win);
  requestAnimationFrame(step);
}

/** Whether the caret stands at the end of a page's last line, before the gap: the same position
 *  as the next page's start, which `coordsAt` answers with. */
function atLineEnd(view: EditorView): boolean {
  const { focusNode: node, focusOffset: at } = view.dom.ownerDocument.getSelection() ?? { focusNode: null, focusOffset: 0 };
  if (!(node instanceof Text) || !at || at < node.length || !view.dom.contains(node)) return false;
  const { head } = view.state.selection;
  return view.posAtDOM(node, at) === head && view.domAtPos(head, 1).node !== node;
}

/** Scrolls to a caret at a page's last line end, which ProseMirror's own scroll takes for the next page's start. */
export function revealLineEnd(view: EditorView): boolean {
  if (!view.state.selection.empty || !atLineEnd(view)) return false;
  const { head } = view.state.selection;
  if (caretHidden(view, head, false, -1)) scrollPosIntoView(view, head, -1);
  return true;
}

/** Scrolls to the caret where the visible part of its scroller got too short for it. */
export function showCaret(view: EditorView): void {
  if (view.isDestroyed || !caretHidden(view, view.state.selection.head, true)) return;
  scrollPosIntoView(view, view.state.selection.head);
}

/** Whether any of the caret's line shows. */
export const caretShows = (view: EditorView): boolean => !caretHidden(view, view.state.selection.head);

// The caret wholly outside the visible part of the scroller around the view, or `cut` by its end.
function caretHidden(view: EditorView, pos: number, cut = false, side = 1): boolean {
  let at;
  try { at = coordsAt(view, pos, side); } catch { return false; }
  if (!at.top && !at.bottom) return false;
  let port = view.dom.parentElement;
  // Firefox gives a footer's own box, which does not scroll, a pixel of overflow.
  while (port && !(port.scrollHeight > port.clientHeight && /auto|scroll/.test(getComputedStyle(port).overflowY))) port = port.parentElement;
  const box = port ? port.getBoundingClientRect() : new DOMRect(0, 0, innerWidth, innerHeight);
  return at.bottom <= box.top + stickyCover(view.dom) || (cut ? at.bottom : at.top) >= box.bottom;
}
