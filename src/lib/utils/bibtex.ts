// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// BibTeX/BibLaTeX read and written: entries mapped onto the ODF bibliography record the
// citation carries (`bibliographyEntry.ts`). Authors become "Last, First; Last, First",
// the list form the DOCX export splits into persons and the citation styles read.

import type { BibFields, BibSource } from '../editor/extensions/bibliographyEntry';
import { addDoi, doiOf, pageRange, sourceKey } from './bibRecord';

// BibTeX/BibLaTeX entry type → ODF bibliography type.
const TYPE_IN: Record<string, string> = {
  article: 'article', book: 'book', mvbook: 'book', booklet: 'booklet', collection: 'book',
  mvcollection: 'book', conference: 'conference', inbook: 'inbook', bookinbook: 'inbook',
  incollection: 'incollection', inreference: 'incollection', inproceedings: 'inproceedings',
  manual: 'manual', mastersthesis: 'mastersthesis', misc: 'misc', phdthesis: 'phdthesis',
  proceedings: 'proceedings', mvproceedings: 'proceedings', techreport: 'techreport',
  report: 'techreport', unpublished: 'unpublished', online: 'www', electronic: 'www',
  www: 'www', periodical: 'journal', thesis: 'phdthesis',
};

// BibTeX field → ODF field, where the names differ (BibLaTeX's own names included).
const FIELD_IN: Record<string, string> = {
  location: 'address', annotation: 'annote', organization: 'organizations',
  journaltitle: 'journal', type: 'report-type', eprint: '', abstract: '', keywords: '',
  file: '', urldate: '', language: '', langid: '',
};

// The fields that pass under their own name.
const SAME = new Set([
  'address', 'annote', 'author', 'booktitle', 'chapter', 'edition', 'editor', 'howpublished',
  'institution', 'journal', 'month', 'note', 'number', 'pages', 'publisher', 'school',
  'series', 'title', 'volume', 'year', 'url', 'isbn', 'issn',
]);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];
const MONTH_MACROS: Record<string, string> = Object.fromEntries(
  MONTHS.map((m) => [m.slice(0, 3).toLowerCase(), m]));

// LaTeX accent commands → the combining mark they put on the next letter.
const ACCENTS: Record<string, string> = {
  '"': '\u0308', "'": '\u0301', '`': '\u0300', '^': '\u0302', '~': '\u0303', '=': '\u0304',
  '.': '\u0307', u: '\u0306', v: '\u030C', H: '\u030B', c: '\u0327', k: '\u0328', r: '\u030A',
  d: '\u0323', b: '\u0331',
};
// LaTeX letter commands.
const LETTERS: Record<string, string> = {
  ss: 'ß', o: 'ø', O: 'Ø', aa: 'å', AA: 'Å', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', l: 'ł', L: 'Ł',
  i: 'ı', j: 'ȷ', dh: 'ð', DH: 'Ð', th: 'þ', TH: 'Þ', textendash: '–', textemdash: '—',
  textquoteleft: '‘', textquoteright: '’', textquotedblleft: '“', textquotedblright: '”',
  euro: '€', textregistered: '®', copyright: '©', S: '§', P: '¶', dag: '†', ldots: '…', dots: '…',
};

