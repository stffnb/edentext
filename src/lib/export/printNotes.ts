// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The notes of the vector PDF. The print engine knows no footnotes, so the print page is laid
// out here first: each page of the editor ends in a foot that fills it and holds its notes,
// or a little above where the print page runs longer.

import { leadingBelow, readVerticalMargins } from '../editor/extensions/pageBreaks';
import { sectionOpenerEl } from '../utils/sectionOpener';
import { textLines } from '../utils/textLines';
import { drawnZoom } from '../utils/zoom';
import { livePage } from './printPlaces';
import { characters, pairBlocks, spotIn, textNodes, textOf } from './printNumbers';

type El = HTMLElement;
/** The text area of a section's pages, in px. */
export type Sheet = { width: number; height: number; first: number };
// Where a page can end: before an element, or before a character of a paragraph.
type Spot = { before: El; text?: { node: Text; at: number }; hyphen?: boolean };
type Item = { copy: El; height: number };

const SPACER = 'data-page-break-spacer';
// Measured places differ in the last digits from one layout of a page to the next; never above the room.
const cut2 = (v: number) => Math.floor(v * 100 + 0.05) / 100;
const BLOCK = 'p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10';
// What a note takes from the page, whatever list it stands in.
const INHERITED = ['font-family', 'font-size', 'font-weight', 'font-style', 'text-align', 'letter-spacing', 'word-spacing', 'text-transform', 'direction'];
// Two letters of a script that hyphenates: a line broken between them ends in a hyphen.
const CASED = /^[\p{Lu}\p{Ll}]{2}$/u;
const SEPARATOR = ['above', 'weight', 'below', 'color', 'rel-width', 'align'].map((p) => `--note-sep-${p}`);

/** Writes each note's number before it, which the editor draws. */
export function numberNotes(host: El): void {
  for (const note of Array.from(host.querySelectorAll<El>('.note'))) {
    if (!note.dataset.noteNum) continue;
    const marker = document.createElement('span');
    marker.className = 'note-marker';
    marker.textContent = note.dataset.noteNum;
    note.prepend(marker);
  }
}

// Each footnote with the room it takes down to the next one, and the separator's.
function measuredNotes(live: El, copies: El[]): { items: Item[]; line: number } {
  const notes = Array.from(live.querySelectorAll<El>('.note-section .note'));
  if (notes.length !== copies.length) return { items: [], line: 0 };
  const { grid } = readVerticalMargins(live), base = live.getBoundingClientRect(), k = drawnZoom(live);
  const items: Item[] = [];
  let line = 0, below: { page: number; top: number } | null = null;
  for (let i = notes.length - 1; i >= 0; i--) {
    if (getComputedStyle(notes[i]).position !== 'absolute') continue;
    const top = (notes[i].getBoundingClientRect().top - base.top) / k, page = grid.pageAt(top);
    items.unshift({ height: (below?.page === page ? below.top : grid.contentBottomOf(page)) - top, copy: copies[i] });
    below = { page, top };
    if (notes[i].dataset.notePageFirst) line = -parseFloat(getComputedStyle(notes[i], '::after').top) || 0;
  }
  return { items, line };
}

// The spacers the editor's pages end at, each with the page it ends.
function pageSpacers(live: El): { spacer: El; page: number }[] {
  const { grid } = readVerticalMargins(live), base = live.getBoundingClientRect(), k = drawnZoom(live), out: { spacer: El; page: number }[] = [];
  let page = 1;
  for (const spacer of Array.from(live.querySelectorAll<El>(`[${SPACER}]`))) {
    if (spacer.closest('.note-section, .textbox-node')) continue;
    const next = grid.pageAt((spacer.getBoundingClientRect().bottom - base.top) / k + 1);
    if (next <= page) continue;
    out.push({ spacer, page });
    page = next;
  }
  return out;
}

// What a spacer parts: the paragraph it stands in, in a formatted run too, or the box of the blocks beside it.
const partedBy = (spacer: El) => spacer.closest<El>(BLOCK) ?? spacer.parentElement!;

const px = (v: string) => parseFloat(v) || 0;
// How far below its place in the flow a block is drawn (editor.css, `top`).
const drawnShift = (cs: CSSStyleDeclaration) => (cs.position === 'relative' ? px(cs.top) : 0);

