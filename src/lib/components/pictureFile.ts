// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import type { EditorView } from '@tiptap/pm/view';
import { NodeSelection, type Selection, type Transaction } from '@tiptap/pm/state';
import { DOCUMENT_OPENED } from '../editor/extensions/overlay';
import { clipStoredPictures, copiedWithoutSquares, fetchPictureBlob } from '../editor/paste';
import { MIN_SIZE_PX, framePx } from '../editor/extensions/image';
import { asDocxDrawing } from '../utils/docxDrawing';
import { readPicture } from '../utils/pictureData';
import { documentsOpened, whileInserting } from '../utils/insertingPicture.svelte';
import { fitPicture } from './pictureFit';
import { askText } from './PromptDialog.svelte';
import { holdSelection } from '../editor/held';
import { isPictureFile } from '../import/fileType';
import { refusesEdit } from '../collab/reading.svelte';
import { modeInForce } from '../storage/editRestriction.svelte';
import { t } from '../i18n/i18n.svelte';
import { ltrIsland } from '../i18n/shortcut';
import { keepAligned } from '../utils/frameAlign';

type Attrs = Record<string, unknown>;

/**
 * Insert ▸ Picture from web address: fetched once, as a pasted web picture is, and kept as
 * data; a site that withholds its pictures from other pages (CORS) gets a message.
 */
