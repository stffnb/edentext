// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Where a picture or text box the text wraps round lands: at the place its outline shows, by
// an offset from the paragraph that place lies in (docs/architecture/frames.md).
import { NodeSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';
import { drawnZoom } from '../../utils/zoom';
import { FRAME_PLACED, isFrame } from '../frameOrder';
import { recordChanges } from '../../storage/trackChanges.svelte';
import { closeGroup } from '../undo';
import { coordsAt } from './overlay';
import { atomAttrTr, clamp, liftCm, shownRoomPx } from './image';
import { bandRise, isPageless, readVerticalMargins, topInEditor } from './pageBreaks';

type Point = { left: number; top: number };
type Landing = Point & { at: number; attrs: Record<string, unknown> };

const cm = (px: number) => Math.round((px * 2.54 * 1000) / 96) / 1000;
const outlineOf = (el: HTMLElement): HTMLElement => el.querySelector<HTMLElement>('.image-rotor, .textbox-rotor') ?? el;
const HOMES = 'td, th, .textbox-content, .note';
const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, table';

// The cell the frame's middle is dropped in, a text box only a picture lies wholly in (or
// is in already), else the page's own text.
function homeAt(view: EditorView, node: PMNode, el: HTMLElement, r: DOMRect): HTMLElement {
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  let home = view.dom as HTMLElement;
  for (const box of view.dom.querySelectorAll<HTMLElement>(node.type.name === 'image' ? 'table, .textbox-content' : 'table')) {
    if (el.contains(box) || !home.contains(box) || (node.type.name !== 'image' && box.closest('.textbox-content'))) continue;
    const b = box.getBoundingClientRect();
    if (x < b.left || x > b.right || y < b.top || y > b.bottom) continue;
    if (box.tagName !== 'TABLE') {
      if (box.contains(el) || (r.left >= b.left - 1 && r.right <= b.right + 1 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1)) home = box;
      continue;
    }
    for (const cell of box.querySelectorAll<HTMLElement>('td, th')) {
      if (cell.closest('table') !== box) continue;
      const c = cell.getBoundingClientRect();
      if (x >= c.left && x <= c.right && y >= c.top && y <= c.bottom) { home = cell; break; }
    }
  }
  return home;
}

// The document position a drawn block starts at, null for one the editor only draws.
function startOf(view: EditorView, block: HTMLElement): number | null {
  try {
    const $at = view.state.doc.resolve(view.posAtDOM(block, 0));
    return $at.parent.isTextblock && $at.depth > 0 && view.nodeDOM($at.before()) === block ? $at.start() : null;
  } catch { return null; }
}

/** Where the frame at `pos` lands with its outline's top left corner at `to` (screen px): the
 *  anchor and the attributes. Without `across` it keeps its side and x. */
export function landingAt(view: EditorView, pos: number, to: Point, across: boolean): Landing | null {
  const { doc } = view.state, node = doc.nodeAt(pos), el = view.nodeDOM(pos), dom = view.dom as HTMLElement;
  if (!node || !(el instanceof HTMLElement)) return null;
  const a = node.attrs, zoom = drawnZoom(dom), rotor = outlineOf(el), now = rotor.getBoundingClientRect();
  const home = homeAt(view, node, el, new DOMRect(to.left, to.top, now.width, now.height));
  const inBody = home === dom && !isPageless(view), grid = inBody ? readVerticalMargins(dom).grid : null;
  const origin = topInEditor(view, dom.firstElementChild as HTMLElement) - dom.firstElementChild!.getBoundingClientRect().top / zoom;
  const pageOf = (y: number) => (grid ? grid.pageAt(y / zoom + origin) : 0);
  // On its page's text area: a wrapped frame reaches no margin above its paragraph, and none may hang into the next page.
  let top = to.top;
  if (grid) {
    const page = pageOf(top + now.height / 2);
    const first = (grid.contentTopOf(page) - origin) * zoom, last = (grid.contentBottomOf(page) - origin) * zoom - now.height;
    top = Math.max(first, Math.min(top, last));
  }

  let blocks: { el: HTMLElement; top: number; bottom: number }[] = [];
  for (const b of home.querySelectorAll<HTMLElement>(BLOCKS)) {
    const r = b.getBoundingClientRect();
    if (r.height && !el.contains(b) && (b.parentElement!.closest(HOMES) ?? dom) === home) blocks.push({ el: b, top: r.top, bottom: r.bottom });
  }
  blocks = blocks.sort((p, q) => p.top - q.top);
  const isTable = (i: number) => blocks[i].el.tagName === 'TABLE';
  const seek = (i: number, step: 1 | -1): number => {
    while (i >= 0 && i < blocks.length && (isTable(i) || startOf(view, blocks[i].el) == null)) i += step;
    return i >= 0 && i < blocks.length ? i : -1;
  };
  let i = -1;
  while (i + 1 < blocks.length && blocks[i + 1].top <= top + 1) i++;
  // Beside or over a table it hangs from the text before it, reaching past its end from below.
  const over = i >= 0 && isTable(i) && top + now.height / 2 > blocks[i].bottom;
  let k = i < 0 || over ? -1 : seek(i, -1);
  const away = (n: number) => top > blocks[n].bottom && pageOf(blocks[n].bottom) !== pageOf(top + 1);
  if (k < 0 || away(k)) { const next = seek(Math.max(0, i + 1), 1); k = next >= 0 ? next : k >= 0 ? k : seek(i, -1); }
  if (k < 0) return null;
  const block = blocks[k], start = startOf(view, block.el)!, end = doc.resolve(start).end();
  // A paragraph's start, behind the frames leading it; its line there where it began on an earlier page.
  let at = start;
  for (let n = doc.nodeAt(at); n && at !== pos && at < end && isFrame(n.type.name) && n.attrs.wrap !== 'inline'; n = doc.nodeAt(at)) at += n.nodeSize;
  if (grid && pageOf(block.top + 1) !== pageOf(top + 1)) {
    let lo = at, hi = end;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (coordsAt(view, mid).bottom > top + 1) hi = mid; else lo = mid + 1;
    }
    at = pos >= start && pos < end && Math.abs(lo - pos) <= 1 ? pos : lo;
  }
  const turn = Math.max(0, now.height - rotor.offsetHeight * zoom) / 2;
  const y = Math.max(0, (top + turn - block.top) / zoom + bandRise(block.el));
  // The column's left edge and the room a frame has in it; within them it follows the pointer.
  const cs = getComputedStyle(home), room = Math.max(0, shownRoomPx(home) - now.width / zoom);
  const edge = home.getBoundingClientRect().left + (parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft)) * zoom;
  const moves = (across || !home.contains(el)) && !(!room && home.closest('.paper[data-phone-flow]'));
  const x = clamp((to.left - edge) / zoom, 0, room);
  const attrs = { ...a, ...(moves ? xAt(node, x, room) : {}),
    wrapOffsetY: Math.round((cm(y) + liftCm(el)) * 1000) / 1000, wrapFromPage: false, wrapFromBody: false, wrapFromCarrier: false };
  return { at, attrs, left: moves ? edge + x * zoom : to.left, top: block.top + (y - bandRise(block.el)) * zoom - turn };
}

