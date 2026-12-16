// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { strFromU8, strToU8 } from 'fflate';
import { unzipSync, zipSync } from './zipParts';

// A document's macros, carried unread and never run: the VBA project of a .docm/.dotm
// (its parts, their relationships and content types) or an ODT's Basic and script
// libraries (their package entries and the `office:scripts` of content/styles).

export interface MacroPayload {
  format: 'docx' | 'odt';
  /** Package path → bytes, kept as the file had them. */
  parts: Record<string, Uint8Array>;
  /** DOCX: part path → content type. ODT: manifest path (directories end in `/`) → media type. */
  types: Record<string, string>;
  /** DOCX: the main document's relationships to the parts (type, target relative to `word/`). */
  rels?: { type: string; target: string }[];
  /** ODT: the `<office:scripts>` element of content.xml/styles.xml and the namespaces it uses. */
  scripts?: { content?: string; styles?: string; ns: Record<string, string> };
}

const DOC_MAIN = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
const DOT_MAIN = 'application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml';
const DOCM_MAIN = 'application/vnd.ms-word.document.macroEnabled.main+xml';
const DOTM_MAIN = 'application/vnd.ms-word.template.macroEnabledTemplate.main+xml';
// The main part's relationships that belong to the macros: the VBA project and the
// key and toolbar customizations whose commands name its procedures.
const MACRO_REL = /\/(?:vbaProject|keyMapCustomizations|attachedToolbars)$/;
const ODF_DIRS = /^(?:Basic|Dialogs|Scripts)\//;

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
const relsOf = (path: string) => path.replace(/([^/]*)$/, '_rels/$1.rels');
// A relationship target is relative to its source part's folder.
function resolve(from: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const out = from.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') out.pop();
    else if (seg && seg !== '.') out.push(seg);
  }
  return out.join('/');
}

function contentTypeOf(ct: string, path: string): string | undefined {
  for (const m of ct.matchAll(/<Override\b[^>]*>/g)) if (attr(m[0], 'PartName') === `/${path}`) return attr(m[0], 'ContentType');
  const ext = path.split('.').pop()?.toLowerCase();
  for (const m of ct.matchAll(/<Default\b[^>]*>/g)) if (attr(m[0], 'Extension')?.toLowerCase() === ext) return attr(m[0], 'ContentType');
  return undefined;
}

function readDocx(files: Record<string, Uint8Array>): MacroPayload | null {
  const docRels = files['word/_rels/document.xml.rels'];
  const ct = files['[Content_Types].xml'];
  if (!docRels || !ct) return null;
  const ctText = strFromU8(ct);
  const rels: { type: string; target: string }[] = [];
  const parts: Record<string, Uint8Array> = {};
  const types: Record<string, string> = {};
  // A part, its own relationships and what they point at, inside the package.
  const take = (path: string) => {
    if (parts[path] || !files[path]) return;
    parts[path] = files[path];
    types[path] = contentTypeOf(ctText, path) ?? 'application/octet-stream';
    const own = files[relsOf(path)];
    if (!own) return;
    parts[relsOf(path)] = own;
    for (const m of strFromU8(own).matchAll(/<Relationship\b[^>]*>/g)) {
      const target = attr(m[0], 'Target');
      if (target && attr(m[0], 'TargetMode') !== 'External') take(resolve(path, target));
    }
  };
  for (const m of strFromU8(docRels).matchAll(/<Relationship\b[^>]*>/g)) {
    const type = attr(m[0], 'Type');
    const target = attr(m[0], 'Target');
    if (!type || !target || !MACRO_REL.test(type)) continue;
    rels.push({ type, target });
    take(resolve('word/document.xml', target));
  }
  return rels.some((r) => r.type.endsWith('/vbaProject')) ? { format: 'docx', parts, types, rels } : null;
}

// The `<office:scripts>` element of an ODF part with content, and the namespaces it names.
function scriptsOf(xml: string | undefined, ns: Record<string, string>): string | undefined {
  if (!xml) return undefined;
  const m = xml.match(/<office:scripts\b[^>]*>[\s\S]*?<\/office:scripts>/);
  if (!m || !/<(?:office:script|office:event-listeners)\b[^>]*>[\s\S]*?<\/|<script:event-listener\b/.test(m[0])) return undefined;
  const root = xml.match(/<office:document-(?:content|styles)\b[^>]*>/)?.[0] ?? '';
  for (const prefix of new Set([...m[0].matchAll(/<\/?([\w-]+):|\s([\w-]+):[\w-]+=/g)].map((p) => p[1] ?? p[2]))) {
    const uri = attr(root, `xmlns:${prefix}`);
    if (uri) ns[prefix] = uri;
  }
  return m[0];
}

function readOdt(files: Record<string, Uint8Array>): MacroPayload | null {
  const manifest = files['META-INF/manifest.xml'];
  const parts: Record<string, Uint8Array> = {};
  const types: Record<string, string> = {};
  for (const m of manifest ? strFromU8(manifest).matchAll(/<manifest:file-entry\b[^>]*>/g) : []) {
    const path = attr(m[0], 'manifest:full-path');
    if (!path || !ODF_DIRS.test(path)) continue;
    types[path] = attr(m[0], 'manifest:media-type') ?? '';
  }
  for (const [path, data] of Object.entries(files)) {
    if (!ODF_DIRS.test(path) || path.endsWith('/')) continue;
    parts[path] = data;
    types[path] ??= 'text/xml';
  }
  const ns: Record<string, string> = {};
  const content = scriptsOf(files['content.xml'] && strFromU8(files['content.xml']), ns);
  const styles = scriptsOf(files['styles.xml'] && strFromU8(files['styles.xml']), ns);
  if (!Object.keys(parts).length && !content && !styles) return null;
  return { format: 'odt', parts, types, scripts: content || styles ? { content, styles, ns } : undefined };
}

