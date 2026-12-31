// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { bandsIn, bandPx, DEFAULT_LINE_PX, firstText, headFramePx, isListEl, leadBandTops, leadLift, lineAdvance, lineRects, MIN_TAIL_LINES, spaceRise, sunkBandsIn, textBeside, type LineRect } from './columns';
import { headerRowCount } from '../../utils/headerRows';
import { drawnZoom } from '../../utils/zoom';

// Where a columns section's columns break, decided here instead of by the engine: only
// Chromium applies CSS orphans/widows in a multi-column box, and no engine balances with
// keep-with-next, so each drew another split. columnsFlow.ts draws the plan with a fixed
// height and a spacer before each column's first line (docs/architecture/pagination.md).

/** A block of the section as the plan sees it: its slices in flow order, in document px. */
export type FillBlock = {
  // The heights of the slices a column break may fall between (a paragraph's lines);
  // one slice is a block nothing may cut.
  units: number[];
  // Space above, collapsed with the one below the block before; dropped where the block
  // opens a column.
  marginTop: number;
  // Widow/orphan control: two lines at least on either side of a break.
  widow: boolean;
  // Slices no break may fall before: a list's lines its items' own paragraphs keep together.
  stay?: boolean[];
  keepLines: boolean;
  keepNext: boolean;
  // A column break opens a column before it.
  breakBefore: boolean;
  // A table cut between its rows: each slice fits whole, and a column it opens starts this
  // far down, below the spacer row that reaches just past the column end.
  rowLead?: number;
  // Its side frames: the slice each is anchored in and how far below that slice's top it ends.
  // One past the column end takes its slice to the next, as past a page end (movingFloats).
  frames?: { unit: number; reach: number; atTop?: number }[];
  // What its first slice, or such a frame, takes more where the block opens a column: a frame
  // leading it rises into the space above, which is dropped there.
  atTop?: number;
  // Its frames sunk below their slice, with text above and below only: each one's top, bottom and
  // the end of its distance below that slice's top. The slices after it run above it while they
  // fit, then below it, or beside it (`beside`); one past the column end takes its slice along.
  sunk?: { unit: number; top: number; bottom: number; end: number; atTop: number; beside?: boolean }[];
  // It starts below every frame above it.
  clears?: boolean;
};

type Room = { start: number; end: number }[];
// Where a slice stands from `at` on, clear of the sunk frames in its column.
function clearOf(room: Room, at: number, size: number): number {
  for (let moved = true; moved; ) {
    moved = false;
    for (const r of room) if (r.end > at + 0.1 && r.start < at + size - 0.1) { at = r.end; moved = true; }
  }
  return at;
}
// The room the frames sunk in slice `unit` take where that slice starts at `at`, below any before.
function sunkRoom(b: FillBlock, unit: number, at: number, opening: boolean, room: Room): (Room[number] & { bottom: number })[] {
  const mine = (b.sunk ?? []).filter((f) => f.unit === unit);
  const top = mine.length ? Math.max(at, ...room.map((r) => r.end)) : at;
  return mine.map((f) => {
    const y = top + (opening ? f.atTop : 0);
    return { start: f.beside ? Infinity : y + f.top, end: y + f.end, bottom: y + f.bottom };
  });
}

/** Where each block starts and ends in one endless column. */
export function flowPlaces(blocks: FillBlock[]): { start: number; end: number }[] {
  const room: Room = [];
  let at = 0;
  return blocks.map((b, i) => {
    if (i > 0) at += b.marginTop;
    if (b.clears) at = Math.max(at, ...room.map((r) => r.end));
    const start = at;
    b.units.forEach((size, u) => {
      room.push(...sunkRoom(b, u, at, i === 0 && u === 0, room));
      at = clearOf(room, at, size) + size;
    });
    return { start, end: at };
  });
}

/** A column's start: before slice `unit` of block `block`. */
// `bare`: a table's header does not repeat there, as it would leave no room for the row.
export type ColumnCut = { block: number; unit: number; bare?: boolean };
// `lows`: where each column's lowest side frame ends, 0 without one; its text may stop above.
export type ColumnPlan = { cuts: ColumnCut[]; heights: number[]; lows: number[] };

// A slice fits up to this much past the column end (sub-pixel rounding of the measure).
const FIT_EPS_PX = 0.5;

/** Sequential fill into `count` columns of `height`, with the text-flow rules both word
 *  processors apply at a column break; null when the blocks do not fit. `full`: the height
 *  the columns may take, which decides whether a table's header repeats. */
