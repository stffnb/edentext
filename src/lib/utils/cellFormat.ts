// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The number format a table cell prints its value in (LibreOffice's Table ▸ Number
// Format, Word's `\#` field switch). The set is the common head of both dialogs'
// lists — numbers, percentages, the locale's currency and its short date.

import { formatCellNumber, parseCellNumber, type NumberLocale } from './tableFormula';

export type CellFormat =
  'general' | 'int' | 'dec2' | 'group2' | 'percent' | 'percent2' | 'currency' | 'date';

export const CELL_FORMATS: CellFormat[] =
  ['general', 'int', 'dec2', 'group2', 'percent', 'percent2', 'currency', 'date'];

// Word reads a `\#` picture with the *reader's* regional separators (a German Word takes
// `.` as grouping, so "0.00" prints 84 as "084") — write the document language's own.
function numberSeparators(lang: string): { group: string; decimal: string } {
  const parts = new Intl.NumberFormat(lang || 'en').formatToParts(1234567.5);
  const pick = (t: string, fb: string) => parts.find((p) => p.type === t)?.value ?? fb;
  // Any spacing group char (a no-break space) becomes the plain space Word's dialog writes.
  return { group: pick('group', ',').replace(/\s/gu, ' '), decimal: pick('decimal', '.') };
}

/** Word's picture switch for a format, as its own dialog writes it in that locale. */
export function cellFormatCode(format: CellFormat, lang: string): string {
  const { group, decimal } = numberSeparators(lang);
  if (format === 'currency') {
    const { symbol, before, space } = currencyParts(lang);
    const body = `#${group}##0${decimal}00`;
    return before ? `${symbol}${space}${body}` : `${body}${space}${symbol}`;
  }
  if (format === 'date') {
    return datePattern(lang)
      .map((f) => (f.kind === 'literal' ? f.text : f.kind[0].replace('m', 'M').repeat(f.digits)))
      .join('');
  }
  const codes: Record<string, string> = {
    general: '', int: '0', dec2: `0${decimal}00`, group2: `#${group}##0${decimal}00`,
    percent: '0%', percent2: `0${decimal}00%`,
  };
  return codes[format] ?? '';
}

