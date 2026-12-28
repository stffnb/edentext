// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The backup file (docs/architecture/backup.md): a zip of `edentext-backup.json` with the
// settings and the list of templates, `autotext.json` as the AutoText dialog exports it, and
// each template as the document it is. Written and read piece by piece, so neither a large
// library nor a long file stops the page. The file is untrusted: every part is bounded by what
// it unpacks to and checked by the same reader as a file of its own.

import type { Schema } from '@tiptap/pm/model';
import { Inflate, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { isDocument, TEMPLATE_ACCEPT, PICTURE_MAX } from '../templates/own';
import { addAutoText, autoTextEntries, autoTextFolders, autoTextLoaded, type AutoTextOutcome } from './autoText.svelte';
import { AUTOTEXT_FORMAT, AUTOTEXT_VERSION, autoTextFileParts, readAutoTextSteps } from './autoTextFile';
import { AUTOTEXT_FILE_MAX } from './autoTextLimits';
import type { AutoTextDraft } from './autoText';
import { readSettings, restoreSettings, settingsForBackup } from './backupSettings';
import { cleanFolderName, folderKey, placeFolder, readFolderPath, readFolders, type FolderPath } from './folders';
import { keepOwnFolders, ownTemplates, ownTemplatesLoaded, saveOwnTemplate, templateFolders } from './ownTemplates.svelte';
import { MAX_TEMPLATES, MAX_TEMPLATES_MB, MAX_TEMPLATE_MB, NAME_MAX, extensionOf, readTemplateBytes, templateFolder, type OwnTemplate, type Picture, type Refusal } from './ownTemplates';

const FORMAT = 'edentext-backup';
export const BACKUP_VERSION = 1;
const MANIFEST = 'edentext-backup.json', AUTOTEXT = 'autotext.json';
const MB = 1024 * 1024;
const MANIFEST_MAX = 50 * MB;
/** The largest file read at all: both libraries full, and room for the rest. */
export const BACKUP_FILE_MAX = AUTOTEXT_FILE_MAX + (MAX_TEMPLATES_MB + 100) * MB;
const MAX_PARTS = 2000;
const STEP = 4 * MB;
const EXTENSIONS = TEMPLATE_ACCEPT.split(',').map((e) => e.slice(1));

/** Called with the share done, 0 to 1. */
export type Progress = (share: number) => void;

let paused = 0;
// Gives the page a moment, at most some twenty times a second.
async function breathe(): Promise<void> {
  if (performance.now() - paused < 40) return;
  await new Promise((done) => setTimeout(done));
  paused = performance.now();
}

export const backupFileName = (at = new Date()): string =>
  `EdenText-backup-${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}.zip`;

type TemplateItem = { file: string; name: string; folder: FolderPath; preview?: string };

/** Everything the user has, as one file. Throws where a template cannot be read: a backup is whole or none. */
export async function makeBackup(progress: Progress = () => {}): Promise<Blob> {
  await Promise.all([autoTextLoaded(), ownTemplatesLoaded()]);
  const entries = autoTextEntries(), mine = ownTemplates();
  const out: Blob[] = [];
  let small: Uint8Array<ArrayBuffer>[] = [], length = 0;
  const flush = () => { out.push(new Blob(small)); small = []; length = 0; };
  let failed: Error | null = null;
  const zip = new Zip((err, data) => {
    if (err) { failed = err; return; }
    small.push(data as Uint8Array<ArrayBuffer>);
    // Out of the page's memory as it grows.
    if ((length += data.length) > STEP) flush();
  });
  const text = new TextEncoder();
  // The templates weigh their bytes, the entries count for one template of a usual size each.
  const all = entries.length + mine.length + 1;
  let done = 0;

  const templates: TemplateItem[] = mine.map((e, i) => ({
    file: `templates/${i + 1}.${extensionOf(e.fileName)}`, name: e.name, folder: templateFolder(e), ...(e.preview ? { preview: `previews/${i + 1}` } : {}),
  }));
  const manifest = new ZipDeflate(MANIFEST, { level: 6 });
  zip.add(manifest);
  manifest.push(text.encode(JSON.stringify({
    format: FORMAT, version: BACKUP_VERSION, created: new Date().toISOString(), app: __APP_VERSION__,
    settings: settingsForBackup(), templates, templateFolders: templateFolders(),
  })), true);

  const library = new ZipDeflate(AUTOTEXT, { level: 1 });
  zip.add(library);
  for (const part of autoTextFileParts(entries, autoTextFolders())) {
    library.push(text.encode(part));
    progress(Math.min(1, ++done / all));
    await breathe();
  }
  library.push(new Uint8Array(), true);
  done = entries.length;

  const add = (name: string, bytes: Uint8Array) => { const file = new ZipPassThrough(name); zip.add(file); file.push(bytes, true); };
  for (const [i, e] of mine.entries()) {
    const bytes = await readTemplateBytes(e.id);
    if (!bytes) throw new Error(`The template ${e.id} could not be read`);
    add(templates[i].file, bytes);
    if (e.preview) add(templates[i].preview!, e.preview.bytes);
    progress(++done / all);
    await breathe();
  }
  zip.end();
  if (failed) throw failed;
  flush();
  return new Blob(out, { type: 'application/zip' });
}

type Part = { deflated: boolean; packed: number; size: number; crc: number; at: number };
const damaged = () => new Error('The backup file is damaged');

// The archive's directory, from the end of the file; parts are then read one by one.
async function directory(file: Blob): Promise<Map<string, Part>> {
  const tail = new DataView(await file.slice(-(22 + 0xffff)).arrayBuffer());
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw damaged();
  const count = tail.getUint16(end + 10, true), size = tail.getUint32(end + 12, true), start = tail.getUint32(end + 16, true);
  if (count > MAX_PARTS || size > MB || start + size > file.size) throw damaged();
  const dir = new DataView(await file.slice(start, start + size).arrayBuffer());
  const parts = new Map<string, Part>();
  for (let i = 0, p = 0; i < count; i++) {
    if (p + 46 > size || dir.getUint32(p, true) !== 0x02014b50) throw damaged();
    const method = dir.getUint16(p + 10, true), named = dir.getUint16(p + 28, true);
    if (p + 46 + named > size) throw damaged();
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, named));
    if ((method === 0 || method === 8) && !(dir.getUint16(p + 8, true) & 1) && !parts.has(name)) {
      parts.set(name, { deflated: method === 8, crc: dir.getUint32(p + 16, true), packed: dir.getUint32(p + 20, true), size: dir.getUint32(p + 24, true), at: dir.getUint32(p + 42, true) });
    }
    p += 46 + named + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  return parts;
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });

/** A part's bytes, handed on as they are unpacked; throws once they are more than `max`, or not what was written. */
async function unpack(file: Blob, part: Part, max: number, take: (chunk: Uint8Array) => void): Promise<void> {
  if (part.size > max) throw damaged();
  const head = new DataView(await file.slice(part.at, part.at + 30).arrayBuffer());
  if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) throw damaged();
  const from = part.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  let length = 0, crc = 0xffffffff;
  const got = (chunk: Uint8Array) => {
    if ((length += chunk.length) > max) throw damaged();
    for (let i = 0; i < chunk.length; i++) crc = CRC[(crc ^ chunk[i]) & 255] ^ (crc >>> 8);
    take(chunk);
  };
  const inflate = part.deflated ? new Inflate(got) : null;
  // A packed byte unfolds to a thousand at most, so small steps keep one within bounds.
  const step = inflate ? MB / 4 : STEP;
  for (let p = 0; p < part.packed || (!p && inflate); p += step) {
    const chunk = new Uint8Array(await file.slice(from + p, from + Math.min(part.packed, p + step)).arrayBuffer());
    if (inflate) inflate.push(chunk, p + step >= part.packed);
    else got(chunk);
    await breathe();
  }
  if (length !== part.size || (crc ^ 0xffffffff) >>> 0 !== part.crc) throw damaged();
}
async function bytesOf(file: Blob, part: Part, max: number): Promise<Uint8Array> {
  if (part.size > max) throw damaged();
  const out = new Uint8Array(part.size);
  let at = 0;
  await unpack(file, part, part.size, (chunk) => { out.set(chunk, at); at += chunk.length; });
  return out;
}
async function textOf(file: Blob, part: Part, max: number): Promise<string> {
  const decoder = new TextDecoder();
  let out = '';
  await unpack(file, part, max, (chunk) => { out += decoder.decode(chunk, { stream: true }); });
  return out + decoder.decode();
}

/** A file as it was opened: what it holds, and what restoring it needs. */
export type Backup = {
  file: Blob;
  parts: Map<string, Part>;
  /** When it was written; null where it does not say. */
  created: Date | null;
  settings: { raw: unknown; count: number };
  autoText: { text: string; count: number; folders: number };
  templates: { list: TemplateItem[]; kept: FolderPath[]; folders: number };
};
/** Why a file was not opened. */
export type BackupProblem = 'foreign' | 'newer' | 'damaged' | 'tooLarge';

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const foldersIn = (paths: FolderPath[]) => { const known = new Set<string>(); for (const p of paths) for (let n = 1; n <= p.length; n++) known.add(folderKey(p.slice(0, n))); return known.size; };
const cleanPath = (raw: unknown): FolderPath => readFolderPath(raw).map(cleanFolderName).filter(Boolean);

