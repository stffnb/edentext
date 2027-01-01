// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { wordLetters } from '../normalize';
import { describe, it, expect } from 'vitest';
import { zipSync, strToU8, unzipSync, strFromU8 } from 'fflate';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { builtinStyleSheet, styleCss } from '../../src/lib/styles/styleSheet';
import { withLevelCentred } from '../../src/lib/utils/docxLevel';
import { chapterOutline, decimalOutline, editedLevel, labelAlignOf, romanOutline, outlineCss, outlineLabel, type OutlineNumbering } from '../../src/lib/styles/outlineNumbering';
import { formatOrdinal } from '../../src/lib/utils/orderedListTypes';
import { Editor, getSchema } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import * as Y from 'yjs';
import { attachYjsUndo } from '../../src/lib/editor/undoYjs';
import { setOutline } from '../../src/lib/styles/sheet.svelte';
import { htmlDocument } from '../../src/lib/export/textExport';
import { textFileContent } from '../../src/lib/import/textFormats';
import { importRtf } from '../../src/lib/import/rtf';
import { rtfDocument } from '../../src/lib/export/rtf';
import { indexSources } from '../../src/lib/editor/extensions/tableOfContents';
import { headingNumbers, outline as outlineOf } from '../../src/lib/editor/extensions/outline';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const NS =
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" ' +
  'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" ' +
  'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';

// Level 1 "1. ", level 2 "1.1 " — LibreOffice's own Tools ▸ Heading Numbering shape.
const outline: OutlineNumbering = [
  { format: '1', prefix: '', suffix: '. ', displayLevels: 1, start: 1 },
  { format: '1', prefix: '', suffix: ' ', displayLevels: 2, start: 1 },
  { format: 'A', prefix: '', suffix: ') ', displayLevels: 1, start: 2 },
];

it('a level showing its parents in digits keeps that through both formats', async () => {
  const legal: OutlineNumbering = [
    { format: 'I', prefix: '', suffix: '. ', displayLevels: 1, start: 1 },
    { format: 'A', prefix: '', suffix: ' ', displayLevels: 2, start: 1, legal: true },
  ];
  const labels = (o: OutlineNumbering | null) => [1, 2].map((l) => outlineLabel(o, l, [3, 2], formatOrdinal).trim());
  expect(labels(legal)).toEqual(['III.', '3.2']);
  const styles = { ...builtinStyleSheet(), outline: legal };
  const doc = { type: 'doc', content: [1, 2].map((level) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text: 'x' }] })) };
  const margins = { top: 2, bottom: 2, left: 2, right: 2 };
  expect(labels((await importOdt(await buildOdt(doc as never, margins, 'portrait', undefined, null, 'A4', styles))).styles!.outline!)).toEqual(['III.', '3.2']);
  expect(labels(importDocx(await buildDocx(doc as never, margins, 'portrait', undefined, undefined, 'A4', styles)).styles!.outline!)).toEqual(['III.', '3.2']);
});