// Read by shape, not by string match: the producer's locale decides which of `.`/`,`
// is the decimal (it is the one closing the digit picture), the other one is grouping.
export function cellFormatFromCode(code: string): CellFormat | null {
  const key = code.trim();
  if (key === '') return 'general';
  if (!/[#0]/.test(key) && /[yMd]/.test(key)) return 'date';
  if (/[^#0.,;()%\s+-]/u.test(key)) return 'currency';
  const tail = /([.,])([0#]+)%?\s*$/.exec(key);
  const decimals = tail ? tail[2].length : 0;
  const grouping = /[0#][\s.,][0#]/u.test(tail ? key.slice(0, tail.index) : key);
  if (key.includes('%')) return decimals >= 2 ? 'percent2' : 'percent';
  if (grouping) return 'group2';
  return decimals >= 2 ? 'dec2' : 'int';
}

export function isCellFormat(v: unknown): v is CellFormat {
  return typeof v === 'string' && (CELL_FORMATS as string[]).includes(v);
}

/** The shape of one format, which is all both file formats record about it. */
export type FormatKind = 'number' | 'percent' | 'currency' | 'date';
export type FormatSpec = { decimals: number; grouping: boolean; kind: FormatKind };

export const CELL_FORMAT_SPECS: Record<CellFormat, FormatSpec> = {
  general: { decimals: 0, grouping: false, kind: 'number' },
  int: { decimals: 0, grouping: false, kind: 'number' },
  dec2: { decimals: 2, grouping: false, kind: 'number' },
  group2: { decimals: 2, grouping: true, kind: 'number' },
  percent: { decimals: 0, grouping: false, kind: 'percent' },
  percent2: { decimals: 2, grouping: false, kind: 'percent' },
  currency: { decimals: 2, grouping: true, kind: 'currency' },
  date: { decimals: 0, grouping: false, kind: 'date' },
};

/** A file's number style read back as the nearest format we offer. */
export function cellFormatFromSpec(spec: FormatSpec): CellFormat {
  if (spec.kind === 'currency' || spec.kind === 'date') return spec.kind;
  if (spec.kind === 'percent') return spec.decimals >= 2 ? 'percent2' : 'percent';
  if (spec.grouping) return 'group2';
  if (spec.decimals >= 2) return 'dec2';
  return 'int';
}

// The currency a language spends, as LibreOffice takes it from the document's own
// language. The bundled dictionaries are en-US and de-DE; a neighbour keeps its own.
const CURRENCY_BY_REGION: Record<string, string> = {
  US: 'USD', DE: 'EUR', AT: 'EUR', FR: 'EUR', IT: 'EUR', ES: 'EUR', PT: 'EUR', GR: 'EUR', NL: 'EUR', BE: 'EUR', IE: 'EUR', GB: 'GBP', CH: 'CHF', RU: 'RUB', UA: 'UAH',
  CN: 'CNY', TW: 'TWD', HK: 'HKD', MO: 'MOP', SG: 'SGD', JP: 'JPY', ID: 'IDR', EG: 'EGP', SA: 'SAR', IR: 'IRR', PL: 'PLN', KR: 'KRW',
};

export function localeCurrency(lang: string): string {
  const region = new Intl.Locale(lang || 'en').maximize().region ?? 'US';
  return CURRENCY_BY_REGION[region] ?? 'USD';
}

/** Where the locale puts its currency symbol, read off Intl rather than a table. */
export function currencyParts(lang: string): { symbol: string; before: boolean; space: string } {
  const parts = new Intl.NumberFormat(lang || 'en', { style: 'currency', currency: localeCurrency(lang) })
    .formatToParts(1234.5);
  const at = parts.findIndex((p) => p.type === 'currency');
  const num = parts.findIndex((p) => p.type === 'integer');
  const gap = parts[at < num ? at + 1 : at - 1];
  return {
    symbol: parts[at]?.value ?? '¤',
    before: at < num,
    space: gap?.type === 'literal' ? gap.value : '',
  };
}

export type DateField =
  | { kind: 'literal'; text: string }
  | { kind: 'day' | 'month' | 'year'; digits: number };

/** The locale's short date as its fields, from Intl: the order, padding and separators. */
export function datePattern(lang: string): DateField[] {
  const ref = new Date(Date.UTC(2023, 2, 5)); // single-digit day and month → is it padded?
  return new Intl.DateTimeFormat(lang || 'en', { dateStyle: 'short', timeZone: 'UTC' })
    .formatToParts(ref)
    .map((p): DateField => (p.type === 'day' || p.type === 'month' || p.type === 'year'
      ? { kind: p.type, digits: p.value.length }
      : { kind: 'literal', text: p.value }));
}

// A cell's number as a date: LibreOffice's own day 0 is 1899-12-30 (probed — serial
// 45000 renders as 15.03.2023). Out of the calendar's range it stays a number.
const DATE_EPOCH = Date.UTC(1899, 11, 30);

export function serialToDate(n: number): Date | null {
  const d = new Date(DATE_EPOCH + Math.round(n) * 86400000);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * A value printed in its cell's format. `general` is the editor's own rendering —
 * no grouping, the locale's decimal separator, the float noise rounded off.
 */
export function formatCellValue(n: number, format: CellFormat, loc: NumberLocale, lang: string): string {
  if (!Number.isFinite(n)) return '';
  if (format === 'general') return formatCellNumber(n, loc);
  const spec = CELL_FORMAT_SPECS[format];
  if (spec.kind === 'date') {
    const date = serialToDate(n);
    if (!date) return formatCellNumber(n, loc);
    return new Intl.DateTimeFormat(lang || 'en', { dateStyle: 'short', timeZone: 'UTC' }).format(date);
  }
  const value = spec.kind === 'percent' ? n * 100 : n;
  const body = new Intl.NumberFormat(lang || 'en', {
    style: spec.kind === 'currency' ? 'currency' : 'decimal',
    currency: spec.kind === 'currency' ? localeCurrency(lang) : undefined,
    minimumFractionDigits: spec.decimals,
    maximumFractionDigits: spec.decimals,
    useGrouping: spec.grouping ? 'always' : false,
  }).format(value);
  return spec.kind === 'percent' ? `${body}%` : body;
}

/** A cell's text read back as a value in any of the formats: a plain number, a percentage,
 *  the language's currency or its short date (as a serial day); null for anything else. */
export function parseCellValue(text: string, loc: NumberLocale, lang: string): number | null {
  if (!/\d/.test(text)) return null;
  const date = parseShortDate(text.trim(), lang);
  if (date != null) return date;
  const plain = parseCellNumber(text, loc);
  if (plain != null) return plain;
  let s = withoutCurrency(text, lang) ?? text.trim();
  const percent = s.endsWith('%');
  if (percent) s = s.slice(0, -1);
  // Intl writes a negative amount with the minus sign, not the hyphen.
  const n = parseCellNumber(s.replace(/−/g, '-'), loc);
  return n == null ? null : percent ? n / 100 : n;
}

// The amount without the language's currency sign before or behind it; null without one.
function withoutCurrency(text: string, lang: string): string | null {
  const { symbol } = currencyParts(lang);
  const [, sign, body] = /^([+\-−]?)\s*(.*)$/su.exec(text.trim())!;
  if (body.startsWith(symbol)) return sign + body.slice(symbol.length).trim();
  return body.endsWith(symbol) ? sign + body.slice(0, -symbol.length).trim() : null;
}

/** The value a formula reads from a cell: in the cell's own format, or as a plain number or
 *  an amount in the language's currency. */
export function cellValue(text: string, format: unknown, loc: NumberLocale, lang: string): number | null {
  if (isCellFormat(format)) return parseCellValue(text, loc, lang);
  const plain = parseCellNumber(text, loc);
  if (plain != null) return plain;
  const amount = withoutCurrency(text, lang);
  return amount == null ? null : parseCellNumber(amount.replace(/−/g, '-'), loc);
}

// How a number cell is written; `grouping` null = too short a number to tell.
type Shape = { decimals: number; grouping: boolean | null; kind: FormatKind };

function shapeOf(text: string, format: unknown, loc: NumberLocale, lang: string): Shape {
  if (isCellFormat(format) && format !== 'general') return CELL_FORMAT_SPECS[format];
  const amount = withoutCurrency(text, lang);
  const [whole, fraction = ''] = (amount ?? text).trim().split(loc.decimal);
  return {
    kind: amount == null ? 'number' : 'currency',
    decimals: fraction.length,
    grouping: /\d\D+\d/.test(whole) ? true : whole.replace(/\D/g, '').length > 3 ? false : null,
  };
}

/** The format number cells have in common; null where they differ or none of ours says it. */
export function commonCellFormat(cells: { text: string; format: unknown }[], loc: NumberLocale, lang: string): CellFormat | null {
  const shapes = cells.map((c) => shapeOf(c.text, c.format, loc, lang));
  const every = (test: (s: Shape) => boolean) => shapes.length > 0 && shapes.every(test);
  if (every((s) => s.kind === 'percent')) return every((s) => s.decimals === 0) ? 'percent' : 'percent2';
  if (every((s) => s.kind === 'currency' && s.decimals <= 2)) return 'currency';
  if (!every((s) => (s.kind === 'number' || s.kind === 'currency') && s.decimals === 2)) return null;
  return shapes.some((s) => s.grouping) && every((s) => s.grouping !== false) ? 'group2' : 'dec2';
}

function parseShortDate(text: string, lang: string): number | null {
  const order: ('day' | 'month' | 'year')[] = [];
  const source = datePattern(lang).map((f) => {
    if (f.kind === 'literal') return f.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/gu, '\\s*');
    order.push(f.kind);
    return '(\\d{1,4})';
  }).join('');
  const m = new RegExp(`^${source}$`, 'u').exec(text);
  if (!m || order.length !== 3) return null;
  const get = (k: 'day' | 'month' | 'year') => Number(m[order.indexOf(k) + 1]);
  const year = get('year') < 100 ? 2000 + get('year') : get('year');
  const month = get('month'), day = get('day');
  const time = Date.UTC(year, month - 1, day);
  const d = new Date(time);
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return Math.round((time - DATE_EPOCH) / 86400000);
}