/** Reads what the file holds; nothing is changed yet. */
export async function openBackup(file: Blob): Promise<Backup | BackupProblem> {
  if (file.size > BACKUP_FILE_MAX) return 'tooLarge';
  let known = false;
  try {
    const parts = await directory(file).catch(() => null);
    const about = parts?.get(MANIFEST);
    if (!parts || !about) return 'foreign';
    known = true;
    const manifest: unknown = JSON.parse(await textOf(file, about, MANIFEST_MAX));
    if (!isObject(manifest) || manifest.format !== FORMAT || typeof manifest.version !== 'number' || !(manifest.version >= 1)) return 'foreign';
    if (manifest.version > BACKUP_VERSION) return 'newer';

    const part = parts.get(AUTOTEXT);
    const text = part ? await textOf(file, part, AUTOTEXT_FILE_MAX) : '';
    const library: unknown = text ? JSON.parse(text) : { format: AUTOTEXT_FORMAT, version: AUTOTEXT_VERSION, entries: [] };
    if (!isObject(library) || library.format !== AUTOTEXT_FORMAT || !Array.isArray(library.entries)) return 'damaged';
    if (library.version !== AUTOTEXT_VERSION) return 'newer';
    const paths = library.entries.map((e) => (isObject(e) && typeof e.category === 'string' && e.category ? [e.category, ...readFolderPath(e.sub)] : []));

    const list = (Array.isArray(manifest.templates) ? manifest.templates : []).slice(0, MAX_PARTS).filter(isObject)
      .filter((e) => typeof e.file === 'string' && typeof e.name === 'string' && e.name.trim() && EXTENSIONS.includes(extensionOf(e.file)))
      .map((e): TemplateItem => ({ file: e.file as string, name: (e.name as string).replace(/\p{Cc}+/gu, ' ').trim().slice(0, NAME_MAX), folder: cleanPath(e.folder), ...(typeof e.preview === 'string' ? { preview: e.preview } : {}) }));
    if (list.some((e) => !parts.has(e.file))) return 'damaged';
    const kept = readFolders({ folders: manifest.templateFolders }).map(cleanPath).filter((p) => p.length);
    const at = new Date(typeof manifest.created === 'string' ? manifest.created : NaN);
    return {
      file, parts, created: Number.isNaN(at.getTime()) ? null : at,
      settings: { raw: manifest.settings, count: readSettings(manifest.settings).size },
      autoText: { text, count: library.entries.length, folders: foldersIn([...paths, ...readFolders(library)]) },
      templates: { list, kept, folders: foldersIn([...kept, ...list.map((e) => e.folder)]) },
    };
  } catch (err) {
    console.warn('[backup] not readable:', err);
    return known ? 'damaged' : 'foreign';
  }
}

/** What became of one library: the `left` were not taken over, for the reason `why`. */
export type Taken<Why> = { added: number; skipped: number; left: string[]; why: Why | null; folders: boolean };
export type Restored = {
  settings: 'done' | 'refused' | null;
  autoText: (Taken<Exclude<AutoTextOutcome, 'stored'>> & { noShortcut: number; unreadable: number; raised: number }) | null;
  templates: (Taken<Refusal> & { unreadable: number }) | null;
};
export type Wanted = { settings: boolean; autoText: boolean; templates: boolean };

/** Takes the wanted parts over. Each step is stored whole or not at all and nothing there is
 *  deleted, so after an interruption the same file goes on where it stopped. */
export async function restoreBackup(backup: Backup, wanted: Wanted, schema: Schema, progress: Progress = () => {}): Promise<Restored> {
  const out: Restored = { settings: null, autoText: null, templates: null };
  const entries = wanted.autoText ? backup.autoText.count : 0, files = wanted.templates ? backup.templates.list.length : 0;
  const all = 2 * entries + 10 * files + 1;
  if (wanted.settings) out.settings = restoreSettings(backup.settings.raw) ? 'done' : 'refused';
  if (wanted.autoText && backup.autoText.text) out.autoText = await restoreAutoText(backup, schema, (n) => progress(Math.min(1, n / all)));
  if (wanted.templates) out.templates = await restoreTemplates(backup, (n) => progress(Math.min(1, (2 * entries + 10 * n) / all)));
  progress(1);
  return out;
}

