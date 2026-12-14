import type { EditorView } from '@tiptap/pm/view';
import { coordsAt, scrollPosIntoView, stickyCover } from './extensions/overlay';

const LIMIT_MS = 5000;
const waiting = new WeakMap<EditorView, object>();
const READER_MOVES = ['wheel', 'pointerdown', 'touchstart'] as const;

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
  const end = () => {
    if (waiting.get(view) === token) waiting.delete(view);
    for (const type of READER_MOVES) win?.removeEventListener(type, end, true);
  };
  const step = () => {
    if (waiting.get(view) !== token) return end();
    if (view.isDestroyed || view.state.selection.head !== head) return end();
    if (laying() && performance.now() - start < LIMIT_MS) { requestAnimationFrame(step); return; }
    end();
    // The page grid and a split view's other panes follow the caret themselves.
    if (view.someProp('handleScrollToSelection', (f) => f(view)) || !caretHidden(view, head)) return;
    scrollPosIntoView(view, head);
  };
  waiting.set(view, token);
  for (const type of READER_MOVES) win?.addEventListener(type, end, true);
  requestAnimationFrame(step);
}

// The caret wholly outside the visible part of the scroller around the view.
function caretHidden(view: EditorView, pos: number): boolean {
  let at;
  try { at = coordsAt(view, pos); } catch { return false; }
  if (!at.top && !at.bottom) return false;
  let port = view.dom.parentElement;
  while (port && port.scrollHeight <= port.clientHeight) port = port.parentElement;
  const box = port ? port.getBoundingClientRect() : new DOMRect(0, 0, innerWidth, innerHeight);
  return at.bottom <= box.top + stickyCover(view.dom) || at.top >= box.bottom;
}