export function fillColumns(blocks: FillBlock[], height: number, count: number, full = height): ColumnPlan | null {
  const pushed = new Set<number>();
  // A keep-with-next block left ending a column moves on with the block after it: the
  // fill starts over with that block opening a column, at most once per block.
  for (let round = 0; round <= blocks.length; round++) {
    const cuts: ColumnCut[] = [];
    const heights: number[] = [0];
    // Per block: placed in one column; placed at a column's top.
    const whole: boolean[] = [];
    const opens: boolean[] = [];
    let used = 0;
    let lead = 0;
    const lows: number[] = [0];
    let room: Room = [];
    let retry = false;
    const close = () => { heights[heights.length - 1] = used; return heights.length < count; };
    const open = (block: number, unit: number) => {
      const { rowLead = 0, units } = blocks[block];
      const bare = unit > 0 && rowLead > ROW_LEAD_PX && rowLead + units[unit] > full;
      cuts.push({ block, unit, ...(bare && { bare }) });
      used = lead = unit === 0 ? 0 : bare ? ROW_LEAD_PX : rowLead;
      heights.push(used);
      lows.push(0);
      room = [];
    };
    for (let b = 0; b < blocks.length && !retry; b++) {
      const B = blocks[b];
      const n = B.units.length;
      if (used > 0 && (B.breakBefore || pushed.has(b))) {
        if (!close()) return null;
        open(b, 0);
      }
      opens[b] = used === 0;
      whole[b] = true;
      const eps = B.rowLead === undefined ? FIT_EPS_PX : 0;
      for (let u = 0; u < n; ) {
        let at = u === 0 && used > 0 ? used + B.marginTop : used;
        if (u === 0 && B.clears) at = Math.max(at, ...room.map((r) => r.end));
        const opening = u === 0 && used === 0;
        const sliceOf = (j: number) => B.units[j] + (j === 0 && opening ? B.atTop ?? 0 : 0);
        // At a column's top a rule that would leave it empty yields.
        const top = used <= (u > 0 ? lead : 0);
        // The slices from here on that a column of `limit` holds, and those of them the rules leave.
        const place = (limit: number) => {
          const ends: number[] = [];
          const places: number[] = [];
          const taken = [...room];
          let y = at;
          let k = u;
          while (k < n) {
            const sunk = sunkRoom(B, k, y, opening && k === 0, taken);
            const from = clearOf([...taken, ...sunk], y, sliceOf(k));
            if (from + sliceOf(k) > limit + eps) break;
            const low = Math.max(0, ...sunk.map((f) => f.bottom), ...(B.frames ?? []).filter((f) => f.unit === k).map((f) => y + f.reach + (opening ? f.atTop ?? 0 : 0)));
            if (low > limit + eps && !(top && k === u)) break;
            ends.push(Math.min(Math.max(low, ...sunk.map((f) => f.end)), limit));
            taken.push(...sunk);
            y = from + sliceOf(k++);
            places.push(y);
          }
          let keep = k;
          if (k < n) {
            if (B.keepLines || n === 1) keep = u;
            else if (B.widow) {
              if (n - keep === 1) keep--;
              if (u === 0 && keep === 1) keep = 0;
              keep = Math.max(keep, u);
            }
            while (keep > u && B.stay?.[keep]) keep--;
          }
          return { ends, places, taken, k, keep };
        };
        const { ends, places, taken, k, keep: ruled } = place(height);
        let keep = ruled;
        const land = (m: number) => { lows[lows.length - 1] = Math.max(lows[lows.length - 1], ...ends.slice(0, m)); };
        room = taken;
        if (k === n) { used = places[places.length - 1]; land(n); break; }
        // Below the full height a rule yields only where it would there too: a balanced
        // column grows until it keeps the lines together.
        const higher = () => height < full && place(full).keep > u;
        if (keep === u && top) {
          if (higher()) return null;
          keep = k;
        }
        if (keep === u && top) return null; // one slice taller than the column
        if (keep === u && u === 0) {
          // The first of the blocks kept with the next that would stay behind.
          let first = b;
          while (first > 0 && blocks[first - 1].keepNext && whole[first - 1] && (first === b || !opens[first])) first--;
          if (first < b && opens[first]) {
            if (higher()) return null;
            first = b - 1;
          }
          if (first < b && !opens[first] && !pushed.has(first)) {
            pushed.add(first);
            retry = true;
            break;
          }
        }
        if (keep > u) {
          used = places[keep - u - 1];
          whole[b] = false;
          land(keep - u);
        }
        if (!close()) return null;
        open(b, keep);
        u = keep;
      }
    }
    if (!retry) { close(); return { cuts, heights, lows }; }
  }
  return null;
}