// The side of the column the frame's middle lies on (its gaps swap with it) and its x there, flush
// within 4px; a band's x along its band, centred within 4px of the middle.
function xAt(node: PMNode, x: number, room: number): Record<string, unknown> {
  const a = node.attrs, mid = Math.abs(x - room / 2) < 4;
  // Without an x a picture's band is centred, a box's stands at the left.
  if (a.wrap === 'topBottom') return { wrapAlign: mid && node.type.name === 'textBox' ? 'center' : null, wrapOffset: mid ? null : cm(x) };
  const side = x < room / 2 ? 'left' : 'right', d = a.wrapDist as { left: number; right: number } | null;
  return { wrapAlign: null, wrap: side, wrapOffset: (side === 'left' ? x : room - x) < 4 ? null : cm(x),
    ...(side !== a.wrap && d && typeof d === 'object' ? { wrapDist: { ...d, left: d.right, right: d.left } } : {}) };
}

/** Whether the frame's place is its paragraph's column in a section of several, where no x or offset holds. */
const inColumns = (view: EditorView, to: Point, pos: number): boolean => {
  const el = view.nodeDOM(pos);
  return [...view.dom.querySelectorAll('[style*="column-count"]')].some((s) => {
    const r = s.getBoundingClientRect();
    return s.contains(el) || (to.top >= r.top && to.top <= r.bottom);
  });
};

// The line at `to` in a section of columns, which the frame then stands at.
function lineAt(view: EditorView, pos: number, to: Point): Landing | null {
  const el = view.nodeDOM(pos) as HTMLElement, node = view.state.doc.nodeAt(pos)!, zoom = drawnZoom(view.dom);
  const r = outlineOf(el).getBoundingClientRect();
  el.style.pointerEvents = 'none';
  const at = view.posAtCoords({ left: to.left + r.width / 2, top: to.top + 6 * zoom })?.pos;
  el.style.pointerEvents = '';
  if (at == null || !view.state.doc.resolve(at).parent.isTextblock) return null;
  const top = (p: number) => { try { return coordsAt(view, p).top; } catch { return null; } };
  const was = top(pos), is = top(at);
  const stays = at === pos || at === pos + node.nodeSize || (was != null && is != null && Math.abs(was - is) < 6);
  return { at: stays ? pos : at, left: to.left, top: to.top,
    attrs: stays ? node.attrs : { ...node.attrs, wrapOffsetY: null, wrapFromPage: false, wrapFromBody: false, wrapFromCarrier: false } };
}

const sameAttrs = (a: Record<string, unknown>, b: Record<string, unknown>) => Object.keys(b).every((k) => a[k] === b[k] || JSON.stringify(a[k]) === JSON.stringify(b[k]));

