// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { listShows } from '../editor/extensions/listStyle';
import { readPictureOrTell, stillThere } from './pictureFile';

// Both bullet menus' Picture…: a picture file becomes the innermost bullet list's marker
// (made first where the cursor is in none), as tall as the text there, its width to scale.
export function pickPictureBullet(editor: Editor): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = async () => {
    const file = input.files?.[0];
    const pic = file && (await stillThere(editor, readPictureOrTell(file)));
    if (!pic) return;
    const at = editor.view.domAtPos(editor.state.selection.from).node;
    const el = at instanceof Element ? at : at.parentElement;
    const px = el ? parseFloat(getComputedStyle(el).fontSize) : NaN;
    const height = Math.round((Number.isFinite(px) && px > 0 ? px * 0.75 : 12) * 10) / 10;
    const width = Math.round((height * pic.width) / pic.height * 10) / 10;
    const chain = editor.chain().focus();
    if (!listShows(editor.state, 'bullet')) chain.toggleBulletList();
    chain.setBulletImage({ src: pic.src, width, height }).run();
  };
  input.click();
}