/** The lowest column height that `fillColumns` fits the blocks into, up to `maxHeight`:
 *  a section's balanced end, as both word processors draw it. */
export function balanceColumns(blocks: FillBlock[], count: number, maxHeight: number): ColumnPlan | null {
  let hi = maxHeight;
  if (!fillColumns(blocks, hi, count)) return null;
  let total = 0;
  for (const b of blocks) for (const u of b.units) total += u;
  let lo = Math.max(0, total / count - 1);
  for (let i = 0; i < 24 && hi - lo > 0.25; i++) {
    const mid = (lo + hi) / 2;
    if (fillColumns(blocks, mid, count, maxHeight)) hi = mid;
    else lo = mid;
  }
  return fillColumns(blocks, hi, count, maxHeight);
}

const TEXT_BLOCK = /^(P|H[1-9]|H10|UL|OL)$/;

/** A measured block: its plan input and, per slice, the line it starts with (viewport);
 *  a table cut by its rows gives the row each slice starts with instead. `below`: its
 *  bottom margin, which stands before a spacer placed after it. */
export type MeasuredBlock = FillBlock & { lines: (LineRect | null)[]; rows?: number[]; headerRows?: number; below: number };

// How far a spacer row reaches past its column's end: a row starting short of it is torn.
export const ROW_LEAD_PX = 0.5;

let rowsTear: boolean | undefined;
let tablesWhole: boolean | undefined;
// Two 20px rows in columns 40px high, below 10px of text: WebKit splits the second row
// between the columns despite `break-inside: avoid`, Firefox moves the whole table on.
function probeColumnTables(): void {
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;width:200px;height:40px;column-count:2;column-gap:0;column-fill:auto';
  const row = '<tr style="break-inside:avoid"><td style="padding:0"><div style="height:20px"></div></td></tr>';
  box.innerHTML = `<div style="height:10px"></div><table style="border-collapse:collapse"><tbody>${row}${row}</tbody></table>`;
  document.body.append(box);
  const [a, b] = Array.from(box.querySelectorAll('tr'));
  rowsTear = b.getClientRects().length > 1;
  tablesWhole = !rowsTear && a.getBoundingClientRect().left === b.getBoundingClientRect().left;
  box.remove();
}
/** Whether the engine splits a table row between two columns despite `break-inside: avoid`
 *  (WebKit, probed): its cells are laid out anew each frame (columnsFlow.ts). */
export function rowsTearInColumns(): boolean {
  if (rowsTear === undefined) probeColumnTables();
  return rowsTear!;
}
/** Whether the engine never breaks a table between columns (Firefox, probed): a table in
 *  columns is drawn as flex rows there, which do break (`data-col-table-grid`, editor.css). */
export function tablesWholeInColumns(): boolean {
  if (tablesWhole === undefined) probeColumnTables();
  return tablesWhole!;
}

// A row's boxes, one per column it is drawn in.
const rowRects = (tr: HTMLTableRowElement): DOMRect[] => Array.from(tr.getClientRects());

/** A row's own height in viewport px: summed over its fragments, as WebKit splits one. */
export const rowHeight = (r: HTMLTableRowElement): number => rowRects(r).reduce((s, c) => s + c.height, 0);

/** A table's rows, without the spacer rows and header copies the plan put between them. */
export const tableRowEls = (table: Element): HTMLTableRowElement[] =>
  Array.from(table.querySelectorAll<HTMLTableRowElement>(':scope > tbody > tr:not([data-col-spacer], [data-col-header])'));

/** The rows a table repeats at a column's top: its own first rows, or on a continuation
 *  (a part cut off at a page) the copies of its head's that open it. */
export function headerRowsOf(table: Element): HTMLTableRowElement[] {
  const rows = tableRowEls(table);
  const own = headerRowCount((table as HTMLElement).dataset.repeatHeader, rows.length);
  if (own) return rows.slice(0, own);
  const out: HTMLTableRowElement[] = [];
  for (let tr = rows[0]?.previousElementSibling; tr instanceof HTMLTableRowElement && tr.dataset.colHeader; tr = tr.previousElementSibling) out.unshift(tr);
  return out;
}

