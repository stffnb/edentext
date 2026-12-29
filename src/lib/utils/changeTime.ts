// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The time of a comment or recorded change, a string of two forms: UTC with fractions of a
// second (`toISOString`, a known moment), or the author's own clock with an unknown zone.
// A `Z` without fractions is such a clock too: Word and LibreOffice write it and mean no UTC.
const CLOCK = /^(\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?)Z$/;
const MOMENT = /T.*(?:\.\d+Z|[+-]\d\d:?\d\d)$/;

/** Whether a time names a moment rather than somebody's clock. */
export const isMoment = (time: string): boolean => MOMENT.test(time) && !Number.isNaN(Date.parse(time));

/** The moment to show for a time: its author's clock is read as the reader's own. */
export const momentOf = (time: string): Date => new Date(time.replace(CLOCK, '$1'));

const two = (n: number) => String(n).padStart(2, '0');

/** The local day of `d`, YYYY-MM-DD. */
export const localDay = (d: Date): string => `${String(d.getFullYear()).padStart(4, '0')}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

/** A time as the clock on this machine, to the second and without a zone, as ODF files state it. */
export function clockTime(time: string): string {
  if (!isMoment(time)) return time.replace(CLOCK, '$1').replace(/(T\d\d:\d\d:\d\d)\.\d+$/, '$1');
  const d = momentOf(time);
  return `${localDay(d)}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}

export const W16DU_NS = 'http://schemas.microsoft.com/office/word/2023/wordml/word16du';

/** A file's UTC time as a known moment; '' for none. */
export function utcMoment(time: string | null | undefined): string {
  const d = new Date(time && /T[\d:.]+$/.test(time) ? `${time}Z` : time || NaN);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

/** The time of a DOCX element's change: `w16du:dateUtc`, else the author's clock in `w:date`. */
export function docxTime(el: Element): string {
  const date = el.getAttributeNS(el.namespaceURI, 'date') ?? '';
  return utcMoment(el.getAttributeNS(W16DU_NS, 'dateUtc')) || date.replace(CLOCK, '$1');
}

/** DOCX XML with every change's time as Word states it: the clock marked `Z`, a moment beside it. */
export const docxTimes = (xml: string): string => xml.replace(/<\w+:\w+\b[^<>]*? w:date="[^"<>]*"[^<>]*>/g, (tag) =>
  tag.replace(/ w:date="([^"]*)"/, (_m, time: string) => {
    const utc = isMoment(time) && !tag.includes(':dateUtc=') ? ` w16du:dateUtc="${momentOf(time).toISOString().slice(0, 19)}Z"` : '';
    const clock = clockTime(time);
    return ` w:date="${clock}${/T[\d:]+$/.test(clock) ? 'Z' : ''}"${utc}`;
  }));
