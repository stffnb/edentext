// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Everything a save carries besides the document tree: the arguments the app hands the
// exporters past the seven the corpus legs pass — set to non-default values and read back
// out of both formats (embedded fonts and the line grid have tests of their own).
import { describe, it, expect } from 'vitest';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { builtinStyleSheet } from '../../src/lib/styles/styleSheet';
import { DEFAULT_NOTE_SETTINGS } from '../../src/lib/storage/noteSettings';
import { EMPTY_PAGE_DECOR } from '../../src/lib/storage/pageDecor';
import { loadDocxCompat, saveDocxCompat } from '../../src/lib/storage/docxCompat';
import { unzipSync, strFromU8 } from 'fflate';
import { docxOf } from '../docxFixture';
import { hasXmllint, validateDocx } from '../schemaValidate';

// The stock theme the DOCX package writes comes back as an entry too (utils/docxTheme.ts).
const noTheme = (e: string) => !e.startsWith('<a:theme');

type N = any;

const zone = (t: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
const doc: N = { type: 'doc', content: [
  { type: 'paragraph', content: [{ type: 'text', text: 'body' }, { type: 'noteRef', attrs: { id: 'n1', kind: 'footnote', text: '1' } }] },
  { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n1', kind: 'footnote', label: null, text: '1' }, content: [{ type: 'text', text: 'the note' }] }] },
] };

const hf: N = {
  header: zone('HEAD'), footer: zone('FOOT'), pageCount: 1,
  headerFirst: zone('FIRSTHEAD'), footerFirst: zone('FIRSTFOOT'), differentFirstPage: true,
  headerEven: zone('EVENHEAD'), footerEven: zone('EVENFOOT'), differentOddEven: true,
  headerDistanceCm: 1.4, footerDistanceCm: 1.6,
  sections: [{
    header: zone('HEAD'), footer: zone('FOOT'), differentFirstPage: true,
    headerFirst: zone('FIRSTHEAD'), footerFirst: zone('FIRSTFOOT'), differentOddEven: true,
    headerEven: zone('EVENHEAD'), footerEven: zone('EVENFOOT'),
  }],
};
const margins = { top: 3, bottom: 3.5, left: 2.5, right: 1.5 };
const notes = { ...DEFAULT_NOTE_SETTINGS, footnote: { ...DEFAULT_NOTE_SETTINGS.footnote, numFormat: 'a' as const, startAt: 3, restart: 'page' as const } };
const props = { title: 'T', subject: 'S', author: 'A', keywords: 'K', description: 'D', custom: [
  { name: 'Client & Co', type: 'text', value: 'Acme <1>' }, { name: 'Rev', type: 'number', value: '3.5' },
  { name: 'Approved', type: 'boolean', value: 'true' }, { name: 'Due', type: 'date', value: '2026-12-24' },
] };
const decor = { background: '#eeddcc', border: { widthPt: 1.5, color: '#123456', paddingCm: 0.3 },
  watermark: { text: 'DRAFT', font: 'Liberation Sans', color: '#c0c0c0', angle: 30, transparency: 40 } };
// A 2×1 red PNG.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEElEQVR4nGP4z8DwHwQZAB7PA/0FU8QzAAAAAElFTkSuQmCC';
const lineNumbering = { on: true, interval: 3, distanceCm: 0.8, restart: 'page' as const, countEmpty: true };

const args = [margins, 'landscape', hf, { language: 'de', country: 'DE' }, 'letter', builtinStyleSheet(),
  1.11, 'max', true, notes, props, true, { format: 'i' as const, start: 7 }, decor, lineNumbering,
  true, true, false, [], { on: false, pitchPt: 15.6 }, true, null, true, false, ['adjustLineHeightInTable', 'spaceForUL']] as const;

// A zone's text alone: the upper-case letters of its serialized tree.
const zoneText = (z: N) => (z ? JSON.stringify(z).replace(/[^A-Z]/g, '') : null);

describe.each([['ODT', buildOdt, importOdt], ['DOCX', buildDocx, importDocx]] as const)(
  'a %s save carries the whole document, not only its tree', (name, build, read) => {
    const roundTrip = async () => read(await (build as N)(doc, ...args)) as N;

    it('keeps the page geometry', async () => {
      const r = await roundTrip();
      expect(r.margins).toEqual(margins);
      expect([r.orientation, r.format, r.rtl]).toEqual(['landscape', 'letter', true]);
    });

    it('keeps every header and footer zone', async () => {
      const r = await roundTrip();
      expect([zoneText(r.header), zoneText(r.footer)]).toEqual(['HEAD', 'FOOT']);
      expect([zoneText(r.headerFirst), zoneText(r.footerFirst)]).toEqual(['FIRSTHEAD', 'FIRSTFOOT']);
      expect([zoneText(r.headerEven), zoneText(r.footerEven)]).toEqual(['EVENHEAD', 'EVENFOOT']);
      expect([r.differentFirstPage, r.differentOddEven]).toEqual([true, true]);
      expect([r.headerDistanceCm, r.footerDistanceCm]).toEqual([1.4, 1.6]);
    });

    it('keeps the flow settings', async () => {
      const r = await roundTrip();
      expect(r.tabIntervalCm).toBe(1.11);
      // Word sets no space wider for its switch, so a DOCX carries it undrawn.
      expect([r.spacingModel, r.spacingAtPageStart, r.balanceSpaces, r.justifyShrink]).toEqual(['max', false, name === 'ODT', true]);
      expect(r.justifyBeforeBreak).toBe(false);
      // Word's own switches go back into a DOCX alone, in the schema's order.
      expect((r.docxCompat ?? []).filter(noTheme)).toEqual(name === 'DOCX' ? ['spaceForUL', 'balanceSingleByteDoubleByteWidth', 'adjustLineHeightInTable'] : []);
      expect([r.hyphenate, r.recordChanges, r.foldMarks]).toEqual([true, true, true]);
      expect(r.pageNumbering).toEqual({ format: 'i', start: 7 });
      expect(r.lineNumbering).toEqual(lineNumbering);
    });

    // LibreOffice's UseFormerTextWrapping; Word always wraps, so a DOCX says nothing of it.
    it("keeps whether a zone's text runs through its frames, in an ODT", async () => {
      const r = await Promise.all([false, true].map(async (on) => read(await (build as N)(doc, ...args, null, null, false, on)) as N));
      expect(r.map((f) => !!f.zoneTextThrough)).toEqual([false, name === 'ODT']);
      // Off for the body's sake, where a header's frame reaches into the text, it is not the document's own.
      const box = { type: 'textBox', attrs: { width: 200, height: 150, wrap: 'left', wrapOffsetY: 0, fixedHeight: true }, content: [{ type: 'paragraph' }] };
      const framed = [...args] as N[];
      framed[2] = { ...framed[2], header: { type: 'doc', content: [{ type: 'paragraph', content: [box] }] }, sections: undefined };
      expect(!!(read(await (build as N)(doc, ...framed)) as N).zoneTextThrough).toBe(false);
    });

    it('keeps the page decoration', async () => {
      const r = await roundTrip();
      expect(r.decor.background).toBe('#eeddcc');
      expect(r.decor.watermark).toEqual(decor.watermark);
      expect(r.decor.border).toMatchObject({ widthPt: 1.5, color: '#123456' });
      // Word's w:pgBorders/@w:space counts whole points, so the padding lands nearby.
      expect(r.decor.border.paddingCm).toBeCloseTo(0.3, 1);
    });

    // Word's picture watermark, which takes the text one's place; never a picture in the zone.
    it('keeps a picture watermark', async () => {
      const picture = { src: PNG, widthPt: 120, heightPt: 60, scale: 100, washout: true };
      const withPicture = [...args] as N[];
      withPicture[13] = { ...decor, watermark: null, picture };
      const bytes = await (build as N)(doc, ...withPicture);
      if (process.env.DUMP_MARK) (await import('node:fs')).writeFileSync(`${process.env.DUMP_MARK}.${name.toLowerCase()}`, bytes);
      const r = read(bytes) as N;
      expect(r.decor.watermark).toBeNull();
      expect(r.decor.picture).toMatchObject({ widthPt: 120, heightPt: 60, scale: 100, washout: true });
      expect(r.decor.picture.src).toMatch(/^data:image\/png;base64,/);
      expect(JSON.stringify([r.header, r.headerFirst, r.headerEven])).not.toContain('"image"');
      withPicture[13] = { ...decor, watermark: null, picture: { ...picture, washout: false } };
      expect((read(await (build as N)(doc, ...withPicture)) as N).decor.picture.washout).toBe(false);
    });

    it('keeps the note configuration and the document properties', async () => {
      const r = await roundTrip();
      expect(r.notes.footnote).toMatchObject({ numFormat: name === 'DOCX' ? 'aa' : 'a', startAt: 3, restart: 'page' });
      expect(r.props).toEqual(props);
    });

    // The configuration is the document's, not the notes' — set before the first note
    // exists, it still has to survive the save.
    it('keeps the note configuration of a document holding no note', async () => {
      const empty: N = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] };
      const r = read(await (build as N)(empty, ...args)) as N;
      expect(r.notes.footnote).toMatchObject({ numFormat: name === 'DOCX' ? 'aa' : 'a', startAt: 3, restart: 'page' });
    });

    // ODF has no per-section restart: it is written as LibreOffice reads Word's eachSect, per chapter.
    it('keeps the symbol sequence and the per-section restart', async () => {
      const sym = [...args] as N[];
      sym[9] = { ...notes, footnote: { ...notes.footnote, numFormat: '*', restart: 'section' } };
      const r = read(await (build as N)(doc, ...sym)) as N;
      expect(r.notes.footnote).toMatchObject({ numFormat: '*', restart: name === 'DOCX' ? 'section' : 'chapter' });
    });
  },
);

