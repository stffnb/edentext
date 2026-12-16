// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { DEFAULT_MARGINS } from '../../src/lib/storage/pageMargins';
import { linkDocName, linkOfOdfHref, odfLinkHref } from '../../src/lib/utils/linkedSections';
import { insertableBlocks, linkedRunAround, mergeStylesByName } from '../../src/lib/utils/insertDocument';
import { builtinStyleSheet } from '../../src/lib/styles/styleSheet';

type N = { type: string; attrs?: Record<string, unknown>; content?: N[]; text?: string };
const p = (text: string, linkSource?: string): N => ({ type: 'paragraph', ...(linkSource ? { attrs: { linkSource } } : {}), content: [{ type: 'text', text }] });
const doc: N = {
  type: 'doc',
  content: [
    p('Before'),
    p('Chapter one, first', 'Chapter 1.odt'),
    { type: 'heading', attrs: { level: 2, linkSource: 'Chapter 1.odt' }, content: [{ type: 'text', text: 'Inside' }] },
    p('Chapter one, last', 'Chapter 1.odt'),
    p('Chapter two', 'sub/Chapter 2.docx'),
    p('After'),
  ],
};

const text = (n: N): string => n.text ?? (n.content ?? []).map(text).join('');
// Each top-level block's text and the source it is linked to.
const links = (content: N[]) => content.filter((b) => text(b)).map((b) => [text(b), (b.attrs?.linkSource as string | null | undefined) ?? null]);
const expected = [
  ['Before', null], ['Chapter one, first', 'Chapter 1.odt'], ['Inside', 'Chapter 1.odt'], ['Chapter one, last', 'Chapter 1.odt'],
  ['Chapter two', 'sub/Chapter 2.docx'], ['After', null],
];

describe('linked sections (master documents)', () => {
  it('round-trips through ODT as text:section-source', async () => {
    const bytes = await buildOdt(doc as never, DEFAULT_MARGINS, 'portrait');
    const content = strFromU8(unzipSync(bytes)['content.xml']);
    expect(content.match(/<text:section-source\b/g)).toHaveLength(2);
    // relative to the package, as if it were a folder: the file beside it is ../ (LibreOffice resolves it so)
    expect(content).toContain('xlink:href="../Chapter%201.odt"');
    expect(content).toContain('xlink:href="../sub/Chapter%202.docx"');
    expect(new DOMParser().parseFromString(content, 'application/xml').getElementsByTagName('parsererror')).toHaveLength(0);
    expect(links(importOdt(bytes).content.content as N[])).toEqual(expected);
  });

  it('round-trips through DOCX as INCLUDETEXT fields', async () => {
    const bytes = await buildDocx(doc as never, DEFAULT_MARGINS, 'portrait');
    const xml = strFromU8(unzipSync(bytes)['word/document.xml']);
    expect(xml.match(/INCLUDETEXT/g)).toHaveLength(2);
    expect(xml).not.toMatch(/\uE05A/);
    expect(links(importDocx(bytes).content.content as N[])).toEqual(expected);
  });

  it('opens an ODF master document with its cached subdocument text', async () => {
    const files = unzipSync(await buildOdt({ type: 'doc', content: [p('Master')] } as never, DEFAULT_MARGINS, 'portrait'));
    files['mimetype'] = strToU8('application/vnd.oasis.opendocument.text-master');
    files['content.xml'] = strToU8(strFromU8(files['content.xml']).replace(/(<office:text\b[^>]*>)/,
      '$1<text:section text:name="Part1"><text:section-source xlink:href="../part1.odt" text:filter-name="writer8"/><text:p>Cached part</text:p></text:section>'));
    const back = importOdt(zipSync(files)).content.content as N[];
    expect(links(back)).toEqual([['Cached part', 'part1.odt'], ['Master', null]]);
    expect(linkDocName('../part1.odt')).toBe('part1');
    expect(linkDocName('C:\\docs\\Chapter%201.docx')).toBe('Chapter 1');
    // A drive path is a file URL in ODF; LibreOffice elsewhere saves it relative to the document.
    for (const src of ['C:\\Docs\\Kapitel 2.odt', 'Teil A.odt', '../shared/b 100%.docx', 'https://x.org/a.odt']) {
      expect(linkOfOdfHref(odfLinkHref(src))).toBe(src);
    }
    expect(odfLinkHref('C:\\Docs\\Kapitel 2.odt')).toBe('file:///C:/Docs/Kapitel%202.odt');
    expect(linkOfOdfHref('../../../../C:/Docs/Kapitel%202.odt')).toBe('C:\\Docs\\Kapitel 2.odt');
  });

  it('inserts another document as a copy or a link, merging its styles by name', () => {
    const mine = builtinStyleSheet();
    const theirs = builtinStyleSheet();
    const own = Object.keys(mine.paragraph)[0];
    theirs.paragraph = { ...theirs.paragraph, [own]: { ...theirs.paragraph[own], text: { fontSizePt: 30 } } as never, Quote2: theirs.paragraph[own] };
    const merged = mergeStylesByName(mine, theirs);
    expect(merged.paragraph[own]).toEqual(mine.paragraph[own]);
    expect(merged.paragraph.Quote2).toBeTruthy();

    const source = [{ type: 'paragraph', attrs: { sectionBreak: true } }, { type: 'table' }, { type: 'noteSection' }];
    const copy = insertableBlocks(source as never, null);
    expect(copy.map((b) => b.type)).toEqual(['paragraph', 'table']);
    expect(copy[0].attrs).not.toHaveProperty('sectionBreak');
    const linked = insertableBlocks(source as never, 'a.odt');
    expect(linked.map((b) => b.attrs?.linkSource)).toEqual(['a.odt', 'a.odt']);
    const around = [{ type: 'paragraph' }, ...linked, { type: 'paragraph' }];
    expect(linkedRunAround(around as never, 2)).toEqual({ from: 1, to: 3, href: 'a.odt' });
    expect(linkedRunAround(around as never, 0)).toBeNull();
  });
});
