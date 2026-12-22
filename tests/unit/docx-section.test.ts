// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Section properties the editor does not draw, carried from an opened DOCX to its next save
// (docx-coverage.test.ts asks for each alone): per section, through edits of the sections,
// a reload and hostile values, and never against what the user set.
import { beforeEach, describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { docWith, openAndSave } from '../docxAudit';
import { docxOf } from '../docxFixture';
import { hasXmllint, validateDocx } from '../schemaValidate';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { loadDocxSection, saveDocxSection } from '../../src/lib/storage/docxSection';
import { EMPTY_HF_SET, type HfSet } from '../../src/lib/storage/headerFooter';
import { DEFAULT_NOTE_SETTINGS } from '../../src/lib/storage/noteSettings';
import { firstSectionOwn, layout, resetLayout } from '../../src/lib/storage/pageLayout.svelte';
import { applySetup, mergeSection, withSection } from '../../src/lib/components/sectionSetup';

type N = any;

const PAGE = '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="709" w:footer="709" w:gutter="0"/>';
const FIRST = '<w:footnotePr><w:numFmt w:val="custom" w:format="001, 002"/><w:numStart w:val="4"/></w:footnotePr><w:type w:val="oddPage"/>' + PAGE
  + '<w:paperSrc w:first="7" w:other="4"/><w:pgNumType w:fmt="numberInDash" w:chapStyle="1" w:chapSep="colon"/><w:formProt w:val="0"/><w:vAlign w:val="center"/><w:noEndnote/>'
  + '<w:textDirection w:val="tbRl"/><w:rtlGutter/><w:docGrid w:type="linesAndChars" w:linePitch="360" w:charSpace="-820"/>';
const SECOND = `<w:endnotePr><w:numFmt w:val="decimal"/></w:endnotePr><w:type w:val="nextColumn"/>${PAGE}<w:paperSrc w:first="2"/>`
  + '<w:lnNumType w:countBy="1" w:start="9" w:restart="newSection"/><w:docGrid w:type="snapToChars" w:linePitch="360"/>';
const doc = docWith(`<w:p><w:pPr><w:sectPr>${FIRST}</w:sectPr></w:pPr><w:r><w:t>one</w:t></w:r></w:p>`, { sect: SECOND });
const file = docxOf(doc.body, doc.parts);

const sects = (files: Record<string, Uint8Array>) => strFromU8(files['word/document.xml']).match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g) ?? [];
const P = (text: string, attrs: N = {}): N => ({ type: 'paragraph', attrs, content: [{ type: 'text', text }] });
/** Saves two sections (one where `second` is null) and gives their w:sectPr. */
async function save(first: Partial<HfSet>, second: Partial<HfSet> | null, over: Record<number, N> = {}, opener: N = {}) {
  const args = Array(26).fill(undefined);
  args[1] = 'portrait';
  args[2] = { header: null, footer: null, pageCount: 1, sections: [{ ...EMPTY_HF_SET, ...first }, ...(second ? [{ ...EMPTY_HF_SET, ...second }] : [])] };
  for (const [i, v] of Object.entries(over)) args[Number(i)] = v;
  const files = unzipSync(await (buildDocx as N)({ type: 'doc', content: [P('a'), P('b', { sectionBreak: true, ...opener })] }, ...args));
  if (hasXmllint) expect(validateDocx(files).join('\n')).toBe('');
  return sects(files);
}
const both = () => { const r = importDocx(file) as N; return r.hfSections.map((s: HfSet) => s.docxSect) as string[]; };

