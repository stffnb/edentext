// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { insertPictureFiles, pictureWins } from '../components/pictureFile';
import { t } from '../i18n/i18n.svelte';
import { withShortcut } from '../i18n/shortcut';

// A second tap while the first one's picture is still being read is impatience, not a wish for two.
let inserting = false;

/** Paste from a menu or a key of the user's. A picture alone has no formatting to lose, so
 *  `plainOnly` inserts it too; beside text, only the text comes. */
export async function readClipboard(editor: Editor, plainOnly: boolean): Promise<void> {
  const view = editor.view;
  view.focus();
  try {
    const pictures: (() => Promise<Blob>)[] = [];
    for (const item of await navigator.clipboard.read()) {
      const read = async (type: string) => (item.types.includes(type) ? (await item.getType(type)).text() : '');
      const html = plainOnly ? '' : await read('text/html'), text = await read('text/plain');
      const picture = item.types.find((type) => type.startsWith('image/'));
      if (picture && pictureWins(text, html)) pictures.push(() => item.getType(picture));
      else if (html) { view.pasteHTML(html); return; }
      else if (text) { view.pasteText(text); return; }
    }
    if (inserting || !pictures.length) return;
    inserting = true;
    try { await insertPictureFiles(editor, pictures); } finally { inserting = false; }
  } catch (err) {
    const m = t().contextMenu;
    // Refused, or the paste button WebKit and Firefox show was left: a touch device has no
    // key to name. The API is missing outside a secure context.
    const refused = !navigator.clipboard?.read || (err instanceof DOMException && /^(NotAllowed|Security)Error$/.test(err.name));
    if (!refused) console.error('[paste]', err);
    alert(!refused ? m.pasteFailed : matchMedia('(pointer: coarse)').matches ? m.pasteBlockedTouch(`${t().ribbon.tabs.insert} ▸ ${t().ribbon.picture}`) : m.pasteBlocked(withShortcut('Ctrl+V')));
  }
}
