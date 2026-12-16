import { lineRects, type LineRect } from './columns';

// Where a columns section's columns break, decided here instead of by the engine: only
// Chromium applies CSS orphans/widows in a multi-column box, and no engine balances with
// keep-with-next, so each drew another split. columnsFlow.ts draws the plan with a fixed
// height and a spacer before each column's first line (docs/architecture/pagination.md).

/** A block of the section as the plan sees it: its slices in flow order, in document px. */
export type FillBlock = {
  // The heights of the slices a column break may fall between (a paragraph's lines);
  // one slice is a block nothing may cut.
  units: number[];
  // Space above, dropped where the block opens a column.
  marginTop: number;
  // Widow/orphan control: two lines at least on either side of a break.
  widow: boolean;
  keepLines: boolean;
  keepNext: boolean;
  // A column break opens a column before it.
  breakBefore: boolean;
};

/** A column's start: before slice `unit` of block `block`. */
export type ColumnCut = { block: number; unit: number };
export type ColumnPlan = { cuts: ColumnCut[]; heights: number[] };

// A slice fits up to this much past the column end (sub-pixel rounding of the measure).
const FIT_EPS_PX = 0.5;

/** Sequential fill into `count` columns of `height`, with the text-flow rules both word
 *  processors apply at a column break; null when the blocks do not fit. */
export function fillColumns(blocks: FillBlock[], height: number, count: number): ColumnPlan | null {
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
    let retry = false;
    const close = () => { heights[heights.length - 1] = used; return heights.length < count; };
    const open = (block: number, unit: number) => { cuts.push({ block, unit }); heights.push(0); used = 0; };
    for (let b = 0; b < blocks.length && !retry; b++) {
      const B = blocks[b];
      const n = B.units.length;
      if (used > 0 && (B.breakBefore || pushed.has(b))) {
        if (!close()) return null;
        open(b, 0);
      }
      opens[b] = used === 0;
      whole[b] = true;
      for (let u = 0; u < n; ) {
        let at = u === 0 && used > 0 ? used + B.marginTop : used;
        let k = u;
        while (k < n && at + B.units[k] <= height + FIT_EPS_PX) at += B.units[k++];
        if (k === n) { used = at; break; }
        let keep = k;
        if (B.keepLines || n === 1) keep = u;
        else if (B.widow) {
          if (n - keep === 1) keep--;
          if (u === 0 && keep === 1) keep = 0;
          keep = Math.max(keep, u);
        }
        // At a column's top a rule that would leave it empty yields.
        if (keep === u && used === 0) keep = k;
        if (keep === u && used === 0) return null; // one slice taller than the column
        if (keep === u && u === 0 && b > 0 && blocks[b - 1].keepNext && whole[b - 1] && !opens[b - 1] && !pushed.has(b - 1)) {
          pushed.add(b - 1);
          retry = true;
          break;
        }
        if (keep > u) {
          used = u === 0 && used > 0 ? used + B.marginTop : used;
          for (let j = u; j < keep; j++) used += B.units[j];
          whole[b] = false;
        }
        if (!close()) return null;
        open(b, keep);
        u = keep;
      }
    }
    if (!retry) { close(); return { cuts, heights }; }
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
    if (fillColumns(blocks, mid, count)) hi = mid;
    else lo = mid;
  }
  return fillColumns(blocks, hi, count);
}

const TEXT_BLOCK = /^(P|H[1-9]|H10|UL|OL)$/;

/** A measured block: its plan input and, per slice, the line it starts with (viewport). */
export type MeasuredBlock = FillBlock & { lines: (LineRect | null)[] };

