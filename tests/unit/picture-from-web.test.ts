// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Insert ▸ Picture from web address: the download takes a while, and the document it was asked
// for may be gone, locked or worked on by the time it is there.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { DOCUMENT_OPENED } from '../../src/lib/editor/extensions/overlay';
import { insertPictureFromUrl } from '../../src/lib/components/pictureFile';

let address = '';
vi.mock('../../src/lib/components/PromptDialog.svelte', () => ({ askText: async () => address }));
vi.mock('../../src/lib/utils/pictureData', async (real) => ({ ...await real<object>(), readPicture: async () => ({ src: 'data:image/png;base64,AA==', width: 40, height: 20 }) }));

let editor: Editor;
afterEach(() => { editor.destroy(); vi.unstubAllGlobals(); });

const alts = () => { const out: string[] = []; editor.state.doc.descendants((n) => { if (n.type.name === 'image') out.push(n.attrs.alt); }); return out; };

async function insertWhile(meanwhile: () => void, name = 'cat.png'): Promise<string[]> {
  address = `https://pictures.example/${name}`;
  editor = new Editor({ element: document.createElement('div'), extensions, content: '<p>one two</p>' });
  const alert = vi.fn();
  vi.stubGlobal('alert', alert);
  const arrive = new Promise<() => void>((asked) => vi.stubGlobal('fetch', () => new Promise((done) =>
    asked(() => done(new Response(new Uint8Array(4), { headers: { 'content-type': 'image/png' } }))))));
  const inserting = insertPictureFromUrl(editor);
  const deliver = await arrive;
  meanwhile();
  deliver();
  await inserting;
  expect(alert).not.toHaveBeenCalled();
  return alts();
}

describe('a picture from a web address', () => {
  it.each(['cat.png', '100%.png'])('goes in under its file name (%s)', async (name) => {
    expect(await insertWhile(() => {}, name)).toEqual([name]);
  });

  it('stays out of a document opened or locked meanwhile', async () => {
    expect(await insertWhile(() => editor.chain().setMeta(DOCUMENT_OPENED, true).setContent('<p>other</p>').run())).toEqual([]);
    expect(await insertWhile(() => editor.setEditable(false))).toEqual([]);
  });

  it('leaves what was selected meanwhile', async () => {
    expect(await insertWhile(() => editor.commands.setTextSelection({ from: 1, to: 4 }))).toEqual(['cat.png']);
    expect(editor.state.doc.textContent).toBe('one two');
  });
});
