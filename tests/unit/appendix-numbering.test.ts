// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Headings whose style counts in a list of its own ("Appendix A", "A.1") beside the chapters.
import { expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Editor, getSchema } from '@tiptap/core';
import * as Y from 'yjs';
import { attachYjsUndo } from '../../src/lib/editor/undoYjs';
import { rtfDocument } from '../../src/lib/export/rtf';
import { importRtf } from '../../src/lib/import/rtf';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { setStyleSheet, styleSheet } from '../../src/lib/styles/sheet.svelte';
import { extensions } from '../../src/lib/editor/extensions';
import { sequenceFields } from '../../src/lib/editor/extensions/caption';
import { headingNumbers } from '../../src/lib/editor/extensions/outline';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { builtinStyleSheet, headingOf, headingStyleName, mergeLoadedStyles, type StyleSheet } from '../../src/lib/styles/styleSheet';
import { decimalOutline, outlineLists, romanOutline, withOutlineList } from '../../src/lib/styles/outlineNumbering';

const PAGE = { top: 2, bottom: 2, left: 2, right: 2 };
type Read = { content: any; styles?: StyleSheet | null };
// The styles in document order, and the label each heading shows.
const ORDER = ['Heading 1', 'Heading 2', 'Appendix', 'Appendix Section', 'Appendix Section', 'Appendix', 'Appendix Section', 'Heading 1'];
const LABELS = ['1', '1.1', 'Appendix C', 'C.1', 'C.2', 'Appendix D', 'D.1', '2'];
const labels = (d: Read): string[] => {
  const doc = getSchema(extensions).nodeFromJSON(d.content), numbers = headingNumbers(doc, d.styles?.outline), out: string[] = [];
  doc.descendants((n, pos) => { if (n.type.name === 'heading') out.push(numbers.get(pos)?.label.trim() ?? ''); });
  return out;
};
const names = (d: Read) => d.content.content.filter((n: any) => n.type === 'heading').map((n: any) => n.attrs.styleName ?? headingStyleName(n.attrs.level));
const docx = async (d: Read) => buildDocx(d.content, PAGE, 'portrait', undefined, undefined, 'A4', d.styles ?? undefined);
const odt = async (d: Read) => buildOdt(d.content, PAGE, 'portrait', undefined, null, 'A4', d.styles ?? undefined);

async function appendixDocx(): Promise<Uint8Array> {
  const chapters = { type: 'doc', content: [1, 2].map((level) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text: 'x' }] })) };
  const files = unzipSync(await docx({ content: chapters, styles: { ...builtinStyleSheet(), outline: decimalOutline() } }));
  const edit = (name: string, change: (xml: string) => string) => { files[name] = strToU8(change(strFromU8(files[name]))); };
  const style = (id: string, name: string, level: number) => `<w:style w:type="paragraph" w:customStyle="1" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Heading${level}"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:numPr>${level > 1 ? `<w:ilvl w:val="${level - 1}"/>` : ''}<w:numId w:val="77"/></w:numPr></w:pPr></w:style>`;
  const level = (i: number, id: string, text: string, fmt: string, start: number) => `<w:lvl w:ilvl="${i}"><w:start w:val="${start}"/><w:numFmt w:val="${fmt}"/>${id && `<w:pStyle w:val="${id}"/>`}<w:suff w:val="space"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="0" w:firstLine="0"/></w:pPr></w:lvl>`;
  // Word's heading styles state their level, which the styles based on them inherit.
  edit('word/styles.xml', (xml) => xml.replace(/(w:styleId="Heading([12])"[\s\S]*?)<\/w:pPr>/g, (_, head, n) => `${head}<w:outlineLvl w:val="${n - 1}"/></w:pPr>`).replace('</w:styles>', `${style('AppH1', 'Appendix', 1)}${style('AppH2', 'Appendix Section', 2)}</w:styles>`));
  edit('word/numbering.xml', (xml) => xml.replace(/<w:num /, `<w:abstractNum w:abstractNumId="77"><w:multiLevelType w:val="multilevel"/>${level(0, 'AppH1', 'Appendix %1', 'upperLetter', 3)}${level(1, 'AppH2', '%1.%2', 'decimal', 1)}</w:abstractNum><w:num `)
    .replace('</w:numbering>', '<w:num w:numId="77"><w:abstractNumId w:val="77"/></w:num></w:numbering>'));
  const id: Record<string, string> = { 'Heading 1': 'Heading1', 'Heading 2': 'Heading2', Appendix: 'AppH1', 'Appendix Section': 'AppH2' };
  edit('word/document.xml', (xml) => xml.replace(/<w:p>[\s\S]*(?=<w:sectPr)/, ORDER.map((s) => `<w:p><w:pPr><w:pStyle w:val="${id[s]}"/></w:pPr><w:r><w:t>${s}</w:t></w:r></w:p>`).join('')));
  return zipSync(files);
}