// What follows the number (w:suff, text:label-followed-by, a level without a position) is on the
// page and in the contents as in the file, and stays so in the files saved from it.
it('shows a gap after a chapter number only where the file has one', async () => {
  const docx = (suff: string) => zipSync(Object.fromEntries(Object.entries({
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    'word/document.xml': `<w:document ${W}><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Scope</w:t></w:r></w:p></w:body></w:document>`,
    'word/styles.xml': `<w:styles ${W}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr><w:outlineLvl w:val="0"/></w:pPr></w:style></w:styles>`,
    'word/numbering.xml': `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:pStyle w:val="Heading1"/>${suff}</w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
  }).map(([k, v]) => [k, strToU8(v)])));
  const odt = (level: string) => zipSync({
    'content.xml': strToU8(`<office:document-content ${NS}><office:body><office:text><text:h text:outline-level="1">Scope</text:h></office:text></office:body></office:document-content>`),
    'styles.xml': strToU8(`<office:document-styles ${NS}><office:styles><text:outline-style style:name="Outline"><text:outline-level-style text:level="1" style:num-prefix="§ " style:num-format="1" ${level}</text:outline-level-style></text:outline-style></office:styles></office:document-styles>`),
  });
  const word = (suff: string, text = '§ %1') => importDocx(docx(`${suff}<w:lvlText w:val="${text}"/><w:pPr><w:ind w:left="567" w:hanging="567"/></w:pPr>`));
  const follow = (by: string) => importOdt(odt(`><style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="${by}" fo:text-indent="-1cm" fo:margin-left="1cm"/></style:list-level-properties>`));
  const margins = { top: 2, bottom: 2, left: 2, right: 2 };
  for (const [read, gap, row] of [
    [word(''), true, '§ 1 Scope'], [word('<w:suff w:val="space"/>'), true, '§ 1 Scope'], [word('<w:suff w:val="nothing"/>'), false, '§ 1Scope'], [word('', '§ %1.'), true, '§ 1. Scope'],
    [follow('listtab'), true, '§ 1 Scope'], [follow('space'), true, '§ 1 Scope'], [follow('nothing'), false, '§ 1Scope'], [importOdt(odt('>')), false, '§ 1Scope'], [importOdt(odt('style:num-suffix=" ">')), true, '§ 1 Scope'],
  ] as const) {
    const args = [read.content as never, margins, 'portrait', undefined, null, 'A4', read.styles!] as const;
    const word = await buildDocx(...args);
    // A space before the title inside the label would show in every reference to the number.
    expect(strFromU8(unzipSync(word)['word/numbering.xml'])).not.toMatch(/<w:lvlText w:val="§[^"]* "/);
    const saved = [read, importDocx(word), importOdt(await buildOdt(...args)), importRtf(strToU8(rtfDocument(getSchema(extensions).nodeFromJSON(read.content), { widthCm: 21, heightCm: 29.7, margins }, { title: 'T' }, read.styles!)))];
    for (const { content, styles } of saved) {
      const own = styles!.outline![0], drawn = /content: ([^;]*);/.exec(outlineCss(styles!.outline))![1];
      expect([own.tabCm != null || drawn.endsWith('\u00a0"'), row]).toEqual([gap, row]);
      expect(indexSources(getSchema(extensions).nodeFromJSON(content as never), null, styles!.outline).map((e) => e.text)).toEqual([row]);
    }
  }
});

it('a number chosen in the dialog stands apart from the title', () => {
  const none = { format: 'none', prefix: '', suffix: '', displayLevels: 1, start: 1 } as const;
  const edit = (...patches: Partial<OutlineNumbering[number]>[]) => outlineLabel([patches.reduce(editedLevel, { ...none })], 1, [1], formatOrdinal);
  expect(edit({ format: '1' }, { prefix: '§ ' })).toBe('§ 1 ');
  expect(edit({ format: '1' }, { suffix: '.' })).toBe('1. ');
  expect(edit({ format: '1' }, { suffix: ' .' }, { suffix: '.' })).toBe('1.');
  expect(edit({ format: '1' }, { suffix: '' })).toBe('1');
  expect(edit({ format: '1' }, { suffix: '' }, { tabCm: 1, indentCm: 1 }, { tabCm: undefined, indentCm: undefined })).toBe('1 ');
});

function odtWithOutline(): Uint8Array {
  const styles = `<?xml version="1.0"?><office:document-styles ${NS}><office:styles>
   <style:style style:name="Standard" style:family="paragraph"/>
   <text:outline-style style:name="Outline">
    <text:outline-level-style text:level="1" style:num-suffix=". " style:num-format="1"/>
    <text:outline-level-style text:level="2" style:num-suffix=" " style:num-format="1" text:display-levels="2"/>
    <text:outline-level-style text:level="3" style:num-suffix=") " style:num-format="A" text:start-value="2"/>
   </text:outline-style>
  </office:styles></office:document-styles>`;
  const content = `<?xml version="1.0"?><office:document-content ${NS}><office:body><office:text>
   <text:h text:outline-level="1" text:style-name="Standard"><text:number>1.</text:number>One</text:h>
   <text:h text:outline-level="1" text:style-name="Standard"><text:number>2.</text:number>Two</text:h>
  </office:text></office:body></office:document-content>`;
  return zipSync({ 'content.xml': strToU8(content), 'styles.xml': strToU8(styles) });
}

// The shape LibreOffice writes for a chapter number of its own size: a character style
// on the level, and the label hung out of the paragraph's indent.
function odtWithGeometry(): Uint8Array {
  const styles = `<?xml version="1.0"?><office:document-styles ${NS}><office:styles>
   <style:style style:name="Standard" style:family="paragraph"/>
   <style:style style:name="Chapter_20_Number" style:display-name="Chapter Number" style:family="text">
    <style:text-properties fo:color="#B2B2B2" fo:font-size="96pt"/></style:style>
   <text:outline-style style:name="Outline">
    <text:outline-level-style text:level="1" text:style-name="Chapter_20_Number" style:num-suffix=". " style:num-format="1">
     <style:list-level-properties text:list-level-position-and-space-mode="label-alignment">
      <style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="7.62mm"
       fo:text-indent="-7.62mm" fo:margin-left="7.62mm"/>
     </style:list-level-properties></text:outline-level-style>
   </text:outline-style>
  </office:styles></office:document-styles>`;
  const content = `<?xml version="1.0"?><office:document-content ${NS}><office:body><office:text>
   <text:h text:outline-level="1" text:style-name="Standard">One</text:h>
  </office:text></office:body></office:document-content>`;
  return zipSync({ 'content.xml': strToU8(content), 'styles.xml': strToU8(styles) });
}

const headingDoc = {
  type: 'doc',
  content: [1, 2, 3].map((level) => ({
    type: 'heading', attrs: { level }, content: [{ type: 'text', text: `H${level}` }],
  })),
};
const margins = { top: 2, bottom: 2, left: 2, right: 2 };

describe('chapter numbering', () => {
  it('reads text:outline-style, level 1 first', () => {
    expect(importOdt(odtWithOutline()).styles?.outline).toEqual(outline);
  });

  // A producer's cached label (`text:number`) is no text: kept, a moved chapter would
  // carry its old number beside the one the numbering counts.
  it('counts a moved chapter afresh, leaving out the file\'s cached labels', () => {
    const { content, styles } = importOdt(odtWithOutline());
    const editor = new Editor({ extensions, content });
    const label = () => {
      const nums = headingNumbers(editor.state.doc, styles?.outline);
      return outlineOf(editor.state.doc).map((e) => `${nums.get(e.pos)?.label}${e.text}`);
    };
    expect(label()).toEqual(['1. One', '2. Two']);
    editor.commands.moveChapter(outlineOf(editor.state.doc)[1].pos, -1);
    expect(label()).toEqual(['1. Two', '2. One']);
    editor.destroy();
  });

  it('round-trips through ODT', async () => {
    const sheet = { ...builtinStyleSheet(), outline };
    const bytes = await buildOdt(headingDoc as never, margins, 'portrait', undefined, null, 'A4', sheet);
    const styles = strFromU8(unzipSync(bytes)['styles.xml']);
    expect(styles).toContain('<text:outline-style');
    expect(importOdt(bytes).styles?.outline).toEqual(outline);
  });

  it('round-trips through DOCX as a numbering the heading styles carry', async () => {
    const sheet = { ...builtinStyleSheet(), outline };
    const bytes = await buildDocx(headingDoc as never, margins, 'portrait', undefined, null, 'A4', sheet);
    const files = unzipSync(bytes);
    expect(strFromU8(files['word/numbering.xml'])).toContain('<w:pStyle w:val="Heading1"/>');
    expect(strFromU8(files['word/styles.xml'])).toMatch(/w:styleId="Heading2"[\s\S]*?<w:numPr><w:ilvl w:val="1"\/>/);
    // Word carries no prefix/suffix of its own — they live in the level text, so what
    // comes back is the same label, split the same way.
    expect(importDocx(bytes).styles?.outline).toEqual(wordLetters(outline));
  });

  it('round-trips the dialog\'s 1 / 1.1 / 1.1.1 preset through both formats', async () => {
    const sheet = { ...builtinStyleSheet(), outline: decimalOutline() };
    expect(outlineLabel(sheet.outline, 3, [2, 1, 4], formatOrdinal)).toBe('2.1.4 ');
    const odt = await buildOdt(headingDoc as never, margins, 'portrait', undefined, null, 'A4', sheet);
    expect(importOdt(odt).styles?.outline).toEqual(decimalOutline());
    // DOCX numbering has nine levels.
    const docx = await buildDocx(headingDoc as never, margins, 'portrait', undefined, null, 'A4', sheet);
    expect(importDocx(docx).styles?.outline).toEqual(decimalOutline().slice(0, 9));
  });

  it('round-trips the outline and chapter presets through both formats', async () => {
    for (const outline of [romanOutline(), chapterOutline({ before: '第', after: '章' })]) {
      const sheet = { ...builtinStyleSheet(), outline };
      const odt = importOdt(await buildOdt(headingDoc as never, margins, 'portrait', undefined, null, 'A4', sheet)).styles?.outline;
      const docx = importDocx(await buildDocx(headingDoc as never, margins, 'portrait', undefined, null, 'A4', sheet)).styles?.outline;
      for (const back of [odt, docx]) {
        for (const level of [1, 4, 5]) expect(outlineLabel(back, level, [], formatOrdinal)).toBe(outlineLabel(outline, level, [], formatOrdinal));
      }
    }
    expect(outlineLabel(romanOutline(), 5, [], formatOrdinal)).toBe('(1) ');
    expect(outlineLabel(chapterOutline({ before: '第', after: '章' }), 1, [3], formatOrdinal)).toBe('第3章 ');
  });

  it('labels a level from the counts in force', () => {
    expect(outlineLabel(outline, 1, [3], formatOrdinal)).toBe('3. ');
    expect(outlineLabel(outline, 2, [3, 4], formatOrdinal)).toBe('3.4 ');
    expect(outlineLabel(outline, 3, [3, 4, 2], formatOrdinal)).toBe('B) ');
  });

  it('sets a skipped level at its start, on the page as in LibreOffice', async () => {
    const levels = [3, 1, 3, 3, 2, 1, 4];
    const content = levels.map((level) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text: 'x' }] }));
    const doc = new Editor({ element: document.createElement('div'), extensions, content: { type: 'doc', content } }).state.doc;
    const numbers = [...headingNumbers(doc, decimalOutline()).values()];
    expect(numbers.map((n) => n.label.trim())).toEqual(['1.1.1', '2', '2.1.1', '2.1.2', '2.2', '3', '3.1.1.1']);
    expect(numbers.map((n) => n.opened ?? '')).toEqual(['edt-outline-1 1 edt-outline-2 1', '', 'edt-outline-2 1', '', '', '', 'edt-outline-2 1 edt-outline-3 1']);
    const odt = await buildOdt({ type: 'doc', content } as never, { top: 2, bottom: 2, left: 2, right: 2 }, 'portrait', undefined, null, 'A4', { ...builtinStyleSheet(), outline: decimalOutline() });
    expect(strFromU8(unzipSync(odt)['settings.xml'])).toContain('"UseOldNumbering" config:type="boolean">false<');
  });

  it('counts the headings in text boxes by themselves, through all boxes, as LibreOffice does', () => {
    const h = (level: number) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text: 'x' }] });
    const box = (...content: object[]) => ({ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 200, height: 80 }, content }] });
    const doc = getSchema(extensions).nodeFromJSON({ type: 'doc', content: [h(1), box(h(1), h(2)), h(1), box(h(2), h(1)), h(2), h(1)] });
    expect([...headingNumbers(doc, decimalOutline()).values()].map((n) => n.label.trim())).toEqual(['1', '1', '1.1', '2', '1.2', '2', '2.1', '3']);
    // A list around the box says nothing about its headings, one inside it gives its own label.
    const item = (content: object) => ({ type: 'bulletList', content: [{ type: 'listItem', content: [content] }] });
    const listed = getSchema(extensions).nodeFromJSON({ type: 'doc', content: [item(box(h(1))), box(item(h(1)), h(1))] });
    expect([...headingNumbers(listed, decimalOutline()).values()].map((n) => n.label.trim())).toEqual(['1', '2']);
  });

  // An unnumbered heading is left out of the count and restarts nothing; one on another level counts there.
  const MIXED: [number, number | null][] = [[1, 0], [1, null], [2, null], [2, 0], [2, null], [3, null], [2, 3], [1, 0], [2, null], [1, null], [2, null]];
  const MIXED_LABELS = ['', '1', '1.1', '', '1.2', '1.2.1', '1.2.2', '', '1.3', '2', '2.1'];
  const mixed = (over: [number, number | null][] = MIXED) => ({ type: 'doc', content: over.map(([level, numLevel], i) => ({ type: 'heading', attrs: { level, numLevel }, content: [{ type: 'text', text: `h${i}` }] })) });
  const labelsOf = (json: object, o: OutlineNumbering | null) => {
    const doc = getSchema(extensions).nodeFromJSON(json), numbers = headingNumbers(doc, o), out: string[] = [];
    doc.descendants((n, pos) => { if (n.type.name === 'heading') out.push(numbers.get(pos)?.label.trim() ?? ''); });
    return out;
  };
  const attrsOf = (json: any) => json.content.filter((n: any) => n.type === 'heading').map((n: any) => [n.attrs.level, n.attrs.numLevel ?? null]);
  const PAGE = { top: 2, bottom: 2, left: 2, right: 2 };

  it('leaves an unnumbered heading out of the count and keeps it so through DOCX, ODT and RTF', async () => {
    const styles = { ...builtinStyleSheet(), outline: decimalOutline() };
    expect(labelsOf(mixed(), styles.outline)).toEqual(MIXED_LABELS);
    const cell = { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: mixed([[1, 0], [2, 3]]).content }] }] };
    const box = { type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 200, height: 80 }, content: mixed([[1, 0], [1, null], [2, 1]]).content }] };
    const source = { type: 'doc', content: [...mixed().content, cell, box, { type: 'heading', attrs: { level: 1, numLevel: 0 } }, ...mixed([[1, null]]).content] };
    const shown = labelsOf(source, styles.outline);
    const odt = importOdt(await buildOdt(source as never, PAGE, 'portrait', undefined, null, 'A4', styles));
    expect(labelsOf(odt.content, odt.styles!.outline!)).toEqual(shown);
    expect(attrsOf(odt.content)).toEqual(attrsOf(source));
    const docx = importDocx(await buildDocx(source as never, PAGE, 'portrait', undefined, undefined, 'A4', styles));
    expect(labelsOf(docx.content, docx.styles!.outline!)).toEqual(shown);
    expect(attrsOf(docx.content)).toEqual(attrsOf(source));
    const rtf = importRtf(strToU8(rtfDocument(getSchema(extensions).nodeFromJSON(mixed()), { widthCm: 21, heightCm: 29.7, margins: PAGE }, { title: 'T' }, styles)));
    expect(labelsOf(rtf.content, rtf.styles!.outline!)).toEqual(MIXED_LABELS);
    expect(attrsOf(rtf.content)).toEqual(MIXED);
  });

  it('gives a heading in a list item nothing to say about the chapters, wherever the list stands', async () => {
    const styles = { ...builtinStyleSheet(), outline: decimalOutline() };
    const h = (level: number) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text: 'h' }] });
    const list = (...content: object[]) => ({ type: 'bulletList', content: [{ type: 'listItem', content }] });
    const blocks = [h(1), list(h(1), h(2), list(h(1), h(2))), h(2)];
    const cell = { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: blocks }] }] };
    const box = { type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 200, height: 80 }, content: blocks }] };
    const source = { type: 'doc', content: [...blocks, cell, box, h(2)] }, zone = { type: 'doc', content: [...blocks, cell, box] };
    const levels = (json: any): unknown[] => [...(json.type === 'heading' ? [[json.attrs.level, json.attrs.numLevel ?? null]] : []), ...(json.content ?? []).flatMap(levels)];
    const rtf = importRtf(strToU8(rtfDocument(getSchema(extensions).nodeFromJSON(source), { widthCm: 21, heightCm: 29.7, margins: PAGE, hf: { header: zone, footer: zone } } as never, { title: 'T' }, styles)));
    for (const read of [importOdt(await buildOdt(source as never, PAGE, 'portrait', { header: zone, footer: zone } as never, null, 'A4', styles)),
      importDocx(await buildDocx(source as never, PAGE, 'portrait', { header: zone, footer: zone } as never, undefined, 'A4', styles)),
      rtf] as any[]) {
      expect(labelsOf(read.content, read.styles.outline)).toEqual(labelsOf(source, styles.outline));
      expect(levels(read.content)).toEqual(levels(source));
      // RTF writes the chapters of a header, which count nowhere, without a number.
      const inItems = (json: any): unknown[] => (json.type === 'listItem' ? levels(json) : (json.content ?? []).flatMap(inItems));
      const of = read === rtf ? inItems : levels;
      for (const z of [read.header, read.footer]) expect(of(z)).toEqual(of(zone));
    }
  });

  it('keeps what a heading in a list item counts on for when it is taken out, the list labelling it', async () => {
    const styles = { ...builtinStyleSheet(), outline: decimalOutline() };
    const list = (...content: object[]) => ({ type: 'bulletList', content: [{ type: 'listItem', content }] });
    const box = (...content: object[]) => ({ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 200, height: 80 }, content }] });
    const heads = mixed([[1, 0], [1, null], [2, 0], [2, 3]]).content, blocks = [list(...heads, list(...heads)), ...heads];
    const cell = { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: blocks }] }] };
    const source = { type: 'doc', content: [...blocks, cell, box(...blocks), list(box(...heads)), ...heads] }, zone = { type: 'doc', content: [blocks[0], box(blocks[0])] };
    const places = (json: any): unknown[] => [...(json.type === 'heading' ? [[json.attrs.level, json.attrs.numLevel ?? null]] : []), ...(json.content ?? []).flatMap(places)];
    for (const read of [importOdt(await buildOdt(source as never, PAGE, 'portrait', { header: zone, footer: zone } as never, null, 'A4', styles)),
      importDocx(await buildDocx(source as never, PAGE, 'portrait', { header: zone, footer: zone } as never, undefined, 'A4', styles)),
      importRtf(strToU8(rtfDocument(getSchema(extensions).nodeFromJSON(source), { widthCm: 21, heightCm: 29.7, margins: PAGE, hf: { header: zone, footer: zone } } as never, { title: 'T' }, styles)))] as any[]) {
      expect(labelsOf(read.content, read.styles.outline)).toEqual(labelsOf(source, styles.outline));
      expect(places(read.content)).toEqual(places(source));
      for (const z of [read.header, read.footer]) expect(places(z)).toEqual(places(zone));
    }
  });

  it('leaves a numbered chapter indented to the text of the item above it beside the list', async () => {
    const styles = { ...builtinStyleSheet(), outline: decimalOutline() }, chapter = mixed([[1, null]]).content[0];
    const source = { type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] }, { ...chapter, attrs: { level: 1, indent: 1.27 } }] };
    const files = unzipSync(await buildDocx(source as never, PAGE, 'portrait', undefined, undefined, 'A4', styles));
    const app = '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Office Word</Application></Properties>';
    for (const other of [{}, { 'docProps/app.xml': strToU8(app) }]) {
      const back = importDocx(zipSync({ ...files, ...other }));
      expect(labelsOf(back.content, back.styles!.outline!)).toEqual(['1']);
    }
  });

  it('keeps it in HTML, in a shared doc and in what a tracked change goes back to', () => {
    const schema = getSchema(extensions), node = schema.nodeFromJSON(mixed());
    const html = htmlDocument(node, { vars: () => null, body: { fontFamily: 'Arial', fontSize: '12pt' }, headings: {} }, { title: 'T', lang: 'en', rtl: false });
    expect(attrsOf(textFileContent(strToU8(html), 'html', schema, decimalOutline()))).toEqual(MIXED);
    const editor = new Editor({ element: document.createElement('div'), extensions, content: mixed([[1, null], [1, null]]) });
    const ydoc = new Y.Doc(), undo = attachYjsUndo(editor, ydoc);
    setRecordChanges(true);
    editor.commands.setTextSelection(2);
    setOutline(decimalOutline());
    editor.commands.toggleOrderedList();
    expect(attrsOf(editor.getJSON())).toEqual([[1, 0], [1, null]]);
    const peer = new Y.Doc();
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(ydoc));
    expect((peer.getXmlFragment('body').get(0) as Y.XmlElement).getAttribute('numLevel')).toBe(0);
    setRecordChanges(false);
    editor.commands.rejectRevisions(true);
    expect(attrsOf(editor.getJSON())).toEqual([[1, null], [1, null]]);
    setOutline(null);
    undo.detach();
    editor.destroy();
  });

  it('reads the headings a DOCX takes out of its numbering or puts on another level', async () => {
    const styles = { ...builtinStyleSheet(), outline: decimalOutline() };
    const files = unzipSync(await buildDocx(mixed(MIXED.map(([l]) => [l, null])) as never, PAGE, 'portrait', undefined, undefined, 'A4', styles));
    const numId = /<w:numId w:val="(\d+)"/.exec(strFromU8(files['word/styles.xml']))![1];
    const style = (id: string, level: number, numPr: string) => `<w:style w:type="paragraph" w:customStyle="1" w:styleId="${id}"><w:name w:val="${id}"/><w:basedOn w:val="Heading${level}"/><w:pPr><w:numPr>${numPr}</w:numPr><w:outlineLvl w:val="${level - 1}"/></w:pPr></w:style>`;
    files['word/styles.xml'] = strToU8(strFromU8(files['word/styles.xml']).replace('</w:styles>', `${style('Plain1', 1, '<w:numId w:val="0"/>')}</w:styles>`));
    const p = (id: string, numPr: string) => `<w:p><w:pPr><w:pStyle w:val="${id}"/>${numPr && `<w:numPr>${numPr}</w:numPr>`}</w:pPr><w:r><w:t>x</w:t></w:r></w:p>`;
    const own = (ilvl: number) => `<w:ilvl w:val="${ilvl}"/><w:numId w:val="${numId}"/>`;
    const body = [p('Plain1', ''), p('Heading1', ''), p('Heading2', own(1)), p('Heading2', '<w:ilvl w:val="0"/><w:numId w:val="0"/>'), p('Heading2', ''), p('Heading3', own(2)), p('Heading2', own(2)), p('Heading1', '<w:numId w:val="0"/>'), p('Heading2', ''), p('Heading1', ''), p('Heading2', '')].join('');
    files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']).replace(/<w:p>[\s\S]*(?=<w:sectPr)/, body));
    const back = importDocx(zipSync(files));
    expect(labelsOf(back.content, back.styles!.outline!)).toEqual(MIXED_LABELS);
    // Level 2 is the clause style's own, as Word links it.
    files['word/numbering.xml'] = strToU8(strFromU8(files['word/numbering.xml']).replace('<w:pStyle w:val="Heading2"/>', '<w:pStyle w:val="Clause"/>'));
    const read = (styles: (xml: string) => string, body: string) => {
      const doc = importDocx(zipSync({ ...files, 'word/styles.xml': strToU8(styles(strFromU8(files['word/styles.xml']))), 'word/document.xml': strToU8(strFromU8(files['word/document.xml']).replace(/<w:p>[\s\S]*(?=<w:sectPr)/, body)) }));
      return labelsOf(doc.content, doc.styles!.outline!);
    };
    // Heading 2 without a number, before the first chapter as well: it opens none.
    const bare = (xml: string) => xml.replace(/(w:styleId="Heading2">[\s\S]*?)<w:numPr>[\s\S]*?<\/w:numPr>/, '$1');
    expect(read(bare, [p('Heading2', ''), p('Heading1', ''), p('Heading2', ''), p('Heading1', '')].join(''))).toEqual(['', '1', '', '2']);
    // A level that another list's style holds, but no heading uses, goes to the one the headings use.
    expect(read((xml) => bare(xml).replace('</w:styles>', `${style('Clause', 1, '<w:ilvl w:val="1"/>')}</w:styles>`), [p('Heading1', ''), p('Clause', ''), p('Clause', ''), p('Heading1', ''), p('Clause', '')].join(''))).toEqual(['1', '1.1', '1.2', '2', '2.1']);
  });

  // What Word for Mac prints for these styles; `links`: the style each level names in w:pStyle.
  const wordDocx = (body: [style: string, numPr?: string][], links = ['Heading1', 'Heading2', 'Heading3']) => {
    const w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const num = (ilvl: number | null, numId: number | null) => `<w:numPr>${ilvl == null ? '' : `<w:ilvl w:val="${ilvl}"/>`}${numId == null ? '' : `<w:numId w:val="${numId}"/>`}</w:numPr>`;
    const style = (id: string, name: string, base: string, ppr: string) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${base && `<w:basedOn w:val="${base}"/>`}<w:pPr>${ppr}</w:pPr></w:style>`;
    const levels = Array.from({ length: 9 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="decimal"/>${links[i] ? `<w:pStyle w:val="${links[i]}"/>` : ''}<w:lvlText w:val="${Array.from({ length: i + 1 }, (_, l) => `%${l + 1}`).join('.')}"/><w:lvlJc w:val="left"/></w:lvl>`).join('');
    return zipSync({
      'word/numbering.xml': strToU8(`<w:numbering ${w}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="multilevel"/>${levels}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`),
      'word/styles.xml': strToU8(`<w:styles ${w}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${[0, 1, 2].map((l) => style(`Heading${l + 1}`, `heading ${l + 1}`, 'Normal', `${num(l, 1)}<w:outlineLvl w:val="${l}"/>`)).join('')}`
        + style('Deep', 'Deep', 'Heading1', num(2, null)) + style('DeepBoth', 'Deep Both', 'Heading2', num(2, 1))
        + style('Same', 'Same', 'Heading2', '') + style('SameSaid', 'Same Said', 'Heading2', num(1, 1))
        + `${style('Item', 'Item', 'Normal', num(1, 1))}</w:styles>`),
      'word/document.xml': strToU8(`<w:document ${w}><w:body>${body.map(([id, own]) => `<w:p><w:pPr><w:pStyle w:val="${id}"/>${own ?? ''}</w:pPr><w:r><w:t>x</w:t></w:r></w:p>`).join('')}</w:body></w:document>`),
    });
  };
  const again = async (d: { content: unknown; styles?: unknown }) => [
    importDocx(await buildDocx(d.content as never, PAGE, 'portrait', undefined, undefined, 'A4', d.styles as never)),
    importOdt(await buildOdt(d.content as never, PAGE, 'portrait', undefined, null, 'A4', d.styles as never)),
  ].map((r) => labelsOf(r.content, r.styles!.outline!));

  it('gives no number to a DOCX style on a level linked to another style', async () => {
    const body: [string, string?][] = [['Heading1'], ['Heading2'], ['Deep'], ['Heading3'], ['DeepBoth'], ['Same'], ['SameSaid'], ['Deep', '<w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr>']];
    const read = importDocx(wordDocx(body)), labels = ['1', '1.1', '', '1.1.1', '', '1.2', '1.3', '1.4'];
    expect(labelsOf(read.content, read.styles!.outline!)).toEqual(labels);
    expect(await again(read)).toEqual([labels, labels]);
    // A level linked to nothing, or to a style the file lacks, numbers whichever style names it.
    for (const links of [[], ['Heading1', 'Heading2', 'Gone']]) {
      const free = importDocx(wordDocx(body, links));
      expect(labelsOf(free.content, free.styles!.outline!)).toEqual(['1', '1.1', '1.1.1', '1.1.2', '1.1.3', '1.2', '1.3', '1.4']);
    }
  });

  it('makes no list item of a DOCX style on a level linked to another style', () => {
    const types = (links?: string[]) => importDocx(wordDocx([['Item']], links)).content.content!.map((n) => n.type);
    expect(types()).toEqual(['paragraph']);
    expect(types([])).toEqual(['orderedList']);
  });

  it('shows the levels no heading stands on in the DOCX label that names them', async () => {
    const deep = '<w:numPr><w:ilvl w:val="5"/><w:numId w:val="1"/></w:numPr>';
    const read = importDocx(wordDocx([['Heading1'], ['Heading1', deep], ['Heading1', deep], ['Heading1']])), labels = ['1', '1.1.1.1.1.1', '1.1.1.1.1.2', '2'];
    expect(labelsOf(read.content, read.styles!.outline!)).toEqual(labels);
    expect(await again(read)).toEqual([labels, labels]);
    const rtf = importRtf(strToU8(rtfDocument(getSchema(extensions).nodeFromJSON(read.content), { widthCm: 21, heightCm: 29.7, margins: PAGE }, { title: 'T' }, read.styles!)));
    expect(labelsOf(rtf.content, rtf.styles!.outline!)).toEqual(labels);
    // Chapters without a number stand at the start in their sections' labels.
    const files = unzipSync(wordDocx([['Heading1'], ['Heading2'], ['Heading1'], ['Heading2']], ['', 'Heading2']));
    files['word/styles.xml'] = strToU8(strFromU8(files['word/styles.xml']).replace(/<w:numPr><w:ilvl w:val="0"\/>.*?<\/w:numPr>/, ''));
    const bare = importDocx(zipSync(files));
    expect(labelsOf(bare.content, bare.styles!.outline!)).toEqual(['', '1.1', '', '1.2']);
    expect(await again(bare)).toEqual([['', '1.1', '', '1.2'], ['', '1.1', '', '1.2']]);
  });

  it('keeps the chapters\' levels where Heading 1 has no number, headings stand deeper and an appendix has its own list', async () => {
    const files = unzipSync(wordDocx([], ['', 'Heading2', 'Heading3']));
    const w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', num = (l: number, id: number) => `<w:numPr><w:ilvl w:val="${l}"/><w:numId w:val="${id}"/></w:numPr>`;
    const app = [0, 1].map((l) => `<w:style w:type="paragraph" w:styleId="App${l}"><w:name w:val="App ${l}"/><w:basedOn w:val="Normal"/><w:pPr>${num(l, 2)}<w:outlineLvl w:val="${l}"/></w:pPr></w:style>`).join('');
    files['word/styles.xml'] = strToU8(strFromU8(files['word/styles.xml']).replace(/<w:numPr><w:ilvl w:val="0"\/>.*?<\/w:numPr>/, '').replace('</w:styles>', `${app}</w:styles>`));
    const xml = strFromU8(files['word/numbering.xml']), [chapters] = /<w:abstractNum [\s\S]*<\/w:abstractNum>/.exec(xml)!;
    const appendix = chapters.replace('abstractNumId="0"', 'abstractNumId="1"').replace(/Heading(\d)/g, (_, l) => `App${Number(l) - 1}`).replace('w:val="decimal"', 'w:val="upperLetter"').replace('<w:lvlText', '<w:pStyle w:val="App0"/><w:lvlText');
    files['word/numbering.xml'] = strToU8(xml.replace(chapters, chapters + appendix).replace('</w:numbering>', '<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>'));
    const body = [['Heading1'], ['Heading2'], ['Heading2'], ['Heading1'], ['Heading2'], ['Heading2', num(5, 1)], ['Heading1', num(5, 1)], ['Heading2'], ['App0'], ['App1'], ['App0']];
    files['word/document.xml'] = strToU8(`<w:document ${w}><w:body>${body.map(([id, own]) => `<w:p><w:pPr><w:pStyle w:val="${id}"/>${own ?? ''}</w:pPr><w:r><w:t>x</w:t></w:r></w:p>`).join('')}</w:body></w:document>`);
    const labels = ['', '1.1', '1.2', '', '1.3', '1.3.1.1.1.1', '1.3.1.1.1.2', '1.4', 'A', 'A.1', 'B'];
    const read = importDocx(zipSync(files));
    const rtf = importRtf(strToU8(rtfDocument(getSchema(extensions).nodeFromJSON(read.content), { widthCm: 21, heightCm: 29.7, margins: PAGE }, { title: 'T' }, read.styles!)));
    expect(labelsOf(read.content, read.styles!.outline!)).toEqual(labels);
    expect([...await again(read), labelsOf(rtf.content, rtf.styles!.outline!)]).toEqual([labels, labels, labels]);
    // A new Heading 2 counts with the sections, not in the appendix.
    expect([read, rtf].map((d) => d.styles!.outline!.slice(0, 2).map((l) => l.format))).toEqual([['1', '1'], ['1', '1']]);
  });

  it('names the outline in an ODT style under a heading\'s that numbered chapters wear', async () => {
    const sheet = { ...builtinStyleSheet(), outline: decimalOutline() };
    for (const name of ['Clause', 'Mixed']) sheet.paragraph = { ...sheet.paragraph, [name]: { name, family: 'paragraph', parent: 'Heading 1', para: {}, text: {} } };
    const block = (type: string, styleName: string, attrs = {}) => ({ type, attrs: { styleName, ...attrs }, content: [{ type: 'text', text: 'x' }] });
    const source = { type: 'doc', content: [block('heading', 'Clause', { level: 1, numLevel: 2 }), block('heading', 'Clause', { level: 1, numLevel: 0 }), block('heading', 'Mixed', { level: 1 }), block('paragraph', 'Mixed')] };
    const odt = await buildOdt(source as never, PAGE, 'portrait', undefined, null, 'A4', sheet as never), xml = strFromU8(unzipSync(odt)['styles.xml']);
    expect(/<style:style [^>]*style:name="Clause"[^>]*>/.exec(xml)![0]).toContain('style:list-style-name="Outline"');
    expect(/<style:style [^>]*style:name="Mixed"[^>]*>/.exec(xml)![0]).not.toContain('list-style-name');
    const back = importOdt(odt);
    expect(back.content.content!.map((n) => [n.type, n.attrs?.styleName, n.attrs?.numLevel ?? null])).toEqual([['heading', 'Clause', 2], ['heading', 'Clause', 0], ['heading', 'Mixed', null], ['paragraph', 'Mixed', null]]);
  });

  it('reads the unnumbered headings of an ODT: list headers and styles naming no list', () => {
    const files = unzipSync(odtWithOutline());
    const h = (level: number, style: string, more = '') => `<text:h text:outline-level="${level}" text:style-name="${style}"${more}>x</text:h>`;
    files['content.xml'] = strToU8(strFromU8(files['content.xml'])
      .replace('<office:body>', '<office:automatic-styles><style:style style:name="P1" style:family="paragraph" style:parent-style-name="Standard" style:list-style-name=""/></office:automatic-styles><office:body>')
      .replace(/<text:h[\s\S]*<\/text:h>/, `${h(1, 'P1')}${h(1, 'Standard')}${h(2, 'Standard', ' text:is-list-header="true"')}${h(2, 'Standard')}<text:list><text:list-header>${h(1, 'Standard')}</text:list-header></text:list>${h(1, 'Standard')}`));
    const back = importOdt(zipSync(files));
    expect(labelsOf(back.content, back.styles!.outline!)).toEqual(['', '1.', '', '1.1', '', '2.']);
  });

  it('draws the label with counters that reset down the levels', () => {
    const css = outlineCss(outline);
    expect(css).toContain('counter-increment: edt-outline-1');
    // Set, not reset: a reset on a later chapter would open a counter its sections skip.
    expect(css).toContain('counter-set: edt-outline-2 0 edt-outline-3 1');
    expect(css).toMatch(/h2:where[^{\n]*::before \{\n {2}content: counter\(edt-outline-1, decimal\) "\." counter\(edt-outline-2, decimal\) " ";/);
    // A heading in a list item is not part of the chapter count, one in a cell is.
    expect(css).toMatch(/\[data-num-level="1"\]\)\):not\(:is\(li, /);
  });

  it('reads the label position and the style it is set in', () => {
    const level = importOdt(odtWithGeometry()).styles?.outline?.[0];
    expect(level?.indentCm).toBeCloseTo(0.762, 3);
    expect(level?.firstIndentCm).toBeCloseTo(-0.762, 3);
    expect(level?.tabCm).toBeCloseTo(0.762, 3);
    expect(level?.charStyle).toBe('Chapter Number');
    expect(level?.labelText).toMatchObject({ fontSizePt: 96, color: '#B2B2B2' });
  });

  it('hangs the label out of the indent, in the size the file gives it', () => {
    const sheet = importOdt(odtWithGeometry()).styles!;
    const css = styleCss(sheet);
    expect(css).toMatch(/h1[^{]*\{\n[^}]*margin-inline-start: calc\(var\(--sec-inset-start, 0px\) \+ 0\.762cm \+ var\(--box-hang, 0px\)\)/);
    expect(css).toMatch(/h1[^{]*\{\n[^}]*text-indent: -0\.762cm;\n  --indent-first: -0\.762cm/);
    // The stop the label's tab runs to is its minimum width; a wider label overruns it.
    // A tab to the level's indent runs to the heading's own hanging indent when it has one.
    expect(css).toMatch(/h1[^{]*::before \{\n[^}]*min-width: calc\(-1 \* var\(--indent-first, -0\.762cm\)\)/);
    expect(css).toMatch(/h1[^{]*::before \{\n[^}]*font-size: 96pt/);
    // A centred heading does not move its label within that width.
    expect(css).toMatch(/h1[^{]*::before \{\n[^}]*text-align: start/);
  });

  it('carries the label position through both formats', async () => {
    const sheet = { ...builtinStyleSheet(), outline: importOdt(odtWithGeometry()).styles!.outline };
    const odt = await buildOdt(headingDoc as never, margins, 'portrait', undefined, null, 'A4', sheet);
    expect(strFromU8(unzipSync(odt)['styles.xml'])).toContain('text:list-tab-stop-position="0.762cm"');
    expect(importOdt(odt).styles?.outline?.[0]).toMatchObject({ indentCm: 0.762, firstIndentCm: -0.762, tabCm: 0.762 });
    // The look the level holds beside a character style, or without one (a DOCX level's).
    for (const charStyle of [null, 'Emphasis']) {
      const outline = [{ ...sheet.outline![0], charStyle, labelText: { fontSizePt: 20, color: '#FF0000' } }];
      const read = importOdt(await buildOdt(headingDoc as never, margins, 'portrait', undefined, null, 'A4', { ...sheet, outline })).styles!;
      expect(read.outline![0].labelText).toMatchObject({ fontSizePt: 20, color: '#FF0000' });
      expect(read.outline![0].charStyle ?? null).toBe(charStyle);
      expect(Object.keys(read.character).filter((n) => n.startsWith('LMK'))).toEqual([]);
    }

    // The end of the label that stands at the first line; the label's box takes no room there.
    for (const [align, own] of [['right', { labelAlign: 'right' as const }], ['center', { docx: withLevelCentred() }]] as const) {
      const outline = [{ ...sheet.outline![0], ...own }];
      for (const [build, read] of [[buildOdt, importOdt], [buildDocx, importDocx]] as const) {
        const level = read(await build(headingDoc as never, margins, 'portrait', undefined, null, 'A4', { ...sheet, outline })).styles!.outline![0];
        expect(labelAlignOf(level)).toBe(align);
      }
      expect(outlineCss(outline)).toMatch(new RegExp(`::before \\{[^}]*justify-content: ${align === 'right' ? 'flex-end' : 'center'};\\n  width: 0;\\n  margin-inline-end: max\\(0cm, calc\\(`));
    }

    const docx = await buildDocx(headingDoc as never, margins, 'portrait', undefined, null, 'A4', sheet);
    const back = importDocx(docx).styles?.outline?.[0];
    // Word's twips round the same tenth of a millimetre both ways.
    expect(back?.indentCm).toBeCloseTo(0.762, 2);
    expect(back?.firstIndentCm).toBeCloseTo(-0.762, 2);
    expect(back?.labelText).toMatchObject({ fontSizePt: 96, color: '#B2B2B2' });
  });
});
