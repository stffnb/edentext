// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { docKey, docStore } from './docScope';
import { normalizeColor } from '../utils/color';
import { carriedFormat } from '../utils/docxLevel';
import { MAX_NUMBER, type LetterSyncFormat } from '../utils/orderedListTypes';

const KEY = docKey('edentext-notes');

// How footnotes and endnotes are numbered and where they sit. Every default here was
// read out of a document LibreOffice saved (docs/architecture/notes.md) — an
// editor-only default would land in every imported file as direct formatting.

export type NoteKind = 'footnote' | 'endnote';
// Its own union, not a list's: footnotes, page numbers and chapter numbering offer these
// five, where a list also offers the CJK formats.
export type NoteNumFormat = '1' | 'a' | 'A' | 'i' | 'I';
// A note also counts in symbols: '*' is the Chicago sequence *, †, ‡, §, then doubled
// (Word's `chicago`, ODF's `*, †, ‡, §, **, ††, ...`), and in 01, 02 or in letters that repeat
// (z, aa, bb) where its file does.
export type NoteFormat = NoteNumFormat | LetterSyncFormat | '*' | '01, 02, 03, ...';
// Where the count starts over: at each level-1 heading ('chapter', ODF's value) or at
// each section break ('section', Word's eachSect; ODF has no such value).
export type NoteRestart = 'document' | 'page' | 'chapter' | 'section';
// A footnote sits at the foot of its page or is collected with the endnotes at the
// end of the document (LibreOffice's "Collect at end of document").
export type NotePosition = 'page' | 'document';

export type NoteClassSettings = {
  numFormat: NoteFormat;
  // The number of the *first* note. ODF stores it 0-based (text:start-value).
  startAt: number;
  restart: NoteRestart;
  position: NotePosition;
  prefix: string;
  suffix: string;
  citationStyle: string;
  bodyStyle: string;
  // What a DOCX said that no note here shows, for the next DOCX: a number format counting
  // 1, 2, 3 here (its w:numFmt) and notes below the text or at a section's end. A pick drops it.
  docxFormat?: string;
  docxPos?: 'beneathText' | 'sectEnd';
  // Endnotes only: the list goes on right below the text, as Word sets it (ODF's
  // ContinuousEndnotes). Absent, it opens a page of its own, LibreOffice's default.
  runOn?: true;
  // A DOCX whose separator or continuation separator is an empty paragraph, which draws no rule.
  // A footnote's own is `separator.relWidthPercent` 0; its continuation is carried only.
  bareSeparator?: true;
  bareContinuation?: true;
};

export type NoteSeparator = {
  relWidthPercent: number;
  weightPt: number;
  spaceAboveCm: number;
  spaceBelowCm: number;
  align: 'left' | 'center' | 'right';
  color: string;
};

export type NoteSettings = {
  footnote: NoteClassSettings;
  endnote: NoteClassSettings;
  separator: NoteSeparator;
};

// LibreOffice numbers footnotes arabic and document-wide, endnotes lower roman.
export const DEFAULT_NOTE_SETTINGS: NoteSettings = {
  footnote: {
    numFormat: '1',
    startAt: 1,
    restart: 'document',
    position: 'page',
    prefix: '',
    suffix: '',
    citationStyle: 'Footnote Symbol',
    bodyStyle: 'Footnote',
  },
  endnote: {
    numFormat: 'i',
    startAt: 1,
    restart: 'document',
    position: 'document',
    prefix: '',
    suffix: '',
    citationStyle: 'Endnote Symbol',
    bodyStyle: 'Endnote',
  },
  // style:footnote-sep as LibreOffice writes it: 0.0071in / 0.0398in.
  separator: {
    relWidthPercent: 25,
    weightPt: 0.5,
    spaceAboveCm: 0.1,
    spaceBelowCm: 0.1,
    align: 'left',
    color: '#000000',
  },
};

// The note text's own size and hanging indent — LibreOffice's Footnote/Endnote
// paragraph styles, which both exports write out and both imports suppress against.
export const NOTE_FONT_SIZE_PT = 10;
export const NOTE_INDENT_CM = 0.6;

const NUM_FORMATS: NoteFormat[] = ['1', 'a', 'A', 'aa', 'AA', 'i', 'I', '*', '01, 02, 03, ...'];
const CHICAGO = ['*', '\u2020', '\u2021', '\u00a7'];
// The ODF spelling of the symbol sequence, as LibreOffice writes and reads it (probed).
export const ODF_CHICAGO = '*, \u2020, \u2021, \u00a7, **, \u2020\u2020, ...';

// The n-th (1-based) mark of the symbol sequence: *, †, ‡, §, **, ††, ‡‡, §§, ***, …
export function chicagoMark(n: number): string {
  if (n < 1 || n > MAX_NUMBER) return String(n);
  return CHICAGO[(n - 1) % 4].repeat(Math.floor((n - 1) / 4) + 1);
}

