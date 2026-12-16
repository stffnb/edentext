// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Navigation for a finished PDF: bookmarks (the outline), link annotations and the document
// info, appended as an incremental update. jsPDF's own outline points at page tops only,
// writes titles as Latin-1 and reads every y against the last page's height.

/** Where on a page: 0-based page index, y in pt from the page's top edge. */
export interface PdfSpot { page: number; y: number }
export interface PdfOutlineItem extends PdfSpot { title: string; level: number }
export interface PdfLink {
  page: number;
  /** x, y, width, height in pt from the page's top-left corner. */
  rect: [number, number, number, number];
  url?: string;
  dest?: PdfSpot;
}
export interface PdfInfo { title?: string; author?: string; subject?: string; keywords?: string; lang?: string }
export interface PdfNav { outline?: PdfOutlineItem[]; links?: PdfLink[]; info?: PdfInfo }

// Bytes as one char per byte, so offsets in the string are offsets in the file.
function latin1(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
}

export interface Parsed {
  text: string;
  offsets: Map<number, number>;
  trailer: string;
  startxref: number;
  size: number;
}

export function parse(bytes: Uint8Array): Parsed {
  const text = latin1(bytes);
  const sx = text.lastIndexOf('startxref');
  if (sx < 0) throw new Error('not a PDF: no startxref');
  const startxref = Number(/startxref\s+(\d+)/.exec(text.slice(sx))?.[1]);
  const offsets = new Map<number, number>();
  // Newest section first: an object an update rewrote keeps its newest offset.
  let trailer = '';
  for (let section: number | null = startxref, hops = 0; section !== null && hops < 64; hops++) {
    if (text.slice(section, section + 4) !== 'xref') throw new Error('PDF has no classic xref table');
    const re = /(\d{10}) (\d{5}) ([nf])\s*|(\d+) (\d+)\s*/y;
    let at = section + 4;
    while (/\s/.test(text[at])) at++;
    let next = 0;
    for (;;) {
      re.lastIndex = at;
      const m = re.exec(text);
      if (!m) break;
      if (m[4] !== undefined) next = Number(m[4]);
      else {
        if (m[3] === 'n' && !offsets.has(next)) offsets.set(next, Number(m[1]));
        next++;
      }
      at = re.lastIndex;
    }
    const tStart = text.indexOf('trailer', at);
    const own = text.slice(tStart, text.indexOf('startxref', tStart));
    if (!trailer) trailer = own;
    const prev = /\/Prev (\d+)/.exec(own);
    section = prev ? Number(prev[1]) : null;
  }
  const size = Number(/\/Size (\d+)/.exec(trailer)?.[1] ?? 0);
  return { text, offsets, trailer, startxref, size };
}

// The dictionary of object `id` (`<< … >>`), for objects without a stream.
export function objectDict(p: Parsed, id: number): string {
  const at = p.offsets.get(id);
  if (at === undefined) throw new Error(`PDF object ${id} missing`);
  const end = p.text.indexOf('endobj', at);
  const body = p.text.slice(p.text.indexOf('obj', at) + 3, end);
  return body.slice(body.indexOf('<<'), body.lastIndexOf('>>') + 2);
}

export const refOf = (dict: string, key: string) => {
  const m = new RegExp(`/${key}\\s+(\\d+)\\s+0\\s+R`).exec(dict);
  return m ? Number(m[1]) : null;
};

// Page object ids in order, with their heights (pt), down the page tree.
export function pagesOf(p: Parsed, id: number, inherited: number | null): { id: number; height: number }[] {
  const dict = objectDict(p, id);
  const box = /\/MediaBox\s*\[\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*\]/.exec(dict);
  const height = box ? Number(box[4]) - Number(box[2]) : inherited;
  if (/\/Type\s*\/Page\b(?!s)/.test(dict)) return [{ id, height: height ?? 842 }];
  const kids = /\/Kids\s*\[([^\]]*)\]/.exec(dict)?.[1] ?? '';
  return Array.from(kids.matchAll(/(\d+)\s+0\s+R/g)).flatMap((m) => pagesOf(p, Number(m[1]), height));
}

// A PDF text string: UTF-16BE with its byte-order mark, in hex, so any script survives.
export function pdfText(s: string): string {
  let hex = 'FEFF';
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `<${hex}>`;
}

