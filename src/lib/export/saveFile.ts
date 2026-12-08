// File System Access API helpers for saving/opening documents. Falls back to a
// plain browser download / no-op where the API is unavailable (Firefox/Safari).

import { t } from '../i18n/i18n.svelte';
import { featureOn } from '../features';

// Shown once per browser, at the first save that goes the download route — the
// moment the missing save dialog is actually felt.
const HINT_KEY = 'edentext-download-hint';

const ODT_MIME = 'application/vnd.oasis.opendocument.text';
const OTT_MIME = 'application/vnd.oasis.opendocument.text-template';
const ODM_MIME = 'application/vnd.oasis.opendocument.text-master';
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const DOTX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.template';

const DOCM_MIME = 'application/vnd.ms-word.document.macroEnabled.12';
const DOTM_MIME = 'application/vnd.ms-word.template.macroEnabled.12';

type Kind = 'odt' | 'docx' | 'ott' | 'dotx' | 'docm' | 'dotm' | 'pdf' | 'txt' | 'md' | 'html' | 'rtf' | 'epub';

// One picker type per format, and the format is settled before the bytes are built: the
// download route cannot read a changed name back from the browser's dialog, and Chrome's
// macOS panel has no format popup, so a second type in one picker is unreachable anyway.
const FORMATS: Record<Kind, { mime: string; type: { description: string; accept: Record<string, string[]> } }> = {
  odt: { mime: ODT_MIME, type: { description: 'OpenDocument Text', accept: { [ODT_MIME]: ['.odt'] } } },
  docx: { mime: DOCX_MIME, type: { description: 'Word Document', accept: { [DOCX_MIME]: ['.docx'] } } },
  ott: { mime: OTT_MIME, type: { description: 'OpenDocument Text Template', accept: { [OTT_MIME]: ['.ott'] } } },
  dotx: { mime: DOTX_MIME, type: { description: 'Word Template', accept: { [DOTX_MIME]: ['.dotx'] } } },
  docm: { mime: DOCM_MIME, type: { description: 'Word Macro-Enabled Document', accept: { [DOCM_MIME]: ['.docm'] } } },
  dotm: { mime: DOTM_MIME, type: { description: 'Word Macro-Enabled Template', accept: { [DOTM_MIME]: ['.dotm'] } } },
  pdf: { mime: 'application/pdf', type: { description: 'PDF Document', accept: { 'application/pdf': ['.pdf'] } } },
  txt: { mime: 'text/plain', type: { description: 'Text', accept: { 'text/plain': ['.txt'] } } },
  md: { mime: 'text/markdown', type: { description: 'Markdown', accept: { 'text/markdown': ['.md'] } } },
  html: { mime: 'text/html', type: { description: 'Web Page', accept: { 'text/html': ['.html'] } } },
  rtf: { mime: 'application/rtf', type: { description: 'Rich Text Format', accept: { 'application/rtf': ['.rtf'] } } },
  epub: { mime: 'application/epub+zip', type: { description: 'EPUB', accept: { 'application/epub+zip': ['.epub'] } } },
};

// The open picker also accepts templates; opening one never binds it as the file.
// The picker preselects the first entry, so it lists both formats together.
const OPEN_PICKER_TYPES = [
  { description: 'Text Document', accept: { [ODT_MIME]: ['.odt'], [OTT_MIME]: ['.ott'], [ODM_MIME]: ['.odm'], [DOCX_MIME]: ['.docx'], [DOTX_MIME]: ['.dotx'], [DOCM_MIME]: ['.docm'], [DOTM_MIME]: ['.dotm'] } },
  { description: 'OpenDocument Text', accept: { [ODT_MIME]: ['.odt'], [OTT_MIME]: ['.ott'], [ODM_MIME]: ['.odm'] } },
  { description: 'Word Document', accept: { [DOCX_MIME]: ['.docx'], [DOTX_MIME]: ['.dotx'], [DOCM_MIME]: ['.docm'], [DOTM_MIME]: ['.dotm'] } },
  { description: 'Text, Markdown or Web Page', accept: { 'text/plain': ['.txt'], 'text/markdown': ['.md', '.markdown'], 'text/html': ['.html', '.htm'] } },
  { description: 'Rich Text Format', accept: { 'application/rtf': ['.rtf'] } },
];

