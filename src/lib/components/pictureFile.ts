// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import type { EditorView } from '@tiptap/pm/view';
import { NodeSelection } from '@tiptap/pm/state';
import { copiedWithoutSquares, fetchPictureBlob } from '../editor/paste';
import { readPicture } from '../utils/pictureData';
import { fitPicture } from './pictureFit';
import { askText } from './PromptDialog.svelte';
import { t } from '../i18n/i18n.svelte';

/**
 * Insert ▸ Picture from web address: fetched once, as a pasted web picture is, and kept as
 * data; a site that withholds its pictures from other pages (CORS) gets a message.
 */
export async function insertPictureFromUrl(editor: Editor | null): Promise<void> {
  if (!editor) return;
  const m = t().image;
  const raw = (await askText(m.urlPrompt, '', 'https://…'))?.trim();
  if (!raw) return;
  let url: URL | null = null;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`); } catch { /* reported below */ }
  const blob = url && /^https?:$/.test(url.protocol) ? await fetchPictureBlob(url.href) : null;
  const pic = blob && await readPicture(blob);
  if (!pic) { alert(m.urlFailed); return; }
  const name = decodeURIComponent(url!.pathname.split('/').pop() ?? '') || url!.hostname;
  editor.chain().focus().setImage({ src: pic.src, alt: name, ...fitPicture(editor, pic.width, pic.height) }).run();
}

/** The pictures a drop or a paste holds as files. */
export function imageFilesFrom(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const files = Array.from(dt.files).filter((f) => f.type.startsWith('image/'));
  if (files.length || !dt.items) return files;
  return Array.from(dt.items).flatMap((it) => (it.kind === 'file' && it.type.startsWith('image/') && it.getAsFile()) || []);
}

/** Puts picture files in at `pos`, else the caret; one the browser cannot decode is left out. */
export async function insertPictureFiles(editor: Editor, files: Blob[], pos?: number): Promise<void> {
  for (const file of files) {
    const pic = await readPicture(file);
    if (!pic || editor.isDestroyed) continue;
    const chain = editor.chain().focus();
    if (pos != null) chain.setTextSelection(pos);
    chain.setImage({ src: pic.src, alt: file instanceof File ? file.name : '', ...fitPicture(editor, pic.width, pic.height, pos) }).run();
  }
}

/**
 * Whether a clipboard's picture is what to paste. Word processors add one of copied text: the
 * text wins, unless it only names the file (a phone's gallery); our own copy keeps its HTML.
 */
export function pictureWins(text: string, html: string): boolean {
  return /^(?:(?:content|file):\/\/\S+)?$/i.test(text.trim()) && !html.includes('data-pm-slice');
}

/** The paste event's own pictures; false leaves the paste to the editor. */
export function pastePictures(editor: Editor, e: ClipboardEvent): boolean {
  const data = e.clipboardData;
  const files = imageFilesFrom(data);
  if (!data || !files.length || !pictureWins(data.getData('text/plain'), data.getData('text/html'))) return false;
  e.preventDefault();
  void insertPictureFiles(editor, files);
  return true;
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
export function copyPictureBitmap(view: EditorView): void {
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
