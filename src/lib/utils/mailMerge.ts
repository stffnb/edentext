// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { strFromU8 } from 'fflate';
import { parseImportXml, unzipWithinLimits } from '../import/importLimits';

// Mail merge without a framework: a data source read from CSV, XLSX or ODS (first sheet,
// first row the column names) and the merged document built from a template's JSON.
// See docs/architecture/mail-merge.md.

export type MergeSource = { name: string; fields: string[]; records: Record<string, string>[] };

export const MAX_RECORDS = 10000;
const MAX_COLUMNS = 256;

// UTF-8 or UTF-16 by their byte order mark, else UTF-8 where it decodes, else Windows-1252.
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder().decode(bytes.subarray(3));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

// The delimiter the header line uses most outside quotes: comma, semicolon, tab or bar.
function detectDelimiter(text: string): string {
  const counts = new Map<string, number>([[',', 0], [';', 0], ['\t', 0], ['|', 0]]);
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === '\n' || ch === '\r')) break;
    else if (!quoted && counts.has(ch)) counts.set(ch, counts.get(ch)! + 1);
  }
  let best = ',';
  for (const [d, n] of counts) if (n > counts.get(best)!) best = d;
  return best;
}

// RFC 4180 rows: quoted fields may hold the delimiter, line breaks and doubled quotes.
export function parseCsvRows(text: string, delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      rows.push(row); row = [];
      if (rows.length > MAX_RECORDS) break;
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// Rows → a source: the first row names the columns (a blank or repeated name gets its
// number), blank rows go, a short row is filled with empty values.
export function sourceOfRows(name: string, rows: string[][]): MergeSource {
  const nonEmpty = rows.filter((r) => r.some((c) => c.trim() !== ''));
  const head = (nonEmpty.shift() ?? []).slice(0, MAX_COLUMNS);
  const fields: string[] = [];
  head.forEach((h, i) => {
    let f = h.trim() || `Column ${i + 1}`;
    if (fields.includes(f)) f = `${f} ${i + 1}`;
    fields.push(f);
  });
  const records = nonEmpty.slice(0, MAX_RECORDS).map((r) => Object.fromEntries(fields.map((f, i) => [f, r[i] ?? ''])));
  return { name, fields, records };
}

const XML = (s: string) => parseImportXml(s, 'docx');
const byLocal = (root: Element | Document, name: string) => Array.from(root.getElementsByTagNameNS('*', name));

// The column of an A1 reference, 0-based.
function columnOf(ref: string): number {
  const letters = /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? '';
  let n = 0;
  for (const ch of letters) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

// The first worksheet of an .xlsx: shared strings, inline strings, numbers as written.
export function xlsxRows(bytes: Uint8Array): string[][] {
  const files = unzipWithinLimits(bytes, (name) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(name));
  const read = (n: string) => (files[n] ? XML(strFromU8(files[n])) : null);
  const shared = byLocal(read('xl/sharedStrings.xml') ?? XML('<x/>'), 'si').map((si) => byLocal(si, 't').map((t) => t.textContent ?? '').join(''));
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const firstSheet = byLocal(read('xl/workbook.xml') ?? XML('<x/>'), 'sheet')[0];
  const rid = firstSheet?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  const rel = byLocal(read('xl/_rels/workbook.xml.rels') ?? XML('<x/>'), 'Relationship').find((r) => r.getAttribute('Id') === rid);
  const target = rel?.getAttribute('Target');
  if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
  const sheet = read(sheetPath);
  if (!sheet) throw new Error('no worksheet');
  const rows: string[][] = [];
  for (const r of byLocal(sheet, 'row').slice(0, MAX_RECORDS + 1)) {
    const row: string[] = [];
    for (const c of byLocal(r, 'c')) {
      const col = c.getAttribute('r') ? columnOf(c.getAttribute('r')!) : row.length;
      if (col < 0 || col >= MAX_COLUMNS) continue;
      const type = c.getAttribute('t');
      const v = byLocal(c, 'v')[0]?.textContent ?? '';
      const value = type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? byLocal(c, 't').map((t) => t.textContent ?? '').join('')
        : type === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : v;
      while (row.length < col) row.push('');
      row[col] = value;
    }
    rows.push(row);
  }
  return rows;
}

const TABLE_NS = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0';

// The first table of an .ods, as it displays: each cell's paragraphs, repeats unrolled
// up to the limits (a sheet's trailing filler repeats a row a million times).
export function odsRows(bytes: Uint8Array): string[][] {
  const files = unzipWithinLimits(bytes, (name) => name === 'content.xml');
  if (!files['content.xml']) throw new Error('no content');
  const table = byLocal(XML(strFromU8(files['content.xml'])), 'table').find((t) => t.namespaceURI === TABLE_NS);
  if (!table) throw new Error('no table');
  const rows: string[][] = [];
  const rowEls = byLocal(table, 'table-row').filter((r) => r.namespaceURI === TABLE_NS);
  for (const r of rowEls) {
    const row: string[] = [];
    for (const c of Array.from(r.children)) {
      if (c.localName !== 'table-cell' && c.localName !== 'covered-table-cell') continue;
      const text = byLocal(c, 'p').map((p) => p.textContent ?? '').join('\n');
      const times = Math.min(Number(c.getAttributeNS(TABLE_NS, 'number-columns-repeated')) || 1, MAX_COLUMNS - row.length);
      for (let i = 0; i < times; i++) row.push(text);
      if (row.length >= MAX_COLUMNS) break;
    }
    while (row.length && row[row.length - 1] === '') row.pop();
    const times = Math.min(Number(r.getAttributeNS(TABLE_NS, 'number-rows-repeated')) || 1, row.length ? MAX_RECORDS + 1 - rows.length : 1);
    for (let i = 0; i < times; i++) rows.push(row);
    if (rows.length > MAX_RECORDS) break;
  }
  return rows;
}

// A file → a source, by its extension or its ZIP content; anything else reads as text.
export function readMergeSource(name: string, bytes: Uint8Array): MergeSource {
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const base = name.replace(/\.[^.]+$/, '') || name;
  if (zip && /\.ods$/i.test(name)) return sourceOfRows(base, odsRows(bytes));
  if (zip) return sourceOfRows(base, xlsxRows(bytes));
  return sourceOfRows(base, parseCsvRows(decodeText(bytes)));
}

type Mark = { type?: string; attrs?: Record<string, unknown> };
type Json = { type?: string; attrs?: Record<string, unknown>; marks?: Mark[]; content?: Json[]; text?: string };

// One record's copy of a body: each merge field its value as text in the field's marks,
// comments left out, and bookmark names, the references to them and recorded changes'
// ids made the copy's own.
const REVISION = new Set(['insertion', 'deletion', 'formatChange']);
function fill(node: Json, record: Map<string, string>, copy: number, names: ReadonlySet<string>): Json | Json[] | null {
  if (node.type === 'mergeField') {
    const marks = node.marks?.length ? { marks: node.marks.map((m) => own(m, copy, names)) } : {};
    // A value of several lines keeps them as line breaks.
    const lines = (record.get(String(node.attrs?.name ?? '').toLowerCase()) ?? '').split(/\r\n?|\n/);
    return lines.flatMap((text, i): Json[] => [...(i ? [{ type: 'hardBreak', ...marks }] : []), ...(text ? [{ type: 'text', text, ...marks }] : [])]);
  }
  const out: Json = { ...node };
  if (copy > 0) {
    if (node.type === 'noteRef' || node.type === 'note') out.attrs = { ...node.attrs, id: `${node.attrs?.id}_${copy + 1}` };
    if (node.type === 'crossRef' && names.has(String(node.attrs?.name))) out.attrs = { ...node.attrs, name: `${node.attrs?.name}_${copy + 1}` };
  }
  if (node.marks) {
    const marks = node.marks.filter((m) => m.type !== 'comment').map((m) => own(m, copy, names));
    if (marks.length) out.marks = marks; else delete out.marks;
  }
  if (node.content) out.content = node.content.flatMap((c) => fill(c, record, copy, names) ?? []);
  return out;
}

// A mark as the copy has it: its bookmark, its link to one, its recorded change its own.
function own(m: Mark, copy: number, names: ReadonlySet<string>): Mark {
  if (copy === 0) return m;
  const suffix = `_${copy + 1}`;
  if (m.type === 'bookmark') return { ...m, attrs: { ...m.attrs, name: `${m.attrs?.name}${suffix}` } };
  const href = String(m.attrs?.href ?? '');
  if (m.type === 'link' && href.startsWith('#') && names.has(href.slice(1))) return { ...m, attrs: { ...m.attrs, href: `${href}${suffix}` } };
  if (REVISION.has(m.type ?? '') && m.attrs?.id != null) return { ...m, attrs: { ...m.attrs, id: `${m.attrs.id}${suffix}` } };
  return m;
}

function bookmarkNames(nodes: Json[], out = new Set<string>()): Set<string> {
  for (const n of nodes) {
    for (const m of n.marks ?? []) if (m.type === 'bookmark') out.add(String(m.attrs?.name));
    if (n.content) bookmarkNames(n.content, out);
  }
  return out;
}

// Every record's copy of the document, one after another, each from a new page; each
// copy's notes get ids of their own in the one note section at the end.
export function mergeDocument(doc: Json, source: MergeSource): Json {
  const body = doc.content ?? [];
  const notes = body.find((b) => b.type === 'noteSection')?.content ?? [];
  const content: Json[] = [];
  const merged: Json[] = [];
  const names = bookmarkNames(body);
  source.records.forEach((rec, i) => {
    const record = new Map(Object.entries(rec).map(([k, v]) => [k.toLowerCase(), v]));
    const copy = body.filter((b) => b.type !== 'noteSection').flatMap((b) => fill(b, record, i, names) ?? []);
    if (i > 0) {
      const first = copy[0];
      if (first && (first.type === 'paragraph' || first.type === 'heading')) copy[0] = { ...first, attrs: { ...first.attrs, breakBefore: 'page' } };
      else copy.unshift({ type: 'paragraph', attrs: { breakBefore: 'page' } });
    }
    content.push(...copy);
    merged.push(...notes.flatMap((n) => fill(n, record, i, names) ?? []));
  });
  if (!content.length) content.push({ type: 'paragraph' });
  if (merged.length) content.push({ type: 'noteSection', content: merged });
  return { ...doc, content };
}