// A Word file's compatibility switches and the settings the editor does not model: the one
// switch it draws is a setting of its own, the rest rides along to the next DOCX save — switches
// merged with the editor's own in the schema's order, the file's compatibilityMode kept.
it('carries a DOCX file\'s compatibility options and foreign settings through a DOCX save', async () => {
  const cs = (name: string, val: string, uri = 'http://schemas.microsoft.com/office/word') =>
    `<w:compatSetting w:name="${name}" w:uri="${uri}" w:val="${val}"/>`;
  const settings = '<w:zoom w:percent="90"/><w:bordersDoNotSurroundHeader/><w:hyphenationZone w:val="425"/><w:doNotHyphenateCaps/>'
    + '<w:defaultTableStyle w:val="TableGrid"/>'
    + '<w:noPunctuationKerning/><w:characterSpacingControl w:val="compressPunctuation"/><w:printTwoOnOne/>'
    + '<w:compat><w:ulTrailSpace/><w:doNotExpandShiftReturn/><w:bogusSwitch/><w:spaceForUL/>'
    + '<w:adjustLineHeightInTable w:val="0"/>' + cs('compatibilityMode', '11') + cs('overrideTableStyleFontSizeAndJustification', '1')
    + cs('useWord2013TrackBottomHyphenation', '0') + cs('fromElsewhere', '1', 'urn:other') + '</w:compat>'
    + '<w:themeFontLang w:val="de-DE" w:eastAsia="zh-CN"/><w:decimalSymbol w:val=","/><w:listSeparator w:val="&amp;"/>';
  const carried = ['spaceForUL', 'ulTrailSpace', 'compatSetting:compatibilityMode=11', 'compatSetting:overrideTableStyleFontSizeAndJustification=1',
    'compatSetting:useWord2013TrackBottomHyphenation=0', 'bordersDoNotSurroundHeader=', 'hyphenationZone=425', 'doNotHyphenateCaps=',
    'defaultTableStyle=TableGrid', 'noPunctuationKerning=', 'characterSpacingControl=compressPunctuation', 'printTwoOnOne=',
    'themeFontLang=de-DE|zh-CN|', 'decimalSymbol=,', 'listSeparator=&'];
  const r = importDocx(docxOf('<w:p><w:r><w:t>x</w:t></w:r></w:p>', { settings })) as N;
  expect(r.justifyBeforeBreak).toBe(false);
  expect(r.docxCompat).toEqual(carried);
  // After the tree, twenty arguments at their defaults, then balanced spaces, the record lock,
  // shrinking, the manual-break justification and the carried options.
  const bytes = await (buildDocx as N)(r.content, ...Array(20).fill(undefined), true, null, false, r.justifyBeforeBreak, r.docxCompat);
  const out = strFromU8(unzipSync(bytes)['word/settings.xml']);
  const compat = /<w:compat>([\s\S]*?)<\/w:compat>/.exec(out)![1];
  expect(Array.from(compat.matchAll(/<w:(\w+)/g), (m) => m[1]).filter((n) => n !== 'compatSetting'))
    .toEqual(['spaceForUL', 'balanceSingleByteDoubleByteWidth', 'ulTrailSpace', 'doNotExpandShiftReturn', 'doNotUseHTMLParagraphAutoSpacing']);
  expect(compat.indexOf('compatSetting')).toBeGreaterThan(compat.indexOf('doNotExpandShiftReturn'));
  expect(compat.match(/compatibilityMode/g)).toHaveLength(1);
  if (hasXmllint) expect(validateDocx(unzipSync(bytes)).join('\n\n')).toBe('');
  expect(compat).toContain('w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="11"');
  expect(out).toContain('<w:themeFontLang w:val="de-DE" w:eastAsia="zh-CN"/>');
  // Read back, the save carries exactly what it holds, and once.
  const again = importDocx(bytes) as N;
  expect(again.docxCompat.filter(noTheme)).toEqual(['spaceForUL', 'balanceSingleByteDoubleByteWidth', ...carried.slice(1)]);
  expect([again.justifyBeforeBreak, again.balanceSpaces]).toEqual([false, false]);
});