// `listed`: each heading in its list, as LibreOffice writes it; else the style alone names it.
async function appendixOdt(listed: boolean): Promise<Uint8Array> {
  const chapters = { type: 'doc', content: [1, 2].map((level) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text: 'x' }] })) };
  const files = unzipSync(await odt({ content: chapters, styles: { ...builtinStyleSheet(), outline: decimalOutline() } }));
  const edit = (name: string, change: (xml: string) => string) => { files[name] = strToU8(change(strFromU8(files[name]))); };
  const style = (name: string, display: string, level: number) => `<style:style style:name="${name}" style:display-name="${display}" style:family="paragraph" style:parent-style-name="Heading_20_${level}" style:default-outline-level="${level}" style:list-style-name="AppList"${level > 1 ? ` style:list-level="${level}"` : ''}/>`;
  const level = (n: number, format: string, more: string) => `<text:list-level-style-number text:level="${n}" style:num-format="${format}" ${more}><style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="space"/></style:list-level-properties></text:list-level-style-number>`;
  edit('styles.xml', (xml) => xml.replace('</office:styles>', `${style('Appendix', 'Appendix', 1)}${style('Appendix_20_Section', 'Appendix Section', 2)}<text:list-style style:name="AppList">${level(1, 'A', 'style:num-prefix="Appendix " text:start-value="3"')}${level(2, '1', 'text:display-levels="2"')}</text:list-style></office:styles>`));
  let lists = 0;
  const body = ORDER.map((s) => {
    const n = /[12]/.exec(s)?.[0] ?? (s === 'Appendix' ? '1' : '2'), h = `<text:h text:style-name="${s.replace(' ', '_20_')}" text:outline-level="${n}">${s}</text:h>`;
    if (!listed || s.startsWith('Heading')) return h;
    const open = `<text:list${lists++ ? ' text:continue-list="AL1"' : ' xml:id="AL1"'} text:style-name="AppList"><text:list-item>`, close = '</text:list-item></text:list>';
    return n === '1' ? open + h + close : `${open}<text:list><text:list-item>${h}</text:list-item></text:list>${close}`;
  }).join('');
  edit('content.xml', (xml) => xml.replace(/<text:h[\s\S]*<\/text:h>/, body));
  return zipSync(files);
}

it.each([
  ['DOCX', () => appendixDocx(), importDocx, LABELS],
  ['ODT', () => appendixOdt(true), importOdt, LABELS],
  // LibreOffice numbers no heading that stands outside the list its style names.
  ['ODT without the lists', () => appendixOdt(false), importOdt, ['1', '1.1', '', '', '', '', '', '2']],
] as const)('%s: numbers them apart from the chapters and keeps that in both formats', async (_, make, read, shown) => {
  const first = read(await make()) as Read;
  expect(labels(first)).toEqual(shown);
  expect(names(first)).toEqual(ORDER);
  for (const path of [[docx, importDocx], [odt, importOdt], [docx, importDocx, odt, importOdt, docx, importDocx]] as any[]) {
    let at = first;
    for (let i = 0; i < path.length; i += 2) at = path[i + 1](await path[i](at));
    expect(labels(at)).toEqual(shown);
    expect(names(at)).toEqual(ORDER);
    if (shown === LABELS) expect(['Appendix', 'Appendix Section'].map((s) => headingOf(at.styles!, s))).toEqual([{ level: 1, numLevel: 11 }, { level: 2, numLevel: 12 }]);
  }
});

