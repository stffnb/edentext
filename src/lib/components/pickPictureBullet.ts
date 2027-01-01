// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { listShows } from '../editor/extensions/listStyle';
import { HeldNode } from '../editor/held';
import { readPictureOrTell, stillThere, takesPictures } from './pictureFile';

// Both bullet menus' Picture…: a picture file becomes the innermost bullet list's marker
// (made first where the cursor is in none), as tall as the text there, its width to scale.
export function pickPictureBullet(editor: Editor): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file || !takesPictures(editor)) return;
    const blockAt = () => { const { $from } = editor.state.selection; return $from.depth ? $from.before() : 0; };
    const held = new HeldNode(editor, blockAt());
    const pic = await stillThere(editor, readPictureOrTell(file));
    const at = pic && takesPictures(editor) ? held.take() : null;
    held.release();
    if (!pic || at === null) return;
    // Left meanwhile, the caret stays where it is now and the list is made where it was.
    const here = blockAt() === at, caret = editor.state.selection.getBookmark();
    const node = editor.view.domAtPos(here ? editor.state.selection.from : at + 1).node;
    const el = node instanceof Element ? node : node.parentElement;
    const px = el ? parseFloat(getComputedStyle(el).fontSize) : NaN;
    const height = Math.round((Number.isFinite(px) && px > 0 ? px * 0.75 : 12) * 10) / 10;
    const width = Math.round((height * pic.width) / pic.height * 10) / 10;
    const chain = editor.chain();
    if (here) chain.focus(); else chain.setTextSelection(at + 1);
    chain.command(({ state, commands }) => listShows(state, 'bullet') || commands.toggleBulletList()).setBulletImage({ src: pic.src, width, height });
    if (!here) chain.command(({ tr }) => { tr.setSelection(caret.map(tr.mapping).resolve(tr.doc)); return true; });
    chain.run();
  };
  input.click();
}
