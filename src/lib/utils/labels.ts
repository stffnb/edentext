// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { PAGE_FORMAT_CM } from '../storage/pageFormat';
import type { TemplateData } from '../templates/types';
import { P, ROW, T, TBL, TC, type N } from '../templates/builders';
import { mergeDocument, type MergeSource } from './mailMerge';

// Address labels: a sheet format and one text (or one per record) → a new document whose
// one table has the sheet's exact cells. See docs/architecture/mail-merge.md, Labels.

/** A sheet of labels in mm: the grid, a label's size, the first one's place, the gaps between. */
export type LabelSheet = {
  page: 'A4' | 'letter';
  cols: number; rows: number;
  width: number; height: number;
  top: number; left: number;
  gapX: number; gapY: number;
};

const sheet = (page: LabelSheet['page'], cols: number, rows: number, width: number, height: number, top: number, left: number, gapX = 0): LabelSheet =>
  ({ page, cols, rows, width, height, top, left, gapX, gapY: 0 });
const inches = (cols: number, rows: number, width: number, height: number, top: number, left: number, gapX: number): LabelSheet =>
  sheet('letter', cols, rows, width * 25.4, height * 25.4, top * 25.4, left * 25.4, gapX * 25.4);

export const LABEL_SHEETS: readonly LabelSheet[] = [
  sheet('A4', 3, 8, 70, 37, 0.5, 0),
  sheet('A4', 3, 8, 70, 36, 4.5, 0),
  sheet('A4', 3, 7, 70, 42.3, 0.45, 0),
  sheet('A4', 3, 7, 63.5, 38.1, 15.15, 7.2, 2.55),
  sheet('A4', 4, 10, 48.5, 25.4, 21.5, 8),
  sheet('A4', 2, 8, 105, 37, 0.5, 0),
  sheet('A4', 2, 7, 99.1, 38.1, 15.15, 4.65, 2.5),
  sheet('A4', 2, 4, 105, 74, 0.5, 0),
  sheet('A4', 2, 4, 99.1, 67.7, 13.1, 4.65, 2.5),
  sheet('A4', 2, 2, 105, 148, 0.5, 0),
  inches(3, 10, 2.625, 1, 0.5, 0.1875, 0.125),
  inches(2, 10, 4, 1, 0.5, 0.15625, 0.1875),
  inches(2, 7, 4, 4 / 3, 5 / 6, 0.15625, 0.1875),
  inches(2, 5, 4, 2, 0.5, 0.15625, 0.1875),
  inches(2, 3, 4, 10 / 3, 0.5, 0.15625, 0.1875),
];

/** The largest first margin and the largest page margin the page setup keeps, in mm. */
export const MAX_LABEL_MARGIN = 100;
export const MAX_LABEL_LINES = 50;

const spanX = (s: LabelSheet) => s.left + s.cols * s.width + (s.cols - 1) * s.gapX;
const spanY = (s: LabelSheet) => s.top + s.rows * s.height + (s.rows - 1) * s.gapY;

/** Whether the grid is a real one and lies on its page, to a rounded tenth of a millimetre. */
export function sheetFits(s: LabelSheet): boolean {
  const page = PAGE_FORMAT_CM[s.page];
  const whole = (n: number) => Number.isInteger(n) && n >= 1 && n <= MAX_LABEL_LINES;
  const margin = (n: number) => n >= 0 && n <= MAX_LABEL_MARGIN;
  return whole(s.cols) && whole(s.rows) && s.width >= 10 && s.height >= 5 && [s.top, s.left, s.gapX, s.gapY].every(margin)
    && spanX(s) <= page.w * 10 + 0.11 && spanY(s) <= page.h * 10 + 0.11;
}

/** A column as the label's text names it, on one line. */
export const fieldToken = (name: string): string => `«${name.replace(/\s+/g, ' ')}»`;

// A line's words with the columns named in them (`«Name»`, any case) as merge fields.
function lineNodes(line: string, fields: readonly string[]): N[] {
  const names = new Map(fields.map((f) => [fieldToken(f).toLowerCase(), f]));
  return line.split(/(«[^»]*»+)/).filter(Boolean).map((part) => {
    const name = names.get(part.toLowerCase());
    return name === undefined ? T(part) : { type: 'mergeField', attrs: { name } };
  });
}

// One label's paragraphs: the fields filled and the lines they leave empty dropped as a
// merged letter's are, and a line starts at its first word (an empty title before a name).
function labelText(lines: N[], source: MergeSource, record: Record<string, string>): string[] {
  const filled = mergeDocument({ content: lines }, { ...source, records: [record] }).content ?? [];
  return filled.map((p) => (p.content ?? []).map((n) => (n.type === 'hardBreak' ? '\n' : n.text ?? '')).join('')).map((l) => (source.fields.length ? l.replace(/^[^\S\n]+/gm, '') : l));
}