it('keeps the list in a table cell and a text box, and with the number taken off', async () => {
  const d = importDocx(await appendixDocx()) as Read, h = (numLevel: number, styleName: string) => ({ type: 'heading', attrs: { level: 1, numLevel, styleName }, content: [{ type: 'text', text: 'x' }] });
  const content = { type: 'doc', content: [h(11, 'Appendix'), h(0, 'Appendix'), h(11, 'Heading 1'), ...[[1, null, 'Appendix'], [2, null, 'Appendix Section'], [1, 2, 'Appendix']].map(([level, numLevel, styleName]) => ({ type: 'heading', attrs: { level, numLevel, styleName }, content: [{ type: 'text', text: 'x' }] })),
    { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [h(11, 'Appendix')] }] }] },
    { type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 200, height: 80 }, content: [h(11, 'Appendix'), h(0, 'Appendix')] }] }, h(11, 'Appendix')] };
  const source = { content, styles: d.styles }, shown = ['Appendix C', '', 'Appendix D', '1', '1.1', '1.2', 'Appendix E', 'Appendix C', '', 'Appendix F'];
  expect(labels(source)).toEqual(shown);
  expect(labels(importDocx(await docx(source)) as Read)).toEqual(shown);
  expect(labels(importOdt(await odt(source)) as Read)).toEqual(shown);
});

it('numbers captions by the appendix they stand in, afresh in each', async () => {
  const d = importDocx(await appendixDocx()) as Read, caption = { type: 'paragraph', content: [{ type: 'sequenceField', attrs: { category: 'figure', chapterLevel: 1 } }] };
  const doc = getSchema(extensions).nodeFromJSON({ type: 'doc', content: d.content.content.flatMap((n: any) => (n.type === 'heading' ? [n, caption] : [n])) });
  expect(sequenceFields(doc, d.styles!.outline).map((f) => `${f.chapter}-${f.number}`)).toEqual(['1-1', '1-2', 'C-1', 'C-2', 'C-3', 'D-1', 'D-2', '2-1']);
});

it('loaded into a document with a list of its own, the styles bring theirs along once', async () => {
  const from = (importDocx(await appendixDocx()) as Read).styles!, into = { ...builtinStyleSheet(), outline: withOutlineList(decimalOutline(), romanOutline(), 11) };
  const { sheet } = mergeLoadedStyles(mergeLoadedStyles(into, from).sheet, from);
  expect(['Appendix', 'Appendix Section'].map((n) => headingOf(sheet, n))).toEqual([{ level: 1, numLevel: 21 }, { level: 2, numLevel: 22 }]);
  expect(outlineLists(sheet.outline).map((l) => l?.[0].prefix)).toEqual(['', '', 'Appendix ']);
});

it('RTF keeps the numbers', async () => {
  const d = importDocx(await appendixDocx()) as Read;
  const back = importRtf(strToU8(rtfDocument(getSchema(extensions).nodeFromJSON(d.content), { widthCm: 21, heightCm: 29.7, margins: PAGE }, { title: 'T' }, d.styles!))) as Read;
  expect(labels(back)).toEqual(LABELS);
});

