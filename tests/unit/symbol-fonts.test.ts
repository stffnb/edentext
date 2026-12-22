// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Characters a file names by a symbol font and a code (DOCX w:sym, text in Wingdings): shown
// as Unicode wherever a run is read, written back as they came, and as typed once edited.
import { describe, it, expect } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Editor } from '@tiptap/core';
import { DOMParser as PMDOMParser } from '@tiptap/pm/model';
import { extensions } from '../../src/lib/editor/extensions';
import { localPastedHtml } from '../../src/lib/editor/paste';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { importRtf } from '../../src/lib/import/rtf';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { plainText } from '../../src/lib/export/textExport';
import { NO_SYMBOL, shownSymbol } from '../../src/lib/utils/symbolFonts';
import { docxOf, blocksOf } from '../docxFixture';

type N = any;

const sym = (font: string, char: string) => `<w:sym w:font="${font}" w:char="${char}"/>`;
const r = (inner: string, rPr = '') => `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}${inner}</w:r>`;
const t = (s: string, rPr = '') => r(`<w:t xml:space="preserve">${s}</w:t>`, rPr);
const p = (inner: string) => `<w:p>${inner}</w:p>`;
const fonts = (f: string) => `<w:rFonts w:ascii="${f}" w:hAnsi="${f}"/>`;

const texts = (node: N, out: N[] = []): N[] => {
  if (node?.type === 'text') out.push(node);
  for (const c of Array.isArray(node) ? node : node?.content ?? []) texts(c, out);
  return out;
};
const shown = (node: N) => texts(node).map((n) => n.text).join('');
const markOf = (n: N) => n.marks?.find((m: N) => m.type === 'symbol')?.attrs;
const symbols = (node: N) => texts(node).filter(markOf).map((n) => [n.text, markOf(n).font, markOf(n).char]);
const symsIn = (bytes: Uint8Array) => Object.entries(unzipSync(bytes)).filter(([k]) => /^word\/.*\.xml$/.test(k))
  .flatMap(([, v]) => [...strFromU8(v).matchAll(/<w:sym w:font="([^"]*)" w:char="([^"]*)"\/>/g)].map((m) => `${m[1]} ${m[2]}`));

describe('the character a font and code stand for', () => {
  it.each([
    ['Symbol', 'F0D2', '®'], ['Symbol', '00D2', '®'], ['Symbol', 'F0D4', '™'], ['Symbol', 'f061', 'α'],
    ['Wingdings', 'F0E0', '\u{1F86A}'], ['Wingdings', 'F0FC', '✓'], ['Wingdings', 'F04A', '☺'],
    ['Wingdings 2', 'F052', '☑'], ['Wingdings 3', 'F070', '▲'], ['Webdings', 'F061', '✔'], ['Webdings', 'F0FF', '\u{1F54A}'],
    // A text font: the character itself, or the one F000 below.
    ['Times New Roman', '00AE', '®'], ['Times New Roman', 'F0AE', '®'], ['Calibri', '2022', '•'],
    // The Windows logo, another font's private glyph, no code at all.
    ['Wingdings', 'F0FF', NO_SYMBOL], ['Unheard Of Icons', 'F0A7', NO_SYMBOL], ['Symbol', '', NO_SYMBOL], ['Arial', '0001', NO_SYMBOL],
  ])('%s %s', (font, char, want) => expect(shownSymbol({ font, char })).toBe(want));
});