/** The macros a DOCX or ODT package carries, or null. Never throws on a package it cannot read. */
export function readMacros(bytes: Uint8Array): MacroPayload | null {
  try {
    const files = unzipSync(bytes);
    if (files['word/document.xml']) return readDocx(files);
    if (files['content.xml']) return readOdt(files);
  } catch { /* not a package: nothing to keep */ }
  return null;
}

/** Whether a DOCX package is macro-enabled (.docm/.dotm) by its main part's content type. */
export function isMacroEnabledDocx(bytes: Uint8Array): boolean {
  try {
    const ct = unzipSync(bytes)['[Content_Types].xml'];
    return !!ct && /macroEnabled/.test(strFromU8(ct));
  } catch { return false; }
}

const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** A built DOCX with the macros put back: a .docm, or a .dotm with `template`. */
export function withDocxMacros(bytes: Uint8Array, macros: MacroPayload, template = false): Uint8Array {
  const files = unzipSync(bytes);
  let ct = strFromU8(files['[Content_Types].xml']);
  const main = template ? DOTM_MAIN : DOCM_MAIN;
  ct = ct.replace(DOC_MAIN, main).replace(DOT_MAIN, main);
  let overrides = '';
  for (const [path, data] of Object.entries(macros.parts)) {
    files[path] = data;
    if (path.endsWith('.rels') || ct.includes(`PartName="/${path}"`)) continue;
    overrides += `<Override PartName="/${escapeAttr(path)}" ContentType="${escapeAttr(macros.types[path] ?? 'application/octet-stream')}"/>`;
  }
  files['[Content_Types].xml'] = strToU8(ct.replace('</Types>', `${overrides}</Types>`));
  const relsPath = 'word/_rels/document.xml.rels';
  const rels = strFromU8(files[relsPath]);
  const ids = new Set([...rels.matchAll(/\sId="([^"]*)"/g)].map((m) => m[1]));
  let added = '';
  let n = 1;
  for (const r of macros.rels ?? []) {
    while (ids.has(`rIdMacro${n}`)) n++;
    ids.add(`rIdMacro${n}`);
    added += `<Relationship Id="rIdMacro${n}" Type="${escapeAttr(r.type)}" Target="${escapeAttr(r.target)}"/>`;
  }
  files[relsPath] = strToU8(rels.replace('</Relationships>', `${added}</Relationships>`));
  return zipSync(files);
}

// Inserts the scripts element as the root's first child, in place of an empty one.
function withScripts(xml: string, scripts: string, ns: Record<string, string>): string {
  xml = xml.replace(/<office:scripts\s*\/>|<office:scripts\b[^>]*>\s*<\/office:scripts>/, '');
  return xml.replace(/<office:document-(?:content|styles)\b[^>]*?(\/?)>/, (root) => {
    let open = root;
    for (const [prefix, uri] of Object.entries(ns)) {
      if (!new RegExp(`\\sxmlns:${prefix}=`).test(open)) open = open.replace(/\s*>$/, ` xmlns:${prefix}="${escapeAttr(uri)}">`);
    }
    return open + scripts;
  });
}

/** A built ODT with its Basic and script libraries and its event bindings put back. */
export function withOdtMacros(bytes: Uint8Array, macros: MacroPayload): Uint8Array {
  const files = unzipSync(bytes);
  for (const [path, data] of Object.entries(macros.parts)) files[path] = data;
  const manifest = files['META-INF/manifest.xml'];
  if (manifest) {
    const text = strFromU8(manifest);
    const entries = Object.entries(macros.types)
      .filter(([path]) => !text.includes(`manifest:full-path="${escapeAttr(path)}"`))
      .map(([path, type]) => `<manifest:file-entry manifest:full-path="${escapeAttr(path)}" manifest:media-type="${escapeAttr(type)}"/>`)
      .join('');
    files['META-INF/manifest.xml'] = strToU8(text.replace('</manifest:manifest>', `${entries}</manifest:manifest>`));
  }
  const s = macros.scripts;
  if (s?.content && files['content.xml']) files['content.xml'] = strToU8(withScripts(strFromU8(files['content.xml']), s.content, s.ns));
  if (s?.styles && files['styles.xml']) files['styles.xml'] = strToU8(withScripts(strFromU8(files['styles.xml']), s.styles, s.ns));
  // The mimetype entry stays first and uncompressed, as in every ODF package.
  const out: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = files['mimetype'] ? { mimetype: [files['mimetype'], { level: 0 }] } : {};
  for (const [path, data] of Object.entries(files)) if (path !== 'mimetype') out[path] = data;
  return zipSync(out);
}

/** Whether a file of `kind` keeps the macros: ODF ones in .odt/.ott, VBA in .docm/.dotm only. */
export function keepsMacros(kind: string, macros: MacroPayload): boolean {
  return macros.format === 'odt' ? kind === 'odt' || kind === 'ott' : kind === 'docm' || kind === 'dotm';
}

/** The bytes for `kind` with the document's macros where that format keeps them. */
export function withMacros(bytes: Uint8Array, kind: string, macros: MacroPayload | null): Uint8Array {
  if (!macros || !keepsMacros(kind, macros)) return bytes;
  return macros.format === 'odt' ? withOdtMacros(bytes, macros) : withDocxMacros(bytes, macros, kind === 'dotm');
}