/** The rows a table starts with on a page: those it repeats and the next, with what its cells span. */
export function headRowsOf(rows: HTMLTableRowElement[]): HTMLTableRowElement[] {
  const heads = rows.length ? headerRowsOf(rows[0].closest('table')!) : [];
  const from = heads[0] === rows[0] && heads.length < rows.length ? heads.length : 0;
  let end = from + 1;
  for (let r = 0; r < end; r++) for (const cell of Array.from(rows[r]?.cells ?? [])) end = Math.max(end, r + cell.rowSpan);
  return rows.slice(0, end);
}

// The tallest line step in a table's rows.
export function rowLinePx(rows: HTMLTableRowElement[], scale: number): number {
  return rows.reduce((most, tr) => Math.max(most, ...Array.from(tr.querySelectorAll('p'), (p) => (lineAdvance(lineRects(p)) || 0) / scale)), DEFAULT_LINE_PX);
}

// The header copies above a continuation's first row, which its rows start below.
export function rowsTopPx(rows: HTMLTableRowElement[], scale: number): number {
  let px = 0;
  for (let tr = rows[0]?.previousElementSibling; tr instanceof HTMLTableRowElement && tr.dataset.colHeader; tr = tr.previousElementSibling) px += rowHeight(tr) / scale;
  return px;
}

// What of a section's first block must fit the room left on a page for the section to
// start there: two lines of a paragraph, a picture in them whole, or the first rows of a
// table, else its share of the columns. pageBreaks.ts and columnsFlow.ts must agree on it.
export function headFitPx(el: Element, count: number, scale: number): number {
  let whole = 0;
  for (const r of Array.from(el.getClientRects())) whole += r.height;
  whole = whole / scale / count;
  const frame = headFramePx(el);
  if (el.tagName === 'P') {
    const lines = lineRects(el);
    if (lines.length > MIN_TAIL_LINES) {
      return Math.max(frame, Math.min(whole, MIN_TAIL_LINES * ((lineAdvance(lines) || DEFAULT_LINE_PX * scale) / scale)));
    }
  }
  // A list is cut after its first item, or in it.
  if (isListEl(el)) {
    const first = firstText(el);
    if (first !== el) return headFitPx(first, count, scale);
  }
  const table = el.querySelector(':scope > table'), rows = table ? tableRowEls(table) : [];
  if (!rows.length) return Math.max(frame, whole);
  // Broken over the columns, each but the last may leave a line free at its end.
  const head = headRowsOf(rows), px = head.reduce((sum, tr) => sum + rowHeight(tr) / scale, rowsTopPx(rows, scale));
  const need = Math.min(px, Math.max(whole, (px + (count - 1) * rowLinePx(head, scale)) / count));
  return rows.length > 1 ? need : Math.max(frame, need);
}

// A table as slices between which a column may start: its rows, a row span or the repeated
// header rows with the row after them kept as one; the space around the rows rides the ends.
// Measured spanning the columns at one column's width: WebKit's rows in columns carry a
// line pushed past a column end, which moves with the cut.
type RowSlices = { units: number[]; rows: number[]; header: number; headerPx: number };
function rowSlices(el: HTMLElement, scale: number): RowSlices | null {
  const table = el.querySelector<HTMLElement>(':scope > table');
  if (!table || table.dataset.keepRows === 'true') return null;
  const width = el.getClientRects()[0]?.width;
  if (!width) return null;
  el.style.setProperty('--col-measure-width', `${width / scale}px`);
  el.dataset.colMeasure = '';
  try {
    return rowUnits(el, table, scale);
  } finally {
    delete el.dataset.colMeasure;
    el.style.removeProperty('--col-measure-width');
  }
}

function rowUnits(el: HTMLElement, table: HTMLElement, scale: number): RowSlices | null {
  const trs = tableRowEls(table);
  const frags = Array.from(el.getClientRects()).filter((r) => r.height > 0);
  if (!trs.length || !frags.length) return null;
  const header = headerRowCount(table.dataset.repeatHeader, trs.length);
  const repeated = headerRowsOf(table);
  const units: number[] = [];
  const rows: number[] = [];
  let reach = 0;
  trs.forEach((tr, r) => {
    const h = rowHeight(tr);
    if (r > 0 && r >= reach && r > header) { units.push(h); rows.push(r); }
    else if (r > 0) units[units.length - 1] += h;
    else { units.push(h); rows.push(0); }
    for (const c of Array.from(tr.cells)) reach = Math.max(reach, r + c.rowSpan);
  });
  const first = rowRects(trs[0])[0];
  const lastRects = rowRects(trs[trs.length - 1]);
  const last = lastRects[lastRects.length - 1];
  if (!first || !last) return null;
  const lead = first.top - frags[0].top;
  const tail = frags[frags.length - 1].bottom - last.bottom;
  if (lead < -1 || tail < -1) return null;
  units[0] += Math.max(0, lead);
  units[units.length - 1] += Math.max(0, tail);
  const headerPx = repeated.reduce((sum, tr) => sum + rowHeight(tr), 0) / scale;
  return { units: units.map((u) => u / scale), rows, header: repeated.length, headerPx };
}

