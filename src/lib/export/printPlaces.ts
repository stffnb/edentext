// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Places the frames out of the text line on the vector PDF's print page. Their node views
// have worked every place out as the wrapper's own styles, relative to the anchor's line, so
// the static copy takes those over and holds them where the engine breaks pages elsewhere.

import type { MarginFrames } from './printZones';
import { memberOf, readVerticalMargins } from '../editor/extensions/pageBreaks';
import { sectionOpenerEl } from '../utils/sectionOpener';
import { drawnZoom } from '../utils/zoom';

type El = HTMLElement;

/** Stands in the line for a text box that is written after its paragraph (`hoistTextBoxes`). */
export const BOX_SPOT = 'data:,text-box';
const spotsOf = (root: ParentNode) => Array.from(root.querySelectorAll<El>(`img[src="${BOX_SPOT}"]`));

// Each box's stand-in. A line's stand-ins stand before its boxes and what those hold, so
// both pair up in order only among the ones in the same box.
function boxSpots(host: ParentNode, boxes: El[]): Map<El, El> {
  const outer = (el: El) => el.parentElement?.closest<El>('div[data-textbox]') ?? null;
  const left = new Map<El | null, El[]>();
  for (const s of spotsOf(host)) left.set(outer(s), [...(left.get(outer(s)) ?? []), s]);
  return new Map(boxes.flatMap((b) => { const s = left.get(outer(b))?.shift(); return s ? [[b, s] as const] : []; }));
}

/** The BR an empty paragraph's line stands on, named as the page's, which the page's rules go by. */
export function emptyLine(): HTMLElement {
  const br = document.createElement('br');
  br.className = 'ProseMirror-trailingBreak';
  return br;
}

/** Takes the boxes' stand-ins out: each box prints as a block after its paragraph. */
export function dropBoxSpots(host: ParentNode): void {
  boxSpots(host, Array.from(host.querySelectorAll<El>('div[data-textbox]'))).forEach(dropSpot);
}

function dropSpot(spot: El, box: El): void {
  const line = spot.parentElement;
  spot.remove();
  if (!line || line.firstChild) return;
  line.appendChild(emptyLine());
  if (box.dataset.wrap || box.dataset.shape === 'line') return;
  // The box alone was the paragraph's line: it takes its place, space and alignment.
  const { marginBottom, textAlign } = line.style;
  line.style.cssText += ';height:0;min-height:0;margin-bottom:0';
  if (marginBottom) box.style.marginBottom = marginBottom;
  if (/center|right|end/.test(textAlign)) box.style.marginLeft = 'auto';
  if (textAlign === 'center') box.style.marginRight = 'auto';
}

/** The editor's text, whose layout the print page takes over. */
export const livePage = () => document.querySelector<El>('.paper .tiptap-host:not([data-split-pane]) > .tiptap');

/** The page each section ends on in the editor, the first one's at 0. */
export function sectionEndPages(): number[] {
  const live = livePage();
  if (!live) return [];
  const base = live.getBoundingClientRect(), k = drawnZoom(live), { grid } = readVerticalMargins(live);
  const ends = [1];
  for (const el of Array.from(live.children) as El[]) {
    if (el.classList.contains('ProseMirror-widget')) continue;
    if (sectionOpenerEl(el)) ends.push(ends[ends.length - 1]);
    const r = el.getBoundingClientRect();
    if (r.height) ends[ends.length - 1] = grid.pageAt((r.bottom - base.top) / k - 1);
  }
  return ends;
}

/** The blank pages the editor puts before a section that opens on a right or left page. */
export function blankPages(): Set<number> {
  const sheets = Array.from(livePage()?.closest('.paper')?.querySelectorAll('.page-sheet') ?? []);
  return new Set(sheets.flatMap((s, i) => (s.classList.contains('blank') ? [i + 1] : [])));
}

/** What a page aligned other than at the top moves each of its blocks down by (`pb-valign`), its
 *  boxes along with it. Returns what sets it, once nothing is measured any more. */
