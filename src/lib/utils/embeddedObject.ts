// An object the editor shows as its picture but keeps whole for the format it came in (a
// chart): its parts as the file held them, written back unchanged by that format's export.
// The other format gets the picture only (export/formatLosses.ts says so).
import { bytesToBase64 } from '../import/imageFormats';

export type ObjectPart = { path: string; type: string; data: string };
/** DOCX: `parts[0]` is the chart part, paths from the package root, `.rels` parts included.
 *  ODT: paths inside the object's directory, `type` the directory's own media type. */
export type EmbeddedObject = { format: 'docx' | 'odt'; kind: 'chart'; type: string; parts: ObjectPart[] };

type Files = Record<string, Uint8Array>;
const RELS_TYPE = 'application/vnd.openxmlformats-package.relationships+xml';
export const DOCX_CHART_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart';
export const DOCX_CHART_URI = 'http://schemas.openxmlformats.org/drawingml/2006/chart';

/** The attribute as stored, or null for anything that is not one. */
export function asEmbeddedObject(v: unknown): EmbeddedObject | null {
  const o = v as EmbeddedObject | null;
  if (!o || typeof o !== 'object' || (o.format !== 'docx' && o.format !== 'odt') || o.kind !== 'chart') return null;
  if (!Array.isArray(o.parts) || !o.parts.length) return null;
  return o.parts.every((p) => p && typeof p.path === 'string' && typeof p.data === 'string' && typeof p.type === 'string') ? o : null;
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

function contentTypeOf(types: string, path: string): string {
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
export function readOdtObject(files: Files, dir: string): EmbeddedObject | null {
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
  return { format: 'odt', kind: 'chart', type: typeOf(prefix) || 'application/vnd.oasis.opendocument.chart', parts };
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
  return moved.get(obj.parts[0].path)!;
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
