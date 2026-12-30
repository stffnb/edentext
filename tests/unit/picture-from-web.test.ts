// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Insert ▸ Picture from web address: the download takes a while, and the document it was asked
// for may be gone, locked or worked on by the time it is there.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { DOCUMENT_OPENED } from '../../src/lib/editor/extensions/overlay';
import { insertPictureFiles, insertPictureFromUrl } from '../../src/lib/components/pictureFile';
import { replacePicture } from '../../src/lib/components/frameCommands';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';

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

describe('another file for a picture', () => {
  const set = { width: 80, height: 80, wrap: 'left', wrapOffset: 1, rotation: 90, border: { width: 2, color: '#ff0000', style: 'solid' }, zIndex: 3 };
  const file = new File(['x'], 'new.png', { type: 'image/png' });
  const pictures = () => { const out: { attrs: Record<string, unknown>; marks: string[] }[] = []; editor.state.doc.descendants((n) => { if (n.type.name === 'image') out.push({ attrs: n.attrs, marks: n.marks.map((m) => m.type.name) }); }); return out; };
  const ways: [string, () => void | Promise<void>][] = [
    ['Replace picture', () => replacePicture(editor, file)],
    ['a paste over it', () => insertPictureFiles(editor, [file])],
  ];
  const open = (alt: string) => {
    editor = new Editor({ element: document.createElement('div'), extensions, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ab' },
      { type: 'image', attrs: { ...set, src: 'data:image/png;base64,BB==', alt }, marks: [{ type: 'link', attrs: { href: 'https://example.org/' } }] }, { type: 'text', text: 'cd' }] }] } });
    editor.commands.setNodeSelection(3);
  };

  it.each(ways)('%s keeps its place, look, link and a written description, in one step', async (_name, run) => {
    for (const [alt, want] of [['Our house in May.', 'Our house in May.'], ['old photo.JPG', 'new.png'], ['', 'new.png']]) {
      open(alt);
      const before = JSON.stringify(editor.getJSON());
      await run();
      await vi.waitFor(() => expect(pictures()[0].attrs.src).toBe('data:image/png;base64,AA=='));
      expect(pictures()).toHaveLength(1);
      expect(pictures()[0]).toMatchObject({ attrs: { ...set, height: 40, alt: want }, marks: ['link'] });
      editor.commands.undo();
      expect(JSON.stringify(editor.getJSON())).toBe(before);
      if (alt) editor.destroy();
    }
  });

  it('pasted while changes are recorded leaves the former one struck out', async () => {
    open('Our house');
    setRecordChanges(true);
    try { await insertPictureFiles(editor, [file]); } finally { setRecordChanges(false); }
    expect(pictures().map((p) => [p.attrs.alt, p.attrs.wrap, p.marks.filter((m) => m !== 'link').join()])).toEqual([['Our house', 'left', 'deletion'], ['Our house', 'left', 'insertion']]);
  });
});