/** A list's lines in flow order, each with its paragraph and its number in it. An empty
 *  paragraph has one too, where its text would stand. */
export function listLines(el: Element): { line: LineRect; block: HTMLElement; at: number; count: number }[] {
  return Array.from(el.querySelectorAll<HTMLElement>('li > :is(p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10)')).flatMap((block) => {
    let lines = lineRects(block);
    const box = block.getClientRects()[0];
    if (!lines.length && box?.height) {
      const cs = getComputedStyle(block);
      const height = Math.min(box.height, parseFloat(cs.fontSize) * 1.15 * drawnZoom(block));
      const lead = Math.max(0, (parseFloat(cs.lineHeight) * drawnZoom(block) || height) - height) / 2;
      const top = box.top + (parseFloat(cs.paddingTop) || 0) * drawnZoom(block) + lead;
      lines = [{ left: box.left, right: box.right, top, height }];
    }
    return lines.map((line, at) => ({ line, block, at, count: lines.length }));
  });
}

// The lines no break may fall before: an item's second and last under widow control, all of
// a kept paragraph, and the first after one kept with the next.
function listStays(el: Element): boolean[] {
  let kept = false;
  return listLines(el).map(({ block, at, count }) => {
    const { widowControl, keepLines, keepNext } = block.dataset;
    const stay = at === 0 ? kept : keepLines === 'true' || (widowControl !== 'false' && (at === 1 || at === count - 1));
    kept = /^H/.test(block.tagName) ? keepNext !== 'false' : keepNext === 'true';
    return stay;
  });
}

// A block's boxes, one per column. A block drawn off its place (`--line-shift`) reaches with a
// sliver into the column beside it in WebKit, which is no break: one box again.
export function columnParts(el: HTMLElement, scale: number): DOMRect[] {
  const rects = Array.from(el.getClientRects()).filter((r) => r.height > 0);
  if (rects.length < 2) return rects;
  const shift = parseFloat(getComputedStyle(el).top) || 0;
  const sliver = (r: DOMRect) => r.height / scale <= Math.abs(shift) + 0.2;
  const [first, next] = rects;
  if (shift < 0 && sliver(first)) return [new DOMRect(next.left, next.top - first.height, next.width, next.height + first.height), ...rects.slice(2)];
  const [before, last] = rects.slice(-2);
  if (shift > 0 && sliver(last)) return [...rects.slice(0, -2), new DOMRect(before.left, before.top, before.width, before.height + last.height)];
  return rects;
}

