// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Where a picture or text box the text wraps round lands: at the place its outline shows, by
// an offset from the paragraph that place lies in (docs/architecture/frames.md).
import { NodeSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';
import { drawnZoom, frameFit } from '../../utils/zoom';
import { FRAME_PLACED, isFrame } from '../frameOrder';
import { recordChanges } from '../../storage/trackChanges.svelte';
import { closeGroup } from '../undo';
import { coordsAt } from './overlay';
import { BOX_WRAP_GAP, PICTURE_WRAP_GAP, atomAttrTr, clamp, gapPx, liftCm, wrapGap, placeOf, shownFloatY, shownRoomPx, type WrapMode } from './image';
import { MOVING } from './trackChanges';
import { HeldNode, editorOf } from '../held';
import { tellGone } from '../../collab/gone.svelte';
import { holdPaper } from './scrollAnchor';
import { lineShift } from './columns';
import { FORCE_PAGE_RECALC, bandRise, isPageless, readVerticalMargins, topInEditor, whenPaged } from './pageBreaks';

type Point = { left: number; top: number };
type Landing = Point & { at: number; attrs: Record<string, unknown> };

const cm = (px: number) => Math.round((px * 2.54 * 1000) / 96) / 1000;
export const outlineOf = (el: HTMLElement): HTMLElement => el.querySelector<HTMLElement>('.image-rotor, .textbox-rotor') ?? el;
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

const lineOf = (block: HTMLElement): number => parseFloat(getComputedStyle(block).lineHeight) || 20;

// The document position a drawn block starts at, null for one the editor only draws.
function startOf(view: EditorView, block: HTMLElement): number | null {
  try {
    const $at = view.state.doc.resolve(view.posAtDOM(block, 0));
    return $at.parent.isTextblock && $at.depth > 0 && view.nodeDOM($at.before()) === block ? $at.start() : null;
  } catch { return null; }
}

/** Where the frame at `pos` lands with its outline's top left corner at `to` (screen px): the
 *  anchor and the attributes. Without `across` it keeps its side and x; it takes the wrap
 *  `picked` and its side, and with `here` keeps its anchor. */
export function landingAt(view: EditorView, pos: number, to: Point, across: boolean, { picked, here = false }: { picked?: WrapMode; here?: boolean } = {}): Landing | null {
  const { doc } = view.state, node = doc.nodeAt(pos), el = view.nodeDOM(pos), dom = view.dom as HTMLElement;
  if (!node || !(el instanceof HTMLElement)) return null;
  const a = picked ? { ...node.attrs, wrap: picked } : node.attrs, zoom = drawnZoom(dom), rotor = outlineOf(el), now = rotor.getBoundingClientRect();
  const home = here ? el.closest<HTMLElement>(HOMES) ?? dom : homeAt(view, node, el, new DOMRect(to.left, to.top, now.width, now.height));
  const inBody = home === dom && !isPageless(view), grid = inBody ? readVerticalMargins(dom).grid : null;
  const origin = topInEditor(view, dom.firstElementChild as HTMLElement) - dom.firstElementChild!.getBoundingClientRect().top / zoom;
  const pageOf = (y: number) => (grid ? grid.pageAt(y / zoom + origin) : 0);
  let blocks: { el: HTMLElement; top: number; bottom: number }[] = [];
  for (const b of home.querySelectorAll<HTMLElement>(BLOCKS)) {
    const r = b.getBoundingClientRect();
    if (!r.height || el.contains(b) || (b.parentElement!.closest(HOMES) ?? dom) !== home) continue;
    // Its place in the flow, from which an offset counts.
    const shift = lineShift(b) * zoom;
    blocks.push({ el: b, top: r.top - shift, bottom: r.bottom - shift });
  }
  blocks = blocks.sort((p, q) => p.top - q.top);
  // On its page's text area: a wrapped frame reaches no margin above its paragraph,
  // and none may hang into the next page or go where no text is.
  let top = to.top;
  if (grid) {
    const page = Math.min(pageOf(top + now.height / 2), pageOf(blocks.reduce((end, b) => Math.max(end, b.bottom), 0) - 1));
    const first = (grid.contentTopOf(page) - origin) * zoom, last = (grid.contentBottomOf(page) - origin) * zoom - now.height - 1;
    top = Math.max(first, Math.min(top, last));
  }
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
  // Where so few of its paragraph's lines fit above and below the band that the paragraph goes to
  // the next page, the band would go along: it hangs from the text before, reaching past its end.
  while (!here && grid && k >= 0 && a.wrap === 'topBottom' && pageOf(blocks[k].top + 1) === pageOf(top + 1)) {
    const b = blocks[k], line = lineOf(b.el) * zoom, foot = (grid.contentBottomOf(pageOf(top + 1)) - origin) * zoom;
    const own = getComputedStyle(b.el), above = parseFloat(own.paddingTop) * zoom, below = parseFloat(own.paddingBottom) * zoom;
    const least = b.el.getAttribute('data-widow-control') === 'false' ? 1 : 2, count = Math.round((b.bottom - b.top - above - below) / line);
    // A wrap picked gives a frame without a gap a new one's (setTextBoxAttrs, setImageWrap).
    const gap = wrapGap(a.wrapDist ?? (!picked ? null : node.type.name === 'textBox' ? BOX_WRAP_GAP : PICTURE_WRAP_GAP)), room = [top - b.top - above - gapPx(gap.top) * zoom, foot - top - now.height - gapPx(gap.bottom) * zoom];
    const fit = room.reduce((n, px) => n + Math.max(0, Math.floor(px / line + 0.01)), 0);
    const before = fit < count && Math.min(fit, count - least) < least ? seek(k - 1, -1) : -1;
    if (before < 0 || pageOf(blocks[before].bottom - 1) !== pageOf(top + 1)) break;
    k = before;
  }
  if (here) k = blocks.findIndex((b) => b.el === el.closest(BLOCKS));
  if (k < 0) return null;
  const block = blocks[k], start = startOf(view, block.el)!, end = doc.resolve(start).end();
  // A paragraph's start, behind the frames leading it; its line there where it began on an earlier page.
  // The files count a wrapped frame from its paragraph's start, a page earlier there: it hangs in the
  // page's first line, placed on the page.
  const page = pageOf(top + 1), later = !here && !!grid && pageOf(block.top + 1) !== page;
  const paged = later && ['topBottom', 'left', 'right'].includes(String(a.wrap));
  let at = start;
  for (let n = doc.nodeAt(at); n && at !== pos && at < end && isFrame(n.type.name) && n.attrs.wrap !== 'inline'; n = doc.nodeAt(at)) at += n.nodeSize;
  if (here) at = pos;
  else if (later) {
    let lo = at, hi = end;
    while (lo < hi) {
      const mid = (lo + hi) >> 1, line = coordsAt(view, mid);
      if (paged ? pageOf(line.top + 1) >= page : line.bottom > top + 1) hi = mid; else lo = mid + 1;
    }
    // Before that line where a band stands less than one down the page, else behind its first word:
    // inside the word WebKit would set the letters before it on the page before.
    if (paged && lo < end && (a.wrap !== 'topBottom' || top - (grid!.contentTopOf(page) - origin) * zoom >= lineOf(block.el) * zoom)) {
      let w = lo;
      for (let n = doc.nodeAt(w); n?.isText && w < end && w < lo + 60 && !/\s/.test(doc.textBetween(w, w + 1)); n = doc.nodeAt(w)) w++;
      lo = w < end && doc.nodeAt(w)?.isText && w < lo + 60 ? w + 1 : lo + 1;
    }
    at = pos >= start && pos < end && Math.abs(lo - pos) <= 1 ? pos : lo;
  }
  const fit = frameFit(el), turn = Math.max(0, now.height - rotor.offsetHeight * zoom * fit) / 2;
  const from = paged ? (grid!.contentTopOf(page) - origin) * zoom : block.top, rise = paged ? 0 : bandRise(block.el);
  // The column's left edge and the room a frame has in it; within them it follows the pointer.
  const cs = getComputedStyle(home), room = Math.max(0, shownRoomPx(home) - now.width / zoom);
  const edge = home.getBoundingClientRect().left + (parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft)) * zoom;
  const moves = (across || !home.contains(el)) && !(!room && home.closest('.paper[data-phone-flow]'));
  const x = clamp((to.left - edge) / zoom, 0, room), side = moves ? xAt(node, a, x / fit, room / fit, !!picked) : {};
  // Its scale goes with how far it reaches, and its offsets with its scale.
  const reach = Number(el.style.getPropertyValue('--frame-w')), out = (x: unknown) => Math.max(0, (Number(x) || 0) * 96 / 2.54);
  const wide = reach + out(side.wrapOffset === undefined ? a.wrapOffset : side.wrapOffset) - out(a.wrapOffset);
  const drawn = fit < 1 ? Math.min(1, (fit * reach) / wide) : 1;
  const y = Math.max(0, (top + turn - from) / zoom / drawn + rise);
  // Back where its alignment has it a frame keeps that; anywhere else it stands by its offset alone.
  const held = paged && a.wrapFromBody === true && typeof a.wrapOffsetY === 'number' && Math.abs(cm(y) + liftCm(el) - a.wrapOffsetY) < 0.03;
  const attrs = { ...a, ...side,
    wrapOffsetY: held ? a.wrapOffsetY : Math.round(cm(y) * 1000) / 1000, wrapFromPage: false, wrapFromBody: paged, wrapFromCarrier: false };
  return { at, attrs, left: moves ? edge + x * zoom : to.left, top: from + (y - rise) * drawn * zoom - turn };
}

