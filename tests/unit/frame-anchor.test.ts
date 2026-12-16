// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Where a floating frame hangs in the text. ODF's paragraph anchor names the paragraph
// alone, so Writer writes such a frame back as the paragraph's *first* child — an image
// floated beside the last words of a paragraph came back before its first. The character
// anchor is the one that names a place, and it keeps the frame where it was.
import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';
import { roundTrips } from '../docxFixture';

type N = any;

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
const margins = { top: 2, bottom: 2, left: 2, right: 2 };
const para = (...content: N[]): N => ({ type: 'paragraph', content });
const anchors = (xml: string) => [...xml.matchAll(/text:anchor-type="([^"]+)"/g)].map((m) => m[1]);

describe('a floating frame\'s anchor', () => {
  it('is the character it sits on, an inline one the text flow', async () => {
    const doc: N = {
      type: 'doc',
      content: [
        para({ type: 'text', text: 'beside' }, { type: 'image', attrs: { src: PNG, width: 200, height: 120, wrap: 'right' } }),
        para({ type: 'text', text: 'in line' }, { type: 'image', attrs: { src: PNG, width: 60, height: 40 } }),
        para({ type: 'textBox', attrs: { width: 200, height: 100, wrap: 'left' }, content: [para({ type: 'text', text: 'box' })] }),
      ],
    };
    const xml = strFromU8(unzipSync(await buildOdt(doc, margins, 'portrait'))['content.xml']);
    expect(anchors(xml)).toEqual(['char', 'as-char', 'char']);
    // And it is written where it sits: after the text it was floated beside.
    expect(xml).toContain('beside<draw:frame');
  });
});

// A side-wrapped picture or box counts from its paragraph's top, so wherever its anchor stood
// in the text an import sets it first, and a further trip moves it no more.
describe('a side-wrapped frame anchored mid-paragraph', () => {
  const frames = {
    image: (wrap: string) => ({ type: 'image', attrs: { src: PNG, width: 100, height: 80, wrap } }),
    textBox: (wrap: string) => ({ type: 'textBox', attrs: { width: 100, height: 80, wrap }, content: [para({ type: 'text', text: 'box' })] }),
  };
  it.each([['image', 'left'], ['image', 'right'], ['textBox', 'left'], ['textBox', 'right']] as const)('%s leads its paragraph after import and keeps its attrs (wrap %s)', async (type, wrap) => {
    const doc: N = { type: 'doc', content: [para({ type: 'text', text: 'before '.repeat(30) }, frames[type](wrap), { type: 'text', text: ' after' })] };
    for (const [format, read] of (await roundTrips(doc)).entries()) {
      const first = read.content[0].content[0];
      expect(first.type, ['DOCX', 'ODT'][format]).toBe(type);
      const again = (await roundTrips(read))[format].content[0].content[0];
      expect(again.attrs).toEqual(first.attrs);
    }
  });
});
