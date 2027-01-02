// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Dragging by finger. A finger's own mouse events come only after a tap, so a drag on a
// handle, a selected frame or a page being drawn on is replayed as the mouse's, or as a native
// drag where the mouse would start one. `touch-action` (editor.css) keeps it from scrolling.
import { GRIP, gripTarget } from './extensions/tableTouchGrips';

const SLOP_PX = 6;
const HANDLES = '.image-resize-handle, .image-rotate-handle';
const PICKED = '.image-selected, .textbox-selected';
const BOX = '.textbox-selected, .textbox-active';
// How far from a text box's edge, in or out, a finger still takes it: inside, its text is touched.
const EDGE_REACH_PX = 14;
const DRAWING = 'html:is(.shape-drawing, .table-drawing) .paper';
// Under this a frame is covered by its own handles: inside its outline a finger moves it.
const SMALL_PX = 60;
// This close to the pane's upper or lower edge the page scrolls along, this far a frame.
const EDGE_PX = 36;
const EDGE_STEP_PX = 8;

type Point = { x: number; y: number };
/** `grip`: the text a grip's border is in, as the cell itself may be drawn anew by the drag.
    `follow`: the drag asks where on the page the pointer is, not how far it went.
    `back`: the point that undoes the drag, if not where it began. */
type Grab = { el: Element; at: Point; grip?: Element | null; follow?: boolean; back?: Point };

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
    if (handle && !(frame && inside && Math.min(box.width, box.height) < SMALL_PX)) {
      if (!handle.matches('.image-rotate-handle')) return { el: handle, at };
      // Turning goes by the pointer's angle: from the grip's middle it starts where the frame
      // is, and a point far out on that line says it exactly, a mouse event having whole pixels.
      const mid = (r: DOMRect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
      const g = mid(handle.getBoundingClientRect()), c = mid(box);
      return { el: handle, at: g, back: { x: c.x + (g.x - c.x) * 50, y: c.y + (g.y - c.y) * 50 } };
    }
    const follow = !!frame && !frame.matches('[data-wrap="through"], [data-anchor-page]');
    if (frame?.matches('.image-selected')) return { el: frame.querySelector('img') ?? frame, at, follow };
    if (!frame || el.closest('.textbox-content')) continue;
    // A selected box moves from anywhere in it; the mouse would take it by its line.
    return { el, at: el.matches('.textbox-rotor') ? onEdge(el.getBoundingClientRect(), at).at : at, follow };
  }
  return boxEdgeAt(e, at);
}

/** The point a pixel inside the line of `r` nearest to a point, and how far in that one is. */
function onEdge(r: DOMRect, { x, y }: Point): { at: Point; near: number } {
  const at = { x: Math.max(r.left + 1, Math.min(r.right - 1, x)), y: Math.max(r.top + 1, Math.min(r.bottom - 1, y)) };
  const sides = [x - r.left, r.right - x, y - r.top, r.bottom - y], near = Math.min(...sides);
  if (near > 1) {
    const side = sides.indexOf(near);
    if (side < 2) at.x = side ? r.right - 1 : r.left + 1; else at.y = side > 2 ? r.bottom - 1 : r.top + 1;
  }
  return { at, near };
}

/** The edge of the text box being edited, if the finger came down by it. */
function boxEdgeAt(e: PointerEvent, { x, y }: Point): Grab | null {
  const box = [...(e.currentTarget as Element).querySelectorAll(BOX)].at(-1), rotor = box?.querySelector('.textbox-rotor');
  if (!box || !rotor || !(e.target as Element).closest('.tiptap')) return null;
  const r = rotor.getBoundingClientRect(), { at, near } = onEdge(r, { x, y });
  if (near < -EDGE_REACH_PX || near > Math.min(EDGE_REACH_PX, Math.min(r.width, r.height) / 4)) return null;
  const el = document.elementFromPoint(at.x, at.y);
  if (!el || el.closest('.textbox-rotor') !== rotor || el.closest('.textbox-content')) return null;
  return { el, at, follow: !box.matches('[data-wrap="through"], [data-anchor-page]') };
}

/** Makes one pane's handles, selected frames and drawing tools follow a finger. */
export function touchDrag(pane: HTMLElement): { destroy(): void } {
  let grab: Grab | null = null;
  let id = -1;
  let from: Point = { x: 0, y: 0 };
  let last = from;
  let started = false;
  let native: { source: Element; data: DataTransfer } | null = null;
  let scrolled = 0;
  let frame = 0;

  const init = (p: Point, buttons: number) => ({
    bubbles: true, cancelable: true, composed: true, view: window, button: 0, buttons,
    clientX: grab!.at.x + p.x - from.x, clientY: grab!.at.y + p.y - from.y + (native || grab!.follow ? 0 : scrolled),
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
    follow();
    if (!frame && !grab.el.closest(DRAWING)) frame = requestAnimationFrame(scroll);
  };
  const follow = () => {
    if (native) drag('dragover', under(last), last);
    else mouse('mousemove', under(last), last);
  };
  const scroll = () => {
    frame = 0;
    if (!grab || !started) return;
    const r = pane.getBoundingClientRect(), top = pane.scrollTop;
    const by = last.y < r.top + EDGE_PX ? -EDGE_STEP_PX : last.y > r.bottom - EDGE_PX ? EDGE_STEP_PX : 0;
    if (!by) return;
    pane.scrollTop += by;
    if (pane.scrollTop === top) return;
    scrolled += pane.scrollTop - top;
    follow();
    frame = requestAnimationFrame(scroll);
  };
  const end = (dropped: boolean) => {
    cancelAnimationFrame(frame);
    frame = 0;
    if (grab && started) {
      // Let go for a pinch, what was drawn is dropped and what was moved goes back.
      if (!dropped && !native) {
        if (grab.el.closest(DRAWING)) grab.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        const { back, at } = grab;
        last = back ? { x: from.x + back.x - at.x, y: from.y + back.y - at.y } : from;
        scrolled = 0;
        mouse('mousemove', under(last), last);
      }
      if (native) {
        if (dropped) drag('drop', under(last), last);
        mouse('mouseup', pane, last, 0);
        drag('dragend', native.source, last);
      } else mouse('mouseup', under(last), last, 0);
      grab.grip?.dispatchEvent(new MouseEvent('mouseleave'));
    }
    grab = native = null;
    started = false;
    scrolled = 0;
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