// Exact rows clip, so a text too tall at the body's 12pt takes the largest size that fits (0
// where none does), its lines broken by the average width of a letter, a capital and an East
// Asian character in the body font, in ems.
const SIZES = [12, 11, 10, 9, 8, 7];
const WIDE = /[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]/g;
const emsOf = (word: string) => word.length * 0.44 + 0.24 * (word.match(/\p{Lu}/gu)?.length ?? 0) + 0.56 * (word.match(WIDE)?.length ?? 0);
function brokenLines(words: number[], room: number): number {
  let lines = 1, used = 0;
  for (const w of words) {
    if (used && used + w > room) { lines++; used = 0; }
    used += w;
    if (used > room) { lines += Math.ceil(used / room) - 1; used %= room; }
  }
  return lines;
}
function sizeFor(texts: string[][], s: LabelSheet): number {
  const perPt = 25.4 / 72, width = s.width - 2 * insetOf(s);
  const labels = texts.map((ls) => ls.flatMap((l) => l.split('\n')).map((l) => l.split(/(?<=[\s-])/).map(emsOf)));
  const fits = (pt: number) => labels.every((ls) => ls
    .reduce((n, l) => n + brokenLines(l, width / (pt * perPt)), 0) * pt * 1.15 * perPt <= s.height);
  return SIZES.find(fits) ?? 0;
}
const insetOf = (s: LabelSheet) => Math.min(5, s.width / 10);

// The text of every label in turn: one per record, or `copies` of the same.
function labelTexts(text: string, source: MergeSource | null, copies: number): string[][] {
  const lines = text.replace(/\s+$/, '').split('\n').map((l) => P(null, ...lineNodes(l, source?.fields ?? [])));
  if (source) return source.records.map((r) => labelText(lines, source, r));
  return Array<string[]>(copies).fill(labelText(lines, { name: '', fields: [], records: [] }, {}));
}

/** Whether some label's text is, by the estimate, cut off even at the smallest size. */
export const labelsTooFull = (s: LabelSheet, text: string, source: MergeSource | null = null): boolean =>
  sizeFor(labelTexts(text, source, 1), s) === 0;

const NO_LINES = { borderTop: 'none', borderRight: 'none', borderBottom: 'none', borderLeft: 'none' };
// The end of the page a table's last row leaves free: the paragraph after it (1pt) and the
// rounding of a file's row heights.
const TAIL = 0.8;
const px = (mm: number) => Math.round((mm * 9600) / 25.4) / 100;

/**
 * The document of labels: `text` on every label of one sheet, or with a source one label per
 * record, `«Column»` standing for its value. `first`: the first free label of the first sheet.
 */
export function labelDocument(s: LabelSheet, text: string, source: MergeSource | null = null, first = 1): TemplateData {
  const perSheet = s.cols * s.rows;
  const skip = Math.min(perSheet, Math.max(1, Math.round(first) || 1)) - 1;
  const texts = labelTexts(text, source, perSheet - skip);
  const sheets = Math.max(1, Math.ceil((texts.length + skip) / perSheet));

  // What the page keeps beside and under the grid; past what a page margin holds, the table's
  // own margin and a row between the sheets take the rest.
  const page = PAGE_FORMAT_CM[s.page];
  const right = Math.max(0, page.w * 10 - spanX(s)), below = Math.max(0, page.h * 10 - spanY(s));
  const wide = Math.max(0, right - MAX_LABEL_MARGIN), tall = Math.max(0, below - MAX_LABEL_MARGIN - TAIL);
  // A sheet filled to its edge has no room for the tail: its last row gives it up.
  const short = Math.max(0, TAIL - below);

  const inset = insetOf(s);
  const pad = [0, inset / 10, 0, inset / 10];
  const size = sizeFor(texts, s) || SIZES[SIZES.length - 1];
  const attrs = size === 12 ? null : { fontSize: `${size}pt` };
  const label = (at: number) => TC({ ...NO_LINES, cellPadding: pad, verticalAlign: 'middle', colwidth: [Math.round(s.width * 100)] },
    ...(texts[at] ?? ['']).map((line) => P(attrs, ...line.split('\n').flatMap((l, i) => [...(i ? [{ type: 'hardBreak' }] : []), T(l)]))));
  const blank = (mm: number) => TC({ ...NO_LINES, cellPadding: [0, 0, 0, 0], colwidth: [Math.round(mm * 100)] }, P({ lineHeight: '1pt' }));
  const row = (mm: number, cell: (col: number) => N) => ({
    ...ROW(...Array.from({ length: s.cols }, (_, c) => [...(c && s.gapX ? [blank(s.gapX)] : []), cell(c)]).flat()),
    attrs: { rowHeight: px(mm), fixedHeight: true, cantSplit: true },
  });
  const rows: N[] = [];
  for (let n = 0; n < sheets; n++) {
    for (let r = 0; r < s.rows; r++) {
      if (r && s.gapY) rows.push(row(s.gapY, () => blank(s.width)));
      rows.push(row(s.height - (r === s.rows - 1 ? short : 0), (c) => label((n * s.rows + r) * s.cols + c - skip)));
    }
    if (tall && n < sheets - 1) rows.push(row(tall, () => blank(s.width)));
  }
  return {
    content: { type: 'doc', content: [TBL(wide ? { marginRight: wide / 10 } : null, ...rows), P({ lineHeight: '1pt' })] },
    format: s.page,
    margins: { top: s.top / 10, left: s.left / 10, right: Math.min(right, MAX_LABEL_MARGIN) / 10, bottom: Math.min(Math.max(0, below - TAIL), MAX_LABEL_MARGIN) / 10 },
  };
}