// Settings nobody here draws ride along as XML built anew from the listed names, on opening
// and on saving; storage and sessions hand it over as text, so the save trusts none of it.
it('carries a DOCX file\'s further settings, and nothing a crafted entry adds', async () => {
  const settings = '<w:writeProtection w:recommended="1" w:algIdExtSource="https://example.com/"/><w:embedTrueTypeFonts/><w:hideSpellingErrors w:val="0"/>'
    + '<w:attachedTemplate r:id="rId1"/><w:linkStyles/><w:documentType w:val="letter"/><w:noLineBreaksAfter w:lang="ja-JP" w:val="&lt;&quot;(&amp;"/>'
    + '<m:mathPr><m:mathFont m:val="Cambria Math"/><m:brkBin m:val="after"/><m:defJc m:val="left"/></m:mathPr>'
    + '<w:clrSchemeMapping w:bg1="light1" w:t1="dark1"/><w:updateFields/><w:captions><w:caption w:name="Table" w:pos="above" w:numFmt="upperRoman"/>'
    + '<w:autoCaptions><w:autoCaption w:name="Word.Table" w:caption="Table"/></w:autoCaptions></w:captions><w:doNotEmbedSmartTags/>';
  const carried = ['compatSetting:compatibilityMode=0', '<w:writeProtection w:recommended="1"/>', '<w:embedTrueTypeFonts/>', '<w:documentType w:val="letter"/>',
    '<w:noLineBreaksAfter w:lang="ja-JP" w:val="&lt;&quot;(&amp;"/>', '<w:updateFields/>', '<m:mathPr><m:brkBin m:val="after"/></m:mathPr>',
    '<w:captions><w:caption w:name="Table" w:pos="above" w:numFmt="upperRoman"/><w:autoCaptions><w:autoCaption w:name="Word.Table" w:caption="Table"/></w:autoCaptions></w:captions>',
    '<w:doNotEmbedSmartTags/>'];
  const r = importDocx(docxOf('<w:p><w:r><w:t>x</w:t></w:r></w:p>', { settings })) as N;
  expect(r.docxCompat).toEqual(carried);
  const crafted = ['<w:attachedTemplate w:val="x"/>', '<w:documentType w:val="other"/>', '<w:updateFields/><w:linkStyles/>', '<w:formsDesign/', '<!DOCTYPE x><w:formsDesign/>',
    '<w:clickAndTypeStyle w:val="file:///etc"/>', '<w:documentType w:val="eMail"/>', '<w:captions><w:caption w:pos="above"/></w:captions>'];
  for (const entries of [carried, [...carried, ...crafted]]) {
    const bytes = await (buildDocx as N)(r.content, ...Array(24).fill(undefined), entries);
    const files = unzipSync(bytes);
    if (hasXmllint) expect(validateDocx(files).join('\n\n')).toBe('');
    expect(strFromU8(files['word/settings.xml'])).not.toMatch(/attachedTemplate|linkStyles|formsDesign|clickAndType|eMail/);
    expect((importDocx(bytes) as N).docxCompat.filter(noTheme)).toEqual(carried);
  }
  // Undo and sessions hand the entries over as they are; a reload reads them from storage.
  saveDocxCompat([...carried, ...crafted]);
  expect(loadDocxCompat()).toEqual(carried);
  saveDocxCompat([]);
});

