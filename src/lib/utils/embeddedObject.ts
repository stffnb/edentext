// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// An object the editor shows as its picture but keeps whole for the format it came in (a
// chart): its parts as the file held them, written back unchanged by that format's export.
// The other format gets the picture only (export/formatLosses.ts says so).
import { bytesToBase64 } from '../import/imageFormats';
import { fnv1a } from './hash';

export type ObjectPart = { path: string; type: string; data: string };
/** DOCX: `parts[0]` is the chart part, paths from the package root, `.rels` parts included.
 *  ODT: paths inside the object's directory, `type` the directory's own media type. */
export type EmbeddedObject = { format: 'docx' | 'odt'; kind: 'chart'; type: string; parts: ObjectPart[] };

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
  if (!o || typeof o !== 'object' || (o.format !== 'docx' && o.format !== 'odt') || o.kind !== 'chart') return null;
  if (!Array.isArray(o.parts) || !o.parts.length) return null;
  return o.parts.every(isPart) ? o : null;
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