// A master document (.odm), a macro-enabled one and text files only while their feature shows (`features.ts`).
const TEXT_MIMES = ['text/plain', 'text/markdown', 'text/html'];
const openPickerTypes = () => OPEN_PICKER_TYPES.map((p) => ({ ...p, accept: Object.fromEntries(Object.entries(p.accept)
  .filter(([mime]) => (mime !== ODM_MIME || featureOn('masterDocs')) && ((mime !== DOCM_MIME && mime !== DOTM_MIME) || featureOn('macros'))
    && (!TEXT_MIMES.includes(mime) || featureOn('textFiles')))) })).filter((p) => Object.keys(p.accept).length);

// showSaveFilePicker/showOpenFilePicker are not in lib.dom yet; reach them via casts.
type WinFs = Window & {
  showSaveFilePicker?: (opts: unknown) => Promise<FileSystemFileHandle>;
  showOpenFilePicker?: (opts: unknown) => Promise<FileSystemFileHandle[]>;
};

export function mimeOf(kind: Kind): string {
  return FORMATS[kind].mime;
}

export function supportsFsAccess(): boolean {
  return typeof (window as WinFs).showSaveFilePicker === 'function';
}

// Where the browser saves is the browser's business (its download folder, or its own
// dialog where that is switched on). Gecko needs the anchor in the document and the
// blob URL alive past the click.
function download(bytes: Uint8Array, name: string, mime: string): void {
  // Before the click: the browser's own save dialog would open on top of it.
  if (!localStorage.getItem(HINT_KEY)) {
    localStorage.setItem(HINT_KEY, '1');
    alert(t().ribbon.saveAsHint);
  }
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

async function writeHandle(handle: FileSystemFileHandle, bytes: Uint8Array): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(bytes as Uint8Array<ArrayBuffer>);
  await writable.close();
}

// Password protection is the last thing that happens to the bytes, after every
// post-processing pass and after the template conversion. The crypto module loads
// only when a password is actually set.
export async function protect(bytes: Uint8Array, password: string | null): Promise<Uint8Array> {
  if (!password) return bytes;
  const { encryptPackage } = await import('../crypto/protect');
  return encryptPackage(bytes, password);
}

// Save in the given format: into the handle where there is one, else to a location asked
// for in that format alone, or a download where there is no picker. Returns the handle
// written to (null for a download). Throws AbortError if the user cancels.
export async function saveDocument(
  bytes: Uint8Array,
  suggestedName: string,
  kind: Kind,
  handle: FileSystemFileHandle | null = null,
  password: string | null = null,
): Promise<FileSystemFileHandle | null> {
  const out = await protect(bytes, password);
  if (!supportsFsAccess()) {
    download(out, suggestedName, FORMATS[kind].mime);
    return null;
  }
  const target = handle ?? (await (window as WinFs).showSaveFilePicker!({ suggestedName, types: [FORMATS[kind].type] }));
  await writeHandle(target, out);
  return target;
}

// A handle restored after a reload has lost its permission until asked again, inside
// the click that saves; Electron grants it without asking.
export async function allowWrite(handle: FileSystemFileHandle): Promise<boolean> {
  const h = handle as FileSystemFileHandle & {
    queryPermission?: (d: { mode: string }) => Promise<PermissionState>;
    requestPermission?: (d: { mode: string }) => Promise<PermissionState>;
  };
  let state = (await h.queryPermission?.({ mode: 'readwrite' })) ?? 'granted';
  if (state === 'prompt') state = (await h.requestPermission?.({ mode: 'readwrite' })) ?? 'denied';
  return state === 'granted';
}

// Prompt for an .odt/.ott/.docx to open, capturing its handle so a later save can
// overwrite the same file. Returns null if cancelled. Only call when supportsFsAccess().
export async function openOdt(): Promise<{ bytes: Uint8Array; handle: FileSystemFileHandle; name: string } | null> {
  const [handle] = await (window as WinFs).showOpenFilePicker!({ types: openPickerTypes(), multiple: false });
  if (!handle) return null;
  const file = await handle.getFile();
  return { bytes: new Uint8Array(await file.arrayBuffer()), handle, name: file.name };
}