describe('w:sym', () => {
  const S = r(sym('Symbol', 'F0D2'));
  const W = (inner: string, tag: string) => `<w:${tag} w:id="9" w:author="A" w:date="2024-01-01T00:00:00Z">${inner}</w:${tag}>`;
  const field = (result: string) => r('<w:fldChar w:fldCharType="begin"/>') + r('<w:instrText> DOCPROPERTY X </w:instrText>') + r('<w:fldChar w:fldCharType="separate"/>') + result + r('<w:fldChar w:fldCharType="end"/>');
  const box = `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:inline><wp:extent cx="1800000" cy="900000"/><wp:docPr id="1" name="b"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:prstGeom prst="rect"/></wps:spPr><wps:txbx><w:txbxContent>${p(t('in') + S)}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></mc:Choice></mc:AlternateContent></w:r>`;

  it.each([
    ['the body', p(t('a') + S)],
    ['a table cell', `<w:tbl><w:tr><w:tc>${p(S)}</w:tc><w:tc>${p(t('x'))}</w:tc></w:tr></w:tbl>`],
    ['an insertion', p(W(S, 'ins'))],
    ['a deletion', p(W(S, 'del'))],
    ['a link', p(`<w:hyperlink w:anchor="x">${S}</w:hyperlink>`)],
    ['a text box', p(box)],
  ])('stays the same element in %s', async (_where, body) => {
    let bytes = docxOf(body);
    for (let trip = 0; trip < 2; trip++) {
      const doc = importDocx(bytes).content;
      expect(symbols(doc)).toEqual([['®', 'Symbol', 'F0D2']]);
      bytes = await buildDocx(doc as N);
      expect(symsIn(bytes)).toEqual(['Symbol F0D2']);
    }
  });

  it('shows in a header, a note, a comment, a note mark and a field result', async () => {
    const part = (root: string, inner: string) => `<?xml version="1.0"?><w:${root} xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${inner}</w:${root}>`;
    const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const res = importDocx(docxOf(
      p(`<w:commentRangeStart w:id="1"/>${t('a')}<w:commentRangeEnd w:id="1"/>${r('<w:footnoteReference w:id="2"/>')}`
        + r(`<w:footnoteReference w:id="3" w:customMarkFollows="1"/>${sym('Symbol', 'F02A')}`))
      + p(field(t('up ') + S))
      + '<w:sectPr><w:headerReference w:type="default" r:id="h1"/></w:sectPr>',
      { files: {
        'word/_rels/document.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="h1" Type="${rel}/header" Target="header1.xml"/></Relationships>`,
        'word/header1.xml': part('hdr', p(t('h') + S)),
        'word/footnotes.xml': part('footnotes', `<w:footnote w:id="2">${p(t('n') + S)}</w:footnote><w:footnote w:id="3">${p(t('m'))}</w:footnote>`),
        'word/comments.xml': part('comments', `<w:comment w:id="1" w:author="A">${p(t('c') + S)}</w:comment>`),
      } },
    ));
    const doc = res.content as N;
    expect(symbols(res.header)).toEqual([['®', 'Symbol', 'F0D2']]);
    const json = JSON.stringify(doc);
    expect(json).toContain('"text":"c®"');
    expect(json).toContain('"text":"up ®"');
    expect(json).toContain('"label":"∗"');
    expect(symbols(doc.content.find((n: N) => n.type === 'noteSection'))).toEqual([['®', 'Symbol', 'F0D2']]);
    expect(symsIn(await buildDocx(doc, undefined, 'portrait', { ...res } as N))).toHaveLength(2);
  });

  it('keeps the run\'s formatting, its neighbours free of the mark, and one Unicode lacks', async () => {
    const doc = importDocx(docxOf(p(t('a') + r(sym('Wingdings', 'F0FF') + sym('Wingdings', 'F0FF'), `${fonts('Wingdings')}<w:b/><w:sz w:val="40"/>`) + t('b')))).content as N;
    expect(shown(doc)).toBe(`a${NO_SYMBOL}${NO_SYMBOL}b`);
    const bytes = await buildDocx(doc);
    expect(symsIn(bytes)).toEqual(['Wingdings F0FF', 'Wingdings F0FF']);
    const again = importDocx(bytes).content as N;
    expect(again).toEqual(doc);
    expect(texts(again).map((n) => n.marks?.map((m: N) => m.type).sort())).toEqual([undefined, ['bold', 'symbol', 'textStyle'], undefined]);
  });

  it('is an ordinary character to the editor: saved as typed once edited, and in the text', async () => {
    const editor = new Editor({ extensions, content: importDocx(docxOf(p(t('Sample') + S + t(' name')))).content as N });
    expect(plainText(editor.state.doc.content).trim()).toBe('Sample® name');
    // Saved app state, then typing on both sides of it.
    editor.commands.setContent(JSON.parse(JSON.stringify(editor.getJSON())));
    editor.view.dispatch(editor.state.tr.insertText('X', 8));
    editor.view.dispatch(editor.state.tr.insertText('Y', 7));
    expect(symbols(editor.getJSON())).toEqual([['®', 'Symbol', 'F0D2']]);
    expect(shown(importDocx(await buildDocx(editor.getJSON() as N)).content)).toBe('SampleY®X name');
    // Another character under the mark, as a replacement that keeps marks leaves it.
    editor.view.dispatch(editor.state.tr.replaceWith(8, 9, editor.schema.text('Q', editor.state.doc.nodeAt(8)!.marks)));
    expect(editor.getText()).toBe('SampleYQX name');
    const bytes = await buildDocx(editor.getJSON() as N);
    expect(symsIn(bytes)).toEqual([]);
    expect(shown(importDocx(bytes).content)).toBe('SampleYQX name');
    editor.destroy();
  });

  it('reads a SYMBOL field without a result, and a tab aligned to the margin', () => {
    const [a, b] = blocksOf(p(t('a') + r('<w:fldChar w:fldCharType="begin"/>') + r('<w:instrText> SYMBOL 210 \\f "Symbol" \\s 10 </w:instrText>') + r('<w:fldChar w:fldCharType="end"/>'))
      + p(t('l') + r('<w:ptab w:relativeTo="margin" w:alignment="right" w:leader="none"/>') + t('r')));
    expect(a.content[1]).toMatchObject({ type: 'foreignField', attrs: { text: '®' } });
    expect(shown(b)).toBe('l\tr');
  });
});