export function takePageShifts(host: El): () => void {
  const live = livePage(), moved: [El, string][] = [];
  if (!live?.querySelector(':scope > .pb-valign')) return () => {};
  const blocks = (Array.from(live.children) as El[]).filter((el) => !el.classList.contains('ProseMirror-widget'));
  let at = -1;
  for (const copy of Array.from(host.children) as El[]) {
    if (!copy.matches('[data-textbox]')) at++;
    const down = blocks[at]?.style.getPropertyValue('--pb-valign');
    if (down) moved.push([copy, down]);
  }
  if (at !== blocks.length - 1) return () => {};
  return () => moved.forEach(([el, down]) => {
    // A box that stands in its paragraph by now moves with that.
    if (el.parentElement?.closest('.pb-valign')) return;
    el.classList.add('pb-valign');
    el.style.setProperty('--pb-valign', down);
  });
}

/** Writes the page number and count each field in the text shows in the editor. */
export function takePageFields(host: El): void {
  const fields = (root: El | null) => Array.from(root?.querySelectorAll<El>('[data-page-field]') ?? []);
  const live = fields(livePage()), copies = fields(host);
  if (live.length === copies.length) copies.forEach((f, i) => { f.textContent = live[i].textContent; });
}

const FRAME = '.image-node, .textbox-node';
const BLOCK = 'p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10';
const isGroup = (el: Element) => el.classList.contains('frame-group');
const inMembers = (el: Element) => !!el.parentElement?.closest('.frame-members');

// The live frames in the order the static page writes them: a group out of the flow only as
// its members, one in the line after them, a wrapped one before them (`dissolveGroup`).
function liveFrames(live: El): El[] {
  return Array.from(live.querySelectorAll<El>(FRAME)).flatMap((el) => {
    if (!el.getClientRects().length || inMembers(el)) return [];
    if (!isGroup(el)) return [el];
    const members = Array.from(el.querySelectorAll<El>(FRAME));
    if (getComputedStyle(el).position === 'absolute') return members;
    return el.dataset.wrap ? [el, ...members] : [...members, el];
  });
}

const ROTORS = ':scope > :is(.image-rotor, .textbox-rotor), .frame-members :is(.image-rotor, .textbox-rotor)';
// What a line without the editor's ¶ can stand lower on the print page, px.
const SLACK = 6;

// Whether a line holds nothing but what `of` names, a link's own content counting.
const holdsOnly = (line: Node, of: string): boolean => Array.from(line.childNodes).every((n) => n instanceof HTMLElement
  && (n.matches(of) ? n.style.display !== 'inline-block' : n.matches('a, span') && !!n.firstChild && holdsOnly(n, of)));

// The engine gives a link the boxes of its line alone, none to one holding a frame out of it: its own box then.
const linkOf = (link: Element, name: string): El => {
  const a = link.cloneNode(false) as El;
  a.removeAttribute('id');
  a.className = name;
  return a;
};
const linkFrame = (w: El): void => {
  const link = w.closest('a[href]');
  if (!link || !holdsOnly(link, '.print-frame')) return;
  w.append(linkOf(link, 'print-link'));
  link.before(w);
  if (!link.firstChild) link.remove();
};

const CLEAR_GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
// What a frame drawn in the margins says, for the tagged text: the alt text, else its words and links, each
// on a picture of one clear pixel out of the flow. The engine tags only what it paints.
function spoken(mark: El): El[] {
  const said: { text: string; link: Element | null; block: Element | null }[] = [];
  const say = (text: string, at: Element) => {
    const link = at.closest('a[href]'), block = at.closest(BLOCK), last = said.at(-1);
    if (last && last.link === link) last.text += (last.block === block ? '' : ' ') + text;
    else said.push({ text, link, block });
    said.at(-1)!.block = block;
  };
  const alt = mark.getAttribute(mark.matches('img') ? 'alt' : 'aria-label') ?? '';
  if (alt || mark.matches('img')) say(alt, mark);
  else for (const walker = document.createTreeWalker(mark, NodeFilter.SHOW_ALL); walker.nextNode();) {
    const n = walker.currentNode;
    if (n instanceof HTMLImageElement) say(n.alt, n);
    else if (n instanceof Text && !n.parentElement!.closest('[aria-hidden="true"], annotation, style')) say(n.data, n.parentElement!);
  }
  return said.filter(({ text, link }) => text.trim() || link).map(({ text, link }) => {
    const img = document.createElement('img');
    img.src = CLEAR_GIF;
    img.alt = text.replace(/\s+/g, ' ').trim();
    img.className = 'print-spoken';
    if (!link) return img;
    const a = linkOf(link, 'print-spoken');
    a.append(img);
    return a;
  });
}