// A block's slices from its rendered lines. Each line's box starts its half leading above
// the glyphs (`lineRects` already lifts a line with emphasis marks); a line that ends a
// column fragment has no next top, so it takes the block's line advance plus its own lift.
function textSlices(el: HTMLElement, scale: number, spacers: HTMLElement[], bands: HTMLElement[], above: number): { units: number[]; lines: LineRect[] } | null {
  let frags = columnParts(el, scale);
  const lines = isListEl(el) ? listLines(el).map((l) => l.line) : lineRects(el);
  if (!frags.length || !lines.length) return null;
  let fragOf = lines.map((l) => {
    const cx = (l.left + l.right) / 2;
    const cy = l.top + l.height / 2;
    return frags.findIndex((f) => cx >= f.left - 1 && cx <= f.right + 1 && cy >= f.top - 1 && cy <= f.bottom + 1);
  });
  if (fragOf.some((f, i) => f < 0 || (i > 0 && f < fragOf[i - 1]))) return null;
  // Firefox leaves a band its column cannot hold behind and starts the text in the next one.
  if (bands.length && fragOf[0] > 0) {
    frags = frags.slice(fragOf[0]);
    fragOf = fragOf.map((f) => f - fragOf[0]);
  }
  // Where a fragment's content ends: a spacer of ours fills the rest of its column.
  const ends = frags.map((f) => {
    let end = f.bottom;
    for (const s of spacers) {
      const r = s.getBoundingClientRect();
      const cx = (r.left + r.right) / 2;
      if (cx >= f.left && cx <= f.right && r.top >= f.top - 1 && r.top <= f.bottom + 1) end = Math.min(end, r.top);
    }
    return end;
  });
  const { within, broken } = bandCover(bands);
  const css = getComputedStyle(el);
  const cssLine = parseFloat(css.lineHeight) * scale;
  // A first line pushed below a sunk frame stands in its box as its line height tells.
  const pushed = broken(frags[0], frags[0].top, lines[0].top);
  const half = pushed ? (parseFloat(css.paddingTop) || 0) * scale + (Number.isFinite(cssLine) ? (cssLine - lines[0].height + (lines[0].up ?? 0)) / 2 : 0)
    : lines[0].top - frags[0].top - within(frags[0], frags[0].top, lines[0].top);
  // Text a frame pushed below itself: the first line's place tells nothing of the others'.
  if (half > lines[0].height && el.querySelector('[data-wrap]')) return null;
  const advances: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    if (fragOf[i] === fragOf[i - 1] && !lines[i - 1].up && !broken(frags[fragOf[i]], lines[i - 1].top, lines[i].top)) advances.push(lines[i].top - lines[i - 1].top - within(frags[fragOf[i]], lines[i - 1].top, lines[i].top));
  }
  advances.sort((a, b) => a - b);
  const advance = advances.length ? advances[advances.length >> 1] : Number.isFinite(cssLine) ? cssLine : lines[0].height;
  // The last line's box ends its block, unless a band goes on below it in the next column.
  const runsOn = bands.length > 0 && fragOf[lines.length - 1] + 1 < frags.length;
  const foot = (parseFloat(getComputedStyle(el).paddingBottom) || 0) * scale;
  const units: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const top = i === 0 && !pushed ? frags[0].top : lines[i].top - half;
    let bottom: number;
    if (i + 1 < lines.length && fragOf[i + 1] === fragOf[i] && !broken(frags[fragOf[i]], lines[i].top, lines[i + 1].top)) bottom = lines[i + 1].top - half;
    else if (i + 1 === lines.length && !runsOn) bottom = ends[fragOf[i]];
    else bottom = lines[i].top - half + advance + (lines[i].up ?? 0) + (i + 1 === lines.length ? foot : 0);
    if (!(bottom > top)) return null;
    units.push((bottom - top - within(frags[fragOf[i]], top, bottom)) / scale);
  }
  // Space below a block ends its last fragment; lines alone cannot have missed more.
  const total = frags.reduce((s, f, i) => s + ends[i] - f.top - within(f, f.top, ends[i]), 0) / scale;
  const sum = units.reduce((s, u) => s + u, 0);
  if (frags.length === 1 && Math.abs(total - sum) > 1 && !broken(frags[0], frags[0].top, ends[0])) return null;
  const lead = leadLift(el, above);
  for (const f of bandsIn(el)) units[Math.max(0, lineRects(el, f).length - 1)] += bandPx(f) + (lead?.frame === f ? lead.flow : 0);
  return { units, lines };
}

// How much of a stretch of a block's column bands fill: one that found no room below its line
// is drawn at the top of the next column, in whichever block stands there. `broken`: whether a sunk
// one stands there, whose room above, too low for a line, no box tells.
function bandCover(all: HTMLElement[]) {
  const sunk = new Set(all.filter(isSunk)), bands = all.filter((f) => !sunk.has(f));
  const holes = Array.from(sunk).filter((f) => !textBeside(f)).flatMap((f) => Array.from(f.getClientRects()));
  // WebKit draws one in two parts where a column ends in it.
  const boxes = bands.flatMap((f) => {
    const zoom = drawnZoom(f), cs = getComputedStyle(f), parts = Array.from(f.getClientRects());
    return parts.map((r, i) => ({
      left: r.left, right: r.right, top: r.top - (i ? 0 : (parseFloat(cs.marginTop) || 0) * zoom),
      bottom: r.bottom + (i + 1 < parts.length ? 0 : (parseFloat(cs.marginBottom) || 0) * zoom),
    }));
  });
  const beside = (part: DOMRect, b: { left: number; right: number }) => (b.left + b.right) / 2 >= part.left && (b.left + b.right) / 2 <= part.right;
  const within = (part: DOMRect, top: number, bottom: number) => boxes.reduce((sum, b) =>
    (beside(part, b) ? sum + Math.max(0, Math.min(bottom, b.bottom) - Math.max(top, b.top)) : sum), 0);
  const inPart = (part: DOMRect, top: number, bottom: number) => holes.filter((b) => beside(part, b) && Math.min(bottom, b.bottom) - Math.max(top, b.top) > 1);
  const broken = (part: DOMRect, top: number, bottom: number) => inPart(part, top, bottom).length > 0;
  // What sunk ones take of a box whose content stands below them.
  const above = (part: DOMRect) => Math.max(0, ...inPart(part, part.top, part.bottom).map((b) => b.bottom - part.top));
  return { within, broken, above };
}
const isSunk = (f: HTMLElement): boolean => f.style.clear !== 'both' || !!f.closest('[data-band-over]');

