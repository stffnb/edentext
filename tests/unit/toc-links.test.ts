// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The rows of a contents and of a list of figures link to what they list, in both formats,
// and saving again neither adds nor doubles a bookmark.
import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { builtinStyleSheet } from '../../src/lib/styles/styleSheet';

const MARGINS = { top: 2, bottom: 2, left: 2, right: 2 };
const text = (t: string, bookmark?: string) => ({ type: 'text', text: t, ...(bookmark ? { marks: [{ type: 'bookmark', attrs: { name: bookmark } }] } : {}) });
const heading = (level: number, ...content: any[]) => ({ type: 'heading', attrs: { level }, content });
const row = (t: string, level = 1, more = {}) => ({ text: t, level, page: 1, ...more });
const caption = { type: 'paragraph', content: [text('Figure '), { type: 'sequenceField', attrs: { category: 'figure', number: 1 } }, text(': A view')] };
const BODY = {
  type: 'doc',
  content: [
    { type: 'tableOfContents', attrs: { index: 'toc', title: 'Contents', maxLevel: 3, entries: [row('1.\tScope'), row('Two parts', 2), row('Gone'), row('2.\tScope'), row('Older title', 1, { anchor: 'chosen' })] } },
    { type: 'tableOfContents', attrs: { index: 'figures', title: 'Figures', entries: [row('Figure 1: A view')] } },
    { type: 'tableOfContents', attrs: { index: 'toc', title: '', links: false, entries: [row('Scope')] } },
    heading(1, text('Scope', '_Toc500')),
    heading(2, text('Two '), text('parts')),
    heading(1, text('Scope')),
    heading(1, text('New title', 'chosen')),
    caption,
  ],
};
const LINKS = ['_Toc500', '_Toc100000001', '_Toc100000002', 'chosen', '_Toc100000003'];

const FORMATS = {
  docx: { save: buildDocx, open: importDocx, part: 'word/document.xml', target: /<w:hyperlink [^>]*w:anchor="([^"]*)"/g, mark: /<w:bookmarkStart [^>]*w:name="([^"]*)"/g },
  odt: { save: buildOdt, open: importOdt, part: 'content.xml', target: /<text:a [^>]*xlink:href="#([^"]*)"/g, mark: /<text:bookmark-start text:name="([^"]*)"/g },
} as const;

describe.each(['docx', 'odt'] as const)('index links in %s', (format) => {
  const { save, open, part, target, mark } = FORMATS[format];
  const all = (re: RegExp, xml: string) => [...xml.matchAll(re)].map((m) => m[1]);

  it('names a bookmark on what each row lists, the same ones on every save', async () => {
    let content: any = BODY, styles: any = builtinStyleSheet();
    for (let i = 0; i < 3; i++) {
      const bytes = await (save as any)(content, MARGINS, 'portrait', undefined, null, 'A4', styles);
      const xml = strFromU8(unzipSync(bytes)[part]);
      expect(all(target, xml), `save ${i + 1}`).toEqual(LINKS);
      expect(all(mark, xml).sort()).toEqual([...LINKS].sort());
      const doc: any = (open as any)(bytes);
      const indexes = doc.content.content.filter((n: any) => n.type === 'tableOfContents');
      expect(indexes[0].attrs.entries.map((e: any) => e.text)).toEqual(['1.\tScope', 'Two parts', 'Gone', '2.\tScope', 'Older title']);
      // The link gives a row no look of its own.
      expect(indexes.map((n: any) => (n.attrs.levelFormats ?? []).map((f: any) => f?.text ?? {}).filter((t: any) => t.color || t.underline))).toEqual([[], [], []]);
      ({ content, styles } = doc);
    }
  });
});