// Word's page border can leave the header and footer outside (w:bordersDoNotSurround*):
// the border holds that and a DOCX save writes it; ODF has no form for it.
it('keeps a page border off the header and the footer through a DOCX save', async () => {
  const sect = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:bottom="1134" w:left="1134" w:right="1134"/>'
    + '<w:pgBorders w:offsetFrom="text"><w:top w:val="single" w:sz="8" w:space="4"/></w:pgBorders></w:sectPr>';
  for (const [flags, want] of [['<w:bordersDoNotSurroundHeader/><w:bordersDoNotSurroundFooter/>', { skipHeader: true, skipFooter: true }],
    ['<w:bordersDoNotSurroundFooter/>', { skipFooter: true }], ['', {}]] as const) {
    const r = importDocx(docxOf(`<w:p><w:r><w:t>x</w:t></w:r></w:p>${sect}`, { settings: flags })) as N;
    const { skipHeader, skipFooter } = r.decor.border;
    expect(JSON.parse(JSON.stringify({ skipHeader, skipFooter }))).toEqual(want);
    expect(r.docxCompat.filter((e: string) => e.startsWith('borders'))).toEqual([]);
    const args2 = [...args] as N[];
    args2[13] = { ...EMPTY_PAGE_DECOR, border: r.decor.border };
    const bytes = await (buildDocx as N)(doc, ...args2);
    const files = unzipSync(bytes);
    const out = strFromU8(files['word/settings.xml']);
    expect(out.includes('<w:bordersDoNotSurroundHeader/>')).toBe(!!skipHeader);
    expect(out.includes('<w:bordersDoNotSurroundFooter/>')).toBe(!!skipFooter);
    if (hasXmllint) expect(validateDocx(files).join('\n\n')).toBe('');
    expect((importDocx(bytes) as N).decor.border).toEqual(r.decor.border);
  }
});

