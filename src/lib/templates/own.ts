// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { chapterLabels, copyPage } from '../components/pageCopy';
import { askFolder, askText } from '../components/PromptDialog.svelte';
import { isProtected } from '../crypto/protect';
import { renderPages } from '../export/pdf';
import { t } from '../i18n/i18n.svelte';
import { unzipWithinLimits } from '../import/importLimits';
import { MAX_FOLDERS, type FolderPath } from '../storage/folders';
import { ownTemplates, renameOwnTemplate, saveOwnTemplate, templateFolders } from '../storage/ownTemplates.svelte';
import {
  MAX_TEMPLATE_MB, MAX_TEMPLATES, MAX_TEMPLATES_MB, extensionOf, templateNamed, type OwnTemplate, type OwnTemplateDraft, type Refusal,
  type Picture,
} from '../storage/ownTemplates';
import { alignStrip, type PageBox } from '../utils/pageStrip';

// What asks and answers around the reader's own templates (`storage/ownTemplates.svelte.ts`).

export const TEMPLATE_ACCEPT = '.ott,.odt,.dotx,.docx,.dotm,.docm';

/** A name inside a sentence of the interface's, in its own direction: a browser's question
 *  takes no markup, so the Unicode isolates stand around it. */
export const isolated = (name: string): string => `\u2068${name}\u2069`;

export function refusalText(why: Refusal): string {
  const m = t().ownTemplates;
  switch (why) {
    case 'tooLarge': return m.tooLarge(MAX_TEMPLATE_MB);
    case 'tooMany': return m.tooMany(MAX_TEMPLATES);
    case 'total': return m.totalFull(MAX_TEMPLATES_MB);
    case 'name': return m.nameTaken;
    case 'gone': return t().templates.loadFailed;
    case 'full': return m.storageFull;
    case 'blocked': return m.storageBlocked;
    case 'folders': return t().folders.tooMany(MAX_FOLDERS);
  }
}

// A name and a folder, and where a template has the name the reader's yes to replacing it; null = cancelled.
type Named = { name: string; folder: FolderPath; replace: string | null };
async function askName(suggested: string, folder: FolderPath): Promise<Named | null> {
  for (let value = suggested; ;) {
    const typed = await askFolder(t().ownTemplates.name, templateFolders(), folder, t().autoText.noCategory, value);
    if (typed === null) return null;
    const name = typed.name.trim();
    folder = typed.folder;
    if (!name) continue;
    const there = templateNamed(ownTemplates(), name);
    if (!there || confirm(t().ownTemplates.confirmReplace(isolated(there.name)))) return { name, folder, replace: there?.id ?? null };
    value = name;
  }
}

/** Asks for name and folder, then stores what `build` makes; the name it is stored under, or null. */
export async function keepAsOwnTemplate(suggested: string, build: () => Promise<Omit<OwnTemplateDraft, 'name'> | null>, folder: FolderPath = []): Promise<string | null> {
  let named = await askName(suggested, folder);
  if (!named) return null;
  const made = await build();
  if (!made) return null;
  for (;;) {
    const stored = await saveOwnTemplate({ ...made, name: named.name, folder: named.folder }, named.replace);
    if (stored.ok) return named.name;
    // Another tab took the name meanwhile: asked again, without building anew.
    if (stored.why !== 'name') { alert(refusalText(stored.why)); return null; }
    named = await askName(named.name, named.folder);
    if (!named) return null;
  }
}

/** A file of the reader's as a template: checked for being a document, stored as it is. */
export async function addTemplateFile(file: File): Promise<string | null> {
  const ext = extensionOf(file.name);
  if (!TEMPLATE_ACCEPT.split(',').includes(`.${ext}`)) { alert(t().ownTemplates.notADocument); return null; }
  if (file.size > MAX_TEMPLATE_MB * 1024 * 1024) { alert(refusalText('tooLarge')); return null; }
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { bytes = new Uint8Array(); }
  if (!isDocument(bytes)) { alert(t().ownTemplates.notADocument); return null; }
  return keepAsOwnTemplate(file.name.replace(/\.[^.]+$/, ''), async () => ({ ext, bytes, preview: pictureInFile(bytes) }));
}

export async function askRename(entry: OwnTemplate): Promise<void> {
  for (let value = entry.name; ;) {
    const name = (await askText(t().ownTemplates.name, value))?.trim();
    if (!name || name === entry.name) return;
    const why = await renameOwnTemplate(entry.id, name);
    if (!why) return;
    alert(refusalText(why));
    if (why !== 'name') return;
    value = name;
  }
}

/** Whether these bytes are a document that can be a template. */
export function isDocument(bytes: Uint8Array): boolean {
  if (isProtected(bytes)) return true;
  try {
    const parts = Object.keys(unzipWithinLimits(bytes, (name) => name === 'content.xml' || name === '[Content_Types].xml'));
    return parts.length > 0;
  } catch { return false; }
}

// The picture another word processor left of the first page, where it is one a browser draws.
const FILE_PICTURE = /^(?:Thumbnails\/thumbnail\.png|docProps\/thumbnail\.(?:png|jpe?g))$/i;
export const PICTURE_MAX = 512 * 1024;
export function pictureInFile(bytes: Uint8Array): Picture | null {
  if (isProtected(bytes)) return null;
  try {
    const [found] = Object.entries(unzipWithinLimits(bytes, (name) => FILE_PICTURE.test(name)));
    if (!found || !found[1].length || found[1].length > PICTURE_MAX) return null;
    return { type: /png$/i.test(found[0]) ? 'image/png' : 'image/jpeg', bytes: found[1].slice() };
  } catch { return null; }
}

const PICTURE_W = 252; // three times the gallery's 84 px
const PICTURE_WAIT_MS = 10_000;
/** The open document's first page as a small picture, by the raster PDF's own drawing; null
 *  where that fails: a template never fails for its picture. */
export async function firstPagePicture(editor: Editor, pages: PageBox[], printMarkup: boolean): Promise<Picture | null> {
  // The first page alone: the drawing copies all it is given, however long the document.
  const copy = pages.length ? copyPage(editor, pages, 1, chapterLabels(editor)) : null;
  if (!copy) return null;
  const host = document.createElement('div');
  host.inert = true;
  host.style.cssText = 'position:fixed; left:-100000px; top:0;';
  host.append(copy.el);
  document.body.append(host);
  try {
    alignStrip(copy.el);
    const drawing = renderPages({ source: copy.el.querySelector<HTMLElement>('.tiptap')!, json: {} as never, pages: [pages[0]], printMarkup }, PICTURE_W / pages[0].width)
      .then(async (r) => {
        r.cleanup();
        const image = r.images[0];
        return image ? { type: image.type, bytes: new Uint8Array(await image.arrayBuffer()) } : null;
      });
    return await Promise.race([drawing, new Promise<null>((done) => setTimeout(done, PICTURE_WAIT_MS, null))]);
  } catch (err) {
    console.warn('[templates] No picture of the first page:', err);
    return null;
  } finally { host.remove(); }
}