it('the button, the styles, promoting, undo and a tracked change keep the list', async () => {
  const d = importDocx(await appendixDocx()) as Read, before = styleSheet();
  setStyleSheet(d.styles!);
  const editor = new Editor({ element: document.createElement('div'), extensions, content: d.content });
  const now = () => labels({ content: editor.getJSON(), styles: styleSheet() });
  const at = (n: number) => { let i = 0; editor.state.doc.forEach((_, pos) => { if (i++ === n) editor.commands.setTextSelection(pos + 1); }); };
  // C.1 opens its Appendix C, so the next one is D.
  const taken = ['1', '1.1', '', ...LABELS.slice(3)];
  const ydoc = new Y.Doc(), undo = attachYjsUndo(editor, ydoc);
  at(2);
  editor.commands.toggleOrderedList();
  expect(now()).toEqual(taken);
  const peer = new Y.Doc();
  Y.applyUpdate(peer, Y.encodeStateAsUpdate(ydoc));
  expect((peer.getXmlFragment('body').get(3) as Y.XmlElement).getAttribute('numLevel')).toBe(12);
  editor.commands.undo();
  expect(now()).toEqual(LABELS);
  editor.commands.toggleOrderedList();
  editor.commands.toggleOrderedList();
  expect(now()).toEqual(LABELS);
  // Its own style again, a chapter's, and back; a paragraph takes the style as a heading.
  for (const name of ['Appendix', 'Heading 1', 'Standard', 'Appendix']) {
    editor.commands.setParagraphStyle(name);
    expect(now()).toEqual(name === 'Heading 1' ? ['1', '1.1', '2', ...LABELS.slice(3, 7), '3'] : name === 'Standard' ? taken.filter((_, i) => i !== 2) : LABELS);
  }
  at(5);
  editor.commands.shiftOutlineLevel(1);
  expect(now()).toEqual(['1', '1.1', 'Appendix C', 'C.1', 'C.2', 'C.3', 'C.4', '2']);
  expect(names({ content: editor.getJSON() })[5]).toBe('Appendix Section');
  editor.commands.shiftOutlineLevel(-1);
  expect(now()).toEqual(LABELS);
  setRecordChanges(true);
  editor.commands.toggleOrderedList();
  setRecordChanges(false);
  editor.commands.rejectRevisions(true);
  expect(now()).toEqual(LABELS);
  // Another format for the chapters leaves the appendix, one for the appendix the chapters.
  at(0);
  editor.commands.setOrderedListType('upper-roman');
  expect(now()).toEqual(['I.', 'I.', ...LABELS.slice(2, 7), 'II.']);
  undo.detach();
  editor.destroy();
  setStyleSheet(before);
});

// LibreOffice's file of a DOCX whose chapters are numbered on level 1 only.
it('takes the list the built-in heading styles name for the chapters, not for one beside them', async () => {
  const files = unzipSync(await odt({ content: { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'x' }] }] }, styles: builtinStyleSheet() }));
  const edit = (name: string, change: (xml: string) => string) => { files[name] = strToU8(change(strFromU8(files[name]))); };
  edit('styles.xml', (xml) => xml.replace(/(<style:style style:name="Heading_20_2")(?![^>]*list-style-name)/, '$1 style:list-style-name="WWNum2" style:list-level="2"')
    .replace('</office:styles>', '<text:list-style style:name="WWNum2"><text:list-level-style-number text:level="1" style:num-format="I"/><text:list-level-style-number text:level="2" style:num-format=""/></text:list-style></office:styles>'));
  edit('content.xml', (xml) => xml.replace(/<text:h [\s\S]*<\/text:h>/, '<text:list text:style-name="WWNum2"><text:list-item><text:list><text:list-item><text:h text:style-name="Heading_20_2" text:outline-level="2">x</text:h></text:list-item></text:list></text:list-item></text:list>'));
  expect(strFromU8(files['styles.xml'])).toContain('style:list-style-name="WWNum2"');
  const read = importOdt(zipSync(files));
  expect(read.content.content[0].attrs.numLevel ?? null).toBeNull();
  expect(labels(read)).toEqual(['']);
});