// Word keeps a file's compatibilityMode on saving; a file stating none is an older one to
// Word (and to the import), so it stays without. Only a document of the editor's own is 15.
it.each([['14', '14'], ['15', '15'], [null, null], ['new', '15']])(
  'writes compatibilityMode %s back as %s', async (mode, want) => {
    const body = '<w:tbl><w:tblPr><w:tblInd w:w="567" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>'
      + '<w:tr><w:tc><w:p><w:r><w:t>c</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/>';
    const settings = mode == null ? '<w:zoom w:percent="100"/>'
      : `<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="${mode}"/>`
        + '<w:compatSetting w:name="enableOpenTypeFeatures" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/></w:compat>';
    const r = mode === 'new' ? { content: importDocx(docxOf(body, { settings: '' })).content, docxCompat: [] } as N
      : importDocx(docxOf(body, { settings })) as N;
    const bytes = await (buildDocx as N)(r.content, ...Array(24).fill(undefined), r.docxCompat);
    const files = unzipSync(bytes);
    const out = strFromU8(files['word/settings.xml']);
    const el = /<w:compatSetting\b[^>]*w:name="compatibilityMode"[^>]*\/>/.exec(out)?.[0];
    const written = el ? /w:val="(\d+)"/.exec(el)![1] : null;
    expect(written).toBe(want);
    if (mode === '14' || mode === '15') expect(out).toContain('w:name="enableOpenTypeFeatures"');
    // Read back, the table keeps its place: w:tblInd means the mode's measure both ways.
    const again = importDocx(bytes) as N;
    const table = (x: N) => x.content.content.find((n: N) => n.type === 'table').attrs.marginLeft;
    expect(table(again)).toBeCloseTo(table(r), 2);
    expect(again.justifyShrink).toBe(want === '15');
    if (hasXmllint) expect(validateDocx(files).join('\n\n')).toBe('');
  });

// A protection switched off goes back into a DOCX as read; the record lock outranks it.
// Read only, comments and forms are enforced (edit-restriction.test.ts).
it.each([['none']])(
  'carries a DOCX file\'s %s protection through a DOCX save', async (edit) => {
    const settings = `<w:documentProtection w:edit="${edit}" w:enforcement="1" w:cryptProviderType="rsaAES" w:hashValue="abc+/=" w:saltValue="xyz"/>`;
    const r = importDocx(docxOf('<w:p><w:r><w:t>x</w:t></w:r></w:p>', { settings })) as N;
    expect(r.recordLock).toBeNull();
    expect(r.editRestriction).toBeNull();
    const save = (lock: unknown) => (buildDocx as N)(r.content, ...Array(21).fill(undefined), lock, undefined, undefined, undefined, r.docxProtection);
    const again = importDocx(await save(null)) as N;
    expect(again.docxProtection).toBe(r.docxProtection);
    expect(strFromU8(unzipSync(await save(null))['word/settings.xml'])).toContain(`w:edit="${edit}"`);
    const locked = strFromU8(unzipSync(await save({}))['word/settings.xml']);
    expect(locked.match(/<w:documentProtection\b/g)).toHaveLength(1);
    expect(locked).toContain('w:edit="trackedChanges"');
  });