/** Puts every frame the text runs round, over or under and every text box where the page shows it; false
 *  where there is none, or the page's frames are not the document's. `edge`: how far right
 *  (px from the sheet's left) a page prints; what reaches further would shrink every page.
 *  `margin` draws what stands in a page's top or bottom margin, `barred` pages aside. */
export function placeFrames(host: El, edge?: (page: number) => number, margin?: { draw: MarginFrames['draw']; barred: Set<number> }): boolean {
  const live = livePage();
  const boxes = Array.from(host.querySelectorAll<El>('div[data-textbox]'));
  const spots = boxSpots(host, boxes);
  // In document order, a box where it stood in the line, its own pictures after it.
  const byspot = new Map([...spots].map(([b, s]) => [s, b]));
  const inOrder = (root: El): El[] => Array.from(root.querySelectorAll<El>('img, div[data-textbox]')).flatMap((el) => {
    const outer = el.parentElement?.closest<El>('div[data-textbox]') ?? null;
    if (outer !== (root === host ? null : root) || spots.has(el)) return [];
    const box = byspot.get(el) ?? (el.matches('div') ? el : null);
    // The page has no place for a hidden frame (`liveFrames`).
    if ((box ?? el).style.display === 'none') return [];
    return box ? [box, ...inOrder(box)] : [el];
  });
  const from = live?.querySelector(edge || host.querySelector('img[data-rotation]') ? FRAME : `.textbox-node, .image-node:is([data-wrap], [data-anchor-page], .frame-group, [data-frame-cut])`) ? liveFrames(live) : [];
  const to = from.length ? inOrder(host) : [];
  if (!live || !from.length || from.length !== to.length
    || from.some((el, i) => el.classList.contains('textbox-node') !== to[i].matches('div'))) {
    dropBoxSpots(host);
    return false;
  }

  const base = live.getBoundingClientRect(), k = drawnZoom(live);
  const grid = readVerticalMargins(live).grid;
  const topOf = (el: Element) => (el.getBoundingClientRect().top - base.top) / k;
  const pageText = grid.contentBottomOf(1) - grid.contentTopOf(1);
  const px = (v: number) => `${Math.round(v * 100) / 100 || 0}px`;

  // How far a frame moves to stay out of the top and bottom margin, which the engine cuts.
  const inText = (el: El): number => {
    if (bandsOf(el)) return 0;
    const y = topOf(el), h = el.offsetHeight, page = grid.pageAt(y + h / 2);
    const lo = Math.round(grid.contentTopOf(page) - y), hi = Math.round(grid.contentBottomOf(page) - y - h);
    return lo > hi ? 0 : Math.max(lo, hi < 0 ? hi - SLACK : 0);
  };
  // Whether a frame lies in the top or bottom margin, less than a line in the text's area.
  const inMargin = (el: El): boolean => {
    const y = topOf(el), h = el.offsetHeight, page = grid.pageAt(y + h / 2);
    return h > 0 && (y >= grid.contentBottomOf(page) - SLACK || y + h <= grid.contentTopOf(page) + SLACK);
  };
  const sheets = edge ? Array.from(live.closest('.paper')!.querySelectorAll<El>('.page-sheet'), (e) => e.getBoundingClientRect()) : [];
  // What of a frame shows in its page's top or bottom margin is drawn with its zones, as the engine cuts
  // it out of the text's area: 'all' of it, or 'some', the rest staying in the text, cut. Null where nothing does.
  const inBands = new Map<El, 'all' | 'some' | null>();
  const bandsOf = (el: El): 'all' | 'some' | null => {
    if (!inBands.has(el)) inBands.set(el, takeBands(el));
    return inBands.get(el)!;
  };
  const takeBands = (el: El): 'all' | 'some' | null => {
    if (!margin || !el.offsetHeight || inMembers(el) || el.dataset.frameCut !== undefined || el.parentElement!.closest('.textbox-node')
      || getComputedStyle(el).display === 'inline-block' && !el.dataset.wrap) return null;
    const y = topOf(el), page = grid.pageAt(y + el.offsetHeight / 2), sheet = sheets[page - 1];
    if (!sheet || margin.barred.has(page)) return null;
    const rects = [el, ...el.querySelectorAll(ROTORS)].map((e) => e.getBoundingClientRect()).filter((r) => r.height);
    const [top, bottom] = [Math.min(...rects.map((r) => r.top)), Math.max(...rects.map((r) => r.bottom))].map((v) => (v - base.top) / k);
    const [lo, hi] = [grid.contentTopOf(page), grid.contentBottomOf(page)], at = (v: number) => v - (sheet.top - base.top) / k, high = sheet.height / k;
    if (top >= lo - 1 && bottom <= hi + 1) return null;
    const all = bottom <= lo + SLACK || top >= hi - SLACK;
    margin.draw(el, page, all ? [[0, high]] : ([[0, at(lo) + SLACK], [at(hi) - SLACK, high]] as [number, number][]).filter((_, i) => (i ? bottom > hi : top < lo)));
    return all ? 'all' : 'some';
  };
  // How far a box draws past its wrapper (turned, a callout's tail, a shadow): the engine cuts
  // an object at its edge, whatever its overflow, so that grows by it, its margins shrinking.
  // One cut at the text's edge does so as a picture too. Gives how far the wrapper then begins above the frame.
  const makeRoom = (w: El, el: El, inner: El): number => {
    if (!w.matches('object') && bandsOf(el) !== 'some') return 0;
    const own = el.getBoundingClientRect(), rotor = el.querySelector<El>(':scope > :is(.textbox-rotor, .image-rotor)');
    let cast = 0;
    try { const s = JSON.parse(inner.dataset.shadow ?? 'null'); if (s) cast = Math.abs(s.x) + Math.abs(s.y) + 3 * (s.blur || 0) + 4; } catch { /* none */ }
    cast += Number(inner.dataset.glow) || 0;
    let [x, y] = [0, 0];
    for (const p of rotor ? [rotor, ...rotor.querySelectorAll(':scope > svg *')] : []) {
      const r = p.getBoundingClientRect(), line = p instanceof SVGElement ? parseFloat(getComputedStyle(p).strokeWidth) || 0 : 0;
      if (!r.width && !r.height) continue;
      x = Math.max(x, (own.left - r.left) / k + line, (r.right - own.right) / k + line);
      y = Math.max(y, (own.top - r.top) / k + line, (r.bottom - own.bottom) / k + line);
    }
    const [dx, dy] = [x, y].map((v) => (v + cast > 0.5 ? Math.ceil(v + cast) : 0)), s = w.style;
    if (!dx && !dy) return 0;
    s.width = px(el.offsetWidth + 2 * dx);
    // Not past the page's text: what reaches over its end would print on the next page.
    const y0 = topOf(el), page = grid.pageAt(y0 + el.offsetHeight / 2), centred = inner.style.top === '50%';
    const up = centred ? dy : Math.min(dy, Math.max(0, y0 - grid.contentTopOf(page)));
    const down = centred ? dy : Math.min(dy, Math.max(0, grid.contentBottomOf(page) - y0 - el.offsetHeight));
    s.height = px(el.offsetHeight + up + down);
    s.margin = [[s.marginTop, up], [s.marginRight, dx], [s.marginBottom, down], [s.marginLeft, dx]].map(([m, d]) => px(parseFloat(m as string) - (d as number))).join(' ');
    if (!centred) inner.style.top = px(up);
    if (inner.style.left !== '50%') inner.style.left = `calc(${inner.style.left} + ${dx}px)`;
    return up;
  };
  // A copy of the wrapper, holding `inner` as its rotor does. An object is the one inline
  // element whose blocks do not close the paragraph around it.
  const wrapperOf = (el: El, inner: El | null): El => {
    const out = document.createElement(inner?.matches('img') ? 'span' : 'object');
    const cs = getComputedStyle(el), s = out.style;
    // One cut off at its page's text area (cutTallFrames) ends with it below its paragraph's first line too.
    const whole = el.dataset.frameCut === undefined, y = topOf(el);
    const high = whole ? el.offsetHeight : Math.min(el.offsetHeight, grid.contentBottomOf(grid.pageAt(y + 1)) - y);
    let move = !whole || inMembers(el) || cs.display === 'inline-block' ? 0 : inText(el);
    // What takes it off its lines' shift (editor.css --line-shift), which the copy's rules know only on the page.
    const shift = cs.position === 'relative' ? parseFloat(cs.top) || 0 : 0;
    out.className = 'print-frame';
    // Its lines are the page's (printWrap.ts), as long as it stands at their height.
    if (el.hasAttribute('data-wrap-both') && !move) out.setAttribute('data-wrap-both', '');
    s.width = el.style.width;
    s.height = px(high);
    // A wrapped frame stands over the blocks after its own, whose rules and shading run under it (editor.css).
    s.zIndex = el.style.zIndex || (el.dataset.wrap ? '1' : '');
    // A box's wrapper is a block, whose place out of the flow is the line's start, not the text's end.
    if (cs.position === 'absolute' || (cs.float !== 'none' && inMargin(el))) {
      s.position = 'absolute';
      if (el.matches('div')) s.display = 'block';
      // Moved into the text's area, which it stands beside on the page, it runs under the text.
      if (cs.position !== 'absolute') s.zIndex = '-1';
      move += shift;
    }
    else if (cs.float !== 'none') { s.cssFloat = cs.float; s.clear = cs.clear; }
    else { s.display = 'inline-block'; s.verticalAlign = cs.verticalAlign; }
    if (shift && s.position !== 'absolute') s.top = `${shift}px`;
    s.margin = [parseFloat(cs.marginTop) + move, ...[cs.marginRight, cs.marginBottom, cs.marginLeft].map(parseFloat)].map(px).join(' ');
    s.shapeOutside = el.style.shapeOutside.replace(/inset\(([\d.]+)px/, (_, v) => `inset(${Math.max(0, +v + move)}px`);
    if (inner) {
      const turn = inner.style.transform;
      inner.style.position = 'absolute';
      // Centred as its rotor only when turned: before the transform it stands half a height
      // lower, where the page's end would break it.
      inner.style.top = turn ? '50%' : '0px';
      if (turn && el.offsetHeight <= pageText) s.contain = 'size';
      inner.style.left = el.querySelector<El>(':scope > :is(.image-rotor, .textbox-rotor)')?.style.left || '50%';
      inner.style.transform = turn ? `translate(-50%, -50%) ${turn}` : 'translateX(-50%)';
      out.appendChild(inner);
    }
    if (!whole) {
      s.overflow = 'clip';
      s.breakInside = 'avoid';
      if (inner?.style.top === '50%') inner.style.top = el.style.getPropertyValue('--frame-mid');
      if (inner?.matches('div')) { inner.style.height = px(high); inner.style.minHeight = '0'; inner.style.overflow = 'hidden'; }
    }
    return out;
  };
  // A frame bound to a page hangs on the first block starting there, wherever its own
  // paragraph is; without one it stays with that paragraph.
  const blocks = (root: El) => (Array.from(root.children) as El[]).filter((b) => b.matches(BLOCK));
  const liveBlocks = blocks(live), copies = blocks(host);
  const onPage = (el: El, w: El, line: El, page = Number(el.dataset.anchorPage)): void => {
    let ref = el.parentElement!.closest<El>(BLOCK)!, copy = line;
    if (liveBlocks.length === copies.length) {
      const n = liveBlocks.findIndex((b) => b.offsetHeight > 0 && grid.pageAt(topOf(b)) === page);
      if (n >= 0) [ref, copy] = [liveBlocks[n], copies[n]];
    }
    const cs = getComputedStyle(ref), r = ref.getBoundingClientRect(), f = el.getBoundingClientRect();
    w.style.display = 'block';
    w.style.margin = `${px((f.top - r.top) / k - parseFloat(cs.paddingTop) + inText(el))} 0 0 ${px((f.left - r.left) / k - parseFloat(cs.paddingLeft))}`;
    linkFrame(w);
    copy.prepend(w);
  };

  // In columns the editor moves a frame out of the flow by a transform (pageBreaks.ts, moveFrame), as a
  // margin past the column's foot takes it to another one; so does the copy, in a holder of 1px
  // (none would stand at the foot of the column before), whose place the columns' balance does not feel.
  const sink = (el: El, w: El): void => {
    const down = getComputedStyle(el).position === 'absolute' ? new DOMMatrix(getComputedStyle(el).transform).m42 : 0;
    if (!down || !w.closest('.columns-node')) return;
    const holder = document.createElement('span');
    holder.className = 'print-frame';
    Object.assign(holder.style, { position: 'absolute', display: 'block', width: '0', height: '1px', zIndex: w.style.zIndex });
    w.style.transform = `translateY(${px(down)})`;
    w.replaceWith(holder);
    holder.append(w);
  };

  // The page a frame shows on where that is not the one its line stands on, 0 otherwise. One the
  // editor has lifted out of its columns (`data-off-column`) has no place by its line.
  const shownApart = (el: El): number => {
    const cs = getComputedStyle(el), y = topOf(el), page = grid.pageAt(y + el.offsetHeight / 2);
    if (el.dataset.offColumn != null) return page;
    return cs.position === 'absolute' && grid.pageAt(y - (parseFloat(cs.marginTop) || 0) + 1) !== page ? page : 0;
  };

  // Cuts a frame's copy where the page ends, its place in the text staying as wide: one
  // higher than the page's text would go on across the pages beside it.
  const beyond = (el: El, page: number): number => (edge ? (el.getBoundingClientRect().right - (sheets[page - 1]?.left ?? base.left)) / k - edge(page) : -Infinity);
  const cut = (el: El, w: El, grown = 0): number => {
    const y = topOf(el), h = el.offsetHeight, page = grid.pageAt(y + h / 2), [top, bottom] = [grid.contentTopOf(page), grid.contentBottomOf(page)];
    const s = w.style, W = el.getBoundingClientRect().width / k, wide = parseFloat(s.width) || W, high = parseFloat(s.height);
    // The copy's room beyond the frame (`makeRoom`) goes with it.
    const tall = h > bottom - top || bandsOf(el) === 'some', from = y - grown, up = tall ? top - from + SLACK : 0, down = tall ? from + high - bottom + SLACK : 0;
    const across = beyond(el, page) + (wide - W) / 2;
    const inner = w.firstElementChild as El | null;
    if (across > 0.5) {
      // Centred by its left where it can be: the engine counts what a transform moves as past the page, cut or not.
      const plain = inner?.style.transform === 'translateX(-50%)' && Math.abs(parseFloat(inner.style.width) - W) < 0.5;
      if (plain) inner.style.transform = '';
      if (inner?.style.left.includes('50%')) inner.style.left = inner.style.left.replace('50%', px(plain ? 0 : W / 2));
      s.width = px(Math.max(0, wide - across));
      // Out of the flow it holds no place, which would reach past the page too.
      if (s.position !== 'absolute') s.marginRight = px((parseFloat(s.marginRight) || 0) + Math.min(across, wide));
      else if (across >= wide - 0.5) s.display = 'none';
      s.overflowX = 'clip';
    }
    if (up > SLACK || down > 0.5) {
      const [a, b] = [up > SLACK ? up : 0, Math.max(0, down)];
      if (inner) inner.style.top = px((inner.style.top === '50%' ? high / 2 : parseFloat(inner.style.top)) - a);
      s.height = px(Math.max(0, high - a - b));
      s.marginTop = px((parseFloat(s.marginTop) || 0) + a);
      s.overflowY = 'clip';
      return a;
    }
    return 0;
  };

  const groups = new Map<El, El>(), cuts = new Map<El, number>();
  let placed = false;
  from.forEach((el, i) => {
    const mark = to[i], spot = spots.get(mark) ?? mark, line = spot.parentElement!.closest<El>(BLOCK) ?? spot.parentElement!;
    const group = isGroup(el) ? el : inMembers(el) ? el.parentElement!.closest<El>('.frame-group')! : null;
    // The paragraph holding a page's frame takes no room, as in the editor.
    if (line.matches('p') && el.dataset.anchorPage && el.parentElement!.matches('p, p > a')) line.dataset.pageFrames = '';
    if (bandsOf(group ?? el) === 'all') {
      placed = true;
      const link = spot.closest('a');
      (link ?? spot).before(...spoken(mark));
      spot.remove();
      mark.remove();
      if (link && !link.firstChild) link.remove();
      if (holdsOnly(line, '.print-spoken')) line.appendChild(emptyLine());
      return;
    }
    if (group) {
      if (el !== group && !memberOf(el)) return;
      if (!groups.has(group)) {
        groups.set(group, wrapperOf(group, null));
        spot.before(groups.get(group)!);
        const page = shownApart(group);
        if (page) onPage(group, groups.get(group)!, line, page);
        cuts.set(group, cut(group, groups.get(group)!));
        if (!page) sink(group, groups.get(group)!);
      }
      spot.remove();
      if (el !== group) {
        const m = wrapperOf(el, mark), r = el.getBoundingClientRect(), o = group.getBoundingClientRect();
        m.style.margin = '0';
        m.style.left = px((r.left - o.left) / k);
        m.style.top = px((r.top - o.top) / k - cuts.get(group)!);
        makeRoom(m, el, mark);
        groups.get(group)!.appendChild(m);
      }
    } else if (mark.matches('div') && !el.dataset.wrap && el.offsetHeight > pageText) {
      // One in the line, higher than a page's text, goes on across the pages as a block.
      dropSpot(spot, mark);
      return;
    } else if (el.dataset.wrap || el.dataset.anchorPage || el.dataset.frameCut !== undefined || mark.matches('div, [data-rotation]')) {
      // A turned picture in the line takes the turned size too, which its own copy does not hold.
      const hole = document.createComment('');
      spot.replaceWith(hole);
      const w = wrapperOf(el, mark);
      hole.replaceWith(w);
      const page = Number(el.dataset.anchorPage) || shownApart(el);
      if (page) onPage(el, w, line, page);
      else linkFrame(w);
      cut(el, w, makeRoom(w, el, mark));
      if (!page) sink(el, w);
    } else {
      // A picture in the line, wider than the page.
      const over = mark.matches('img') && !el.closest('.textbox-node, td, th') ? beyond(el, grid.pageAt(topOf(el) + el.offsetHeight / 2)) : 0;
      if (over > 0.5) {
        const w = document.createElement('span');
        w.style.cssText = `display:inline-block;overflow:hidden;vertical-align:${getComputedStyle(el).verticalAlign};width:${px(Math.max(0, el.offsetWidth - over))}`;
        mark.replaceWith(w);
        mark.style.display = 'block';
        mark.style.maxWidth = 'none';
        w.appendChild(mark);
      }
      return;
    }
    placed = true;
    const { wrapBand, bandOver } = el.parentElement!.closest<El>(BLOCK)?.dataset ?? {};
    if (wrapBand) line.dataset.wrapBand = wrapBand;
    if (bandOver != null) line.dataset.bandOver = '';
    // A paragraph of nothing but frames keeps its line, a hair wide to stand beside a band.
    if (holdsOnly(line, '.print-frame, .print-spoken')) {
      line.appendChild(document.createElement('span')).style.cssText = 'display:inline-block;width:0.1px';
    }
  });
  dropBoxSpots(host);
  return placed;
}

/** A placed frame's rules; isolated, the sheet shows a frame that stands behind the text.
 *  In columns a frame stays whole, as on the page (editor.css). */
export const PLACES_CSS = `
.paper { isolation: isolate; }
.print-frame { position: relative; }
.paper .print-spoken, .print-spoken > img { position: absolute; width: 1px; height: 1px; margin: 0; }
.print-link { position: absolute; inset: 0; }
.print-frame > :is(img, div) { max-width: none; }
@supports not (-webkit-nbsp-mode: space) {
  .columns-node .print-frame:is([style*="float:"], [style*="position: absolute"]) { contain: size; }
}
`;
