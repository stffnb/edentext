// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { firstBlock, roundTrips } from '../docxFixture';
import { Editor } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { WORDART_STYLES, pickWordArt, restylesWordArt } from '../../src/lib/editor/wordArt';
import { TEXT_WARPS, warpFromOdf, type TextWarp } from '../../src/lib/utils/textWarp';

type N = any;
const boxOf = (n: N): N => n?.type === 'textBox' ? n : (n?.content ?? []).map(boxOf).find(Boolean);
const runOf = (n: N): N => n?.type === 'text' ? n : (n?.content ?? []).map(runOf).find(Boolean);
const styleOf = (n: N) => runOf(n)?.marks?.find((m: N) => m.type === 'textStyle')?.attrs ?? {};

const wordArt = (warp: TextWarp) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{
    type: 'textBox',
    attrs: { width: 380, height: 113, fixedHeight: true, textWarp: warp },
    content: [{ type: 'paragraph', attrs: { textAlign: 'center' }, content: [{
      type: 'text', text: 'WordArt',
      marks: [{ type: 'bold' }, { type: 'textStyle', attrs: { color: '#4472C4', fontSize: '36pt', textOutline: { color: '#1F3864', widthPt: 0.75 } } }],
    }] }],
  }] }],
});

describe('WordArt', () => {
  it('maps every DrawingML warp to one fontwork type and back', () => {
    const types = Object.values(TEXT_WARPS);
    expect(new Set(types).size).toBe(types.length);
    for (const [warp, type] of Object.entries(TEXT_WARPS)) expect(warpFromOdf(type)).toBe(warp);
  });

  it('keeps the warp, the fill and the outline through both formats and across', async () => {
    for (const warp of ['textArchUp', 'textInflate'] as const) {
      const [docx, odt] = await roundTrips(wordArt(warp));
      for (const back of [docx, odt, ...(await roundTrips(docx)), ...(await roundTrips(odt))]) {
        const box = boxOf(back);
        expect(box?.attrs.textWarp).toBe(warp);
        expect(box?.attrs.fillColor ?? null).toBeNull();
        expect(styleOf(box).color?.toUpperCase()).toBe('#4472C4');
        expect(styleOf(box).textOutline).toMatchObject({ color: '#1F3864' });
      }
    }
  });

  it('reads Word\'s bodyPr warp, and none from a plain box', () => {
    const shape = (prst: string) => '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="3600000" cy="1080000"/><wp:docPr id="1" name="a"/>'
      + '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/>'
      + '<wps:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></wps:spPr>'
      + '<wps:txbx><w:txbxContent><w:p><w:r><w:t>Hi</w:t></w:r></w:p></w:txbxContent></wps:txbx>'
      + `<wps:bodyPr><a:prstTxWarp prst="${prst}"><a:avLst/></a:prstTxWarp></wps:bodyPr></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    expect(boxOf(firstBlock(shape('textWave1'))).attrs.textWarp).toBe('textWave1');
    expect(boxOf(firstBlock(shape('textNoShape'))).attrs.textWarp ?? null).toBeNull();
  });

  it('reads LibreOffice fontwork as WordArt with the shape\'s fill on its runs', () => {
    const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"'
      + ' xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"'
      + ' xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
    const content = `<?xml version="1.0"?><office:document-content ${NS} office:version="1.3"><office:automatic-styles>`
      + '<style:style style:name="gr1" style:family="graphic"><style:graphic-properties draw:stroke="none" draw:fill="solid" draw:fill-color="#c00000"/></style:style>'
      + '</office:automatic-styles><office:body><office:text><text:p><draw:custom-shape text:anchor-type="as-char" draw:style-name="gr1" svg:width="10cm" svg:height="3cm">'
      + '<text:p>Curved</text:p><draw:enhanced-geometry svg:viewBox="0 0 21600 21600" draw:text-path="true" draw:type="fontwork-arch-up-curve"'
      + ' draw:enhanced-path="W 0 0 21600 21600 ?f2 ?f3 ?f4 ?f3 N"/></draw:custom-shape></text:p></office:text></office:body></office:document-content>';
    const doc = importOdt(zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.text'), 'content.xml': strToU8(content) })).content;
    const box = boxOf(doc);
    expect(box.attrs.textWarp).toBe('textArchUp');
    expect(box.attrs.shapePath ?? null).toBeNull();
    expect(box.attrs.fillColor ?? null).toBeNull();
    expect(styleOf(box).color?.toUpperCase()).toBe('#C00000');
  });

  it('restyles text selected in a box and keeps its other run formats', () => {
    (globalThis as N).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
    const editor = new Editor({ extensions, content: wordArt('textArchUp') });
    editor.commands.setTextSelection({ from: 3, to: 10 });
    expect(restylesWordArt(editor)).toBe(true);
    pickWordArt(editor, WORDART_STYLES[4], 'x');
    let boxes = 0;
    editor.state.doc.descendants((n) => { if (n.type.name === 'textBox') boxes++; });
    expect(boxes).toBe(1);
    const attrs = styleOf(editor.getJSON());
    expect(attrs.fontSize).toBe('36pt');
    expect(attrs.textGlow).toMatchObject({ color: '#FFC000' });
    // Any command ending in removeEmptyTextStyle keeps the rest of the box's runs styled.
    editor.commands.setTextSelection({ from: 3, to: 5 });
    editor.chain().setTextShadow(null).run();
    expect(styleOf(editor.getJSON()).fontSize).toBe('36pt');
    editor.destroy();
  });

  it('sets a new one beside the text, no word cut, one undo step, kept by both formats', async () => {
    (globalThis as N).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
    const editor = new Editor({ extensions, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Before after' }] }] } });
    editor.commands.setTextSelection(5);
    const before = editor.state.doc;
    pickWordArt(editor, WORDART_STYLES[0], 'Art');
    const shown = (doc: N) => doc.content[0].content.map((n: N) => n.type === 'text' ? n.text : [n.attrs.wrap, n.attrs.fillColor ?? null, n.content[0].content[0].text]);
    const placed = [['right', null, 'Art'], 'Before after'], doc = editor.getJSON();
    expect(shown(doc)).toEqual(placed);
    const { from, to } = editor.state.selection;
    expect(editor.state.doc.textBetween(from, to)).toBe('Art');
    for (const back of [importOdt(await buildOdt(doc as N)), importDocx(await buildDocx(doc as N))]) expect(shown(back.content)).toEqual(placed);
    editor.commands.undo();
    expect(editor.state.doc.eq(before)).toBe(true);
    editor.destroy();
  });
});
