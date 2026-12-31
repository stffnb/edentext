// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { strFromU8 } from 'fflate';
import { parseImportXml, unzipWithinLimits } from '../import/importLimits';
import { bindColumns, columnParts, conditionHolds, parseCondition, readsColumn } from './fieldCondition';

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
  const table = byLocal(parseImportXml(strFromU8(files['content.xml']), 'odt'), 'table').find((t) => t.namespaceURI === TABLE_NS);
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

// One record's copy of a body: each merge field its value as text in the field's marks, a
// condition over columns, or with one in its texts, its outcome, comments left out, and bookmark names, the references
// to them and recorded changes' ids made the copy's own.
const REVISION = new Set(['insertion', 'deletion', 'formatChange']);
// `missing`: what a merge field shows whose column the source lacks, where not nothing.
type Merge = { record: ReadonlyMap<string, string>; missing?: string; vars: ReadonlyMap<string, string>; fields: readonly string[]; names: ReadonlySet<string> };
function fill(node: Json, m: Merge, copy: number): Json | Json[] | null {
  const { names } = m;
  if (node.type === 'hiddenParagraph' && columnCondition(node, m)) return null;
  const value = filledWith(node, m);
  if (value !== null) {
    const marks = node.marks?.length ? { marks: node.marks.map((k) => own(k, copy, names)) } : {};
    // A value of several lines keeps them as line breaks.
    return value.split(/\r\n?|\n/).flatMap((text, i): Json[] => [...(i ? [{ type: 'hardBreak', ...marks }] : []), ...(text ? [{ type: 'text', text, ...marks }] : [])]);
  }
  const out: Json = { ...node };
  if (copy > 0) {
    if (node.type === 'noteRef' || node.type === 'note') out.attrs = { ...node.attrs, id: `${node.attrs?.id}_${copy + 1}` };
    if (node.type === 'crossRef' && names.has(String(node.attrs?.name))) out.attrs = { ...node.attrs, name: `${node.attrs?.name}_${copy + 1}` };
  }
  if (node.marks) {
    const marks = node.marks.filter((k) => k.type !== 'comment').map((k) => own(k, copy, names));
    if (marks.length) out.marks = marks; else delete out.marks;
  }
  if (node.content) {
    const gone = goneOf(node, m);
    out.content = node.content.some((c) => c.type === 'hiddenParagraph' && conditionHides(c, m)) ? []
      : node.content.flatMap((c, i) => (gone.has(i) ? [] : fill(c, m, copy) ?? []));
  }
  return out;
}

// A node's condition where it reads a column, which the record then settles; else null.
function columnCondition(node: Json, m: Merge) {
  const c = parseCondition(String(node.attrs?.condition ?? ''));
  const bound = c && bindColumns(c, m.vars, m.fields);
  return bound && readsColumn(bound) ? bound : null;
}

// What the record puts for a merge field or a condition over columns; null for any other node.
function filledWith(node: Json, m: Merge): string | null {
  const value = (name: string) => m.record.get(name.toLowerCase()) ?? m.missing ?? '';
  if (node.type === 'mergeField') return value(String(node.attrs?.name ?? ''));
  if (node.type !== 'conditionalText') return null;
  const columns = node.attrs?.columns as string[] | null | undefined;
  const c = columnCondition(node, m) ?? (columns?.length ? parseCondition(String(node.attrs?.condition ?? '')) : null);
  if (!c) return null;
  return columnParts(String((conditionHolds(c, m.vars, m.record) ? node.attrs?.then : node.attrs?.else) ?? ''), columns)
    .map((p) => (typeof p === 'string' ? p : value(p.column))).join('');
}

// The children this record leaves out: the lines of a paragraph holding only empty merge
// fields, and the blocks with nothing but those or a condition over columns hiding them.
function goneOf(node: Json, m: Merge): Set<number> {
  const content = node.content ?? [];
  const values = content.map((c) => filledWith(c, m));
  if (values.some((v) => v !== null)) {
    return emptyMergeLines(content.map((c, i) => (values[i] !== null ? { field: values[i] } : c.type === 'hardBreak' ? 'break' : c.type === 'hiddenParagraph' ? '' : c.text ?? null))).gone;
  }
  return goneBlocks(node.type ?? '', content.map((c) => blockGone(c, m)));
}
function blockGone(node: Json, m: Merge): boolean {
  if (!node.content?.length) return false;
  if (node.type !== 'paragraph' && node.type !== 'heading') {
    return LIST_PARTS.has(node.type ?? '') && goneOf(node, m).size === node.content.length;
  }
  if (node.attrs?.breakBefore === 'page' || node.attrs?.breakBefore === 'column' || node.attrs?.sectionBreak) return false;
  if (node.content.some((c) => c.type === 'hiddenParagraph' && conditionHides(c, m))) return true;
  return node.content.some((c) => filledWith(c, m) !== null) && goneOf(node, m).size === node.content.length;
}
function conditionHides(node: Json, m: Merge): boolean {
  const c = columnCondition(node, m);
  return !!c && conditionHolds(c, m.vars, m.record);
}