// The side of the column the frame's middle lies on (its gaps swap with it) and its x there, flush
// within 4px; a band's x along its band, centred within 4px of the middle. A side `picked`
// holds, flush where the frame's middle lies on the other one.
function xAt(node: PMNode, a: Record<string, unknown>, x: number, room: number, picked: boolean): Record<string, unknown> {
  const mid = Math.abs(x - room / 2) < 4;
  // Without an x a picture's band is centred, a box's stands at the left.
  if (a.wrap === 'topBottom') return { wrapAlign: mid && node.type.name === 'textBox' ? 'center' : null, wrapOffset: mid ? null : cm(x) };
  const side = x < room / 2 ? 'left' : 'right', d = a.wrapDist as { left: number; right: number } | null;
  if (picked && side !== a.wrap) return { wrap: a.wrap, wrapAlign: null, wrapOffset: null };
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

// Gives the frame at `pos` the landing's anchor and attributes; its new position. With `whole`
// a paragraph holding it alone goes with it, with `select` the selection too.
function putFrame(view: EditorView, pos: number, { at, attrs }: Landing, group: object | undefined, first: boolean, copy = false, whole = false, select = true): number {
  const node = view.state.doc.nodeAt(pos)!;
  let tr = view.state.tr, made = node.type.create(attrs, node.content, node.marks);
  // leadBandsPlugin may set it behind another frame: it is found again by the node in the document.
  if (at === pos && !copy) made = (tr = atomAttrTr(view.state, pos, attrs, node.marks)).doc.nodeAt(pos)!;
  else {
    const $pos = tr.doc.resolve(pos), alone = whole && $pos.parent.childCount === 1 && $pos.node(-1).childCount > 1;
    if (alone) tr.delete($pos.before(), $pos.after());
    else if (!copy) tr.delete(pos, pos + node.nodeSize);
    if (!copy) tr.setMeta(MOVING, true);
    pos = tr.mapping.map(at);
    tr.insert(pos, made);
    if (select) tr.setSelection(NodeSelection.create(tr.doc, pos));
  }
  if (first) closeGroup(tr);
  if (group) tr.setMeta('composition', group);
  view.dispatch(tr.setMeta(FRAME_PLACED, true));
  return placeOf(view.state.doc, made, pos);
}

/** Wraps the free frame at `pos` by `mode` (`set`), landing it where it shows; `group` is the
 *  history's, `whole` as putFrame's. A selection elsewhere stays. Its new position. */
export function landWrapped(view: EditorView, pos: number, mode: WrapMode, set: (place?: Record<string, unknown>) => void, group: object | undefined, whole: boolean): number {
  const { from, to: end } = view.state.selection, select = from >= pos && end <= pos + (view.state.doc.nodeAt(pos)?.nodeSize ?? 0);
  const host = view.dom.getBoundingClientRect(), r = outlineOf(view.nodeDOM(pos) as HTMLElement).getBoundingClientRect(), z = drawnZoom(view.dom);
  const to = { left: (r.left - host.left) / z, top: (r.top - host.top) / z };
  // Read while the frame takes no room: the text above its place stays as it is then.
  const first = inColumns(view, r, pos) ? null : landingAt(view, pos, r, true, { picked: mode });
  // Counted from the page it keeps its anchor meanwhile (leadBandsPlugin).
  if (first) {
    const { wrap, wrapAlign, wrapOffset, wrapOffsetY, wrapFromPage, wrapFromBody, wrapFromCarrier } = first.attrs;
    set({ wrapFromBody: true });
    const node = view.state.doc.nodeAt(pos);
    if (!node) return pos;
    pos = putFrame(view, pos, { ...first, attrs: { ...node.attrs, wrap, wrapAlign, wrapOffset, wrapOffsetY, wrapFromPage, wrapFromBody, wrapFromCarrier } }, group, false, false, whole, select);
    if (mode === 'topBottom') return pos;
    whole = false;
  } else set();
  for (let i = 0; i < 4; i++) {
    const h = view.dom.getBoundingClientRect(), zoom = drawnZoom(view.dom), node = view.state.doc.nodeAt(pos);
    if (!node) return pos;
    const at = { left: h.left + to.left * zoom, top: h.top + to.top * zoom };
    const land = inColumns(view, at, pos) ? lineAt(view, pos, at) : landingAt(view, pos, at, true, { picked: node.attrs.wrap });
    if (!land || (land.at === pos && sameAttrs(node.attrs, land.attrs))) return pos;
    pos = putFrame(view, pos, land, group, false, false, whole && !i, select);
  }
  return pos;
}

/** Hangs the wrapped frame at `pos`, given another size, from the text its outline's top lies in where
 *  its own anchor cannot hold it there (`top`, px in the editor). Recorded, that is a move, whose struck
 *  original keeps the attributes it had before (`was`). */
export function landHeld(view: EditorView, pos: number, top: number, group: object, was: Record<string, unknown>): void {
  let fresh = recordChanges();
  for (let i = 0; i < 4; i++) {
    const el = view.nodeDOM(pos), zoom = drawnZoom(view.dom);
    if (!(el instanceof HTMLElement)) return;
    const r = outlineOf(el).getBoundingClientRect(), to = { left: r.left, top: view.dom.getBoundingClientRect().top + top * zoom };
    if (Math.abs(r.top - to.top) < zoom || inColumns(view, r, pos)) return;
    const land = landingAt(view, pos, to, false);
    if (!land || (land.at === pos && sameAttrs(view.state.doc.nodeAt(pos)!.attrs, land.attrs))) return;
    if (fresh && land.at !== pos) {
      view.dispatch(atomAttrTr(view.state, pos, was).setMeta('composition', group));
      fresh = false;
    }
    pos = putFrame(view, pos, land, group, false);
  }
}

/** How far (px) the top of the wrapped frame at `pos` may rise: to its page's text area, or to the
 *  top of the cell or box it is in. */
export function roomAbove(view: EditorView, pos: number): number {
  const el = view.nodeDOM(pos) as HTMLElement, dom = view.dom as HTMLElement, zoom = drawnZoom(dom);
  const home = el.closest<HTMLElement>(HOMES) ?? dom, r = outlineOf(el).getBoundingClientRect();
  const first = home.querySelector<HTMLElement>(BLOCKS)!.getBoundingClientRect().top;
  if (home !== dom || isPageless(view)) return (r.top - first) / zoom;
  const grid = readVerticalMargins(dom).grid, y = topInEditor(view, dom.firstElementChild as HTMLElement) + (r.top - dom.firstElementChild!.getBoundingClientRect().top) / zoom;
  return y - grid.contentTopOf(grid.pageAt(y + r.height / zoom / 2));
}

// A band dropped on another page moves the page breaks its place was read by: once the pages
// stand it is landed again at `to` (px in the editor), until it holds; then `done` with its
// position, or null where the document changed meanwhile.
function settleBand(view: EditorView, pos: number, to: Point, group: object, done: (pos: number | null) => void, left = 4): void {
  // At once, not after an edit's pause.
  view.dispatch(view.state.tr.setMeta('addToHistory', false).setMeta(FORCE_PAGE_RECALC, true));
  whenPaged(view, (same) => {
    if (!same) return done(null);
    const h = view.dom.getBoundingClientRect(), z = drawnZoom(view.dom), at = { left: h.left + to.left * z, top: h.top + to.top * z };
    const land = inColumns(view, at, pos) ? null : landingAt(view, pos, at, true), a = view.state.doc.nodeAt(pos)?.attrs;
    if (!land || !a || (land.at === pos && sameAttrs(a, land.attrs))) return done(pos);
    const next = putFrame(view, pos, land, group, false);
    if (left > 1) settleBand(view, next, to, group, done, left - 1);
    else done(next);
  });
}

// A frame beside another of its paragraph can stand lower than it was dropped (docs/architecture/frames.md,
// Overlapping side floats): what is saved is the height it shows at. True where that changed.
function keepShown(view: EditorView, pos: number, group: object): boolean {
  const a = view.state.doc.nodeAt(pos)?.attrs, el = view.nodeDOM(pos), dom = view.dom as HTMLElement;
  if (!a || !(el instanceof HTMLElement) || !el.parentElement || typeof a.wrapOffsetY !== 'number' || !['left', 'right', 'topBottom'].includes(a.wrap)) return false;
  const paged = a.wrapFromBody === true, block = el.parentElement;
  const grid = paged || isPageless(view) || el.closest(HOMES) ? null : readVerticalMargins(dom).grid;
  // On another page than its paragraph starts on, the gap between the pages is no offset.
  if (grid && grid.pageAt(topInEditor(view, el) + 1) !== grid.pageAt(topInEditor(view, block) + 1)) return false;
  const y = shownFloatY(view, el, paged ? 'margin' : 'paragraph') + (paged ? liftCm(el) : (bandRise(block) * 2.54) / 96);
  if (Math.abs(y - a.wrapOffsetY) <= 2.54 / 96) return false;
  putFrame(view, pos, { at: pos, left: 0, top: 0, attrs: { ...a, wrapOffsetY: Math.round(y * 1000) / 1000 } }, group, false);
  return true;
}

/** Drags the wrapped frame at `pos` by the mouse: the text makes room as it goes, the frame
 *  stays under the pointer and lands where it shows; one undo step, `copy` leaves the original. */
export function startWrappedDrag(event: MouseEvent, view: EditorView, pos: number, copy: boolean): void {
  event.preventDefault();
  event.stopPropagation();
  const el = view.nodeDOM(pos);
  if (!(el instanceof HTMLElement)) return;
  const win = el.ownerDocument.defaultView ?? window;
  const pane = el.closest<HTMLElement>('.editor');
  const r = outlineOf(el).getBoundingClientRect(), from = { x: event.clientX, y: event.clientY };
  const group = {}; // history merges transactions sharing a composition value
  const free = holdPaper(el), start = pane?.scrollTop ?? 0;
  let last = { ...from }, raf = 0, pinRaf = 0, first = true, shown: HTMLElement | null = null;
  // Held while others edit; each landing writes the frame anew, and deleted it ends the drag.
  const hold = () => new HeldNode(editorOf(view), pos, (theirs) => { stop(); free(); if (theirs) tellGone(); });
  let frame = hold();

  // How far the wheel or the pane's edge has moved the page under the pointer.
  const scrolled = (): number => (pane?.scrollTop ?? 0) - start;

  // Holds the drawn frame at `to` for as long as it is dragged: the text it was put in goes on
  // moving, and the frame with it, after the move that put it there.
  const pin = (to: Point): void => {
    win.cancelAnimationFrame(pinRaf);
    pinRaf = win.requestAnimationFrame(() => pin(to));
    const drawn = frame.pos === null ? null : view.nodeDOM(frame.pos);
    if (!(drawn instanceof HTMLElement)) return;
    shown = outlineOf(drawn);
    const b = shown.getBoundingClientRect(), zoom = drawnZoom(view.dom), dx = to.left - b.left, dy = to.top - b.top;
    if (Math.hypot(dx, dy) < 0.5) return;
    const [x = 0, y = 0] = shown.style.translate.split(' ').map((v) => parseFloat(v) || 0);
    shown.style.translate = `${x + dx / zoom / frameFit(drawn)}px ${y + dy / zoom / frameFit(drawn)}px`;
  };

  // One round to where the frame is held; `live` leaves out a move of less than a line.
  const round = (live: boolean): boolean => {
    if (frame.pos === null) return false;
    pos = frame.pos;
    const node = view.state.doc.nodeAt(pos)!;
    if (shown) shown.style.translate = '';
    const dx = last.x - from.x, dy = last.y - from.y + scrolled();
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
      frame.release();
      pos = putFrame(view, pos, land, group, first, copy);
      frame = hold();
      first = copy = false;
    }
    if (live) pin(land);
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
    if (pane.scrollTop !== was) raf = win.requestAnimationFrame(step);
  };
  let trusted = false;
  const scroll = (): void => { if (!raf) raf = win.requestAnimationFrame(step); };
  const move = (e: MouseEvent): void => {
    if (!e.buttons) { finish(); return; }
    last = { x: e.clientX, y: e.clientY };
    trusted = e.isTrusted;
    scroll();
  };
  // The text moves out of the way as the frame lands, so its place is counted again until it holds.
  const stop = (): void => {
    win.cancelAnimationFrame(raf);
    win.cancelAnimationFrame(pinRaf);
    win.removeEventListener('mousemove', move);
    win.removeEventListener('mouseup', finish);
    pane?.removeEventListener('scroll', scroll);
    frame.release();
  };
  const settled = (at: number | null): void => {
    if (at !== null && keepShown(view, at, group)) whenPaged(view, free);
    else free();
  };
  const finish = (): void => {
    if (view.isDestroyed) { stop(); return free(); }
    const h = view.dom.getBoundingClientRect(), z = drawnZoom(view.dom), dx = last.x - from.x, dy = last.y - from.y + scrolled();
    const held = { left: (r.left + (Math.abs(dx) >= Math.max(4, Math.min(16, Math.abs(dy) / 2)) ? dx : 0) - h.left) / z, top: (r.top + last.y - from.y - h.top) / z };
    win.cancelAnimationFrame(pinRaf);
    for (let i = 0; i < 4 && round(false); i++);
    if (shown) shown.style.translate = '';
    stop();
    if (frame.pos === null) return free();
    pos = frame.pos;
    const { state } = view;
    if (state.selection.from !== pos) view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, pos)));
    if (!first && state.doc.nodeAt(pos)!.attrs.wrap === 'topBottom' && !recordChanges()) settleBand(view, pos, held, group, settled);
    else if (first) free();
    else whenPaged(view, (same) => settled(same ? pos : null));
  };
  win.addEventListener('mousemove', move);
  win.addEventListener('mouseup', finish);
  pane?.addEventListener('scroll', scroll, { passive: true });
}
const EDGE_PX = 24;
const EDGE_STEP_PX = 8;
