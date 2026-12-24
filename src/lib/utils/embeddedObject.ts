// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// An object the editor shows as its picture but keeps whole for the format it came in (a
// chart, a spreadsheet, an old equation): its parts as the file held them, written back
// unchanged by that format's export.
// The other format gets the picture only (export/formatLosses.ts says so).
import { bytesToBase64 } from '../import/imageFormats';
import { fnv1a } from './hash';
import { pictureLookOf } from './pictureLook';

export type ObjectPart = { path: string; type: string; data: string };
/** DOCX: `parts[0]` is the chart part, paths from the package root, `.rels` parts included.
 *  ODT: paths inside the object's directory, `type` the directory's own media type. */
export type EmbeddedObject = { format: 'docx' | 'odt'; kind: 'chart' | 'ole'; type: string; parts: ObjectPart[]; ole?: OleInfo };
/** What an 'ole' object says of itself. `crop`: the picture's on import (`cropKey`); a DOCX
 *  one has one part, or none and the file it is linked to. */
export type OleInfo = { crop: string; progId?: string; icon?: boolean; orig?: [number, number]; link?: { target: string; always: boolean; codes: string } };

type Files = Record<string, Uint8Array>;
const RELS_TYPE = 'application/vnd.openxmlformats-package.relationships+xml';
export const DOCX_CHART_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart';
export const DOCX_CHART_URI = 'http://schemas.openxmlformats.org/drawingml/2006/chart';

// A part as stored. A large part's data may be its `idb:` key (storage/imageStore.ts) where its
// bytes are not here: the start file of a session, one a joiner has not been sent yet. Such
// an object is not one to write, and the picture goes alone, as with a missing picture.
const isPart = (p: ObjectPart) => p && typeof p.path === 'string' && typeof p.data === 'string' && typeof p.type === 'string' && !p.data.startsWith('idb:');

/** The attribute as stored, or null for anything that is not one. */
export function asEmbeddedObject(v: unknown): EmbeddedObject | null {
  const o = v as EmbeddedObject | null;
  if (!o || typeof o !== 'object' || (o.format !== 'docx' && o.format !== 'odt') || (o.kind !== 'chart' && o.kind !== 'ole')) return null;
  if (!Array.isArray(o.parts) || !o.parts.every(isPart)) return null;
  if (o.kind === 'ole') return isOle(o) ? o : null;
  return o.parts.length ? o : null;
}