/** How the editor's pages end, for an engine that lets no line's leading hang past a page:
 *  `over`, how far one reaches past its text area at most, by which the print page's is taller,
 *  and `held`, how many pages have to be ended for it, as the next line would fit there too. */
export function pageEnds(): { over: number; held: number } {
  const live = livePage(), slack = 0.5;
  if (!live) return { over: slack, held: 0 };
  const { grid } = readVerticalMargins(live), base = live.getBoundingClientRect(), k = drawnZoom(live);
  // The space left under a page's last line, with what stands next: its gap, its height and how often it repeats
  // (three lines, as a paragraph of three is not parted).
  const ends: { room: number; gap: number; next: number; lines: number }[] = [];
  let over = 0;
  const end = (block: El, bottom: number, page: number): number => {
    const cs = getComputedStyle(block), room = grid.contentBottomOf(page) - ((bottom - base.top) / k - drawnShift(cs));
    if (block.matches(BLOCK) && -room <= leadingBelow(block, cs) + slack) over = Math.max(over, -room);
    return room;
  };
  for (const { spacer, page } of pageSpacers(live)) {
    const none = { room: 0, gap: 0, next: 0, lines: 0 }, parent = partedBy(spacer);
    ends.push(none);
    if (spacer.closest('td, th, .columns-node')) continue;
    if (parent.matches(BLOCK)) {
      ends[ends.length - 1] = { room: end(parent, spacer.getBoundingClientRect().top, page), gap: 0, next: px(getComputedStyle(parent).lineHeight), lines: 3 };
      continue;
    }
    const beside = (way: 'previousElementSibling' | 'nextElementSibling') => {
      let el = spacer[way] as El | null;
      while (el?.matches('.ProseMirror-widget')) el = el[way] as El | null;
      return el;
    };
    let above = beside('previousElementSibling');
    while (above?.matches('ul, ol, li') && above.lastElementChild) above = above.lastElementChild as El;
    const below = beside('nextElementSibling');
    if (!above || !below) continue;
    const room = end(above, above.getBoundingClientRect().bottom, page), cs = getComputedStyle(below), text = below.matches(BLOCK);
    if (below.matches('[data-page-break-before], [data-opens-page]')) continue;
    ends[ends.length - 1] = {
      room, gap: Math.max(px(getComputedStyle(above).marginBottom), px(cs.marginTop)),
      next: text ? px(cs.lineHeight) : below.offsetHeight, lines: text ? 3 : 1,
    };
  }
  let last = live.querySelector<El>(':scope > .note-section')?.previousElementSibling as El | null ?? live.lastElementChild as El | null;
  while (last?.matches('.ProseMirror-widget')) last = last.previousElementSibling as El | null;
  if (last) end(last, last.getBoundingClientRect().bottom, grid.pageAt((last.getBoundingClientRect().bottom - base.top) / k - leadingBelow(last) - 1));
  over += slack;
  const drawn = ({ room, gap, next, lines }: typeof ends[number]) => Array.from({ length: lines }, (_, i) => gap + (i + 1) * next - room).some((past) => past > slack && past <= over);
  return { over, held: ends.findLastIndex(drawn) + 1 };
}

// Where the editor ends its pages, in the print page's own elements; null where a page ends in
// what cannot be parted here, a row or a column.
function editorSpots(live: El, host: El): (Spot | null)[] {
  const pair = pairBlocks(live, host), blocks = Array.from(pair.keys());
  const tables = Array.from(live.querySelectorAll<HTMLTableElement>('.tableWrapper > table')), copies = Array.from(host.querySelectorAll<HTMLTableElement>('table'));
  const tableOf = (t: HTMLTableElement) => (tables.length === copies.length ? copies[tables.indexOf(t)] : undefined);
  const copyOf = (el: El): El | null => {
    if (el.tagName === 'TR') {
      const table = el.closest('table')!, rows = Array.from(table.rows).filter((r) => !r.hasAttribute(SPACER));
      return tableOf(table)?.rows[rows.indexOf(el as HTMLTableRowElement)] ?? null;
    }
    if (el.matches('.tableWrapper')) return tableOf(el.querySelector('table')!) ?? null;
    const block = blocks.find((b) => el.contains(b));
    let copy = (block && pair.get(block)) ?? null;
    for (let e: El | null = block ?? null; copy && e && e !== el; e = e.parentElement) copy = copy.parentElement;
    return copy;
  };
  const spots: (Spot | null)[] = [];
  for (const { spacer } of pageSpacers(live)) {
    const parent = partedBy(spacer);
    let spot: Spot | null = null;
    if (!spacer.closest('td, th, .columns-node')) {
      const copy = pair.get(parent);
      let after = spacer.nextElementSibling as El | null;
      while (after?.matches('.ProseMirror-widget')) after = after.nextElementSibling as El | null;
      if (copy) {
        const nodes = textNodes(parent), above = nodes.filter((n) => spacer.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_PRECEDING);
        const text = spotIn(copy, textOf(nodes), textOf(above).length);
        if (text) spot = { before: copy, text, hyphen: !!spacer.previousElementSibling?.matches('.pb-hyphen') };
      } else if (!pair.has(parent) && after) {
        const el = copyOf(after);
        if (el && !el.closest('thead')) spot = { before: el };
      }
    }
    spots.push(spot);
  }
  return spots;
}

