// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Reference-manager exports read into source records: BibTeX/BibLaTeX (`bibtex.ts`), RIS
// and CSL-JSON (Zotero, Mendeley, EndNote, Citavi). Pure: the file's text in, the records
// out, every field under its ODF name.

import type { BibFields, BibSource } from '../editor/extensions/bibliographyEntry';
import { addDoi, doiOf, doiUrl, pageRange, sourceKey, uniqueKeys } from './bibRecord';
import { own, parseBibtex } from './bibtex';

export type BibFormat = 'bibtex' | 'ris' | 'csl';

// RIS TY → ODF type.
const RIS_TYPE: Record<string, string> = {
  JOUR: 'article', JFULL: 'journal', MGZN: 'article', NEWS: 'article', EJOUR: 'article',
  BOOK: 'book', EBOOK: 'book', EDBOOK: 'book', CHAP: 'inbook', ECHAP: 'inbook',
  CONF: 'inproceedings', CPAPER: 'inproceedings', RPRT: 'techreport', THES: 'phdthesis',
  ELEC: 'www', WEB: 'www', BLOG: 'www', UNPB: 'unpublished', MANSCPT: 'unpublished',
  PAMP: 'booklet', COMP: 'manual', STAND: 'techreport',
};

/** Every record of a RIS text (one `TY` … `ER` each). */
export function parseRis(text: string): BibSource[] {
  const out: BibSource[] = [];
  let tags: [string, string][] | null = null;
  for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const m = /^([A-Z][A-Z0-9])\s{1,2}-\s?(.*)$/.exec(line);
    if (!m) {
      // A continuation line belongs to the tag before it.
      if (tags?.length && line.trim()) tags[tags.length - 1][1] += ` ${line.trim()}`;
      continue;
    }
    const [, tag, value] = m;
    // A TY without the ER before it still ends the record before.
    if (tag === 'TY') { if (tags?.length) out.push(risRecord(tags)); tags = []; }
    if (!tags) continue;
    if (tag === 'ER') { out.push(risRecord(tags)); tags = null; continue; }
    tags.push([tag, value.trim()]);
  }
  if (tags?.length) out.push(risRecord(tags));
  return out;
}

function risRecord(tags: [string, string][]): BibSource {
  const ty = tags.find(([t]) => t === 'TY')?.[1].toUpperCase() ?? '';
  const all = (...names: string[]) => tags.filter(([t, v]) => names.includes(t) && v).map(([, v]) => v);
  const one = (...names: string[]) => all(...names)[0] ?? '';
  let type = own(RIS_TYPE, ty) ?? 'misc';
  const f: BibFields = {};
  const set = (k: string, v: string) => { if (v.trim()) f[k] = v.trim(); };
  set('author', all('AU', 'A1').map(risName).join('; '));
  set('editor', all('ED', ...(type === 'inbook' || type === 'inproceedings' ? ['A2'] : [])).map(risName).join('; '));
  set('title', one('TI', 'T1', 'CT'));
  const secondary = one('T2', 'BT');
  const journal = one('JO', 'JF', 'JA', 'J2') || (type === 'article' ? secondary : '');
  set('journal', journal);
  if (type === 'inbook' || type === 'inproceedings') {
    set('booktitle', secondary);
    if (type === 'inbook' && all('ED', 'A2').length) type = 'incollection';
  }
  set('series', one('T3'));
  set('year', /\d{4}/.exec(one('PY', 'Y1', 'DA'))?.[0] ?? '');
  set('volume', one('VL'));
  set('number', one('IS', 'M1'));
  const sp = one('SP'), ep = one('EP');
  set('pages', pageRange(ep && ep !== sp ? `${sp}–${ep}` : sp));
  set('publisher', one('PB'));
  set('address', one('CY'));
  set('edition', one('ET'));
  set(type === 'article' || type === 'journal' ? 'issn' : 'isbn', one('SN'));
  set('url', one('UR', 'L2'));
  set('note', all('N1').join('; '));
  if (type === 'phdthesis' && /master/i.test(one('M3'))) type = 'mastersthesis';
  const doi = doiOf(one('DO'));
  if (doi) addDoi(f, doi);
  return { identifier: one('ID') || sourceKey(f), type, fields: f };
}

/** "Last, First" stays; "First Last" turns, as BibTeX names do. */
function risName(n: string): string {
  const s = n.trim();
  if (s.includes(',')) return s.split(',').slice(0, 2).map((x) => x.trim()).join(', ');
  const words = s.split(/\s+/);
  return words.length < 2 ? s : `${words.pop()}, ${words.join(' ')}`;
}

// CSL item type → ODF type.
const CSL_TYPE: Record<string, string> = {
  'article-journal': 'article', 'article-magazine': 'article', 'article-newspaper': 'article',
  article: 'article', periodical: 'journal', book: 'book', chapter: 'inbook',
  'paper-conference': 'inproceedings', report: 'techreport', thesis: 'phdthesis',
  webpage: 'www', post: 'www', 'post-weblog': 'www', manuscript: 'unpublished',
  pamphlet: 'booklet', software: 'manual', standard: 'techreport',
};

