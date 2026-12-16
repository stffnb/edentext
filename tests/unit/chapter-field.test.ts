// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The running head's chapter field: ODF <text:chapter>, Word STYLEREF. Both keep the
// outline level; the shown name is resolved per page by utils/chapterField.
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { importRtf } from '../../src/lib/import/rtf';
import { rtfDocument } from '../../src/lib/export/rtf';
import { getSchema } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { chapterOn, type ChapterStart } from '../../src/lib/utils/chapterField';
import { builtinStyleSheet, DEFAULT_STYLE } from '../../src/lib/styles/styleSheet';

type N = any;
const schema = getSchema(extensions);

const margins = { top: 2, bottom: 2, left: 2, right: 2 };
const footer: N = { type: 'doc', content: [{ type: 'paragraph', content: [
  { type: 'chapterField', attrs: { level: 1, text: 'Cached chapter' } },
  { type: 'text', text: ' — ' },
  { type: 'pageNumber' },
] }] };
const doc: N = { type: 'doc', content: [
  { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Cached chapter' }] },
] };
const hf = {
  header: null, footer, headerFirst: null, footerFirst: null, differentFirstPage: false,
  headerEven: null, footerEven: null, differentOddEven: false, sections: [], pageCount: 1,
};
const fieldOf = (d: any) => d?.content?.[0]?.content?.find((n: any) => n.type === 'chapterField');

describe('chapter field', () => {
  it('round-trips through ODF as text:chapter', async () => {
    const bytes = await buildOdt(doc, margins, 'portrait', hf);
    const styles = strFromU8(unzipSync(bytes)['styles.xml']);
    expect(styles).toContain('<text:chapter text:display="name" text:outline-level="1">Cached chapter</text:chapter>');

    const back = await importOdt(bytes);
    expect(fieldOf(back.footer)).toEqual({ type: 'chapterField', attrs: { level: 1, text: 'Cached chapter' } });
  });

  it.each(['number-and-name', 'number', 'plain-number'])('keeps text:display="%s" through ODF', async (display) => {
    const shown: N = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'chapterField', attrs: { level: 2, text: 'Cached', display } }] }] };
    const back = await importOdt(await buildOdt(doc, margins, 'portrait', { ...hf, footer: shown }));
    expect(fieldOf(back.footer)?.attrs).toEqual({ level: 2, text: 'Cached', display });
  });

  it('round-trips through DOCX as a STYLEREF field', async () => {
    const bytes = await buildDocx(doc, margins, 'portrait', hf);
    // The numeric form names Heading 1 in any language — Word resolves a quoted style
    // name against the localized name, so "Heading 1" errors in any non-English Word.
    const ftr = strFromU8(unzipSync(bytes)['word/footer1.xml']);
    expect(ftr).toContain('w:instr="STYLEREF 1 \\* MERGEFORMAT"');
    const back = importDocx(bytes);
    // Word caches the shown name in the field result, which the import drops — the
    // level is what the live field needs.
    expect(fieldOf(back.footer)?.attrs?.level).toBe(1);
  });

  // STYLEREF finds a style: headings in one of the file's own are named by it, or the
  // field finds no Heading n and shows "Error! Reference source not found". A style body
  // text wears too would find that text, so there the level's number stays.
  const ownStyle = (sheet = builtinStyleSheet()) => {
    sheet.paragraph['Chapter Head'] = { name: 'Chapter Head', parent: DEFAULT_STYLE, next: null, para: {}, text: { bold: true } };
    return sheet;
  };
  const headingsIn = (level: number, styleName?: string, bodyToo = false): N => ({ type: 'doc', content: [
    { type: 'heading', attrs: { level, ...(styleName ? { styleName } : {}) }, content: [{ type: 'text', text: 'Intro' }] },
    { type: 'paragraph', attrs: bodyToo ? { styleName } : {}, content: [{ type: 'text', text: 'Body' }] },
  ] });
  const styleCases: [string, number, string | undefined, boolean, RegExp][] = [
    ['the Heading style', 2, undefined, false, /STYLEREF 2 /],
    ['a style of its own', 1, 'Chapter Head', false, /STYLEREF &quot;Chapter Head&quot;/],
    ['a style body text wears too', 2, 'Chapter Head', true, /STYLEREF 2 /],
    ['the default style', 1, DEFAULT_STYLE, false, /STYLEREF 1 /],
  ];
  const displays = [undefined, 'number', 'plain-number', 'number-and-name'];
  it.each(styleCases.flatMap(([label, ...c]) => displays.map((d) => [label, d ?? 'name', ...c] as const)))(
    'reads back the chapter field of headings in %s (display %s)',
    async (_, shows, level, styleName, bodyToo, instr) => {
      const display = shows === 'name' ? undefined : shows;
      const field: N = { type: 'chapterField', attrs: { level, text: 'Intro', ...(display ? { display } : {}) } };
      const zone: N = { type: 'doc', content: [{ type: 'paragraph', content: [field] }] };
      const bytes = await buildDocx(headingsIn(level, styleName, bodyToo), margins, 'portrait', { ...hf, header: zone, footer: zone }, null, 'A4', ownStyle());
      expect(strFromU8(unzipSync(bytes)['word/footer1.xml'])).toMatch(instr);
      const back = importDocx(bytes);
      const odt = await importOdt(await buildOdt(headingsIn(level, styleName, bodyToo), margins, 'portrait', { ...hf, header: zone, footer: zone }, null, 'A4', ownStyle()));
      const page = { widthCm: 21, heightCm: 29.7, margins, hf: { ...hf, header: zone, footer: zone } };
      const rtf = importRtf(strToU8(rtfDocument(schema.nodeFromJSON(headingsIn(level, styleName, bodyToo)), page, { title: 'T' }, ownStyle())));
      for (const z of [back.header, back.footer, odt.header, odt.footer, rtf.header, rtf.footer]) expect(fieldOf(z)?.attrs).toMatchObject({ level, ...(display ? { display } : {}) });
    });

  // Word's own forms: a heading's name, localized or not, or its id; a style a chapter's
  // headings wear; any other style is no chapter and stays the field it is.
  it.each([
    ['STYLEREF "heading 2" \\* MERGEFORMAT', 2, null],
    ['STYLEREF Heading2 \\n', 2, 'number'],
    ['STYLEREF "Überschrift 2" \\n \\t', 2, 'plain-number'],
    ['STYLEREF "Titre 1"', 1, null],
    ['STYLEREF "Chapter Head"', 2, null],
    ['STYLEREF "Normal"', 0, null],
  ])('imports %s', async (code, level, display) => {
    const bytes = await buildDocx(headingsIn(2, 'Chapter Head'), margins, 'portrait', hf, null, 'A4', ownStyle());
    const files = unzipSync(bytes);
    const ftr = strFromU8(files['word/footer1.xml']);
    expect(ftr).toContain('STYLEREF 1 \\* MERGEFORMAT');
    files['word/footer1.xml'] = strToU8(ftr.replace('STYLEREF 1 \\* MERGEFORMAT', code.replace(/"/g, '&quot;')));
    const footer = importDocx(zipSync(files)).footer;
    if (level) expect(fieldOf(footer)?.attrs).toEqual({ level, text: 'Cached chapter', ...(display ? { display } : {}) });
    else expect(footer.content[0].content.find((n: N) => n.type === 'foreignField')?.attrs?.code).toBe(code);
  });
});

const CS = (page: number, level: number, text: string, atTop = false): ChapterStart =>
  ({ page, level, text, atTop });

// LibreOffice's text:chapter, probed: the header reads the page top, the footer the
// last chapter begun on the page; a heading only tops a page it opens itself.
describe('chapter field resolution', () => {
  it('shows the name, the number or both, a line break in the heading as a space', () => {
    const numbered: ChapterStart[] = [{ page: 1, level: 1, text: 'Part\nOne', number: 'A.', plain: 'A' }, CS(2, 1, 'Bare')];
    expect(chapterOn(numbered, 1, 1, 'footer')).toBe('Part One');
    expect(chapterOn(numbered, 1, 1, 'footer', 'number-and-name')).toBe('A. Part One');
    expect(chapterOn(numbered, 1, 1, 'footer', 'number')).toBe('A.');
    expect(chapterOn(numbered, 1, 1, 'footer', 'plain-number')).toBe('A');
    expect(chapterOn(numbered, 2, 1, 'footer', 'number-and-name')).toBe('Bare');
  });

  const starts = [CS(1, 1, 'Intro', true), CS(2, 1, 'Tables'), CS(2, 1, 'Frames'), CS(4, 1, 'Notes', true)];

  it('header shows the chapter in force at the page top', () => {
    expect(chapterOn(starts, 2, 1, 'header')).toBe('Intro');
    expect(chapterOn(starts, 3, 1, 'header')).toBe('Frames');
    expect(chapterOn(starts, 4, 1, 'header')).toBe('Notes');
  });

  it('footer shows the last chapter begun on the page', () => {
    expect(chapterOn(starts, 1, 1, 'footer')).toBe('Intro');
    expect(chapterOn(starts, 2, 1, 'footer')).toBe('Frames');
    expect(chapterOn(starts, 3, 1, 'footer')).toBe('Frames');
  });

  it('is empty on pages before the first chapter', () => {
    expect(chapterOn([CS(2, 1, 'Late')], 1, 1, 'footer')).toBe('');
    expect(chapterOn([CS(2, 1, 'Late')], 2, 1, 'header')).toBe('');
  });

  it('a level-N field follows headings of level N and above only', () => {
    const mixed = [CS(1, 1, 'Part', true), CS(1, 2, 'Section'), CS(1, 3, 'Sub')];
    expect(chapterOn(mixed, 1, 1, 'footer')).toBe('Part');
    expect(chapterOn(mixed, 1, 2, 'footer')).toBe('Section');
    expect(chapterOn(mixed, 1, 3, 'footer')).toBe('Sub');
    expect(chapterOn(mixed, 2, 1, 'header')).toBe('Part');
  });
});