// A URI is 7-bit ASCII: anything else percent-encoded, and the string's delimiters escaped.
function pdfUri(url: string): string {
  const ascii = url.replace(/[^\x20-\x7e]/gu, (c) => encodeURIComponent(c));
  return `(${ascii.replace(/[\\()]/g, (c) => `\\${c}`)})`;
}

const num = (n: number) => String(Math.round(n * 100) / 100);

/** The PDF with the outline, links and info added; the input's pages stay untouched. */
export function addPdfNavigation(bytes: Uint8Array, nav: PdfNav): Uint8Array {
  const outline = nav.outline ?? [];
  const links = nav.links ?? [];
  const info = nav.info ?? {};
  const p = parse(bytes);
  const rootId = refOf(p.trailer, 'Root');
  if (rootId === null) throw new Error('PDF has no catalog');
  const catalog = objectDict(p, rootId);
  const pagesId = refOf(catalog, 'Pages');
  const pages = pagesId === null ? [] : pagesOf(p, pagesId, null);
  const dest = (s: PdfSpot) => {
    const pg = pages[s.page];
    return pg ? `[${pg.id} 0 R /XYZ 0 ${num(pg.height - s.y)} null]` : null;
  };

  let nextId = firstFreeId(p);
  const objects = new Map<number, string>();

  // Links: one annotation object each, listed on its page.
  const annots = new Map<number, number[]>();
  for (const l of links) {
    const pg = pages[l.page];
    if (!pg) continue;
    const target = l.url ? `/A << /S /URI /URI ${pdfUri(l.url)} >>` : l.dest ? dest(l.dest) && `/Dest ${dest(l.dest)}` : null;
    if (!target) continue;
    const [x, y, w, h] = l.rect;
    const id = nextId++;
    objects.set(id, `<< /Type /Annot /Subtype /Link /F 4 /Rect [${num(x)} ${num(pg.height - y - h)} ${num(x + w)} ${num(pg.height - y)}] /Border [0 0 0] ${target} >>`);
    annots.set(l.page, [...(annots.get(l.page) ?? []), id]);
  }
  for (const [page, ids] of annots) {
    const pg = pages[page];
    const refs = ids.map((i) => `${i} 0 R`).join(' ');
    const dict = objectDict(p, pg.id);
    objects.set(pg.id, /\/Annots\s*\[/.test(dict)
      ? dict.replace(/\/Annots\s*\[/, `/Annots [${refs} `)
      : `${dict.slice(0, -2)} /Annots [${refs}] >>`);
  }

  // The outline: a tree by level, a deeper item hanging under the nearest shallower one.
  type Node = { id: number; item?: PdfOutlineItem; kids: Node[]; parent?: Node };
  const root: Node = { id: 0, kids: [] };
  const stack: Node[] = [];
  for (const item of outline) {
    if (!pages[item.page] || !item.title.trim()) continue;
    while (stack.length && stack[stack.length - 1].item!.level >= item.level) stack.pop();
    const parent = stack[stack.length - 1] ?? root;
    const node: Node = { id: 0, item, kids: [], parent };
    parent.kids.push(node);
    stack.push(node);
  }
  let outlinesId: number | null = null;
  if (root.kids.length) {
    const count = (n: Node): number => n.kids.reduce((s, k) => s + 1 + count(k), 0);
    const assign = (n: Node) => { n.id = nextId++; n.kids.forEach(assign); };
    assign(root);
    outlinesId = root.id;
    const write = (n: Node) => {
      const kids = n.kids;
      const first = kids.length ? ` /First ${kids[0].id} 0 R /Last ${kids[kids.length - 1].id} 0 R /Count ${count(n)}` : '';
      if (n === root) objects.set(n.id, `<< /Type /Outlines${first} >>`);
      else {
        const sib = n.parent!.kids;
        const i = sib.indexOf(n);
        const prev = i > 0 ? ` /Prev ${sib[i - 1].id} 0 R` : '';
        const next = i < sib.length - 1 ? ` /Next ${sib[i + 1].id} 0 R` : '';
        objects.set(n.id, `<< /Title ${pdfText(n.item!.title.trim())} /Parent ${n.parent!.id} 0 R${prev}${next}${first} /Dest ${dest(n.item!)} >>`);
      }
      kids.forEach(write);
    };
    write(root);
  }

  const lang = info.lang?.trim();
  if (outlinesId !== null || lang) {
    let dict = catalog.slice(0, -2)
      .replace(/\/Outlines\s+\d+\s+0\s+R/, '')
      .replace(/\/Lang\s*(\([^)]*\)|<[^>]*>)/, '');
    if (outlinesId !== null) dict = dict.replace(/\/PageMode\s*\/\w+/, '') + ` /Outlines ${outlinesId} 0 R /PageMode /UseOutlines`;
    if (lang) dict += ` /Lang ${pdfText(lang)}`;
    objects.set(rootId, `${dict} >>`);
  }

  // The info dictionary keeps what the writer put there (producer, dates) unless replaced.
  const fields: [string, string | undefined][] = [['Title', info.title], ['Author', info.author], ['Subject', info.subject], ['Keywords', info.keywords]];
  const infoOld = refOf(p.trailer, 'Info');
  let infoId = infoOld;
  if (fields.some(([, v]) => v?.trim())) {
    let dict = infoOld === null ? '<<' : objectDict(p, infoOld).slice(0, -2);
    for (const [key, v] of fields) {
      if (!v?.trim()) continue;
      dict = dict.replace(new RegExp(`/${key}\\s*(\\((?:\\\\.|[^\\\\)])*\\)|<[^>]*>)`), '') + ` /${key} ${pdfText(v.trim())}`;
    }
    infoId = infoOld ?? nextId++;
    objects.set(infoId, `${dict} >>`);
  }
  if (!objects.size) return bytes;

  return appendUpdate(bytes, p, objects, rootId, infoId, nextId);
}

/** Next free object number after everything the file already holds. */
export const firstFreeId = (p: Parsed) => Math.max(p.size, ...Array.from(p.offsets.keys()).map((k) => k + 1));

/** `bytes` with `objects` (id → body, one char per byte) appended as an incremental update
 *  whose trailer keeps the file's /ID, or carries `id` where the file had none. */
export function appendUpdate(bytes: Uint8Array, p: Parsed, objects: Map<number, string>, rootId: number, infoId: number | null, nextId: number, id?: string): Uint8Array {
  let out = '\n';
  const at = new Map<number, number>();
  for (const oid of [...objects.keys()].sort((a, b) => a - b)) {
    at.set(oid, bytes.length + out.length);
    out += `${oid} 0 obj\n${objects.get(oid)}\nendobj\n`;
  }
  const xrefAt = bytes.length + out.length;
  out += 'xref\n';
  const ids = [...at.keys()].sort((a, b) => a - b);
  for (let i = 0; i < ids.length;) {
    let j = i;
    while (j + 1 < ids.length && ids[j + 1] === ids[j] + 1) j++;
    out += `${ids[i]} ${j - i + 1}\n`;
    for (let k = i; k <= j; k++) out += `${String(at.get(ids[k])).padStart(10, '0')} 00000 n \n`;
    i = j + 1;
  }
  const fileId = /\/ID\s*\[[^\]]*\]/.exec(p.trailer)?.[0] ?? (id ? `/ID [<${id}> <${id}>]` : '');
  const size = Math.max(nextId, p.size);
  out += `trailer\n<< /Size ${size} /Root ${rootId} 0 R${infoId !== null ? ` /Info ${infoId} 0 R` : ''} /Prev ${p.startxref}${fileId ? ` ${fileId}` : ''} >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  const tail = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) tail[i] = out.charCodeAt(i);
  const result = new Uint8Array(bytes.length + tail.length);
  result.set(bytes);
  result.set(tail, bytes.length);
  return result;
}

/** The 0-based pages a range such as "1-3, 5, 8-" names out of `count`, ascending; null
 *  where the text is no range or names no page there. */
export function parsePageRange(text: string, count: number): number[] | null {
  const pages = new Set<number>();
  const parts = text.split(/[,;]/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return null;
  for (const part of parts) {
    const m = /^(\d*)\s*[-–]\s*(\d*)$|^(\d+)$/.exec(part);
    if (!m) return null;
    const from = Number(m[3] ?? (m[1] || 1));
    const to = Number(m[3] ?? (m[2] || count));
    if (!(from >= 1) || to < from) return null;
    for (let n = from; n <= Math.min(to, count); n++) pages.add(n - 1);
  }
  return pages.size ? [...pages].sort((a, b) => a - b) : null;
}
