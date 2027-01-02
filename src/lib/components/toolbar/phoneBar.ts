// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { stickyCover } from '../../editor/extensions/overlay';

// Where a table's, picture's or text box's bar and the arrow that opens it stand on a phone:
// off everything a finger drags there, and over as little else as its small pane allows.

/** A place on the screen, client px. */
export type Area = { left: number; top: number; right: number; bottom: number };

/** The arrow's height and width on touch; a finger may miss it by `REACH`. */
export const TAB_TOUCH = 28;
const REACH = 6;
const GAP = 6;

const area = (left: number, top: number, w: number, h: number): Area => ({ left, top, right: left + w, bottom: top + h });
const grown = (a: Area, by: number): Area => ({ left: a.left - by, top: a.top - by, right: a.right + by, bottom: a.bottom + by });
const hit = (a: Area, b: Area) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const shared = (a: Area, b: Area) => (hit(a, b) ? (Math.min(a.right, b.right) - Math.max(a.left, b.left)) * (Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) : 0);
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));

/** The part of the window on the screen: of a pinched page what shows, and not what the keyboard covers. */
export function shownWindow(): Area {
  const vv = window.visualViewport;
  return vv ? area(vv.offsetLeft, vv.offsetTop, vv.width, vv.height) : area(0, 0, innerWidth, innerHeight);
}

/** The part of the pane that shows, under its sticky ruler. */
export function shownPane(pane: HTMLElement): Area {
  const r = pane.getBoundingClientRect();
  const left = r.left + pane.clientLeft, top = r.top + stickyCover(pane);
  const seen = shownWindow();
  return { left: Math.max(left, seen.left), top: Math.max(top, seen.top), right: Math.min(left + pane.clientWidth, seen.right), bottom: Math.min(r.top + pane.clientHeight, seen.bottom) };
}

/** What a finger drags in the pane: a table's grips and handles, a frame's corners and turning grip. */
export function fingerGrips(pane: HTMLElement): Area[] {
  return [...pane.querySelectorAll('.table-touch-grip, .table-move-handle, .table-scale-handle, .image-resize-handle, .image-rotate-handle')]
    .map((el) => el.getBoundingClientRect()).filter((r) => r.width && r.height).map((r) => grown(r, 3));
}

/** How much of `a` lies on letters, 0 to 1. */
function onText(a: Area, known: Map<Element, DOMRect[]>): number {
  const size = a.right - a.left, blocks = new Set<Element>();
  for (const x of [1, size / 2, size - 1]) for (const y of [size / 4, size * 3 / 4]) {
    for (const el of document.elementsFromPoint(a.left + x, a.top + y)) if (el.matches('.tiptap :is(p, h1, h2, h3, h4, h5, h6, pre)')) blocks.add(el);
  }
  let sum = 0;
  for (const el of blocks) {
    if (!known.has(el)) {
      const rects: DOMRect[] = [], walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), range = document.createRange();
      for (let n = walk.nextNode(); n; n = walk.nextNode()) { range.selectNodeContents(n); rects.push(...range.getClientRects()); }
      known.set(el, rects);
    }
    for (const r of known.get(el)!) sum += shared(a, r);
  }
  return Math.min(1, sum / size ** 2);
}

/** The arrow's place: beside the object, above or under it, else on its edge where no text is.
 *  Null where the object is scrolled out of sight. */
export function phoneTab(object: Area, rtl: boolean, size: number, pane: Area, avoid: Area[]): Area | null {
  const o = { left: Math.max(object.left, pane.left), top: Math.max(object.top, pane.top), right: Math.min(object.right, pane.right), bottom: Math.min(object.bottom, pane.bottom) };
  if (o.right <= o.left || o.bottom <= o.top) return null;
  const end = (from: number) => (rtl ? o.left + from : o.right - size - from);
  // The second step out is past the reach of a low frame's own handles.
  const beside = [8, 22].flatMap((by) => [end(-size - by), rtl ? o.right + by : o.left - size - by]);
  const along = [end(0), end(size + GAP), end(2 * (size + GAP)), (o.left + o.right - size) / 2 + size + GAP];
  const down = [o.top + 2, o.top + size, (o.top + o.bottom - size) / 2, o.bottom - size - 2];
  const spots: [number, number][] = [
    ...beside.flatMap((x) => down.map((y): [number, number] => [x, y])),
    ...[object.top - size - GAP, object.bottom + GAP].flatMap((y) => along.map((x): [number, number] => [x, y])),
  ];
  const seen = grown(pane, -2);
  const inside = [end(-size), ...along].flatMap((x) => down.map((y): [number, number] =>
    [clamp(x, seen.left, seen.right - size), clamp(y, seen.top, seen.bottom - size)]));
  const known = new Map<Element, DOMRect[]>();
  let best: Area | null = null, least = Infinity;
  for (const [x, y] of [...spots.filter(([x, y]) => x >= seen.left && y >= seen.top && x + size <= seen.right && y + size <= seen.bottom), ...inside]) {
    const at = area(x, y, size, size);
    const cost = 10 * avoid.filter((a) => hit(a, grown(at, REACH))).length + onText(at, known);
    if (cost < least) [best, least] = [at, cost];
    if (!cost) break;
  }
  return best;
}

/** The open bar's place: off the arrows, which close it, and the grips, then off the caret, then off the object. */
export function phoneBar(w: number, h: number, object: Area, pane: Area, grips: Area[], tabs: Area[], caret: Area | null): Area {
  const seen = grown(pane, -2), low = Math.max(seen.top, seen.bottom - h);
  const xs = [object.left, pane.left + 8, pane.right - 8 - w].map((x) => clamp(x, pane.left + 8, Math.max(pane.left + 8, pane.right - 8 - w)));
  const ys = [object.top - GAP - h, object.bottom + GAP].filter((y) => y >= seen.top && y <= low);
  for (let y = seen.top; y < low; y += 4) ys.push(y);
  ys.push(low);
  let best = area(xs[0], low, w, h), least = Infinity;
  for (const y of ys) for (const x of xs) {
    const at = area(x, y, w, h);
    const away = Math.max(object.top - at.bottom, at.top - object.bottom, 0);
    const cost = 1e8 * tabs.filter((a) => hit(a, at)).length + 1e6 * grips.filter((a) => hit(a, at)).length + (caret && hit(caret, at) ? 1e5 : 0) + 10 * shared(at, object) / w + away;
    if (cost < least) [best, least] = [at, cost];
  }
  return best;
}