export async function insertPictureFromUrl(editor: Editor | null): Promise<void> {
  if (!editor || refusesEdit() || !takesPictures(editor)) return;
  const m = t().image;
  const there = holdSelection(editor);
  const raw = (await askText(m.urlPrompt, '', 'https://…', there))?.trim();
  if (!raw) return;
  let url: URL | null = null;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`); } catch { /* reported below */ }
  const before = editor.state.selection;
  const got = await stillThere(editor, whileInserting(async () => {
    const blob = url && /^https?:$/.test(url.protocol) ? await fetchPictureBlob(url.href) : null;
    return { pic: blob && await readPicture(blob) };
  }));
  if (!got || !takesPictures(editor) || !there()) return;
  if (!got.pic) { alert(m.urlFailed); return; }
  putPicture(editor, got.pic, nameInUrl(url!), before);
}

function nameInUrl(url: URL): string {
  const last = url.pathname.split('/').pop() ?? '';
  // A lone % in an address is no escape.
  try { return decodeURIComponent(last) || url.hostname; } catch { return last; }
}

/**
 * What `work` gives, or null where the document it was for is gone by then, another one opened
 * in its place, or its header or footer closed, which is told.
 */
export async function stillThere<T>(editor: Editor, work: Promise<T>): Promise<T | null> {
  let left = false;
  const opened = documentsOpened(), zone = !!editor.view.dom.closest('.hf-active');
  const watch = ({ transaction }: { transaction: Transaction }) => { left ||= !!transaction.getMeta(DOCUMENT_OPENED); };
  editor.on('transaction', watch);
  try {
    const got = await work;
    if (zone && editor.isDestroyed && opened === documentsOpened()) alert(t().image.zoneClosed);
    return left || editor.isDestroyed ? null : got;
  } finally { editor.off('transaction', watch); }
}

const FILE_NAME = /^[^\n]+\.(png|jpe?g|jfif|gif|svgz?|webp|bmp|ico|avif|hei[cf]|tiff?|jxl|emf|wmf)$/i;

/** The attributes of the picture `was` with another file in it, as both word processors change
 *  one: place and alignment, width, look and a written description stay, the height follows the new ratio. */
export function changedPicture(was: Attrs, pic: { src: string; width: number; height: number }, name: string): Attrs {
  const w = typeof was.width === 'number' ? was.width : pic.width;
  const alt = String(was.alt ?? ''), unsaid = JSON.stringify(asDocxDrawing(was.docxDrawing)?.s.docExt ?? '').includes('adec:decorative');
  return keepAligned(was, { ...was, src: pic.src, alt: FILE_NAME.test(alt.trim()) || (!alt.trim() && !unsaid) ? name : alt,
    crop: null, object: null, original: null, linked: null, chart: null, width: w, height: framePx(Math.max(MIN_SIZE_PX, (w * pic.height) / pic.width)) });
}

// What was selected since `before` is not replaced: the picture goes after it. A picture
// still selected gives its place to it, as a whole node, so a recorded change can go back.
function putPicture(editor: Editor, pic: { src: string; width: number; height: number }, alt: string, before: Selection): void {
  // Told by what it holds: others' edits move the place of what stays selected.
  const { selection } = editor.state;
  if (!selection.empty && !selection.content().eq(before.content())) editor.commands.setTextSelection(selection.to);
  const over = editor.state.selection;
  if (over instanceof NodeSelection && over.node.type.name === 'image') {
    const { type, marks } = over.node;
    editor.chain().focus().insertContent({ type: type.name, attrs: changedPicture(over.node.attrs, pic, alt), marks: marks.map((m) => m.toJSON()) }).run();
    return;
  }
  editor.chain().focus().setImage({ src: pic.src, alt, ...fitPicture(editor, pic.width, pic.height) }).run();
}

/** The pictures a drop or a paste holds as files. */
export function imageFilesFrom(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const files = Array.from(dt.files).filter(isPictureFile);
  if (files.length || !dt.items) return files;
  return Array.from(dt.items).flatMap((it) => (it.kind === 'file' && it.type.startsWith('image/') && it.getAsFile()) || []);
}

/** Names the pictures that could not be read, a nameless one by its format, and what helps. */
export function tellUnreadable(files: Blob[]): void {
  const name = (f: Blob) => (f instanceof File && f.name) || f.type.replace(/^image\/(x-)?/, '').toUpperCase() || '?';
  alert(t().image.unreadable(files.map((f) => ltrIsland(name(f))).join(', ')));
}

/** A picked file read for the document; one that cannot be is told, and null. */
export async function readPictureOrTell(file: Blob): ReturnType<typeof readPicture> {
  const pic = await readPicture(file);
  if (!pic) tellUnreadable([file]);
  return pic;
}

// Restrict Editing, an embedding host or a read link keeps pictures out; the filters refuse
// the step anyway, but nothing should be read, selected or told for it.
export const takesPictures = (editor: Editor): boolean => !editor.isDestroyed && editor.isEditable && !modeInForce();

/**
 * Puts picture files in at the selection, one after the other; those that cannot be read are
 * named together at the end; one still on the clipboard comes as the read of it. Reading takes a moment: another document opened meanwhile gets
 * none of them, and what was selected meanwhile is not replaced.
 */
export async function insertPictureFiles(editor: Editor, files: (Blob | (() => Promise<Blob>))[]): Promise<void> {
  if (!files.length || refusesEdit() || !takesPictures(editor)) return;
  const failed: Blob[] = [];
  let replaced = editor.state.selection;
  await whileInserting(async () => {
    for (const from of files) {
      const got = await stillThere(editor, (async () => {
        const file = from instanceof Blob ? from : await from();
        return { file, pic: await readPicture(file) };
      })());
      if (!got || !takesPictures(editor)) { failed.length = 0; return; }
      if (!got.pic) { failed.push(got.file); continue; }
      putPicture(editor, got.pic, got.file instanceof File ? got.file.name : '', replaced);
      replaced = editor.state.selection;
    }
  });
  if (failed.length) tellUnreadable(failed);
}

/**
 * Whether a clipboard's picture is what to paste. Word processors add one of copied text: the
 * text wins, unless it only names the file (a phone's gallery); our own copy keeps its HTML.
 */
export function pictureWins(text: string, html: string): boolean {
  return /^(?:(?:content|file):\/\/\S+)?$/i.test(text.trim()) && !html.includes('data-pm-slice');
}

/** The picture side of the body's and an open zone's clipboard and drop events. */
export function pictureEvents(editor: () => Editor | null) {
  return {
    drop: (view: EditorView, e: DragEvent): boolean => {
      const files = imageFilesFrom(e.dataTransfer), ed = editor();
      if (!files.length || !ed) return false;
      e.preventDefault();
      if (refusesEdit() || !takesPictures(ed)) return true;
      const at = view.posAtCoords({ left: e.clientX, top: e.clientY });
      if (at) ed.commands.setTextSelection(at.pos);
      void insertPictureFiles(ed, files);
      return true;
    },
    paste: (_view: EditorView, e: ClipboardEvent): boolean => {
      const data = e.clipboardData, files = imageFilesFrom(data), ed = editor();
      if (!data || !files.length || !ed || !pictureWins(data.getData('text/plain'), data.getData('text/html'))) return false;
      e.preventDefault();
      void insertPictureFiles(ed, files);
      return true;
    },
    // A picture still named by its image-store key goes as the store's picture.
    copy: (view: EditorView, e: ClipboardEvent): boolean => {
      if (clipStoredPictures(view, e, false)) return true;
      copyPictureBitmap(view);
      return false;
    },
    cut: (view: EditorView, e: ClipboardEvent): boolean => clipStoredPictures(view, e, true),
  };
}

// A picture leaves the document as a file of its own (Save Picture As…) and, copied alone,
// as a bitmap beside the HTML, so a paint program or a chat takes it too.

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/webp': 'webp', 'image/bmp': 'bmp' };

// The selected picture's own <img>: its src is the data the document holds, a shared
// session's stored picture already resolved.
function selectedImg(view: EditorView): HTMLImageElement | null {
  const sel = view.state.selection;
  if (!(sel instanceof NodeSelection) || sel.node.type.name !== 'image') return null;
  const dom = view.nodeDOM(sel.from);
  const img = dom instanceof HTMLElement ? dom.querySelector('img') : null;
  return img?.complete && img.naturalWidth ? img : null;
}

/** A name for the file: the alt text where it already is a file name, else "picture". */
export function pictureFileName(alt: string, mime: string): string {
  const ext = EXT[mime] ?? 'png';
  const base = alt.trim().replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').slice(0, 120);
  if (base && new RegExp(`\\.${ext}$`, 'i').test(base)) return base;
  return `${base.replace(/\.[a-z0-9]{2,4}$/i, '') || 'picture'}.${ext}`;
}

export async function savePicture(editor: Editor | null): Promise<void> {
  const img = editor ? selectedImg(editor.view) : null;
  if (!img || !editor) return;
  const blob = await (await fetch(img.currentSrc || img.src)).blob();
  const sel = editor.state.selection as NodeSelection;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = pictureFileName(String(sel.node.attrs.alt ?? ''), blob.type);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function pngOf(img: HTMLImageElement): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.getContext('2d')?.drawImage(img, 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no bitmap'))), 'image/png'));
}

/**
 * A copy of one selected picture writes the HTML ProseMirror would (so a paste here keeps
 * every attribute) plus a PNG, after the event's own copy. The bitmap is a promise so the
 * write starts inside the gesture, as WebKit requires; where the API refuses, that copy stands.
 */
function copyPictureBitmap(view: EditorView): void {
  const img = selectedImg(view);
  if (!img || typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return;
  const { dom, text } = view.serializeForClipboard(copiedWithoutSquares(view.state.selection.content()));
  const parts: Record<string, Blob | Promise<Blob>> = {
    'text/html': new Blob([dom.innerHTML], { type: 'text/html' }),
    'image/png': pngOf(img),
  };
  if (text) parts['text/plain'] = new Blob([text], { type: 'text/plain' });
  try {
    navigator.clipboard.write([new ClipboardItem(parts)]).catch(() => {});
  } catch { /* the event's copy stands */ }
}