// The attribute also comes from the clipboard and a session, so its names are checked here
// too, where every export reads it.
const OLE_PART = /^word\/embeddings\/[\w-]{1,80}\.\w{1,8}$/;
const PROG_ID = /^[\w.-]{1,80}$/;
const MEDIA_TYPE = /^[\w.+-]+\/[\w.+-]+$/;
/** Links to a file of the user's own disk or share only; one to the web is not kept. */
const LINK_TARGET = /^file:\/\/[^\s"<>]{1,2000}$/i;
const LINK_CODES = /^[\w\\ .-]{0,80}$/;
const isOdfName = (p: string) => !!p && !/[\\\u0000-\u001f]/.test(p) && p.split('/').every((s) => s && s !== '.' && s !== '..');
function isOle(o: EmbeddedObject): boolean {
  const i = o.ole;
  if (!i || typeof i !== 'object' || typeof i.crop !== 'string') return false;
  if (o.format === 'odt') return MEDIA_TYPE.test(o.type) && o.parts.some((p) => p.path === 'content.xml') && o.parts.every((p) => isOdfName(p.path) && !ODF_MACROS.test(p.path));
  if (i.progId != null && !PROG_ID.test(i.progId)) return false;
  if (i.orig != null && !(Array.isArray(i.orig) && i.orig.length === 2 && i.orig.every((n) => Number.isInteger(n) && n > 0))) return false;
  if (i.link) return !o.parts.length && LINK_TARGET.test(i.link.target) && LINK_CODES.test(i.link.codes);
  return o.parts.length === 1 && OLE_PART.test(o.parts[0].path) && MEDIA_TYPE.test(o.parts[0].type);
}

/** An object's data beyond this is not kept: it lives in the document with every undo step. */
export const MAX_OLE_BYTES = 16 * 1024 * 1024;
const ODF_MACROS = /(^|\/)(Basic|Scripts)\//;
const latin = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
function holds(bytes: Uint8Array, what: Uint8Array): boolean {
  for (let i = bytes.indexOf(what[0]); i >= 0 && i + what.length <= bytes.length; i = bytes.indexOf(what[0], i + 1)) {
    let k = 1;
    while (k < what.length && bytes[i + k] === what[k]) k++;
    if (k === what.length) return true;
  }
  return false;
}
// A package names its entries in plain text, a compound file its streams in UTF-16.
const MACRO_NAMES = ['vbaProject', 'macrosheets/', 'Basic/', 'Scripts/', '_\0V\0B\0A\0_\0P\0R\0O\0J\0E\0C\0T\0'].map(latin);
const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b;

/** The part of a DOCX's o:OLEObject under a name of our own, or null for one not kept:
 *  missing, too large or with macros. */
export function readOlePart(files: Files, path: string): ObjectPart | null {
  const bytes = files[path];
  if (!bytes?.length || bytes.length > MAX_OLE_BYTES || MACRO_NAMES.some((n) => holds(bytes, n))) return null;
  const types = files['[Content_Types].xml'] ? new TextDecoder().decode(files['[Content_Types].xml']) : '';
  const type = contentTypeOf(types, path);
  if (/macroEnabled/i.test(type)) return null;
  const [, stem, ext] = /^(.*?)(?:\.(\w{1,8}))?$/s.exec(baseOf(path))!;
  return { path: `word/embeddings/${stem.replace(/[^\w-]+/g, '_').slice(0, 80) || 'oleObject'}.${ext ?? 'bin'}`,
    type: MEDIA_TYPE.test(type) ? type : 'application/vnd.openxmlformats-officedocument.oleObject', data: bytesToBase64(bytes) };
}

/** A picture's crop as one word, to tell whether it is still the imported one. */
export function cropKey(crop: unknown): string {
  const c = crop as Record<'l' | 't' | 'r' | 'b', number> | null | undefined;
  return c && typeof c === 'object' ? [c.l, c.t, c.r, c.b].map((n) => Math.round((Number(n) || 0) * 1e4)).join(' ') : '';
}

/** The object a save in `format` writes behind a picture: a kept one of that format, unless
 *  the user cropped its picture or, in DOCX, gave it a look VML has no word for. */
export function oleObjectFor(attrs: Record<string, unknown> | undefined, format: 'docx' | 'odt'): EmbeddedObject | null {
  const o = asEmbeddedObject(attrs?.object);
  if (o?.kind !== 'ole' || o.format !== format || o.ole!.crop !== cropKey(attrs?.crop)) return null;
  return format === 'docx' && pictureLookOf(attrs) ? null : o;
}

/** Writes a DOCX object's part (none for a link); the relationship it goes by. */
export function writeOleObject(files: Files, obj: EmbeddedObject): { type: string; target: string; external: boolean } {
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  if (obj.ole?.link) return { type: `${rel}oleObject`, target: obj.ole.link.target, external: true };
  const path = writeDocxObject(files, obj);
  return { type: `${rel}${isZip(files[path]) ? 'package' : 'oleObject'}`, target: path.replace(/^word\//, ''), external: false };
}

function b64ToBytes(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const dirOf = (p: string) => p.slice(0, p.lastIndexOf('/') + 1);
const baseOf = (p: string) => p.slice(p.lastIndexOf('/') + 1);
const relsPathOf = (p: string) => `${dirOf(p)}_rels/${baseOf(p)}.rels`;
// The part a .rels part describes ("word/charts/_rels/chart1.xml.rels" → "word/charts/chart1.xml").
const sourceOfRels = (p: string) => p.replace(/_rels\/([^/]+)\.rels$/, '$1');

/** A relationship target resolved against the folder of the part naming it. */
export function resolvePart(dir: string, target: string): string {
  const parts = (target.startsWith('/') ? target.slice(1) : dir + target).split('/');
  const out: string[] = [];
  for (const s of parts) {
    if (s === '..') out.pop();
    else if (s !== '.' && s !== '') out.push(s);
  }
  return out.join('/');
}

// `to` as a path relative to the folder `fromDir`.
function relativePath(fromDir: string, to: string): string {
  const from = fromDir.split('/').filter(Boolean), dest = to.split('/');
  let i = 0;
  while (i < from.length && i < dest.length - 1 && from[i] === dest[i]) i++;
  return [...from.slice(i).map(() => '..'), ...dest.slice(i)].join('/');
}

const attrOf = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
const unescape = (s: string) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function relTargets(xml: string): { tag: string; target: string; external: boolean }[] {
  return Array.from(xml.matchAll(/<(?:\w+:)?Relationship\b[^>]*>/g), (m) => ({
    tag: m[0], target: unescape(attrOf(m[0], 'Target') ?? ''), external: attrOf(m[0], 'TargetMode') === 'External',
  }));
}

/** The content type the package states for a part, '' for none. */
export function contentTypeOf(types: string, path: string): string {
  for (const m of types.matchAll(/<Override\b[^>]*>/g)) {
    if ((attrOf(m[0], 'PartName') ?? '').replace(/^\//, '').toLowerCase() === path.toLowerCase()) return attrOf(m[0], 'ContentType') ?? '';
  }
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  for (const m of types.matchAll(/<Default\b[^>]*>/g)) {
    if ((attrOf(m[0], 'Extension') ?? '').toLowerCase() === ext) return attrOf(m[0], 'ContentType') ?? '';
  }
  return '';
}

/** A DOCX chart part with every part its relationships reach (workbook, style, colours). */
export function readDocxObject(files: Files, root: string): EmbeddedObject | null {
  if (!files[root]) return null;
  const types = files['[Content_Types].xml'] ? new TextDecoder().decode(files['[Content_Types].xml']) : '';
  const parts: ObjectPart[] = [];
  const seen = new Set<string>();
  const queue = [root];
  while (queue.length && parts.length < 64) {
    const path = queue.shift()!;
    if (seen.has(path) || !files[path]) continue;
    seen.add(path);
    parts.push({ path, type: contentTypeOf(types, path), data: bytesToBase64(files[path]) });
    const relsPath = relsPathOf(path);
    const rels = files[relsPath];
    if (!rels) continue;
    parts.push({ path: relsPath, type: RELS_TYPE, data: bytesToBase64(rels) });
    for (const r of relTargets(new TextDecoder().decode(rels))) if (!r.external && r.target) queue.push(resolvePart(dirOf(path), r.target));
  }
  return { format: 'docx', kind: 'chart', type: parts[0].type, parts };
}

/** An ODF object's directory ("Object 1"), every file in it with its manifest type. */
export function readOdtObject(files: Files, dir: string, kind: EmbeddedObject['kind'] = 'chart'): EmbeddedObject | null {
  const prefix = `${dir.replace(/^\.\//, '').replace(/\/$/, '')}/`;
  const manifest = files['META-INF/manifest.xml'] ? new TextDecoder().decode(files['META-INF/manifest.xml']) : '';
  const typeOf = (path: string) => {
    for (const m of manifest.matchAll(/<manifest:file-entry\b[^>]*>/g)) {
      if (unescape(attrOf(m[0], 'manifest:full-path') ?? '') === path) return attrOf(m[0], 'manifest:media-type') ?? '';
    }
    return path.endsWith('.xml') ? 'text/xml' : '';
  };
  const parts = Object.keys(files).filter((p) => p.startsWith(prefix) && p !== prefix && !p.endsWith('/'))
    .map((p) => ({ path: p.slice(prefix.length), type: typeOf(p), data: bytesToBase64(files[p]) }));
  if (!parts.some((p) => p.path === 'content.xml')) return null;
  const type = typeOf(prefix) || 'application/vnd.oasis.opendocument.chart';
  if (kind === 'chart') return { format: 'odt', kind, type, parts };
  if (parts.reduce((n, p) => n + p.data.length, 0) * 0.75 > MAX_OLE_BYTES) return null;
  return asEmbeddedObject({ format: 'odt', kind, type, parts, ole: { crop: '' } });
}

// A free name for `path` in `files`: the same, else with a number before the extension.
function freePath(files: Files, path: string, taken: Set<string>): string {
  const dot = path.lastIndexOf('.') > path.lastIndexOf('/') ? path.lastIndexOf('.') : path.length;
  let out = path;
  for (let n = 2; files[out] || taken.has(out); n++) out = `${path.slice(0, dot)}_${n}${path.slice(dot)}`;
  taken.add(out);
  return out;
}

/** Writes a DOCX object's parts and content types into `files`; returns the chart part's path. */
export function writeDocxObject(files: Files, obj: EmbeddedObject): string {
  return writeDocxParts(files, obj.parts).get(obj.parts[0].path)!;
}

// Every part under a free name, its relationships pointed at the new names; old path → new.
function writeDocxParts(files: Files, parts: ObjectPart[]): Map<string, string> {
  const obj = { parts };
  const taken = new Set<string>();
  const moved = new Map<string, string>();
  const own = obj.parts.filter((p) => !p.path.endsWith('.rels'));
  for (const p of own) moved.set(p.path, freePath(files, p.path, taken));
  const overrides: string[] = [];
  for (const p of own) {
    const to = moved.get(p.path)!;
    files[to] = b64ToBytes(p.data);
    if (p.type) overrides.push(`<Override PartName="/${escape(to)}" ContentType="${escape(p.type)}"/>`);
  }
  for (const p of obj.parts.filter((q) => q.path.endsWith('.rels'))) {
    const src = sourceOfRels(p.path), to = moved.get(src);
    if (!to) continue;
    const xml = new TextDecoder().decode(b64ToBytes(p.data)).replace(/<(?:\w+:)?Relationship\b[^>]*>/g, (tag) => {
      const target = unescape(attrOf(tag, 'Target') ?? '');
      if (!target || attrOf(tag, 'TargetMode') === 'External') return tag;
      const dest = moved.get(resolvePart(dirOf(src), target));
      return dest ? tag.replace(/\sTarget="[^"]*"/, ` Target="${escape(relativePath(dirOf(to), dest))}"`) : tag;
    });
    files[relsPathOf(to)] = new TextEncoder().encode(xml);
  }
  const typesPath = '[Content_Types].xml';
  if (files[typesPath] && overrides.length) {
    files[typesPath] = new TextEncoder().encode(new TextDecoder().decode(files[typesPath]).replace('</Types>', `${overrides.join('')}</Types>`));
  }
  return moved;
}

/** Writes an ODF object into a free "Object N" directory with its manifest entries; returns the name. */
export function writeOdtObject(files: Files, obj: EmbeddedObject): string {
  let n = 1;
  while (Object.keys(files).some((p) => p.startsWith(`Object ${n}/`))) n++;
  const dir = `Object ${n}`;
  const entries = [`<manifest:file-entry manifest:full-path="${dir}/" manifest:media-type="${escape(obj.type)}"/>`];
  for (const p of obj.parts) {
    files[`${dir}/${p.path}`] = b64ToBytes(p.data);
    entries.push(`<manifest:file-entry manifest:full-path="${escape(`${dir}/${p.path}`)}" manifest:media-type="${escape(p.type)}"/>`);
  }
  const mf = 'META-INF/manifest.xml';
  if (files[mf]) files[mf] = new TextEncoder().encode(new TextDecoder().decode(files[mf]).replace('</manifest:manifest>', `${entries.join('')}</manifest:manifest>`));
  return dir;
}

// A DOCX SmartArt diagram, kept whole beside the shapes its drawing part showed: the
// data, layout, style and colour parts (and the drawing) as the file held them.
export const DOCX_DIAGRAM_URI = 'http://schemas.openxmlformats.org/drawingml/2006/diagram';
const DGM_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/diagram';
const DSP_REL = 'http://schemas.microsoft.com/office/2007/relationships/diagramDrawing';
const DIAGRAM_ROLES = ['dm', 'lo', 'qs', 'cs'] as const;
const ROLE_REL = { dm: `${DGM_REL}Data`, lo: `${DGM_REL}Layout`, qs: `${DGM_REL}QuickStyle`, cs: `${DGM_REL}Colors` };
/** `roots`: the four parts `dgm:relIds` names, then the drawing; `sig`: what its shapes were. */
export type SmartArtObject = { format: 'docx'; kind: 'smartArt'; roots: string[]; sig: number; parts: ObjectPart[] };

export function asSmartArt(v: unknown): SmartArtObject | null {
  const o = v as SmartArtObject | null;
  if (!o || typeof o !== 'object' || o.format !== 'docx' || o.kind !== 'smartArt' || typeof o.sig !== 'number') return null;
  if (!Array.isArray(o.roots) || o.roots.length < 4 || !o.roots.every((r) => typeof r === 'string')) return null;
  if (!Array.isArray(o.parts) || !o.parts.every(isPart)) return null;
  return o.roots.every((r) => o.parts.some((p) => p.path === r)) ? o : null;
}

// What the diagram's shapes show — their text, and their place and size in a coarse grid —
// so a save knows whether they were edited.
type GroupJson = { content?: { attrs?: Record<string, unknown>; content?: unknown[] }[] };
export function smartArtSig(group: GroupJson): number {
  const textOf = (n: unknown): string => {
    const x = n as { text?: string; content?: unknown[] };
    return (x.text ?? '') + (x.content ?? []).map(textOf).join('\u0001');
  };
  const r = (v: unknown, step: number) => (typeof v === 'number' ? Math.round(v / step) : 0);
  return fnv1a((group.content ?? []).map((m) => [textOf(m), r(m.attrs?.wrapOffset, 0.25), r(m.attrs?.wrapOffsetY, 0.25),
    r(m.attrs?.width, 8), r(m.attrs?.height, 8)].join('|')).join('\n'));
}
/** The kept diagram of a group whose shapes still show what they did on import. */
export function keptSmartArt(group: GroupJson & { attrs?: Record<string, unknown> }): SmartArtObject | null {
  const o = asSmartArt(group.attrs?.object);
  return o && o.sig === smartArtSig(group) ? o : null;
}

/** The diagram's parts from their package paths (`roots`: dm, lo, qs, cs, drawing). */
export function readDocxDiagram(files: Files, roots: string[], sig: number): SmartArtObject | null {
  const parts: ObjectPart[] = [];
  for (const root of roots) {
    for (const p of readDocxObject(files, root)?.parts ?? []) if (!parts.some((q) => q.path === p.path)) parts.push(p);
  }
  return roots.length >= 4 && roots.every((r) => parts.some((p) => p.path === r)) ? { format: 'docx', kind: 'smartArt', roots, sig, parts } : null;
}

/** Writes the diagram's parts; returns its `dgm:relIds` and the relationships that names. */
export function writeDocxDiagram(files: Files, obj: SmartArtObject, partDir: string, nextRid: () => string): { relIds: string; rels: string[] } {
  const moved = writeDocxParts(files, obj.parts);
  const rels: string[] = [];
  const ids: Record<string, string> = {};
  obj.roots.forEach((root, i) => {
    const rid = nextRid();
    rels.push(`<Relationship Id="${rid}" Type="${i < 4 ? ROLE_REL[DIAGRAM_ROLES[i]] : DSP_REL}" Target="${escape(relativePath(partDir, moved.get(root)!))}"/>`);
    ids[i < 4 ? DIAGRAM_ROLES[i] : 'drawing'] = rid;
  });
  // The data part names its drawing by a relationship of the part holding the diagram.
  const dm = moved.get(obj.roots[0])!;
  if (ids.drawing && files[dm]) {
    files[dm] = new TextEncoder().encode(new TextDecoder().decode(files[dm]).replace(/(<(?:\w+:)?dataModelExt\b[^>]*\brelId=")[^"]*"/, `$1${ids.drawing}"`));
  }
  const relIds = `<dgm:relIds xmlns:dgm="${DOCX_DIAGRAM_URI}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"`
    + ` r:dm="${ids.dm}" r:lo="${ids.lo}" r:qs="${ids.qs}" r:cs="${ids.cs}"/>`;
  return { relIds, rels };
}