// A plain box of blocks, a table of contents for one: neither columns nor a frame.
function stacked(el: El): boolean {
  const s = getComputedStyle(el);
  return s.display === 'block' && s.float === 'none' && s.position === 'static' && s.columnCount === 'auto' && s.breakInside === 'auto'
    && Array.from(el.children).every((c) => !getComputedStyle(c).display.startsWith('inline'));
}

// The last place at or above `limit` where a page can end, looked for among `root`'s children.
function cutAbove(root: El, from: number, limit: number): Spot | null {
  const rows = root instanceof HTMLTableElement ? Array.from(root.rows) : null;
  const joined = new Set(rows?.flatMap((row, i) => Array.from(row.cells).flatMap((c) => Array.from({ length: c.rowSpan - 1 }, (_, n) => i + n + 1))));
  // The rows a page repeats never stand alone at its foot.
  if (rows) for (let n = (root as HTMLTableElement).tHead?.rows.length ?? 0; n > 0; n--) joined.add(n);
  const children = rows ?? (Array.from(root.children) as El[]);
  let i = children.findIndex((c) => c.getBoundingClientRect().bottom > limit);
  if (i < 0) return null;
  const el = children[i];
  if (el.matches('ul, ol, li, table') || (el.matches('div') && stacked(el))) {
    const inner = cutAbove(el, from, limit);
    if (inner) return inner;
  } else if (el.matches(BLOCK) && el.dataset.keepLines !== 'true') {
    // Two lines at least on either page.
    const lines = textLines(el), at = lines.findIndex((l) => l.bottom > limit), n = Math.min(at, lines.length - 2);
    if (n >= 2 && lines[n].top > from + 1) {
      const nodes = textNodes(el), middle = (lines[n].top + lines[n].bottom) / 2;
      for (const c of characters(nodes)) {
        if (c.rect.bottom <= middle) continue;
        const text = textOf(nodes), parted = getComputedStyle(el).hyphens === 'auto' && CASED.test(text.slice(c.at - 1, c.at + 1));
        return { before: el, text: spotIn(el, text, c.at)!, hyphen: parted };
      }
    }
  }
  // A heading, or what its paragraph keeps to the next, moves on with it.
  while (i > 0 && (joined.has(i) || (!rows && children[i - 1].matches('h1, h2, h3, h4, h5, h6, h7, h8, h9, h10, [data-keep-next="true"]')))) i--;
  return i > 0 && children[i].getBoundingClientRect().top > from + 1 ? { before: children[i] } : null;
}

// Ends a page: a paragraph or table goes on in a second one, as the page's parser ends a
// paragraph where a block begins and a table's own borders would frame the notes.
function putFoot(foot: El, { before, text, hyphen }: Spot, forced: boolean, repeats: boolean): void {
  if (!text && before.tagName !== 'TR') {
    if (before.matches(BLOCK) && !forced) before.style.marginTop = before.style.paddingTop = '0';
    // No space below the last block, which could push an empty foot over the page's end.
    if (!foot.childElementCount) for (let el = before.previousElementSibling as El | null; el; el = el.matches('ul, ol, li') ? el.lastElementChild as El | null : null) el.style.marginBottom = '0';
    before.before(foot);
    return;
  }
  const whole = text ? before : before.closest('table')!, rest = whole.cloneNode(false) as El;
  if (text) {
    const range = document.createRange(), justified = getComputedStyle(whole).textAlign === 'justify';
    range.setStart(text.node, text.at);
    range.setEnd(whole, whole.childNodes.length);
    rest.append(range.extractContents());
    const end = textNodes(whole).pop();
    if (hyphen) whole.append('-');
    else if (end && justified) end.data = end.data.trimEnd();
    if (justified && whole.lastElementChild?.tagName !== 'BR') whole.style.textAlignLast = 'justify';
  } else {
    const body = before.parentElement!.cloneNode(false);
    for (const part of Array.from(whole.querySelectorAll(repeats ? ':scope > :is(colgroup, thead)' : ':scope > colgroup'))) rest.append(part.cloneNode(true));
    rest.append(body);
    for (let row: Element | null = before, below; row; row = below) {
      below = row.nextElementSibling;
      body.appendChild(row);
    }
  }
  rest.removeAttribute('id');
  for (const key of ['sectionBreak', 'pageBreakBefore', 'dropCap']) delete rest.dataset[key];
  whole.classList.add('print-cut');
  rest.classList.add('print-rest');
  whole.after(foot, rest);
}