/** A document without the lines and blocks an open preview's record leaves empty; a field
 *  whose column the source lacks shows its name there, so its line stays. */
export function dropEmptyMergeLines(doc: object, record: ReadonlyMap<string, string>, vars: ReadonlyMap<string, string>, fields: readonly string[]): object {
  const m: Merge = { record, missing: '«»', vars, fields, names: new Set() };
  const go = (node: Json): Json => {
    if (!node.content) return node;
    const gone = goneOf(node, m);
    return { ...node, content: node.content.flatMap((c, i) => (gone.has(i) ? [] : [go(c)])) };
  };
  return go(doc as Json);
}

/** One inline node as the empty lines see it: a merge field and its value, a line break,
 *  a run's text, or anything else (null). */
export type MergePiece = { field: string } | 'break' | string | null;

/** The pieces that go because their line holds only empty merge fields (and spaces), each
 *  line with one break; `whole` where no line is left. */
export function emptyMergeLines(pieces: MergePiece[]): { gone: Set<number>; whole: boolean } {
  type Line = { at: number[]; end: number | null; empty: boolean };
  const lines: Line[] = [];
  let line: Line = { at: [], end: null, empty: true }, field = false;
  const close = (end: number | null) => { lines.push({ ...line, end, empty: line.empty && field }); line = { at: [], end: null, empty: true }; field = false; };
  pieces.forEach((p, i) => {
    if (p === 'break') return close(i);
    line.at.push(i);
    if (p && typeof p === 'object') { field = true; if (p.field.trim()) line.empty = false; }
    else if (p === null || p.trim()) line.empty = false;
  });
  close(null);
  const gone = new Set<number>();
  const kept = lines.filter((l) => !l.empty);
  for (const l of lines) {
    if (l.empty) l.at.forEach((i) => gone.add(i));
    if (l.end !== null && (l.empty || l === kept[kept.length - 1])) gone.add(l.end);
  }
  return { gone, whole: !kept.length };
}

const LIST_PARTS = new Set(['listItem', 'bulletList', 'orderedList']);
/** Which of a node's blocks go, given those that hold nothing: a list part goes with all of
 *  its own, an item keeps its first block before others, and any other node keeps one. */
export function goneBlocks(type: string, empty: boolean[]): Set<number> {
  const gone = new Set(empty.flatMap((e, i) => (e ? [i] : [])));
  if (gone.size === empty.length ? !LIST_PARTS.has(type) : type === 'listItem') gone.delete(0);
  return gone;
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
export function mergeDocument(doc: Json, source: MergeSource, variables: { name: string; value: string }[] = []): Json {
  const body = doc.content ?? [];
  const notes = body.find((b) => b.type === 'noteSection')?.content ?? [];
  const content: Json[] = [];
  const merged: Json[] = [];
  const names = bookmarkNames(body);
  const vars = new Map(variables.map((v) => [v.name, v.value]));
  source.records.forEach((rec, i) => {
    const record = new Map(Object.entries(rec).map(([k, v]) => [k.toLowerCase(), v]));
    const m: Merge = { record, vars, fields: source.fields, names };
    const copy = fill({ type: 'doc', content: body.filter((b) => b.type !== 'noteSection') }, m, i) as Json;
    copy.content ??= [];
    if (i > 0) {
      const first = copy.content[0];
      if (first && (first.type === 'paragraph' || first.type === 'heading')) copy.content[0] = { ...first, attrs: { ...first.attrs, breakBefore: 'page' } };
      else copy.content.unshift({ type: 'paragraph', attrs: { breakBefore: 'page' } });
    }
    content.push(...copy.content);
    merged.push(...notes.flatMap((n) => fill(n, m, i) ?? []));
  });
  if (!content.length) content.push({ type: 'paragraph' });
  if (merged.length) content.push({ type: 'noteSection', content: merged });
  return { ...doc, content };
}