/** Drags the wrapped frame at `pos` by the mouse: the text makes room as it goes, the frame
 *  stays under the pointer and lands where it shows; one undo step, `copy` leaves the original. */
export function startWrappedDrag(event: MouseEvent, view: EditorView, pos: number, copy: boolean): void {
  event.preventDefault();
  event.stopPropagation();
  const el = view.nodeDOM(pos);
  if (!(el instanceof HTMLElement)) return;
  const type = view.state.doc.nodeAt(pos)!.type, win = el.ownerDocument.defaultView ?? window;
  const pane = el.closest<HTMLElement>('.editor');
  const r = outlineOf(el).getBoundingClientRect(), from = { x: event.clientX, y: event.clientY };
  const group = {}; // history merges transactions sharing a composition value
  let last = { ...from }, scrolled = 0, raf = 0, first = true, shown: HTMLElement | null = null;

  // One round to where the frame is held; `live` leaves out a move of less than a line.
  const round = (live: boolean): boolean => {
    const node = view.state.doc.nodeAt(pos);
    if (node?.type !== type) return false;
    if (shown) shown.style.translate = '';
    const dx = last.x - from.x, dy = last.y - from.y + scrolled;
    if (Math.hypot(dx, dy) < 2 && first) return false;
    // A drag down the page wavers sideways: the frame keeps its x until it is meant.
    const across = Math.abs(dx) >= Math.max(4, Math.min(16, Math.abs(dy) / 2));
    const to = { left: r.left + (across ? dx : 0), top: r.top + last.y - from.y };
    const land = inColumns(view, to, pos) ? lineAt(view, pos, to) : landingAt(view, pos, to, across);
    if (!land) return false;
    const { at, attrs } = land, a = node.attrs;
    const near = (k: string) => Math.abs(Number(a[k] ?? 0) - Number(attrs[k] ?? 0)) < 0.4 && (a[k] == null) === (attrs[k] == null);
    // Recorded, each move would be a change of its own: only the release moves the frame.
    const stays = live && recordChanges() ? true : at === pos && !copy && (live ? a.wrap === attrs.wrap && near('wrapOffset') && near('wrapOffsetY') : sameAttrs(a, attrs));
    if (!stays) {
      let tr = view.state.tr;
      const made = type.create(attrs, node.content, node.marks);
      if (at === pos && !copy) tr = atomAttrTr(view.state, pos, attrs, node.marks);
      else {
        if (!copy) tr.delete(pos, pos + node.nodeSize);
        const to = tr.mapping.map(at);
        tr.insert(to, made).setSelection(NodeSelection.create(tr.doc, to));
        pos = to;
      }
      if (first) closeGroup(tr);
      first = copy = false;
      view.dispatch(tr.setMeta('composition', group).setMeta(FRAME_PLACED, true));
      // A recorded move keeps the original in the text, which puts the frame elsewhere.
      const { doc } = view.state;
      if (doc.nodeAt(pos)?.attrs !== made.attrs) doc.descendants((n, p) => { if (n.attrs === made.attrs) pos = p; });
    }
    const drawn = view.nodeDOM(pos);
    if (live && drawn instanceof HTMLElement) {
      shown = outlineOf(drawn);
      const b = shown.getBoundingClientRect(), zoom = drawnZoom(view.dom);
      shown.style.translate = `${(land.left - b.left) / zoom}px ${(land.top - b.top) / zoom}px`;
    }
    return !stays;
  };
  const step = (): void => {
    raf = 0;
    round(true);
    // Held at the pane's edge, the page scrolls along; a finger's drag scrolls by itself.
    if (!pane || !trusted) return;
    const p = pane.getBoundingClientRect(), was = pane.scrollTop;
    const by = last.y < p.top + EDGE_PX ? -EDGE_STEP_PX : last.y > p.bottom - EDGE_PX ? EDGE_STEP_PX : 0;
    if (!by) return;
    pane.scrollTop += by;
    scrolled += pane.scrollTop - was;
    if (pane.scrollTop !== was) raf = win.requestAnimationFrame(step);
  };
  let trusted = false;
  const move = (e: MouseEvent): void => {
    if (!e.buttons) { finish(); return; }
    last = { x: e.clientX, y: e.clientY };
    trusted = e.isTrusted;
    if (!raf) raf = win.requestAnimationFrame(step);
  };
  // The text moves out of the way as the frame lands, so its place is counted again until it holds.
  const finish = (): void => {
    win.cancelAnimationFrame(raf);
    win.removeEventListener('mousemove', move);
    win.removeEventListener('mouseup', finish);
    for (let i = 0; i < 4 && round(false); i++);
    if (shown) shown.style.translate = '';
    const { state } = view;
    if (state.doc.nodeAt(pos)?.type === type && state.selection.from !== pos) view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, pos)));
  };
  win.addEventListener('mousemove', move);
  win.addEventListener('mouseup', finish);
}
const EDGE_PX = 24;
const EDGE_STEP_PX = 8;