/** What the bands anchored in a block take of the flow less what bands fill of its boxes as
 *  drawn: the height to add for each to count with its own line, wherever it is drawn. */
export function bandShift(el: Element, bands: HTMLElement[], scale: number, above: number): number {
  if (!bands.length) return 0;
  const { within, above: over } = bandCover(bands), lead = leadLift(el, above);
  return bandsIn(el).reduce((sum, f) => sum + bandPx(f) + (lead?.frame === f ? lead.flow : 0), 0)
    - Array.from(el.getClientRects()).reduce((sum, r) => sum + within(r, r.top, r.bottom) + over(r), 0) / scale;
}

// The side frames of a paragraph whose other frames take no room beside its text; null where
// one does (in the line, two bands side by side), whose lines are not the text's alone.
export function sideFrames(el: Element): HTMLElement[] | null {
  const frames = Array.from(el.querySelectorAll<HTMLElement>('.image-node, .textbox-node')).filter((f) => !f.parentElement?.closest('.textbox-node'));
  const side = frames.filter((f) => /^(left|right)$/.test(f.dataset.wrap ?? '') && !!f.style.float);
  const bands = [...bandsIn(el), ...sunkBandsIn(el)];
  return frames.every((f) => side.includes(f) || bands.includes(f) || /absolute|fixed/.test(getComputedStyle(f).position)) ? side : null;
}

// The lines of a block the plan cuts between lines, null where something in it takes room of its own.
function slicesOf(el: HTMLElement, scale: number, bands: HTMLElement[], above: number): ReturnType<typeof textSlices> {
  const framed = !!el.querySelector('img, .image-node, .textbox-node');
  return TEXT_BLOCK.test(el.tagName) && (!framed || (el.tagName === 'P' && sideFrames(el))) && !el.querySelector('.formula, table')
    ? textSlices(el, scale, Array.from(el.querySelectorAll<HTMLElement>('[data-col-spacer]')), bands, above) : null;
}

/** The height of a text block the engine broke between columns, by its lines: its box fills a
 *  column to the foot, an empty line's room there with it. Null for any other block. */
export function brokenTextPx(el: Element, scale: number, bands: HTMLElement[], above: number): number | null {
  if (!(el instanceof HTMLElement) || el.getClientRects().length < 2) return null;
  return slicesOf(el, scale, bands, above)?.units.reduce((sum, u) => sum + u, 0) ?? null;
}

// Where a paragraph's side frames end, by their place in its text: an engine that found no
// room for one draws it in another column, or in two. A paragraph not cut is one slice.
function frameReaches(el: HTMLElement, side: HTMLElement[], sliced: boolean, scale: number, lead: ReturnType<typeof leadLift>): FillBlock['frames'] {
  const pad = parseFloat(getComputedStyle(el).paddingTop) || 0;
  const top = el.getClientRects()[0]?.top ?? 0;
  return side.map((f) => {
    const before = lineRects(el, f);
    const unit = Math.max(0, before.length - 1);
    const cs = getComputedStyle(f);
    const reach = (parseFloat(cs.marginTop) || 0) + f.offsetHeight + Math.min(0, parseFloat(cs.marginBottom) || 0);
    if (lead?.frame === f) return { unit: 0, reach: reach + lead.flow + pad, atTop: lead.top };
    if (sliced && unit > 0) return { unit, reach };
    return { unit: 0, reach: reach + (unit > 0 ? Math.max(0, before[unit].top - top) / scale : pad) };
  });
}