describe('carried section properties', () => {
  beforeEach(resetLayout);

  it('stay with their section through a save, a second one, and validate', async () => {
    const once = await openAndSave(file);
    if (hasXmllint) expect(validateDocx(once.files).join('\n')).toBe('');
    const [one, two] = sects(once.files);
    for (const part of ['w:val="custom" w:format="001, 002"', '<w:numStart w:val="4"/>', '<w:type w:val="oddPage"/>', 'w:other="4"', 'w:fmt="numberInDash"', 'w:chapSep="colon"',
      '<w:formProt w:val="0"/>', '<w:noEndnote/>', 'w:val="tbRl"', '<w:rtlGutter/>', 'w:charSpace="-820"']) expect(one).toContain(part);
    for (const part of ['<w:type w:val="nextColumn"/>', 'w:first="2"', 'w:start="9"', 'w:restart="newSection"', 'w:type="snapToChars"']) expect(two).toContain(part);
    expect(two).not.toMatch(/formProt|textDirection|numberInDash/);
    expect(/<w:endnotePr>.*<\/w:endnotePr>/.exec(two)![0]).toContain('<w:numFmt w:val="decimal"/>');
    expect(sects((await openAndSave(once.bytes)).files)).toEqual([one, two]);
  });

  it('give way to what the user sets', async () => {
    const [first, second] = both();
    const own = await save({ docxSect: first }, { docxSect: second }, {
      0: { top: 2, bottom: 2, left: 3, right: 2, gutter: 1 }, 12: { format: 'i', start: 3 },
      9: { ...DEFAULT_NOTE_SETTINGS, footnote: { ...DEFAULT_NOTE_SETTINGS.footnote, startAt: 2 } },
    }, { breakBefore: 'page' });
    expect(own[0]).toContain('w:fmt="lowerRoman"');
    expect(own[0]).toContain('w:chapStyle="1"');
    // No line grid, no line numbers, a gutter, notes from 2, a page start: none is undone.
    expect(own.join('')).not.toMatch(/numberInDash|rtlGutter|linesAndChars|snapToChars|lnNumType|oddPage|nextColumn|001, 002/);
    expect(own[0]).toMatch(/<w:footnotePr>.*<w:numStart w:val="2"\/>/);
  });

  it('follow a section that is split, merged or has none of its own', async () => {
    const [first, second] = both();
    layout.docxSection = first;
    const split = withSection([], 1)[0].docxSect!;
    expect(split).toContain('w:fmt="numberInDash"');
    expect(split).not.toMatch(/w:type w:val|numStart/);
    // A section the change made is no other than one without a set shows.
    expect((await save({ docxSect: first }, null))[1]).toBe((await save({ docxSect: first }, { docxSect: split }))[1]);
    const doc = { margins: layout.pageMargins, distances: layout.hfDistances, differentFirstPage: false, differentOddEven: false };
    expect(applySetup([], doc, 1, 2, 'section', { margins: { left: 4 } }).sections[0].docxSect).toBe(split);
    // The break goes: the text takes the section after it, beginning as the one before did.
    const zones = { header: null, footer: null, headerFirst: null, footerFirst: null, headerEven: null, footerEven: null };
    const was = { ...doc, ...firstSectionOwn(), format: 'A4' as const, orientation: 'portrait' as const, numbering: layout.pageNumbering, zones };
    const merged = mergeSection([{ ...EMPTY_HF_SET, docxSect: second }], was, 1).first.docxSect!;
    expect(merged).toContain('<w:type w:val="oddPage"/>');
    expect(merged).toContain('w:first="2"');
    expect(merged).not.toMatch(/nextColumn|numberInDash/);
    const later = mergeSection([{ ...EMPTY_HF_SET, docxSect: second }, { ...EMPTY_HF_SET, docxSect: '<w:noEndnote/>' }], was, 2).sections[0].docxSect;
    expect(later).toBe('<w:type w:val="nextColumn"/><w:noEndnote/>');
  });

  it('survive a reload, and nothing else gets in', async () => {
    const [first] = both();
    saveDocxSection(first);
    expect(loadDocxSection()).toBe(first);
    saveDocxSection(null);
    expect(loadDocxSection()).toBeNull();
    const plain = await save({}, {});
    for (const bad of ['<w:printerSettings r:id="rId1"/>', '<w:headerReference w:type="default" r:id="rId1"/>', '<w:textDirection w:val="x&quot;/&gt;"/>', '<w:paperSrc w:first="http://a.b"/>',
      '<w:type w:val="nextColumn"/><w:t>', '<!DOCTYPE x><w:noEndnote/>', 'text', { a: 1 }]) {
      expect(await save({ docxSect: bad as N }, { docxSect: bad as N })).toEqual(plain);
    }
  });
});
