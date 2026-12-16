// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A top-and-bottom frame's own place: Word's positionH/positionV posOffset, ODF's
// svg:x/svg:y. Both offsets round-trip, and a band leads its paragraph wherever it is
// anchored, after an import and after an edit alike.
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { Image } from '../../src/lib/editor/extensions/image';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importOdt, sinkOffsetFrames } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { unzipSync, strFromU8 } from 'fflate';

type N = any;

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
const IMG = (attrs: N): N => ({ type: 'image', attrs: { src: PNG, width: 200, height: 120, ...attrs } });

const doc: N = {
  type: 'doc',
  content: [{
    type: 'paragraph',
    content: [{ type: 'text', text: 'anchor text' }, IMG({ wrap: 'topBottom', wrapOffset: 3.5, wrapOffsetY: 5.75 })],
  }],
};

const frame = (d: N) => d.content[0].content.find((n: N) => n.type === 'image');
const margins = { top: 2, bottom: 2, left: 2, right: 2 };

describe('a top-and-bottom frame’s offsets', () => {
  it('round-trips both offsets through ODF', async () => {
    const img = frame((await importOdt(await buildOdt(doc, margins, 'portrait'))).content);
    expect(img.attrs.wrapOffset).toBeCloseTo(3.5, 2);
    expect(img.attrs.wrapOffsetY).toBeCloseTo(5.75, 2);
  });

  it('round-trips both offsets through DOCX', async () => {
    const img = frame(importDocx(await buildDocx(doc, margins, 'portrait')).content);
    expect(img.attrs.wrapOffset).toBeCloseTo(3.5, 2);
    expect(img.attrs.wrapOffsetY).toBeCloseTo(5.75, 2);
  });

  // LibreOffice counts a right-to-left paragraph's frame x from the column's right edge.
  it('counts a right-to-left paragraph’s x from the right in ODF and keeps it from the left', async () => {
    for (const [pageRtl, dir] of [[false, 'rtl'], [true, null]] as const) {
      const rtl = { type: 'doc', content: [{ ...doc.content[0], attrs: { dir } }] };
      const bytes = await buildOdt(rtl, margins, 'portrait', undefined, null, 'A4', undefined, undefined, undefined, pageRtl);
      const x = Number(/<draw:frame[^>]*svg:x="([\d.-]+)cm"/.exec(strFromU8(unzipSync(bytes)['content.xml']))?.[1]);
      expect(x).toBeCloseTo(17 - 3.5 - (200 * 2.54) / 96, 2);
      expect(frame((await importOdt(bytes)).content).attrs.wrapOffset).toBeCloseTo(3.5, 2);
    }
  });

  it('leads its paragraph with a band, wherever the file anchors it', () => {
    for (const y of [undefined, 0.07, 5.75]) {
      const content = [{ type: 'text', text: 'hi' }, IMG({ wrap: 'topBottom', wrapOffsetY: y }), { type: 'text', text: 'there' }];
      sinkOffsetFrames(content);
      expect(content.map((n: N) => n.type)).toEqual(['image', 'text', 'text']);
    }
  });

  it('stacks bands top to bottom, whatever order the file wrote them in', () => {
    const content = [IMG({ wrap: 'topBottom', wrapOffsetY: 7.7 }), IMG({ wrap: 'topBottom', wrapOffsetY: 1 })];
    sinkOffsetFrames(content);
    expect(content.map((n: N) => n.attrs.wrapOffsetY)).toEqual([1, 7.7]);
  });

  // An edit leaves the block in the order an import gives it, so a reload draws it alike.
  it.each([
    ['text typed before a band', 0, (ed: Editor) => ed.commands.insertContentAt(1, 'typed ')],
    ['a band dropped after the text', 1, (ed: Editor) => ed.commands.insertContentAt(ed.state.doc.child(0).nodeSize - 1, IMG({ wrap: 'topBottom', wrapOffsetY: 0.5 }))],
  ])('an edit hands a placed band back to its block’s front: %s', (_name, at, edit) => {
    const ed = new Editor({ extensions: [Document, Paragraph, Text, Image], content: { type: 'doc', content: [{ type: 'paragraph', content: [
      IMG({ wrap: 'topBottom', wrapOffsetY: 2 }), { type: 'text', text: 'body' }, IMG({ wrap: 'topBottom' })] }] } });
    edit(ed);
    const kids = ed.getJSON().content![0].content!;
    expect(kids.map((n: N) => n.type === 'image' ? n.attrs.wrapOffsetY ?? 'top' : 'text')).toEqual(at ? ['top', 0.5, 2, 'text'] : ['top', 2, 'text']);
    ed.destroy();
  });
});