/** A LaTeX field value as plain text: accents, escapes, dashes and grouping braces resolved. */
export function latexToText(src: string): string {
  // Escaped specials stand aside as private-use characters until the passes are done.
  let s = src.replace(/\\(?:(textbackslash|textasciitilde|textasciicircum)(?:\{\}|\s|(?![A-Za-z]))|([&%$#_{}]))/g,
    (_m, word?: string, ch?: string) => String.fromCharCode(0xE000 + SPECIALS.indexOf(word ? SPECIAL_WORDS[word] : ch!)));
  // Accents first, in every spelling: \"{a}, {\"a}, \"a, \'{\i}.
  s = s.replace(/\\(["'`^~=.])\s*(?:\{\s*(\\?[A-Za-z])\s*\}|(\\?[A-Za-z]))/g, (_m, acc: string, a?: string, b?: string) => accent(acc, (a ?? b)!));
  s = s.replace(/\\([uvHckrdb])(?:\s*\{\s*(\\?[A-Za-z])\s*\}|\s+(\\?[A-Za-z]))/g, (_m, acc: string, a?: string, b?: string) => accent(acc, (a ?? b)!));
  s = s.replace(/\\([A-Za-z]+)(?:\{\})?\s?/g, (m, name: string) => own(LETTERS, name) ?? (own(STRIP, name) ? '' : m));
  // A formatting command keeps its argument: \emph{x}, \textit{x}.
  for (let i = 0; i < 4; i++) s = s.replace(/\\(?:emph|textit|textbf|textsc|textrm|texttt|textsf|mbox|url|uppercase|lowercase|textup|textnormal)\s*\{([^{}]*)\}/g, '$1');
  s = s.replace(/---/g, '—').replace(/--/g, '–').replace(/~/g, '\u00A0').replace(/``|''/g, '"');
  s = s.replace(/\\\\/g, ' ').replace(/[{}]/g, '');
  s = s.replace(/[\uE000-\uE009]/g, (c) => SPECIALS[c.charCodeAt(0) - 0xE000]);
  return s.replace(/[ \t\r\n]+/g, ' ').trim().normalize('NFC');
}
const SPECIALS = '&%$#_{}\\~^';
const SPECIAL_WORDS: Record<string, string> = { textbackslash: '\\', textasciitilde: '~', textasciicircum: '^' };
/** A table entry under its own key only: a hostile name such as `constructor` reads nothing. */
export const own = <T>(table: Record<string, T>, key: string): T | undefined =>
  Object.hasOwn(table, key) ? table[key] : undefined;

const STRIP: Record<string, true> = { relax: true, protect: true, noopsort: true, bibnamedelima: true };

function accent(acc: string, letter: string): string {
  // An accented \i or \j is the dotted letter: \"{\i} is ï.
  const base = letter.startsWith('\\') ? letter.slice(1) : letter;
  return (base + (own(ACCENTS, acc) ?? '')).normalize('NFC');
}

/** Split at a top-level separator (` and ` between names), braces protecting. */
function splitTop(s: string, sep: RegExp): string[] {
  const out: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    else if (depth === 0) {
      sep.lastIndex = i;
      const m = sep.exec(s);
      if (m && m.index === i) {
        out.push(s.slice(start, i));
        start = i + m[0].length;
        i = start - 1;
      }
    }
  }
  out.push(s.slice(start));
  return out.map((x) => x.trim()).filter(Boolean);
}

/** One BibTeX name as "Last, First": "First von Last" turned, a braced name kept whole. */
function bibName(raw: string): string {
  if (/^\{[^{}]*\}$/.test(raw.trim()) && !raw.includes(',')) return latexToText(raw);
  const parts = splitTop(raw, /,/y);
  if (parts.length >= 2) {
    // "von Last, Jr, First" or "Last, First".
    const first = parts.length === 3 ? `${parts[2]}, ${parts[1]}` : parts[1];
    return `${latexToText(parts[0])}, ${latexToText(first)}`;
  }
  const words = splitTop(raw, /\s+/y);
  if (words.length < 2) return latexToText(raw);
  // The last name starts at the first lowercase particle after the first word ("van", "de").
  let at = words.findIndex((w, i) => i > 0 && i < words.length - 1 && /^[a-z]/.test(w));
  if (at < 0) at = words.length - 1;
  return `${latexToText(words.slice(at).join(' '))}, ${latexToText(words.slice(0, at).join(' '))}`;
}

/** A BibTeX name list ("A and B and others") as "Last, First; Last, First". */
export function bibNames(raw: string): string {
  return splitTop(raw, /\s+and\s+/iy)
    .map((n) => (n === 'others' ? 'et al.' : bibName(n)))
    .join('; ');
}

type RawEntry = { type: string; key: string; fields: Record<string, string> };

/** Every entry of a .bib text, @string macros expanded, @comment and @preamble skipped. */
function readEntries(text: string): RawEntry[] {
  const out: RawEntry[] = [];
  const macros: Record<string, string> = Object.assign(Object.create(null), MONTH_MACROS);
  let i = 0;
  const n = text.length;
  const ws = () => { while (i < n && /\s/.test(text[i])) i++; };
  // A braced or quoted value, kept raw (braces inside included) for the name and LaTeX passes.
  const braced = (): string => {
    const open = text[i], close = open === '{' ? '}' : '"';
    let depth = 0, s = '';
    i++;
    for (; i < n; i++) {
      const ch = text[i];
      if (ch === '\\' && i + 1 < n) { s += ch + text[++i]; continue; }
      if (ch === '{') depth++;
      else if (ch === '}' && depth > 0) depth--;
      else if (ch === close && depth === 0) { i++; return s; }
      s += ch;
    }
    return s;
  };
  const value = (): string => {
    let s = '';
    for (;;) {
      ws();
      if (text[i] === '{' || text[i] === '"') s += braced();
      else {
        const m = /^[^\s,#})]+/.exec(text.slice(i, i + 200));
        if (!m) break;
        i += m[0].length;
        s += /^\d+$/.test(m[0]) ? m[0] : (own(macros, m[0].toLowerCase()) ?? m[0]);
      }
      ws();
      if (text[i] !== '#') break;
      i++;
    }
    return s;
  };
  while (i < n) {
    const at = text.indexOf('@', i);
    if (at < 0) break;
    i = at + 1;
    const tm = /^([A-Za-z]+)\s*([{(])/.exec(text.slice(i, i + 40));
    if (!tm) continue;
    const kind = tm[1].toLowerCase();
    i += tm[0].length;
    const close = tm[2] === '{' ? '}' : ')';
    if (kind === 'comment' || kind === 'preamble') {
      let depth = 1;
      for (; i < n && depth > 0; i++) {
        if (text[i] === tm[2]) depth++;
        else if (text[i] === close) depth--;
      }
      continue;
    }
    if (kind === 'string') {
      ws();
      const nm = /^[^\s=]+/.exec(text.slice(i))?.[0] ?? '';
      i += nm.length;
      ws();
      if (text[i] === '=') { i++; macros[nm.toLowerCase()] = value(); }
      ws();
      if (text[i] === close) i++;
      continue;
    }
    ws();
    const km = /^[^\s,]*/.exec(text.slice(i, i + 400))?.[0] ?? '';
    i += km.length;
    const fields: Record<string, string> = Object.create(null);
    for (;;) {
      ws();
      if (text[i] === ',') i++;
      ws();
      if (i >= n || text[i] === close) { i++; break; }
      const fm = /^[A-Za-z][\w:.+-]*/.exec(text.slice(i, i + 100));
      if (!fm) { i++; continue; }
      i += fm[0].length;
      ws();
      if (text[i] !== '=') continue;
      i++;
      fields[fm[0].toLowerCase()] = value();
    }
    out.push({ type: kind, key: km.trim(), fields });
  }
  return out;
}

function toSource(e: RawEntry): BibSource {
  const f: BibFields = {};
  let doi = '';
  for (const [name, raw] of Object.entries(e.fields)) {
    if (name === 'doi') { doi = doiOf(latexToText(raw)) ?? ''; continue; }
    if (name === 'date') { const y = /\d{4}/.exec(raw)?.[0]; if (y && !e.fields.year) f.year = y; continue; }
    if (name === 'url') { f.url = raw.replace(/\\([&%$#_~{}\\])/g, '$1').trim(); continue; }
    const to = own(FIELD_IN, name) ?? (SAME.has(name) ? name : '');
    if (!to || f[to]) continue;
    const v = name === 'author' || name === 'editor' ? bibNames(raw)
      : name === 'pages' ? pageRange(latexToText(raw))
      : name === 'month' && /^\d{1,2}$/.test(raw.trim()) ? MONTHS[Number(raw) - 1] ?? latexToText(raw)
      : latexToText(raw);
    if (v) f[to] = v;
  }
  let type = own(TYPE_IN, e.type) ?? 'misc';
  // BibLaTeX's @thesis says which kind in its type field.
  if (e.type === 'thesis' && /master|ma\b|msc/i.test(f['report-type'] ?? '')) type = 'mastersthesis';
  if (doi) addDoi(f, doi);
  return { identifier: e.key || sourceKey(f), type, fields: f };
}

/** Every entry of a BibTeX/BibLaTeX text as a source record. */
export function parseBibtex(text: string): BibSource[] {
  return readEntries(text).map(toSource);
}

// ODF type → the BibTeX entry type written for it.
const TYPE_OUT: Record<string, string> = {
  article: 'article', book: 'book', booklet: 'booklet', conference: 'inproceedings',
  inbook: 'inbook', incollection: 'incollection', inproceedings: 'inproceedings',
  manual: 'manual', mastersthesis: 'mastersthesis', phdthesis: 'phdthesis',
  proceedings: 'proceedings', techreport: 'techreport', unpublished: 'unpublished',
};
const FIELD_OUT: Record<string, string> = { organizations: 'organization', 'report-type': 'type' };

/** Text as a braced .bib value that `latexToText` reads back unchanged. */
const texEscape = (s: string): string => s
  .replace(/[\\~^&%$#_{}]/g, (c) => (c === '\\' ? '\\textbackslash{}' : c === '~' ? '\\textasciitilde{}' : c === '^' ? '\\textasciicircum{}' : `\\${c}`))
  .replace(/-(?=-)|`(?=`)|'(?=')/g, '$&{}');

/** A URL as a braced value: braces and backslashes escaped, the rest verbatim. */
const urlEscape = (s: string): string => s.replace(/[\\{}]/g, '\\$&');

/** Sources as a .bib text: names joined by "and", a doi.org address written as `doi`. */
export function toBibtex(sources: BibSource[]): string {
  return sources.map((s) => {
    const lines: string[] = [];
    for (const [k, raw] of Object.entries(s.fields)) {
      const v = String(raw ?? '').trim();
      if (!v || /^custom\d$/.test(k)) continue;
      const name = own(FIELD_OUT, k) ?? k;
      const doi = k === 'url' ? /^https?:\/\/(?:dx\.)?doi\.org\/(.+)$/i.exec(v)?.[1] : undefined;
      if (doi) lines.push(`  doi = {${texEscape(decodeURIComponent(doi))}}`);
      else if (k === 'url') lines.push(`  url = {${urlEscape(v)}}`);
      else if (k === 'author' || k === 'editor') lines.push(`  ${name} = {${v.split(';').map((p) => p.trim()).filter(Boolean).map((p) => (p.includes(',') ? texEscape(p) : `{${texEscape(p)}}`)).join(' and ')}}`);
      else if (k === 'pages') lines.push(`  pages = {${v.split(/\s*[–-]+\s*/).map(texEscape).join('--')}}`);
      else lines.push(`  ${name} = {${texEscape(v)}}`);
    }
    if (s.type === 'www' && !s.fields.howpublished && s.fields.url) lines.push(`  howpublished = {\\url{${urlEscape(s.fields.url)}}}`);
    const key = s.identifier.replace(/[\s,{}()"#%'=\\]/g, '') || 'source';
    return `@${own(TYPE_OUT, s.type) ?? 'misc'}{${key},\n${lines.join(',\n')}\n}\n`;
  }).join('\n');
}