async function restoreAutoText({ autoText }: Backup, schema: Schema, progress: (entries: number) => void): Promise<Restored['autoText']> {
  await autoTextLoaded();
  const steps = readAutoTextSteps(autoText.text, autoTextEntries(), schema, autoTextFolders());
  let step = steps.next();
  while (!step.done) {
    progress(step.value);
    await breathe();
    step = steps.next();
  }
  const read = step.value;
  const out = { added: 0, skipped: read?.skipped ?? 0, left: [] as string[], why: null as Exclude<AutoTextOutcome, 'stored'> | null, folders: true, noShortcut: read?.noShortcut ?? 0, unreadable: read?.unreadable ?? autoText.count, raised: read?.raised ?? 0 };
  // One entry that is none makes the whole library doubtful, as with an AutoText file; the templates still come.
  if (!read) return out;
  const base = autoText.count;
  const failed = (why: AutoTextOutcome, some: AutoTextDraft[]) => { out.left.push(...some.map((e) => e.name)); if (why !== 'stored') out.why ??= why; };
  const full = (why: AutoTextOutcome) => why === 'count' || why === 'storage';
  // By the hundred: one write each is slow, one for all shows nothing until its end.
  for (let i = 0; i < read.add.length; i += 100) {
    const some: AutoTextDraft[] = read.add.slice(i, i + 100);
    let done = await addAutoText(some);
    if (done === 'stored') out.added += some.length;
    else for (const [k, one] of some.entries()) {
      done = await addAutoText([one]);
      if (done === 'stored') { out.added++; continue; }
      failed(done, [one]);
      if (!full(done)) continue;
      failed(done, read.add.slice(i + k + 1));
      i = read.add.length;
      break;
    }
    progress(base + Math.min(base, i + some.length));
    await breathe();
  }
  if (read.folders.length) out.folders = await addAutoText([], read.folders) === 'stored';
  return out;
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
// By what the bytes are, whatever the file says: only a picture a template's own could be.
function pictureOf(bytes: Uint8Array): Picture | null {
  const starts = (...head: number[]) => head.every((v, i) => bytes[i] === v);
  const type = starts(0x89, 0x50, 0x4e, 0x47) ? 'image/png' : starts(0xff, 0xd8, 0xff) ? 'image/jpeg' : starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 ? 'image/webp' : null;
  return type && { type, bytes };
}

async function restoreTemplates({ file, parts, templates }: Backup, progress: (files: number) => void): Promise<Restored['templates']> {
  await ownTemplatesLoaded();
  const out = { added: 0, skipped: 0, left: [] as string[], why: null as Refusal | null, folders: true, unreadable: 0 };
  const known = new Set(templateFolders().map(folderKey));
  for (const [i, item] of templates.list.entries()) {
    progress(i);
    await breathe();
    const part = parts.get(item.file)!;
    if (part.size > MAX_TEMPLATE_MB * MB) { out.left.push(item.name); out.why ??= 'tooLarge'; continue; }
    const bytes = await bytesOf(file, part, MAX_TEMPLATE_MB * MB).catch(() => null);
    if (!bytes || !isDocument(bytes)) { out.unreadable++; continue; }
    if (await isThere(item.name, bytes)) { out.skipped++; continue; }
    const image = item.preview ? parts.get(item.preview) : undefined;
    const preview = image ? await bytesOf(file, image, PICTURE_MAX).then(pictureOf).catch(() => null) : null;
    const folder = placeFolder(known, item.folder);
    let why: Refusal | null = 'name';
    for (let n = 1; why === 'name' && n <= MAX_TEMPLATES + 1; n++) {
      const end = n > 1 ? ` (${n})` : '';
      const done = await saveOwnTemplate({ name: item.name.slice(0, NAME_MAX - end.length) + end, ext: extensionOf(item.file), bytes, preview, folder });
      why = done.ok ? null : done.why;
    }
    if (why) { out.left.push(item.name); out.why ??= why; } else out.added++;
  }
  if (templates.kept.length) out.folders = !await keepOwnFolders(templates.kept);
  return out;
}

// Under its own name, or the number an earlier restore gave it.
async function isThere(name: string, bytes: Uint8Array): Promise<boolean> {
  const wanted = name.toLowerCase();
  const alike = (e: OwnTemplate) => {
    const own = e.name.toLowerCase(), numbered = /^(.*) \(\d+\)$/.exec(own);
    return own === wanted || (!!numbered && (wanted === numbered[1] || (own.length === NAME_MAX && wanted.startsWith(numbered[1]))));
  };
  for (const e of ownTemplates()) {
    if (e.size !== bytes.length || !alike(e)) continue;
    const own = await readTemplateBytes(e.id).catch(() => null);
    if (own && sameBytes(own, bytes)) return true;
  }
  return false;
}