// A block's sunk frames below the line each is anchored in: one leading the block from its top.
function sunkIn(el: HTMLElement, units: number[], above: number): FillBlock['sunk'] {
  const all = sunkBandsIn(el);
  if (!all.length) return undefined;
  const rise = spaceRise(el, above), flow = leadBandTops(el, rise), open = leadBandTops(el, 0);
  const out = all.map((f) => {
    const cs = getComputedStyle(f), size = f.offsetHeight, below = parseFloat(cs.marginBottom) || 0;
    const at = flow.get(f), unit = at ? 0 : Math.min(units.length, Math.max(1, lineRects(el, f).length)) - 1;
    const top = at?.top ?? units[unit] + (parseFloat(cs.marginTop) || 0);
    return { unit, top, bottom: top + size, end: top + size + below, atTop: at ? (open.get(f)?.top ?? top) - top : 0, beside: textBeside(f) };
  });
  // Of two sharing a band the lines run on beside the longer.
  const pair = out.filter((_, i) => all[i].style.clear !== 'both');
  if (pair.length === 2 && !pair[0].beside) {
    const [short, long] = pair[0].end <= pair[1].end ? pair : [pair[1], pair[0]];
    short.top = Math.max(short.top, long.top);
    long.beside = true;
  }
  return out;
}

/** The bands of a section's blocks, sunk ones too. */
export const sectionBands = (children: Element[]): HTMLElement[] => children.flatMap((c) => [...bandsIn(c), ...sunkBandsIn(c)]);

// A block's margin on one side; a list's paragraphs reach theirs through it.
function edgeMargin(el: Element, side: 'Top' | 'Bottom'): number {
  let margin = 0;
  for (let at: Element | null = el; at; at = /^(UL|OL|LI)$/.test(at.tagName) ? (side === 'Top' ? at.firstElementChild : at.lastElementChild) : null) {
    margin = Math.max(margin, parseFloat(getComputedStyle(at)[`margin${side}`]) || 0);
  }
  return margin;
}

/** The plan input of a section's blocks, measured as they render; null where a block is
 *  one the plan cannot measure or draw (a picture's line, a list, a table cut in two). */
export function measureColumnBlocks(children: HTMLElement[], scale: number): MeasuredBlock[] | null {
  const out: MeasuredBlock[] = [];
  const bands = sectionBands(children);
  let last = 0;
  for (const el of children) {
    const above = last;
    const heading = /^H/.test(el.tagName);
    const below = last = edgeMargin(el, 'Bottom');
    const base = {
      marginTop: Math.max(above, edgeMargin(el, 'Top')),
      below,
      widow: el.dataset.widowControl !== 'false' && !/^[UO]L$/.test(el.tagName),
      keepLines: el.dataset.keepLines === 'true',
      keepNext: heading ? el.dataset.keepNext !== 'false' : el.dataset.keepNext === 'true',
      breakBefore: el.dataset.pageBreakBefore === 'column',
      // As editor.css clears it.
      clears: out.length > 0 && children[out.length - 1].dataset.wrapBand === 'true' && el.dataset.wrapBand === undefined,
    };
    const lead = leadLift(el, above);
    const side = el.tagName === 'P' ? sideFrames(el) : null;
    const sliced = slicesOf(el, scale, bands, above);
    const frames = { ...(side?.length && { frames: frameReaches(el, side, !!sliced, scale, lead) }), ...(lead && bands.includes(lead.frame) && !isSunk(lead.frame) && { atTop: lead.top }) };
    if (sliced) {
      out.push({ ...base, ...frames, sunk: sunkIn(el, sliced.units, above), units: sliced.units, lines: sliced.lines, ...(isListEl(el) && { stay: listStays(el) }) });
      continue;
    }
    const byRows = rowSlices(el, scale);
    if (byRows) {
      // A column the table goes on in opens with a copy of its repeated header rows.
      out.push({ ...base, widow: false, rowLead: ROW_LEAD_PX + byRows.headerPx, units: byRows.units, lines: byRows.units.map(() => null), rows: byRows.rows, headerRows: byRows.header });
      continue;
    }
    // Anything else is one slice; it must not be cut, which the fill keeps to. A table the
    // engine cut between columns is measured by its rows, a row WebKit split by its parts.
    // A frame reaching into the next column gives its paragraph an empty box there.
    const frags = columnParts(el, scale);
    const table = el.querySelector(':scope > table');
    const trs = table ? tableRowEls(table) : [];
    const first = trs.length ? rowRects(trs[0])[0] : undefined;
    const end = trs.length ? rowRects(trs[trs.length - 1]) : undefined;
    const height = frags.length === 1 ? frags[0].height
      : first && end?.length ? trs.reduce((s, r) => s + rowHeight(r), first.top - frags[0].top + frags[frags.length - 1].bottom - end[end.length - 1].bottom) : NaN;
    if (!(height > 0)) return null;
    const units = [height / scale + bandShift(el, bands, scale, above)];
    out.push({ ...base, ...frames, sunk: sunkIn(el, units, above), units, lines: [null] });
  }
  return out;
}
