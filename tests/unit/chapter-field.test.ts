// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The running head's chapter field: ODF <text:chapter>, Word STYLEREF. Both keep the
// outline level; the shown name is resolved per page by utils/chapterField.
import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { chapterOn, type ChapterStart } from '../../src/lib/utils/chapterField';
import { builtinStyleSheet, DEFAULT_STYLE } from '../../src/lib/styles/styleSheet';

type N = any;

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
  // field finds no Heading 1 and shows "Error! Reference source not found".
  it.each([undefined, 'number', 'number-and-name'])('names the chapter style headings wear (%s)', async (display) => {
    const sheet = builtinStyleSheet();
    sheet.paragraph['Chapter Head'] = { name: 'Chapter Head', parent: DEFAULT_STYLE, next: null, para: {}, text: { bold: true } };
    const own: N = { type: 'doc', content: [{ type: 'heading', attrs: { level: 1, styleName: 'Chapter Head' }, content: [{ type: 'text', text: 'Intro' }] }] };
    const shown: N = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'chapterField', attrs: { level: 1, text: 'Intro', ...(display ? { display } : {}) } }] }] };
    const bytes = await buildDocx(own, margins, 'portrait', { ...hf, footer: shown }, null, 'A4', sheet);
    const ftr = strFromU8(unzipSync(bytes)['word/footer1.xml']);
    expect(ftr).toMatch(/STYLEREF &quot;Chapter Head&quot;/);
    expect(ftr).not.toMatch(/STYLEREF 1/);
    expect(fieldOf(importDocx(bytes).footer)?.attrs).toMatchObject({ level: 1, ...(display ? { display } : {}) });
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