// The element an opening tag makes.
const boxOf = (tag: string): El => {
  const box = document.createElement('div');
  box.innerHTML = tag;
  return box.firstElementChild as El;
};

/** Ends the print page's pages where the editor's end, up to `held` (`pageEnds`) and the last note's, each
 *  with its footnotes. `css` and `tags` (paper, text host) are the print page's, `sheets` each section's text
 *  area; `carried` open sections whose next page is of another kind, begun at `data-print-section`. */
export async function placeNotes(host: El, css: string, sheets: Sheet[], tags: { paper: string; host: string }, { over, held }: { over: number; held: number }, carried: El[] = []): Promise<void> {
  const live = livePage();
  if (!live) return;
  let section = host.querySelector<El>('.note-section')!;
  if (!section) {
    section = host.appendChild(document.createElement('div'));
    section.className = 'note-section';
  }
  // Notes in the flow open a page of their own.
  if (live.querySelector(`.note-section [${SPACER}]`)) section.dataset.pageBreakBefore = 'page';
  const { items, line } = measuredNotes(live, Array.from(section.querySelectorAll<El>('.note')));
  if (!items.length && !carried.length && !held) {
    if (!section.childElementCount) section.remove();
    return;
  }
  const spots = editorSpots(live, host);
  const looks = getComputedStyle(live);
  const look = [...INHERITED, ...SEPARATOR].map((p) => [p, looks.getPropertyValue(p)]).filter(([, v]) => v).map((p) => p.join(':')).concat('color:var(--color-page-text)').join(';');

  // The page in one length, out of sight, each section at its own width.
  const stage = document.body.appendChild(document.createElement('div'));
  stage.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden';
  const paper = boxOf(tags.paper);
  const style = document.createElement('style');
  style.textContent = css;
  stage.attachShadow({ mode: 'open' }).append(style, paper);
  const children = Array.from(host.children) as El[], sheetOf = new Map<Element, number>(), forced = new Set<El>();
  let index = 0, area: El | null = null;
  for (const el of children) {
    const opens = !!sectionOpenerEl(el) && index < sheets.length - 1, last = sheets[index];
    if (opens) index++;
    const other = sheets[index].width !== last.width || sheets[index].height !== last.height;
    if (el !== children[0] && (other || el.matches('[data-page-break-before], [data-opens-page]'))) forced.add(el);
    if (!area || other) {
      area = document.createElement('div');
      area.className = 'tiptap';
      area.dataset.emSpans = '';
      area.style.cssText = `width:${sheets[index].width}px;display:flow-root`;
      const outer = paper.appendChild(boxOf(tags.host));
      outer.append(area);
    }
    sheetOf.set(el, index);
    area.append(el);
  }
  const placed: { foot: El; spot: Spot; forced: boolean; carry?: number; repeats: boolean }[] = [];
  try {
    await Promise.all(Array.from(paper.querySelectorAll('img'), (img) => img.decode().catch(() => {})));
    section.style.height = '0';
    section.style.overflow = 'hidden';
    const topChild = (el: Element): El => (sheetOf.has(el) ? (el as El) : topChild(el.parentElement!));
    // Where the page before a spot ends, with the space below its last block (`end`) and without, and the one after it begins.
    const at = ({ before, text }: Spot): { end: number; bottom: number; start: number } => {
      const box = before.getBoundingClientRect(), shift = drawnShift(getComputedStyle(before));
      if (text) {
        const range = document.createRange();
        range.setStart(text.node, text.at);
        range.setEnd(text.node, Math.min(text.node.length, text.at + 1));
        const r = Array.from(range.getClientRects()).pop() ?? box, tall = parseFloat(getComputedStyle(before).lineHeight) || r.height;
        const top = r.top + (r.height - tall) / 2 - shift;
        return { end: top, bottom: top, start: top };
      }
      const above = before.previousElementSibling;
      const start = box.top - shift, cs = above && getComputedStyle(above);
      const bottom = cs ? above.getBoundingClientRect().bottom - drawnShift(cs) : start;
      return { end: cs ? Math.min(start, bottom + px(cs.marginBottom)) : start, bottom: Math.min(start, bottom), start };
    };
    // What a block opening a page takes above its box, its margin, or leaves out of it (`putFoot`).
    const leadOf = ({ before, text }: Spot): number => {
      if (text || !before.matches(BLOCK)) return 0;
      const cs = getComputedStyle(before);
      return forced.has(before) ? px(cs.marginTop) : -px(cs.paddingTop);
    };
    const anchors = new Map(Array.from(paper.querySelectorAll<El>('[data-note-ref]'), (a) => [a.dataset.noteRef, a]));
    let left = items, owed = carried;
    // The section a page begins in, where one begun mid-page has none of its own pages yet.
    const carry = ({ before }: Spot): number | undefined => {
      const top = children.indexOf(topChild(before)), opens = forced.has(before) && !!sectionOpenerEl(before);
      const passed = owed.filter((el) => children.indexOf(el) < top + (opens ? 0 : 1));
      owed = owed.slice(passed.length);
      return passed.length && !opens ? sheetOf.get(passed[passed.length - 1]) : undefined;
    };
    // The notes whose anchors stand above a spot, and the room they take.
    const due = ({ before, text }: Spot) => {
      const range = document.createRange();
      if (text) range.setStart(text.node, text.at);
      else range.setStartBefore(before);
      const n = left.findIndex(({ copy }) => {
        const a = anchors.get(copy.dataset.noteId);
        return !!a && range.comparePoint(a, 0) >= 0;
      });
      return n < 0 ? left : left.slice(0, n);
    };
    const roomOf = (notes: Item[]) => (notes.length ? notes.reduce((sum, n) => sum + n.height, line) : 0);
    const end: Spot = { before: section };
    const stops: Spot[] = [...Array.from(forced, (el) => ({ before: el })), end].filter((s, i, all) => all.findIndex((o) => o.before === s.before) === i);
    const pages = spots.map((spot, i) => ({ spot, from: i ? (spots[i - 1] ? at(spots[i - 1]!).start : null) : paper.getBoundingClientRect().top }));
    const heldTo = Math.max(...pages.slice(0, held).map(({ spot }) => (spot ? at(spot).start : -Infinity)));
    let begin = paper.getBoundingClientRect().top, sheet = 0, first = true, repeated = 0, lead = 0;
    for (let guard = 0; (left.length || owed.length || begin < heldTo - 1) && guard < 5000; guard++) {
      // A little short of the page, as the engine's own line heights come out a pixel or two apart.
      const height: number = (first ? sheets[sheet].first : sheets[sheet].height) - repeated - lead, bottom = begin + height - 6;
      // A page that begins where the editor's does may be as full as the editor's, half a px of measuring aside.
      const full = pages.some((p) => p.from !== null && Math.abs(p.from - begin) <= 1) ? begin + height + over + 0.5 : bottom;
      const fits = (s: Spot | null, limit = bottom): s is Spot => {
        if (!s) return false;
        const { end: e, bottom: text } = at(s), room = roomOf(due(s));
        return e > begin + 1 && (room ? e + room <= Math.min(limit, begin + height + over - 0.25) : text <= Math.max(limit, begin + height));
      };
      const stop = stops.find((s) => at(s).start > begin + 1) ?? end, until = at(stop).start;
      let spot: Spot | null = fits(stop, full) ? stop : null;
      // The editor's own place, unless the page before took part of that page's text already.
      if (!spot) spot = pages.filter((p) => p.from !== null && p.from >= begin - 1 && p.from < begin + height && p.spot && at(p.spot).start < until && fits(p.spot, Math.abs(p.from - begin) <= 1 ? full : bottom)).pop()?.spot ?? null;
      for (let limit = left.length ? bottom : begin + height, tries = 0; !spot && tries < 12; tries++) {
        const cut = Array.from(paper.querySelectorAll<El>('.tiptap'), (a) => cutAbove(a, begin, limit)).find(Boolean);
        if (!cut || at(cut).end <= begin + 1) break;
        if (fits(cut)) spot = cut;
        else limit = Math.min(limit - 1, bottom - roomOf(due(cut)));
      }
      if (!spot) {
        // A page the engine has to end itself, in a row or columns: its notes come on the next.
        if (bottom >= until) {
          if (stop === end) break;
          begin = until;
          const at = carry(stop);
          if (at !== undefined) stop.before.dataset.printSection = String(at);
          sheet = sheetOf.get(topChild(stop.before))!;
          first = !!sectionOpenerEl(stop.before);
          lead = leadOf(stop);
        } else [begin, first, lead] = [bottom, false, 0];
        repeated = 0;
        continue;
      }
      const notes = due(spot), room = notes.length ? Math.max(bottom - at(spot).end, roomOf(notes)) : 0;
      const foot = document.createElement('div');
      foot.className = `print-foot${spot.before === section ? '' : ' print-foot-breaks'}`;
      foot.style.cssText = `${look};height:${cut2(room)}px`;
      const holder = spot.text ? spot.before.parentElement! : spot.before.tagName === 'TR' ? topChild(spot.before).parentElement! : spot.before.parentElement!;
      const h = holder.getBoundingClientRect(), cs = getComputedStyle(holder), page = topChild(spot.before).parentElement!.getBoundingClientRect();
      const inset = page.left - h.left - parseFloat(cs.paddingLeft) - parseFloat(cs.borderLeftWidth);
      let top = room;
      for (const { copy, height: tall } of [...notes].reverse()) {
        top -= tall;
        copy.style.cssText += `;margin:0;top:${cut2(top)}px;left:${cut2(inset)}px;width:${sheets[sheet].width}px`;
        foot.prepend(copy.cloneNode(true));
      }
      if (notes.length) (foot.firstElementChild as El).dataset.notePageFirst = 'true';
      const put = { foot, spot, forced: forced.has(spot.before), carry: spot.before === section ? undefined : carry(spot), repeats: true };
      placed.push(put);
      left = left.slice(notes.length);
      if (spot.before === section) break;
      begin = at(spot).start;
      lead = leadOf(spot);
      repeated = spot.before.tagName === 'TR' ? spot.before.closest('table')!.tHead?.offsetHeight ?? 0 : 0;
      sheet = sheetOf.get(topChild(spot.before))!;
      // A head that leaves no room for the row below it is not repeated (pageBreaks.ts).
      if (repeated) {
        const row = spot.before, own = left.filter(({ copy }) => row.contains(anchors.get(copy.dataset.noteId) ?? null));
        if (repeated + row.offsetHeight + roomOf(own) > sheets[sheet].height - 6) [repeated, put.repeats] = [0, false];
      }
      first = forced.has(spot.before) && !!sectionOpenerEl(spot.before);
    }
    // From the end, so the places found in the text still stand.
    for (const { foot, spot, forced: opens, carry, repeats } of placed.reverse()) {
      putFoot(foot, spot, opens, repeats);
      if (carry !== undefined) (foot.nextElementSibling as El).dataset.printSection = String(carry);
    }
    for (const { copy } of items) if (!left.some((n) => n.copy === copy)) copy.remove();
  } finally {
    section.style.height = section.style.overflow = '';
    host.replaceChildren(...Array.from(paper.querySelectorAll<El>(':scope > .tiptap-host > .tiptap')).flatMap((a) => Array.from(a.childNodes)));
    stage.remove();
  }
  if (!section.childElementCount) section.remove();
}

export const NOTES_CSS = `
.paper .tiptap .print-cut:not(table) { border-bottom: 0 !important; }
.paper .tiptap .print-rest:not(table) { border-top: 0 !important; }
.paper .tiptap .print-cut { margin-bottom: 0 !important; padding-bottom: 0 !important; }
.paper .tiptap .print-rest { margin-top: 0 !important; padding-top: 0 !important; text-indent: 0 !important; }
.paper .tiptap .print-foot { position: relative; margin: 0; padding: 0; text-indent: 0; line-height: normal; break-inside: avoid; }
.paper .tiptap .print-foot-breaks { break-after: page; }
.paper .tiptap > .note-section > .note { position: static; }
`;
