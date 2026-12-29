// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Dragging by finger. A finger's own mouse events come only after a tap, so a drag on a
// handle, a selected frame or a page being drawn on is replayed as the mouse's, or as a native
// drag where the mouse would start one. `touch-action` (editor.css) keeps it from scrolling.
import { GRIP, gripTarget } from './extensions/tableTouchGrips';

const SLOP_PX = 6;
const HANDLES = '.image-resize-handle, .image-rotate-handle';
const PICKED = '.image-selected, .textbox-selected';
const DRAWING = 'html:is(.shape-drawing, .table-drawing) .paper';
// Under this a frame is covered by its own handles: inside its outline a finger moves it.
const SMALL_PX = 60;

type Point = { x: number; y: number };
/** `grip`: the text a grip's border is in, as the cell itself may be drawn anew by the drag. */
type Grab = { el: Element; at: Point; grip?: Element | null };

function grabAt(e: PointerEvent): Grab | null {
  const target = e.target as Element, at = { x: e.clientX, y: e.clientY };
  const under = document.elementsFromPoint(at.x, at.y);
  const grip = under.find((el) => el.matches(GRIP));
  if (grip) {
    const cell = gripTarget(grip);
    return cell && { ...cell, grip: cell.el.closest('.ProseMirror') };
  }
  if (target.closest(DRAWING)) return { el: target, at };
  const own = target.closest('.table-move-handle');
  if (own) return { el: own, at };
  // A frame behind the text lies under it at the point.
  for (const el of under) {
    const frame = el.closest(PICKED);
    const handle = el.matches(HANDLES) ? el : null;
    if (!frame && !handle) continue;
    const box = (frame ?? handle!.parentElement!).getBoundingClientRect();
    const inside = at.x > box.left && at.x < box.right && at.y > box.top && at.y < box.bottom;
    if (handle && !(frame && inside && Math.min(box.width, box.height) < SMALL_PX)) return { el: handle, at };
    if (frame?.matches('.image-selected')) return { el: frame.querySelector('img') ?? frame, at };
    if (frame && !el.closest('.textbox-content')) return { el, at };
  }
  return null;
}

/** Makes one pane's handles, selected frames and drawing tools follow a finger. */
export function touchDrag(pane: HTMLElement): { destroy(): void } {
  let grab: Grab | null = null;
  let id = -1;
  let from: Point = { x: 0, y: 0 };
  let last = from;
  let started = false;
  let native: { source: Element; data: DataTransfer } | null = null;

  const init = (p: Point, buttons: number) => ({
    bubbles: true, cancelable: true, composed: true, view: window, button: 0, buttons,
    clientX: grab!.at.x + p.x - from.x, clientY: grab!.at.y + p.y - from.y,
  });
  const under = (p: Point) => document.elementFromPoint(p.x, p.y) ?? pane;
  const mouse = (type: string, el: Element, p: Point, buttons = 1) => el.dispatchEvent(new MouseEvent(type, { ...init(p, buttons), detail: 1 }));
  const drag = (type: string, el: Element, p: Point) => el.dispatchEvent(new DragEvent(type, { ...init(p, 1), dataTransfer: native!.data }));

  const start = () => {
    started = true;
    try { pane.setPointerCapture(id); } catch { /* the finger is up already */ }
    const { el, grip } = grab!;
    // The border under a grip is found as the mouse finds it, by passing over it.
    if (grip) mouse('mousemove', el, from, 0);
    const source = mouse('mousedown', el, from) ? el.closest('[draggable="true"]') : null;
    if (!source) return;
    native = { source, data: new DataTransfer() };
    if (!drag('dragstart', source, from)) native = null;
  };
  const move = (e: PointerEvent) => {
    if (!grab || e.pointerId !== id) return;
    last = { x: e.clientX, y: e.clientY };
    if (!started && Math.hypot(last.x - from.x, last.y - from.y) < SLOP_PX) return;
    if (!started) start();
    if (native) drag('dragover', under(last), last);
    else mouse('mousemove', under(last), last);
  };
  const end = (dropped: boolean) => {
    if (grab && started) {
      if (native) {
        if (dropped) drag('drop', under(last), last);
        mouse('mouseup', pane, last, 0);
        drag('dragend', native.source, last);
      } else mouse('mouseup', under(last), last, 0);
      grab.grip?.dispatchEvent(new MouseEvent('mouseleave'));
    }
    grab = native = null;
    started = false;
  };
  const down = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    // A second finger is a pinch: what the first one took is let go.
    if (!e.isPrimary) { end(false); return; }
    end(false);
    grab = grabAt(e);
    id = e.pointerId;
    from = last = { x: e.clientX, y: e.clientY };
  };
  const up = (e: PointerEvent) => { if (e.pointerId === id) end(true); };
  const cancel = (e: PointerEvent) => { if (e.pointerId === id) end(false); };
  // A frame behind the text is not what the finger touches, so no `touch-action` holds the page.
  const hold = (e: TouchEvent) => { if (grab && e.touches.length === 1 && e.cancelable) e.preventDefault(); };
  // A long press opens the menu instead; what it opens on stays put.
  const menu = () => { if (!started) grab = null; };

  pane.addEventListener('pointerdown', down);
  pane.addEventListener('touchmove', hold, { passive: false });
  pane.addEventListener('contextmenu', menu);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', cancel);
  return {
    destroy() {
      end(false);
      pane.removeEventListener('pointerdown', down);
      pane.removeEventListener('touchmove', hold);
      pane.removeEventListener('contextmenu', menu);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    },
  };
}
