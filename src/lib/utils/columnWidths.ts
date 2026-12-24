// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Columns of unequal width (DOCX w:cols w:equalWidth="0", ODF style:column rel-width).
// Kept as one string of whole twips, so it compares by value: the text width it was read
// against, then width and gap in turn ("9072 2000 500 6572"). null = equal columns.

export const cmToTwips = (cm: number): number => (cm * 1440) / 2.54;
export const twipsToCm = (twips: number): number => (twips / 1440) * 2.54;
const MAX_GAP_CM = 5; // columns.ts' MAX_COLUMN_GAP_CM, which the gap attribute is held to
// Page sizes and margins are kept to a hundredth of a centimetre, so a text width comes back this near.
export const TEXT_TOLERANCE_TWIPS = 20;
// Columns LibreOffice writes equal differ by its rounding; so little is not to be seen.
const EQUAL_TOLERANCE_TWIPS = 10;

export interface ColumnWidths {
  /** Text width of each column, in twips. */
  widths: number[];
  /** The gap after each column but the last, in twips. */
  gaps: number[];
}

const sum = (list: number[]): number => list.reduce((a, b) => a + b, 0);

function parse(value: unknown): (ColumnWidths & { text: number }) | null {
  if (typeof value !== 'string' || !/^\d{1,6}(?: \d{1,6}){3,}$/.test(value)) return null;
  const [text, ...rest] = value.split(' ').map(Number);
  const widths = rest.filter((_, i) => i % 2 === 0);
  const gaps = rest.filter((_, i) => i % 2 === 1);
  return gaps.length === widths.length - 1 && text > 0 && widths.every((w) => w > 0) ? { text, widths, gaps } : null;
}

/** The value as an attribute may hold it: null for anything malformed. */
export function columnWidthsAttr(value: unknown): string | null {
  return parse(value) ? (value as string) : null;
}

/** The attribute for columns read from a file; null where they are equal ones filling the text.
 *  LibreOffice saves its equal columns as equal shares, half a gap inside each: the inner ones narrower. */
export function storeColumnWidths(textCm: number, widths: number[], gaps: number[]): string | null {
  const text = Math.round(cmToTwips(textCm));
  const w = widths.map(Math.round);
  const g = gaps.map(Math.round);
  const near = (list: number[]) => Math.max(...list) - Math.min(...list) <= EQUAL_TOLERANCE_TWIPS;
  const shares = w.map((width, i) => width + ((g[i - 1] ?? 0) + (g[i] ?? 0)) / 2);
  if ((near(w) || near(shares)) && near(g) && Math.abs(sum(w) + sum(g) - text) <= TEXT_TOLERANCE_TWIPS) return null;
  return columnWidthsAttr([text, ...w.flatMap((width, i) => (i < g.length ? [width, g[i]] : [width]))].join(' '));
}

/** The first gap in cm, which is what the section's own gap attribute shows. */
export function firstGapCm(value: string | null): number | null {
  const own = parse(value);
  return own ? Math.min(MAX_GAP_CM, Math.round(twipsToCm(own.gaps[0]) * 100) / 100) : null;
}

/**
 * The widths and gaps to write for a section of `count` columns, `gapCm` apart, in a text
 * `textCm` wide. Another count makes the columns equal (null); another gap goes between all
 * of them; the widths then take what the gaps leave of the text, in their stored proportion.
 */
export function columnWidthsFor(value: unknown, count: number, gapCm: number, textCm: number): ColumnWidths | null {
  const own = parse(value);
  if (!own || own.widths.length !== count) return null;
  const sameGap = Math.abs(gapCm - firstGapCm(value as string)!) < 0.015;
  const gaps = sameGap ? own.gaps : own.gaps.map(() => Math.round(cmToTwips(gapCm)));
  const now = Math.round(cmToTwips(textCm));
  const text = Math.abs(now - own.text) <= TEXT_TOLERANCE_TWIPS ? own.text : now;
  if (sameGap && text === own.text) return own;
  const scale = (text - sum(gaps)) / (own.text - sum(own.gaps));
  const widths = own.widths.map((w) => Math.round(w * scale));
  return Number.isFinite(scale) && widths.every((w) => w > 0) ? { widths, gaps } : null;
}

/** Whether two fragments' attributes make one section, for the editor and every export. */
export function sameColumns(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return a.count === b.count && a.gapCm === b.gapCm && !!a.separator === !!b.separator && (a.widths ?? null) === (b.widths ?? null);
}