function clampClass(raw: unknown, fallback: NoteClassSettings, endnote = false): NoteClassSettings {
  const o = (raw ?? {}) as Partial<NoteClassSettings>;
  const start = Number(o.startAt);
  return {
    numFormat: NUM_FORMATS.includes(o.numFormat as NoteFormat) ? o.numFormat as NoteFormat : fallback.numFormat,
    startAt: Number.isFinite(start) ? Math.min(9999, Math.max(1, Math.round(start))) : fallback.startAt,
    restart: o.restart === 'page' || o.restart === 'chapter' || o.restart === 'section' ? o.restart : 'document',
    position: o.position === 'document' ? 'document' : fallback.position,
    prefix: typeof o.prefix === 'string' ? o.prefix.slice(0, 8) : fallback.prefix,
    suffix: typeof o.suffix === 'string' ? o.suffix.slice(0, 8) : fallback.suffix,
    citationStyle: typeof o.citationStyle === 'string' && o.citationStyle ? o.citationStyle : fallback.citationStyle,
    bodyStyle: typeof o.bodyStyle === 'string' && o.bodyStyle ? o.bodyStyle : fallback.bodyStyle,
    ...(carriedFormat(o.docxFormat) ? { docxFormat: o.docxFormat } : {}),
    ...(o.docxPos === 'beneathText' || o.docxPos === 'sectEnd' ? { docxPos: o.docxPos } : {}),
    ...(endnote && o.runOn === true ? { runOn: true as const } : {}),
    ...(endnote && o.bareSeparator === true ? { bareSeparator: true as const } : {}),
    ...(o.bareContinuation === true ? { bareContinuation: true as const } : {}),
  };
}

function clampSeparator(raw: unknown): NoteSeparator {
  const o = (raw ?? {}) as Partial<NoteSeparator>;
  const d = DEFAULT_NOTE_SETTINGS.separator;
  const num = (v: unknown, min: number, max: number, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fb;
  return {
    relWidthPercent: num(o.relWidthPercent, 0, 100, d.relWidthPercent),
    weightPt: num(o.weightPt, 0, 20, d.weightPt),
    spaceAboveCm: num(o.spaceAboveCm, 0, 5, d.spaceAboveCm),
    spaceBelowCm: num(o.spaceBelowCm, 0, 5, d.spaceBelowCm),
    align: o.align === 'center' || o.align === 'right' ? o.align : d.align,
    color: /^#[0-9a-fA-F]{6}$/.test(String(o.color)) ? String(o.color) : d.color,
  };
}

export function clampNoteSettings(raw: unknown): NoteSettings {
  const o = (raw ?? {}) as Partial<NoteSettings>;
  return {
    footnote: clampClass(o.footnote, DEFAULT_NOTE_SETTINGS.footnote),
    endnote: clampClass(o.endnote, DEFAULT_NOTE_SETTINGS.endnote, true),
    separator: clampSeparator(o.separator),
  };
}

export function loadNoteSettings(): NoteSettings {
  try {
    const raw = docStore.getItem(KEY);
    return raw ? clampNoteSettings(JSON.parse(raw)) : DEFAULT_NOTE_SETTINGS;
  } catch {
    return DEFAULT_NOTE_SETTINGS;
  }
}

export function saveNoteSettings(s: NoteSettings): void {
  docStore.setItem(KEY, JSON.stringify(s));
}

// The separator's geometry on :root, where editor.css draws the line from it and
// pageBreaks.ts reads back the band it has to reserve. The three lengths are
// registered (@property), so they resolve to px there.
export function applyNoteVars(s: NoteSettings): void {
  const root = document.documentElement.style;
  root.setProperty('--note-sep-above', `${s.separator.spaceAboveCm}cm`);
  root.setProperty('--note-sep-below', `${s.separator.spaceBelowCm}cm`);
  root.setProperty('--note-sep-weight', `${s.separator.weightPt}pt`);
  root.setProperty('--note-sep-rel-width', `${s.separator.relWidthPercent}%`);
  // Plain black is left to editor.css, which draws an automatic line in the text's colour.
  if (normalizeColor(s.separator.color) === '#000000') root.removeProperty('--note-sep-color');
  else root.setProperty('--note-sep-color', s.separator.color);
  root.setProperty('--note-sep-align', s.separator.align);
  // The margins that put the endnotes' rule at the same side, whatever way a note's text runs.
  root.setProperty('--endnote-rule-side', { left: '0 auto 0 0', center: '0 auto', right: '0 0 0 auto' }[s.separator.align]);
  root.setProperty('--endnote-rule', s.endnote.bareSeparator ? 'none' : 'block');
  root.setProperty('--endnote-rule-on', s.endnote.bareContinuation ? 'none' : 'block');
  // "Collect at end of document": the footnotes leave the page foot and flow with the
  // endnote list. editor.css takes them out of `position: absolute` from this, which is
  // also how pageBreaks.ts reads the setting.
  document.documentElement.toggleAttribute('data-collect-footnotes', s.footnote.position === 'document');
}