// A block's slices from its rendered lines. Each line's box starts its half leading above
// the glyphs (`lineRects` already lifts a line with emphasis marks); a line that ends a
// column fragment has no next top, so it takes the block's line advance plus its own lift.
function textSlices(el: HTMLElement, scale: number, spacers: HTMLElement[]): { units: number[]; lines: LineRect[] } | null {
  const frags = Array.from(el.getClientRects()).filter((r) => r.height > 0);
  const lines = lineRects(el);
  if (!frags.length || !lines.length) return null;
  const fragOf = lines.map((l) => {
    const cx = (l.left + l.right) / 2;
    const cy = l.top + l.height / 2;
    return frags.findIndex((f) => cx >= f.left - 1 && cx <= f.right + 1 && cy >= f.top - 1 && cy <= f.bottom + 1);
  });
  if (fragOf.some((f, i) => f < 0 || (i > 0 && f < fragOf[i - 1]))) return null;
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
  const half = lines[0].top - frags[0].top;
  const advances: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    if (fragOf[i] === fragOf[i - 1] && !lines[i - 1].up) advances.push(lines[i].top - lines[i - 1].top);
  }
  advances.sort((a, b) => a - b);
  const cssLine = parseFloat(getComputedStyle(el).lineHeight) * scale;
  const advance = advances.length ? advances[advances.length >> 1] : Number.isFinite(cssLine) ? cssLine : lines[0].height;
  const units: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const top = i === 0 ? frags[0].top : lines[i].top - half;
    let bottom: number;
    if (i + 1 < lines.length && fragOf[i + 1] === fragOf[i]) bottom = lines[i + 1].top - half;
    else if (i + 1 === lines.length) bottom = ends[fragOf[i]];
    else bottom = lines[i].top - half + advance + (lines[i].up ?? 0);
    if (!(bottom > top)) return null;
    units.push((bottom - top) / scale);
  }
  // Space below a block ends its last fragment; lines alone cannot have missed more.
  const total = frags.reduce((s, f, i) => s + ends[i] - f.top, 0) / scale;
  const sum = units.reduce((s, u) => s + u, 0);
  if (frags.length === 1 && Math.abs(total - sum) > 1) return null;
  return { units, lines };
}

/** The plan input of a section's blocks, measured as they render; null where a block is
 *  one the plan cannot measure or draw (a picture's line, a list, a table cut in two). */
export function measureColumnBlocks(children: HTMLElement[], scale: number): MeasuredBlock[] | null {
  const out: MeasuredBlock[] = [];
  for (const el of children) {
    const cs = getComputedStyle(el);
    const heading = /^H/.test(el.tagName);
    const base = {
      marginTop: parseFloat(cs.marginTop) || 0,
      widow: el.dataset.widowControl !== 'false' && !/^[UO]L$/.test(el.tagName),
      keepLines: el.dataset.keepLines === 'true',
      keepNext: heading ? el.dataset.keepNext !== 'false' : el.dataset.keepNext === 'true',
      breakBefore: el.dataset.pageBreakBefore === 'column',
    };
    const spacers = Array.from(el.querySelectorAll<HTMLElement>('[data-col-spacer]'));
    const sliced = TEXT_BLOCK.test(el.tagName) && !el.querySelector('img, .textbox-node, .formula, table')
      ? textSlices(el, scale, spacers) : null;
    if (sliced) {
      out.push({ ...base, units: sliced.units, lines: sliced.lines });
      continue;
    }
    // Anything else is one slice; it must not be cut, which the fill keeps to. A table the
    // engine cut between columns is measured by its rows, a row WebKit split by its parts.
    const frags = Array.from(el.getClientRects());
    const trs = Array.from(el.querySelectorAll(':scope > table > tbody > tr'));
    const rows = trs.map((r) => r.getBoundingClientRect());
    const own = (r: Element) => Array.from(r.getClientRects()).reduce((s, c) => s + c.height, 0);
    const height = frags.length === 1 ? frags[0].height
      : rows.length ? trs.reduce((s, r) => s + own(r), rows[0].top - frags[0].top + frags[frags.length - 1].bottom - rows[rows.length - 1].bottom) : NaN;
    if (!(height > 0)) return null;
    out.push({ ...base, units: [height / scale], lines: [null] });
  }
  return out;
}