type CslName = { family?: string; given?: string; literal?: string; 'non-dropping-particle'?: string; suffix?: string };

function cslNames(list: unknown): string {
  if (!Array.isArray(list)) return '';
  // A malformed name (null, a number) is skipped, not the whole file.
  return (list as unknown[]).filter((n): n is CslName => !!n && typeof n === 'object').map((n) => {
    if (str(n.literal)) return str(n.literal);
    const family = [n['non-dropping-particle'], n.family].map(str).filter(Boolean).join(' ');
    const given = [n.given, n.suffix].map(str).filter(Boolean).join(', ');
    return given ? `${family}, ${given}` : family;
  }).filter(Boolean).join('; ');
}

const str = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');

function cslRecord(item: Record<string, unknown>): BibSource {
  let type = own(CSL_TYPE, str(item.type)) ?? 'misc';
  const f: BibFields = {};
  const set = (k: string, v: string) => { if (v) f[k] = v; };
  set('author', cslNames(item.author));
  set('editor', cslNames(item.editor));
  set('title', str(item.title));
  const container = str(item['container-title']);
  if (type === 'article' || type === 'journal') set('journal', container);
  else if (type === 'inbook' || type === 'inproceedings') {
    set('booktitle', container);
    if (type === 'inbook' && f.editor) type = 'incollection';
  } else if (container && type !== 'www') set('series', container);
  set('series', f.series ? '' : str(item['collection-title']));
  const issued = (item.issued && typeof item.issued === 'object' ? item.issued : {}) as { 'date-parts'?: unknown; literal?: unknown; raw?: unknown };
  const parts = Array.isArray(issued['date-parts']) && Array.isArray(issued['date-parts'][0]) ? issued['date-parts'][0] : [];
  set('year', /^\d{1,4}$/.exec(str(parts[0]))?.[0] || (/\d{4}/.exec(str(issued.literal) || str(issued.raw))?.[0] ?? ''));
  set('volume', str(item.volume));
  set('number', str(item.issue) || str(item.number));
  set('pages', pageRange(str(item.page)));
  set('publisher', str(item.publisher));
  set('address', str(item['publisher-place']));
  set('edition', str(item.edition));
  set('isbn', str(item.ISBN));
  set('issn', str(item.ISSN));
  set('url', str(item.URL));
  set('note', str(item.note));
  if (type === 'phdthesis') {
    if (/master/i.test(str(item.genre))) type = 'mastersthesis';
    set('school', str(item.publisher));
    delete f.publisher;
  }
  const doi = doiOf(str(item.DOI));
  if (doi) addDoi(f, doi);
  // Zotero's ids are addresses or numbers; only a name-like one serves as a short name.
  const id = str(item['citation-key']) || str(item.citationKey) || str(item.id);
  return { identifier: /^[\p{L}\p{N}_:.-]{1,40}$/u.test(id) && !/^\d+$/.test(id) ? id : sourceKey(f), type, fields: f };
}

/** Every item of a CSL-JSON text: an array of items, or one item alone. */
export function parseCslJson(text: string): BibSource[] {
  const data = JSON.parse(text) as unknown;
  const items = Array.isArray(data) ? data : data && typeof data === 'object' ? [data] : [];
  return items.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object').map(cslRecord);
}

/** Which format a text is in, by its content first and its name second. */
export function bibFormatOf(text: string, name = ''): BibFormat | null {
  const t = text.replace(/^﻿/, '').trimStart();
  if (t.startsWith('[') || t.startsWith('{')) return 'csl';
  if (/^TY\s{1,2}-/m.test(t)) return 'ris';
  if (/@[A-Za-z]+\s*[{(]/.test(t)) return 'bibtex';
  const ext = /\.([a-z]+)$/i.exec(name)?.[1]?.toLowerCase();
  return ext === 'bib' ? 'bibtex' : ext === 'ris' ? 'ris' : ext === 'json' ? 'csl' : null;
}

/** A file's records, short names made unique among themselves; null where the text is in no format read. */
export function parseSources(text: string, name = ''): BibSource[] | null {
  const format = bibFormatOf(text, name);
  if (!format) return null;
  try {
    const list = format === 'bibtex' ? parseBibtex(text) : format === 'ris' ? parseRis(text) : parseCslJson(text);
    return uniqueKeys(list.filter((s) => Object.keys(s.fields).length || s.identifier));
  } catch {
    return null;
  }
}

/**
 * What a paste into the source form fills: the first record of a BibTeX, RIS or CSL-JSON
 * snippet, or a bare DOI as the record's address (nothing is fetched). Null for other text.
 */
export function parseSourcePaste(text: string): BibSource | null {
  const t = text.trim();
  if (!t) return null;
  if (/^(@[A-Za-z]+\s*[{(]|TY\s{1,2}-|[[{])/.test(t)) return parseSources(t)?.[0] ?? null;
  const doi = /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?10\.\d{4,9}\/\S+$/i.test(t) ? doiOf(t) : null;
  return doi ? { identifier: '', type: 'article', fields: { url: doiUrl(doi) } } : null;
}
