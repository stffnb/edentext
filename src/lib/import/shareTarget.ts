// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What another app shared with the installed one (the manifest's `share_target`): the service
// worker keeps it (public/sw.js) and the page it opens takes it here, once. Any website can post
// to that address, so it is no more trusted than an opened file, and it replaces nothing unasked.

import { embedded } from '../embed/mode';
import { replaceAddress } from '../utils/backButton.svelte';
import { isDocumentFile, isPictureFile } from './fileType';

/** The worker's store: one entry per share, a form, named by when it came. */
const CACHE = 'edentext-share';
const FORGOTTEN_MS = 60 * 60_000;

/** `others`: more files came than the document that opens. */
export type Shared = { document: File; others: boolean } | { pictures: File[]; text: string } | { text: string } | 'failed';

/** Its text: a title the text repeats is left out, an address follows. */
export function sharedText(title: string, text: string, url: string): string {
  const parts = [text.trim(), url.trim()].filter((p, i, all) => p && (!i || !all[0].includes(p)));
  if (title.trim() && !parts.some((p) => p.includes(title.trim()))) parts.unshift(title.trim());
  return parts.join('\n');
}

function sorted(form: FormData): Shared {
  const word = (name: string) => { const v = form.get(name); return typeof v === 'string' ? v : ''; };
  const files = form.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
  const document = files.find(isDocumentFile);
  if (document) return { document, others: files.length > 1 };
  const pictures = files.filter(isPictureFile), text = sharedText(word('title'), word('text'), word('url'));
  if (pictures.length) return { pictures, text: word('text').trim() };
  return text && !files.length ? { text } : 'failed';
}

/** The share this page was opened for, null for none; a reload finds none any more. */
export async function takeShare(): Promise<Shared | null> {
  if (embedded || typeof caches === 'undefined') return null;
  const query = new URLSearchParams(location.search), id = query.get('share');
  if (id !== null) {
    query.delete('share');
    replaceAddress(location.pathname + (query.size ? `?${query}` : '') + location.hash);
  }
  if (id === 'failed') return 'failed';
  try {
    if (!(await caches.has(CACHE))) return null;
    const cache = await caches.open(CACHE);
    let taken: Response | undefined;
    for (const key of await cache.keys()) {
      const name = new URL(key.url).pathname.split('/').pop()!;
      const mine = name === id;
      if (!mine && Date.now() - parseInt(name) < FORGOTTEN_MS) continue;
      const kept = mine ? await cache.match(key) : undefined;
      // Of two pages opened for one share, the one that deletes it has it.
      if (await cache.delete(key) && kept) taken = kept;
    }
    return taken ? sorted(await taken.formData()) : null;
  } catch (err) {
    console.error('[share] Could not read what was shared:', err);
    return id === null ? null : 'failed';
  }
}