// Symbol: "a" is alpha, "5" itself; the bytes and the private-use codes mean the same glyphs.
describe('text set in a symbol font', () => {
  const want = [['α', 'Symbol', 'F061'], ['®', 'Symbol', 'F0D2']];
  const odt = (inner: string) => zipSync({
    mimetype: strToU8('application/vnd.oasis.opendocument.text'),
    'content.xml': strToU8('<?xml version="1.0"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0">'
      + '<office:automatic-styles><style:style style:name="T1" style:family="text"><style:text-properties fo:font-family="Symbol"/></style:style></office:automatic-styles>'
      + `<office:body><office:text><text:p>x <text:span text:style-name="T1">${inner}</text:span> y</text:p></office:text></office:body></office:document-content>`),
  });
  const pasted = (html: string) => {
    const editor = new Editor({ extensions });
    const doc = PMDOMParser.fromSchema(editor.schema).parse(new DOMParser().parseFromString(localPastedHtml(html), 'text/html').body).toJSON();
    editor.destroy();
    return doc;
  };
  it.each<[string, () => N]>([
    ['DOCX bytes', () => importDocx(docxOf(p(t('x ') + t('aÒ', fonts('Symbol')) + t(' y')))).content],
    ['DOCX private-use codes', () => importDocx(docxOf(p(t('x ') + t('\uf061\uf0d2', fonts('Symbol')) + t(' y')))).content],
    ['ODT', () => importOdt(odt('\uf061Ò')).content],
    ['RTF', () => importRtf(Uint8Array.from('{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}{\\f3\\fcharset2 Symbol;}}\\f0 x {\\f3 a\\\'d2} y}', (c) => c.charCodeAt(0))).content],
    ['an RTF SYMBOL field', () => importRtf(Uint8Array.from('{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}{\\f3\\fcharset2 Symbol;}}\\f0 x {\\f3 \\u-3999 ?}{\\field{\\*\\fldinst SYMBOL 210 \\\\f "Symbol" \\\\s 10}{\\fldrslt\\f3\\fs20}} y}', (c) => c.charCodeAt(0))).content],
    ['pasted HTML', () => pasted('<p>x <span style="font-family:Symbol;mso-char-type:symbol">aÒ</span> y</p>')],
  ])('shows what the font draws: %s', (_name, read) => {
    const doc = read();
    expect(shown(doc)).toBe('x α® y');
    expect(symbols(doc)).toEqual(want);
    expect(JSON.stringify(doc)).not.toContain('"fontFamily":"Symbol"');
  });

  it('goes to ODT as Unicode and comes back a symbol where the font can say so', async () => {
    const doc = importDocx(docxOf(p(r(sym('Symbol', 'F061')) + r(sym('Symbol', 'F0D2')) + r(sym('Wingdings 2', 'F052')) + r(sym('Wingdings', 'F0E0') + sym('Wingdings', 'F0FF'))))).content as N;
    const bytes = await buildOdt(doc);
    expect(strFromU8(unzipSync(bytes)['content.xml'])).toMatch(/α.*®.*☑/s);
    const back = importOdt(bytes).content;
    expect(shown(back)).toBe(shown(doc));
    // A paragraph all in the font: its digits stay in it, and it must not redraw the rest.
    const all = importDocx(docxOf(p(t('5Ò', fonts('Symbol'))))).content as N;
    expect(shown(all)).toBe('5®');
    expect(shown(importOdt(await buildOdt(all)).content)).toBe('5®');
    expect(symbols(back)).toEqual([['α', 'Symbol', 'F061'], ['☑', 'Wingdings 2', 'F052'], ['\u{1F86A}', 'Wingdings', 'F0E0'], [NO_SYMBOL, 'Wingdings', 'F0FF']]);
  });
});
