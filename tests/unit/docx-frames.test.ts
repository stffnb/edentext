// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// DOCX import of drawings: text boxes, shapes and pictures, in the body and in the zones;
// embedded objects also from ODT.
import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { formatLosses } from '../../src/lib/export/formatLosses';
import { convertUnsupportedImages } from '../../src/lib/import/imageFormats';
import { strToU8, zipSync, unzipSync, strFromU8 } from 'fflate';
import { docxOf, roundTrips, W_NS } from '../docxFixture';
import { EMPTY_HF_SET } from '../../src/lib/storage/headerFooter';
import { open } from '../trackChangesCases';
import { hasXmllint, validateDocx } from '../schemaValidate';
import { droppedFrameAttrs } from '../../src/lib/editor/extensions/image';
import { framePlacement } from '../../src/lib/editor/extensions/paragraphFrame';

type N = any;

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS = `xmlns:w="${W_NS}" xmlns:r="${REL}" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"`
  + ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
  + ' xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:v="urn:schemas-microsoft-com:vml"';
const rels = (...r: [string, string, string][]) => '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
  + r.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join('') + '</Relationships>';
const collect = (root: N, type: string, out: N[] = []): N[] => {
  if (root?.type === type) out.push(root);
  for (const c of root?.content ?? []) collect(c, type, out);
  return out;
};
const ZONE_SECT = (ref: string) => `<w:p><w:r><w:t>Body</w:t></w:r></w:p><w:sectPr>${ref}<w:pgSz w:w="11906" w:h="16838"/>`
  + '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="567" w:footer="567"/></w:sectPr>';

// A side-wrapped frame centred on the page or the column keeps the x that centres it:
// a float has no middle, and at x 0 it would sit on the left margin.
it('keeps the x that centres a side-wrapped frame on the column or the page', () => {
  const box = (from: string) => `<w:p><w:r><w:drawing><wp:anchor allowOverlap="1"><wp:positionH relativeFrom="${from}"><wp:align>center</wp:align></wp:positionH>`
    + '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="3600000" cy="360000"/><wp:wrapSquare wrapText="bothSides"/><wp:docPr id="1" name="Box"/>'
    + '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/>'
    + '<wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3600000" cy="360000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr>'
    + '<wps:txbx><w:txbxContent><w:p><w:r><w:t>text</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>'
    + '</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>';
  // A4, 2cm left and 3cm right margin: the page's centre sits 0.5cm right of the column's.
  const sect = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1701" w:bottom="1134" w:left="1134"/></w:sectPr>';
  const boxes = collect(importDocx(docxOf(box('margin') + box('page') + sect)).content, 'textBox');
  expect(boxes.map((b) => b.attrs.wrapOffset)).toEqual([3, 3.5]);
});

// A frame counts from the paragraph its break opens: led ahead of the break, it stood in an
// empty paragraph of its own in the column or on the page before.
it('keeps a frame behind the break that opens its paragraph, opened and saved twice, in both formats', async () => {
  const T = (text: string) => ({ type: 'text', text });
  const box = (wrap: string, wrapOffsetY: number) => ({ type: 'textBox', attrs: { width: 120, height: 40, wrap, wrapOffset: 0, wrapOffsetY }, content: [{ type: 'paragraph', content: [T('in the box')] }] });
  const paras = (kind: string) => [['left', 0], ['right', 0.5], ['topBottom', 0], ['inline', 0]].flatMap(([wrap, y]) => [
    { type: 'paragraph', content: [T('before')] },
    { type: 'paragraph', attrs: { breakBefore: kind, spaceBefore: 12 }, content: [box(wrap as string, y as number), T(`beside ${wrap}`)] }]);
  const content = [{ type: 'columns', attrs: { count: 2, gapCm: 1 }, content: paras('column') }, { type: 'paragraph', content: [T('after')] }, ...paras('page')];
  const shape = (doc: N) => ['paragraph'].flatMap((t) => collect(doc, t)).filter((p) => !/in the box/.test(p.content?.[0]?.text ?? ''))
    .map((p) => [p.attrs?.breakBefore ?? null, ...(p.content ?? []).map((n: N) => n.text ?? `${n.type} ${n.attrs.wrap ?? 'inline'} ${n.attrs.wrapOffsetY ?? 0}`)].join('|'));
  const want = shape({ content });
  for (const ext of ['docx', 'odt']) {
    let doc: N = { type: 'doc', content };
    for (let round = 0; round < 2; round++) {
      doc = ext === 'docx' ? importDocx(await buildDocx(doc)).content : importOdt(await buildOdt(doc)).content;
      expect(shape(doc), `${ext}, round ${round + 1}`).toEqual(want);
    }
  }
  // A break within a paragraph: each part leads its own frames.
  const frame = /<w:r>(?:(?!<w:r>).)*?<w:drawing>.*?<\/w:drawing>.*?<\/w:r>/s.exec(strFromU8(unzipSync(await buildDocx({ type: 'doc', content: [{ type: 'paragraph', content: [box('left', 0), T('x')] }] }))['word/document.xml']))![0];
  const split = importDocx(docxOf(`<w:p><w:r><w:t>one</w:t></w:r><w:r><w:br w:type="page"/></w:r><w:r><w:t>two</w:t></w:r>${frame}</w:p>`)).content;
  expect(shape(split)).toEqual(['|one', 'page|textBox left 0|two']);
});

// A band leads its paragraph whatever its offset counts from, as an edit leads it.
it('leads a band placed from its line, as an edit would', () => {
  const band = (from: string) => `<w:p><w:r><w:t>text before </w:t></w:r><w:r><w:drawing><wp:anchor allowOverlap="1"><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>`
    + `<wp:positionV relativeFrom="${from}"><wp:posOffset>360000</wp:posOffset></wp:positionV><wp:extent cx="3600000" cy="360000"/><wp:wrapTopAndBottom/><wp:docPr id="1" name="Box"/>`
    + '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/>'
    + '<wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3600000" cy="360000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr>'
    + '<wps:txbx><w:txbxContent><w:p><w:r><w:t>box</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>'
    + '</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>';
  const paras = importDocx(docxOf(band('paragraph') + band('line'))).content.content;
  expect(paras.slice(0, 2).map((p: N) => p.content[0].type)).toEqual(['textBox', 'textBox']);
});

// A shape's spPr leaves fill and line to its wps:style theme references; a custom outline
// takes the xfrm's flips.
describe('a DrawingML shape', () => {
  const shape = (xfrm: string, geom: string, txbx: boolean) => `<w:r><w:drawing><wp:anchor behindDoc="0" relativeHeight="1"><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="720000" cy="720000"/><wp:wrapNone/><wp:docPr id="1" name="s"/><a:graphic><a:graphicData uri="x"><wps:wsp><wps:spPr><a:xfrm ${xfrm}><a:off x="0" y="0"/><a:ext cx="720000" cy="720000"/></a:xfrm>${geom}</wps:spPr><wps:style><a:lnRef idx="3"><a:schemeClr val="accent1"><a:shade val="50000"/></a:schemeClr></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef></wps:style>${txbx ? '<wps:txbx><w:txbxContent><w:p/></w:txbxContent></wps:txbx>' : ''}<wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
  const tri = '<a:custGeom><a:pathLst><a:path w="100" h="100"><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="100" y="0"/></a:lnTo><a:lnTo><a:pt x="0" y="60"/></a:lnTo><a:close/></a:path></a:pathLst></a:custGeom>';
  const theme = `<?xml version="1.0"?><a:theme ${NS}><a:themeElements><a:clrScheme><a:accent1><a:srgbClr val="006465"/></a:accent1></a:clrScheme><a:fmtScheme><a:lnStyleLst><a:ln w="6350"/><a:ln w="12700"/><a:ln w="19050"/></a:lnStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
  const boxes = collect(importDocx(docxOf(`<w:p>${shape('', '<a:prstGeom prst="rect"/>', false)}${shape('rot="10800000" flipH="1"', tri, true)}</w:p>`,
    { files: { 'word/theme/theme1.xml': theme } })).content, 'textBox').map((b) => b.attrs);
  it('takes fill and line from its theme references', () => {
    expect(boxes[0]).toMatchObject({ fillColor: '#006465', strokeColor: '#004748', strokeWidthPt: 1.5 });
  });
  it('mirrors a custom outline by its flips', () => {
    expect(boxes[1].rotation).toBe(180);
    expect(boxes[1].shapePath.replace(/\s+/g, ' ')).toMatch(/^M 100 0 L 0 0 L 100 60 Z/);
  });
  // A shape without text goes back without a text body: one would be a line's height plus the
  // insets to a reader growing a box round its text, a 0.08mm rule a thick bar. A text box
  // with text stays one, and a line is no text box.
  it('writes no text body for a shape without text, a text box with text as one', async () => {
    const box = (content: N[], shapeKind?: string) => ({ type: 'textBox', attrs: { width: 302, height: 0.3, fixedHeight: true, fillColor: '#000000', ...(shapeKind ? { shapeKind } : {}) }, content });
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [
      box([{ type: 'paragraph' }]), box([{ type: 'paragraph', content: [{ type: 'text', text: 'In it' }] }]), box([{ type: 'paragraph' }], 'line'),
      box([{ type: 'paragraph' }], 'ellipse'),
    ] }] };
    const xml = strFromU8(unzipSync(await buildDocx(doc as N))['word/document.xml']);
    const shapes = xml.match(/<wps:wsp\b[\s\S]*?<\/wps:wsp>/g)!;
    expect(shapes.map((w) => [/txBox="1"/.test(w), w.includes('<wps:txbx>')])).toEqual([[false, false], [true, true], [false, false], [false, false]]);
    // Read back, each is the box it was.
    const back = collect(importDocx(await buildDocx(doc as N)).content, 'textBox');
    expect(back.map((b) => [b.attrs.shapeKind ?? 'textbox', b.content.map((p: N) => p.content?.[0]?.text ?? '').join('')]))
      .toEqual([['textbox', ''], ['textbox', 'In it'], ['line', ''], ['ellipse', '']]);
  });

  // Word's thin rule: a filled rect 0.08mm high, no text, no insets named (DrawingML's own,
  // 0.254cm and 0.127cm). It keeps its height, fractional, and its insets in both formats,
  // and ODF gets a rectangle: LibreOffice sets no text frame below 0.4mm and adds its padding.
  it('keeps a thin rule without text a thin shape in both formats', async () => {
    const rule = '<w:p><w:r><w:drawing><wp:anchor behindDoc="0" relativeHeight="1" allowOverlap="1"><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>'
      + '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="2880000" cy="2880"/><wp:wrapNone/><wp:docPr id="1" name="Rule"/>'
      + '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2880000" cy="2880"/></a:xfrm>'
      + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:ln><a:noFill/></a:ln></wps:spPr><wps:bodyPr/></wps:wsp>'
      + '</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r><w:r><w:t>Text</w:t></w:r></w:p>';
    const doc = importDocx(docxOf(rule)).content as N;
    const box = collect(doc, 'textBox')[0];
    expect(box.attrs).toMatchObject({ width: 302.36, height: 0.3, fixedHeight: true, fillColor: '#000000', paddingCm: 0.254, paddingTopCm: 0.127, paddingBottomCm: 0.127 });
    const wsp = /<wps:wsp\b[\s\S]*?<\/wps:wsp>/.exec(strFromU8(unzipSync(await buildDocx(doc))['word/document.xml']))![0];
    expect(wsp).not.toMatch(/txBox|<wps:txbx>/);
    expect(wsp).toMatch(/<a:ext cx="28799\d\d" cy="28\d\d"\/>/);
    expect(wsp).toContain('lIns="91440" tIns="45720" rIns="91440" bIns="45720"');
    const content = strFromU8(unzipSync(await buildOdt(doc))['content.xml']);
    expect(content).not.toContain('<draw:frame');
    expect(content).toMatch(/<draw:custom-shape [^>]*svg:height="0\.008cm"/);
    for (const back of await roundTrips(doc)) {
      expect(collect(back, 'textBox').map((b) => [b.attrs.height, b.attrs.fixedHeight, b.attrs.paddingCm, b.attrs.paddingTopCm, b.content.length, b.content[0].content ?? null]))
        .toEqual([[0.3, true, 0.254, 0.127, 1, null]]);
    }
  });

  // VML's v:textbox inset, each side with its unit, Word's 0.1in and 0.05in where it names none.
  it.each(['picture', 'chart'])('keeps the size of a line holding only a %s, in the body and in a text box', async (what) => {
    const chart = { kind: 'pie', stacked: false, title: 'pie', legend: true, categories: ['a', 'b'], series: [{ name: 's', color: '#4472C4', values: [1, 2] }] };
    const frame = { type: 'image', attrs: { src: PIXEL, width: 90, height: 60, wrap: 'inline', ...(what === 'chart' ? { chart } : {}) } };
    const line = { type: 'paragraph', attrs: { fontSize: '36pt' }, content: [frame] };
    const doc = { type: 'doc', content: [line, { type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 200, height: 120, wrap: 'inline' }, content: [line] }] }] };
    for (const back of await roundTrips(doc)) {
      const lines = collect(back, 'paragraph').filter((n) => n.attrs?.fontSize || n.attrs?.markRun);
      expect(lines.map((n) => [n.attrs!.fontSize, n.attrs!.markRun])).toEqual([['36pt', undefined], ['36pt', undefined]]);
    }
  });
  it('reads a VML text box\'s insets, half of its 1pt stroke inside them', () => {
    const vml = (inset: string) => '<w:r><w:pict><v:rect style="position:absolute;width:100pt;height:40pt" fillcolor="#ffffff"><v:textbox'
      + `${inset}><w:txbxContent><w:p><w:r><w:t>x</w:t></w:r></w:p></w:txbxContent></v:textbox></v:rect></w:pict></w:r>`;
    const boxes = collect(importDocx(docxOf(`<w:p>${vml('')}${vml(' inset="0,0,0,0"')}${vml(' inset="2mm,1mm,,3mm"')}</w:p>`)).content, 'textBox');
    expect(boxes.map((b) => [b.attrs.paddingCm, b.attrs.paddingTopCm, b.attrs.paddingBottomCm])).toEqual([
      [0.236, 0.109, 0.109], [0, undefined, undefined], [0.182, 0.082, 0.282]]);
  });
});

// A floating full-page VML background followed by an inline logo: templates put
// backgrounds in the header, and the zone keeps both, the background as a frame.
it('keeps a header’s full-page background as a frame beside the inline logo', () => {
  // A 1x1 PNG, real bytes so the importer's magic-number sniff accepts the media.
  const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC'), (c) => c.charCodeAt(0));
  const res = importDocx(docxOf(ZONE_SECT('<w:headerReference w:type="default" r:id="rId1"/>'), { files: {
    'word/_rels/document.xml.rels': rels(['rId1', 'header', 'header1.xml']),
    'word/header1.xml': `<?xml version="1.0"?><w:hdr ${NS}><w:p>`
      + '<w:r><w:pict><v:shape style="position:absolute;width:595pt;height:842pt;z-index:-1"><v:imagedata r:id="rIdBg"/></v:shape></w:pict></w:r>'
      + '<w:r><w:drawing><wp:inline><wp:extent cx="571500" cy="190500"/><a:blip r:embed="rIdLogo"/></wp:inline></w:drawing></w:r></w:p></w:hdr>',
    'word/_rels/header1.xml.rels': rels(['rIdBg', 'image', 'media/bg.png'], ['rIdLogo', 'image', 'media/logo.png']),
    'word/media/bg.png': PNG,
    'word/media/logo.png': PNG,
  } }));
  const imgs = collect(res.header, 'image');
  expect(imgs).toHaveLength(2);
  const [bg, logo] = imgs;
  expect(bg.attrs.wrap).not.toBe('inline');
  expect(bg.attrs.width).toBeGreaterThan(700);
  expect(logo.attrs.width).toBe(60); // 571500 EMU
  expect(logo.attrs.wrap ?? 'inline').toBe('inline');
  expect([...res.warnings]).not.toContain('Drawings were removed');
});

// A page number anchored in a text box at the right margin, next to the footer's own
// line: the zone keeps the box, and the box its live page number. Its offset below the
// bottom margin's strip counts from the footer's top, which is its paragraph's.
it('keeps a footer text box with a live page number in it', () => {
  const res = importDocx(docxOf(ZONE_SECT('<w:footerReference w:type="default" r:id="rId1"/>'), { files: {
    'word/_rels/document.xml.rels': rels(['rId1', 'footer', 'footer1.xml']),
    'word/footer1.xml': `<?xml version="1.0"?><w:ftr ${NS}><w:p>
      <w:pPr><w:tabs><w:tab w:val="center" w:pos="4513"/><w:tab w:val="left" w:pos="5687"/></w:tabs></w:pPr>
      <w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor>
        <wp:positionH relativeFrom="margin"><wp:posOffset>4968240</wp:posOffset></wp:positionH>
        <wp:positionV relativeFrom="bottomMargin"><wp:posOffset>92710</wp:posOffset></wp:positionV><wp:extent cx="788670" cy="395605"/>
        <a:graphic><a:graphicData><wps:wsp><wps:txbx><w:txbxContent><w:p><w:pPr><w:jc w:val="right"/></w:pPr>
          <w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE  \\* Arabic  \\* MERGEFORMAT </w:instrText></w:r>
          <w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>15</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>
        </w:p></w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic>
      </wp:anchor></w:drawing></mc:Choice></mc:AlternateContent></w:r>
      <w:r><w:t>Annual report</w:t></w:r></w:p></w:ftr>`,
  } }));
  const inline = (res.footer as N)?.content?.[0]?.content ?? [];
  const box = inline.find((n: N) => n.type === 'textBox');
  expect(inline.map((n: N) => n.type === 'text' ? n.text : `<${n.type}>`).join('')).toBe('<textBox>Annual report');
  expect(box.content[0].content).toEqual([{ type: 'pageNumber', attrs: { format: '1' } }]);
  expect(box.content[0].attrs.textAlign).toBe('right');
  expect(box.attrs.wrapOffsetY).toBe(0.26);
  expect([...res.warnings]).not.toContain('Text boxes in headers or footers were flattened to text');
});

// An inline wps shape: the frame's own geometry and line, around the given parts.
const inlineShape = (cNvPr: string, xfrm: string, geom: string, rest: string) => '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="1800000" cy="360000"/><wp:docPr id="1" name="S"/>'
  + `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp>${cNvPr}`
  + `<wps:spPr><a:xfrm${xfrm}><a:off x="0" y="0"/><a:ext cx="1800000" cy="360000"/></a:xfrm><a:prstGeom prst="${geom}"><a:avLst/></a:prstGeom>${rest}`
  + '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';

// Each case reads a property of every text box, then again after both exports.
// A connector flipped across runs from its frame's right edge, so the head at its end
// points left; a head at the start alone is the same line run the other way.
const line = (flip: string, head: string, tail: string) => inlineShape('<wps:cNvCnPr/>', flip, 'straightConnector1',
  `<a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:headEnd type="${head}"/><a:tailEnd type="${tail}"/></a:ln></wps:spPr><wps:bodyPr/></wps:wsp>`);
// A text box without a:spAutoFit keeps its extent and clips what overflows; with it the
// box grows. The top and bottom insets are apart: the text area is the box less each.
const box = (fit: string, ins = '', fill = '') => inlineShape('<wps:cNvSpPr txBox="1"/>', '', 'rect',
  `${fill}</wps:spPr><wps:txbx><w:txbxContent><w:p><w:r><w:t>text</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr${ins}>${fit}</wps:bodyPr></wps:wsp>`);

describe('a text box property through import and both exports', () => {
  it.each([
    ['a line flipped across, or headed at its start', line(' flipH="1"', 'none', 'triangle') + line('', 'triangle', 'none'),
      (b: N) => `${b.attrs.shapeKind} ${b.attrs.flipH ? 'H' : '-'}${b.attrs.flipV ? 'V' : '-'}`, ['lineArrow H-', 'lineArrow HV']],
    ['a box fixed without a:spAutoFit, growing with it', box('<a:noAutofit/>') + box('<a:spAutoFit/>'),
      (b: N) => [!!b.attrs.fixedHeight, !!b.attrs.height], [[true, true], [false, false]]],
    ['a wps or VML rect without text at its extent', inlineShape('<wps:cNvSpPr/>', '', 'rect', '</wps:spPr><wps:bodyPr/></wps:wsp>')
      + '<w:p><w:r><w:pict><v:rect style="width:2cm;height:1cm" fillcolor="#4472c4"/></w:pict></w:r></w:p>',
      (b: N) => [b.attrs.fixedHeight, Math.round(b.attrs.height)], [[true, 38], [true, 38]]],
    ['a box with its own top and bottom inset', box('<a:noAutofit/>', ' tIns="36000" bIns="0"'),
      (b: N) => [b.attrs.paddingTopCm, b.attrs.paddingBottomCm], [[0.1, 0]]],
    ['a gradient fill with transparency', box('', '', '<a:gradFill><a:gsLst>' + ['0', '100000'].map((pos) =>
      `<a:gs pos="${pos}"><a:srgbClr val="FF0000"><a:alpha val="40000"/></a:srgbClr></a:gs>`).join('') + '</a:gsLst><a:lin ang="0"/></a:gradFill>'),
      (b: N) => [b.attrs.fillOpacity, b.attrs.fillGradient?.stops.length], [[0.4, 2]]],
  ])('%s', async (_name, body, pick, want) => {
    // As the editor holds it: every attr the schema defaults filled in.
    const doc = getSchema(extensions).nodeFromJSON(importDocx(docxOf(body)).content).toJSON();
    expect(collect(doc, 'textBox').map(pick)).toEqual(want);
    const [docx, odt] = await roundTrips(doc);
    expect(collect(docx, 'textBox').map(pick), 'DOCX').toEqual(want);
    expect(collect(odt, 'textBox').map(pick), 'ODT').toEqual(want);
  });
});

// A header's or footer's box is never measured, so whether it still fits its text or is cut
// off at its height has to follow from the file; a least height its text passes grows too.
it('keeps a box growing with its text, or fixed, in header, footer and cell', async () => {
  const lines = (fit: string) => box(fit).replace(/<w:p><w:r><w:t>text<\/w:t><\/w:r><\/w:p>/, '$&$&$&');
  const read = (d: N) => collect(d, 'textBox').map((b) => [!!b.attrs.fixedHeight, !!b.attrs.height]);
  const zone = lines('<a:spAutoFit/>') + lines('<a:noAutofit/>');
  const src = importDocx(docxOf(`<w:tbl><w:tblGrid><w:gridCol w:w="9000"/></w:tblGrid><w:tr><w:tc>${zone}</w:tc></w:tr></w:tbl>`
    + ZONE_SECT('<w:headerReference w:type="default" r:id="rIdH"/><w:footerReference w:type="default" r:id="rIdF"/>'), { files: {
    'word/_rels/document.xml.rels': rels(['rIdH', 'header', 'header1.xml'], ['rIdF', 'footer', 'footer1.xml']),
    'word/header1.xml': `<?xml version="1.0"?><w:hdr ${NS}>${zone}</w:hdr>`,
    'word/footer1.xml': `<?xml version="1.0"?><w:ftr ${NS}>${zone}</w:ftr>`,
  } }));
  const want = [[false, false], [true, true]];
  const args = [undefined, 'portrait', { ...EMPTY_HF_SET, header: src.header, footer: src.footer, pageCount: 1 }] as const;
  for (const res of [src, importDocx(await buildDocx(src.content as N, ...args as N)), importOdt(await buildOdt(src.content as N, ...args as N))]) {
    expect([read(res.content), read(res.header), read(res.footer)]).toEqual([want, want, want]);
  }
  const least = (height: number) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 200, height },
    content: Array(3).fill({ type: 'paragraph', content: [{ type: 'text', text: 'line' }] }) }] }] });
  const saved = async (height: number) => read(importDocx(await buildDocx({ type: 'doc', content: [{ type: 'paragraph' }] } as N, undefined, 'portrait',
    { ...EMPTY_HF_SET, header: least(height), pageCount: 1 } as N)).header);
  expect([await saved(24), await saved(200)]).toEqual([[[false, false]], [[true, true]]]);
});

// The page draws text on one side of a frame; the file keeps the sides it names, with the
// same gap on both, until the user picks a wrap.
it('keeps the sides a file lets text take beside a frame', async () => {
  const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC'), (c) => c.charCodeAt(0));
  const ext = '<a:off x="0" y="0"/><a:ext cx="1800000" cy="360000"/>';
  const shape = '<a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm>' + ext
    + '</a:xfrm><a:prstGeom prst="rect"/></wps:spPr><wps:txbx><w:txbxContent><w:p><w:r><w:t>text</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData>';
  const pic = '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">'
    + `<pic:blipFill><a:blip r:embed="rIdImg"/></pic:blipFill><pic:spPr><a:xfrm>${ext}</a:xfrm></pic:spPr></pic:pic></a:graphicData>`;
  const anchor = (wrap: string, graphic: string) => '<w:p><w:r><w:drawing><wp:anchor distL="72000" distR="72000" allowOverlap="1"><wp:positionH relativeFrom="margin"><wp:posOffset>900000</wp:posOffset></wp:positionH>'
    + `<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="1800000" cy="360000"/>${wrap}<wp:docPr id="1" name="F"/>`
    + `<a:graphic>${graphic}</a:graphic></wp:anchor></w:drawing></w:r></w:p>`;
  const vml = '<w:p><w:r><w:pict><v:rect style="position:absolute;margin-left:72pt;width:144pt;height:36pt" fillcolor="red"><w10:wrap xmlns:w10="urn:schemas-microsoft-com:office:word" type="square" side="largest"/></v:rect></w:pict></w:r></w:p>';
  const body = [['Square', 'bothSides'], ['Tight', 'largest'], ['Through', 'right'], ['Tight', 'left']]
    .flatMap(([kind, side]) => [shape, pic].map((g) => anchor(`<wp:wrap${kind} wrapText="${side}"/>`, g))).join('') + vml;
  const files = { 'word/_rels/document.xml.rels': rels(['rIdImg', 'image', 'media/image1.png']), 'word/media/image1.png': png };
  const doc = getSchema(extensions).nodeFromJSON(importDocx(docxOf(body, { files })).content).toJSON();
  const frames = (d: N) => ['textBox', 'image'].map((type) => collect(d, type).map((n) => [n.attrs.wrap, n.attrs.wrapSide ?? null]));
  const sides = [['left', 'both'], ['left', 'largest'], ['left', null], ['right', null]];
  const want = [[...sides, ['left', 'largest']], sides];
  expect(frames(doc)).toEqual(want);
  const [docx, odt] = await Promise.all([buildDocx(doc), buildOdt(doc)]);
  expect(frames(importDocx(docx).content)).toEqual(want);
  expect(frames(importOdt(odt).content)).toEqual(want);
  const xml = strFromU8(unzipSync(docx)['word/document.xml']);
  expect(xml.match(/wrapText="\w+"/g)?.map((m) => m.slice(10, -1))).toEqual(['bothSides', 'bothSides', 'largest', 'largest', 'right', 'right', 'left', 'left', 'largest']);
  expect(xml.match(/<wp:anchor[^>]*distL="72000" distR="72000"/g)).toHaveLength(8);
  const odf = strFromU8(unzipSync(odt)['content.xml']);
  expect([...odf.matchAll(/style:wrap="(\w+)"/g)].map((m) => m[1]).sort()).toEqual(['biggest', 'biggest', 'biggest', 'left', 'left', 'parallel', 'parallel', 'right', 'right']);
  expect(droppedFrameAttrs('left', false, 'left')).toMatchObject({ wrapSide: null });
});

// An embedded OLE object (spreadsheet, drawing, old equation) keeps its preview picture at its
// place and size wherever it sits, and the import says the object itself became a picture.
describe('an embedded object', () => {
  const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC'), (c) => c.charCodeAt(0));
  const files = (extra: Record<string, string> = {}) => ({
    'word/_rels/document.xml.rels': rels(['rIdImg', 'image', 'media/image1.png'], ['rIdOle', 'oleObject', 'embeddings/oleObject1.bin'], ['rIdH', 'header', 'header1.xml']),
    'word/_rels/header1.xml.rels': rels(['rIdImg', 'image', 'media/image1.png']),
    'word/media/image1.png': PNG,
    ...extra,
  });
  const object = (style = 'width:144pt;height:72pt', inner = '<v:imagedata r:id="rIdImg" o:title=""/>', ole = 'Type="Embed" ProgID="Excel.Sheet.12"') =>
    '<w:object w:dxaOrig="2880" w:dyaOrig="1440"><v:shapetype id="_x0000_t75" coordsize="21600,21600" o:spt="75"><v:stroke joinstyle="miter"/></v:shapetype>'
    + `<v:shape id="_x0000_i1025" type="#_x0000_t75" style="${style}" o:ole="">${inner}</v:shape>`
    + `<o:OLEObject ${ole} ShapeID="_x0000_i1025" DrawAspect="Content" ObjectID="_1" r:id="rIdOle"/></w:object>`;
  const wpsBox = (inner: string) => '<w:drawing><wp:anchor allowOverlap="1" behindDoc="0" relativeHeight="1"><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>'
    + '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="3600000" cy="1800000"/><wp:wrapNone/><wp:docPr id="1" name="Box"/>'
    + '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/>'
    + '<wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3600000" cy="1800000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr>'
    + `<wps:txbx><w:txbxContent>${inner}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing>`;
  const para = (run: string) => `<w:p><w:r><w:t xml:space="preserve">before </w:t></w:r><w:r>${run}</w:r><w:r><w:t xml:space="preserve"> after</w:t></w:r></w:p>`;
  const read = (body: string, extra?: Record<string, string>) => importDocx(docxOf(body, { files: files(extra) }));
  const imgs = (n: N) => collect(n, 'image').map((i) => [i.attrs.src.startsWith('data:image/png'), i.attrs.width, i.attrs.height, i.attrs.wrap ?? 'inline']);
  const warned = (res: { warnings: Iterable<string> }) => [...res.warnings].some((w) => w.startsWith('Embedded objects'));

  it.each([
    ['in-line in its paragraph', para(object()), [[true, 192, 96, 'inline']]],
    ['floating where its shape is placed', para(object('position:absolute;margin-left:0;margin-top:0;width:144pt;height:72pt;z-index:1;mso-position-horizontal-relative:text;mso-position-vertical-relative:text')),
      [[true, 192, 96, 'through']]],
    ['in a table cell', `<w:tbl><w:tr><w:tc>${para(object())}</w:tc></w:tr></w:tbl>`, [[true, 192, 96, 'inline']]],
    ['as the fallback of alternate content', para(`<mc:AlternateContent><mc:Choice Requires="w14"><w:unknown/></mc:Choice><mc:Fallback>${object()}</mc:Fallback></mc:AlternateContent>`),
      [[true, 192, 96, 'inline']]],
    ['without a picture, as a placeholder of its size', para(object('width:144pt;height:72pt', '')), [[false, 192, 96, 'inline']]],
    ['with its picture named by o:relid', para(object(undefined, '<v:imagedata o:relid="rIdImg" o:title=""/>')), [[true, 192, 96, 'inline']]],
    ['as the result of its EMBED field', '<w:p><w:r><w:t xml:space="preserve">before </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> EMBED Excel.Sheet.12 </w:instrText></w:r>'
      + `<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r>${object()}</w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t xml:space="preserve"> after</w:t></w:r></w:p>`, [[true, 192, 96, 'inline']]],
    ['linked rather than embedded, of any program', para(object(undefined, undefined, 'Type="Link" ProgID="Word.Picture.8" UpdateMode="Always"')), [[true, 192, 96, 'inline']]],
    // Pure wrappers around runs, rows or blocks hold their content, never hide it.
    ['inside custom XML markup', `<w:customXml w:element="b"><w:customXmlPr/>${para(`</w:r><w:customXml w:element="i"><w:r>${object()}</w:r></w:customXml><w:r>`)}</w:customXml>`, [[true, 192, 96, 'inline']]],
    ['inside a bidirectional embedding', para(`</w:r><w:dir w:val="rtl"><w:bdo w:val="ltr"><w:r>${object()}</w:r></w:bdo></w:dir><w:r>`), [[true, 192, 96, 'inline']]],
    ['in a text box', para(wpsBox(para(object()))), [[true, 192, 96, 'inline']]],
    ['in a VML text box, which stays a text box', para(`<w:pict><v:rect style="width:200pt;height:100pt"><v:textbox><w:txbxContent>${para(object())}</w:txbxContent></v:textbox></v:rect></w:pict>`),
      [[true, 192, 96, 'inline']]],
  ])('%s', async (_name, body, want) => {
    const res = read(body);
    expect(imgs(res.content)).toEqual(want);
    expect(collect(res.content, 'text').map((t) => t.text).join('')).toContain('before  after');
    expect(warned(res)).toBe(true);
    expect([...res.warnings]).not.toContain('Drawings were removed');
    // The picture is what saves, in both formats; an SVG placeholder needs a canvas for DOCX,
    // which the test suite lacks.
    const size = (l: N[]) => l.map(([png, w, h]) => [png, w, h]);
    const [docx, odt] = await roundTrips(res.content);
    expect(size(imgs(odt))).toEqual(size(want));
    expect(size(imgs(docx))).toEqual(size(want.filter(([png]) => png)));
  });

  it('in a header', () => {
    const res = read(ZONE_SECT('<w:headerReference w:type="default" r:id="rIdH"/>'), {
      'word/header1.xml': `<?xml version="1.0"?><w:hdr ${NS} xmlns:o="urn:schemas-microsoft-com:office:office"><w:p><w:r>${object()}</w:r></w:p></w:hdr>`,
    });
    expect(imgs(res.header)).toEqual([[true, 192, 96, 'inline']]);
    expect(warned(res)).toBe(true);
  });

  // An old formula's preview is a WMF: decoded before the import, it is the picture.
  it('shows a formula object’s metafile preview', async () => {
    const w = (...ws: number[]) => ws.flatMap((v) => [v & 0xff, (v >> 8) & 0xff]);
    const wmf = new Uint8Array([0xd7, 0xcd, 0xc6, 0x9a, ...w(0, 0, 0, 2880, 1440, 1440, 0, 0, 0), ...w(1, 9, 0x300, 0, 0, 0, 0, 0, 0),
      ...w(4 + 3, 0, 0x0521, 2, 0x3d78, 20, 10), ...w(3, 0, 0)]);   // TEXTOUT "x=" at (10, 20), EOF
    const bytes = docxOf(para(object().replace('Excel.Sheet.12', 'Equation.3')), { files: {
      ...files(), 'word/_rels/document.xml.rels': rels(['rIdImg', 'image', 'media/image1.wmf'], ['rIdOle', 'oleObject', 'embeddings/oleObject1.bin']),
      'word/media/image1.wmf': wmf,
    } });
    const res = importDocx(bytes, await convertUnsupportedImages(bytes));
    const [img] = collect(res.content, 'image');
    expect(img.attrs.src).toMatch(/^data:image\/svg\+xml/);
    expect(decodeURIComponent(img.attrs.src)).toContain('>x=</text>');
    expect([img.attrs.width, img.attrs.height]).toEqual([192, 96]);
  });

  // ODT's draw:object / draw:object-ole frame, with or without its replacement picture.
  it.each([
    ['object-ole', '<draw:image xlink:href="./ObjectReplacements/Object 1"/>', true],
    ['object', '', false],
  ])('in ODT, a draw:%s frame', (el, replacement, picture) => {
    const odt = zipSync({
      mimetype: strToU8('application/vnd.oasis.opendocument.text'),
      'ObjectReplacements/Object 1': PNG,
      'content.xml': strToU8('<?xml version="1.0"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"'
        + ' xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"'
        + ' xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"><office:body><office:text>'
        + '<text:p>before <draw:frame text:anchor-type="as-char" svg:width="5.08cm" svg:height="2.54cm">'
        + `<draw:${el} xlink:href="./Object 1"/>${replacement}</draw:frame> after</text:p></office:text></office:body></office:document-content>`),
    });
    const res = importOdt(odt);
    expect(imgs(res.content)).toEqual([[picture, 192, 96, 'inline']]);
    expect(warned(res)).toBe(true);
    expect([...res.warnings]).not.toContain('Drawings were removed');
  });

  // The object goes back into its own format with the picture, so a double click opens it again.
  const XLSX = strFromU8(zipSync({ 'xl/workbook.xml': strToU8('<workbook/>') }), true);
  const OLE_BIN = '\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1 equation data';
  const withPart = (target: string, data: string, external = false) => ({
    'word/_rels/document.xml.rels': rels(['rIdImg', 'image', 'media/image1.png'], ['rIdOle', 'oleObject', target], ['rIdH', 'header', 'header1.xml']).replace(external ? `"${target}"` : /$^/, `"${target}" TargetMode="External"`),
    'word/_rels/header1.xml.rels': rels(['rIdImg', 'image', 'media/image1.png'], ['rIdOle', 'oleObject', target]),
    ...(external ? {} : { [target.startsWith('..') ? target.replace(/^(\.\.\/)+/, '') : `word/${target}`]: Uint8Array.from(data, (c) => c.charCodeAt(0)) }),
  }) as Record<string, any>;
  const editor = (d: N) => getSchema(extensions).nodeFromJSON(d).toJSON();
  const objectsOf = (bytes: Uint8Array) => {
    const zip = unzipSync(bytes), out: N[] = [];
    for (const part of Object.keys(zip).filter((p) => /^word\/\w+\.xml$/.test(p))) {
      const xml = strFromU8(zip[part]), rel = zip[part.replace('word/', 'word/_rels/') + '.rels'];
      for (const [o] of xml.matchAll(/<w:object\b[\s\S]*?<\/w:object>/g)) {
        const at = (re: RegExp) => re.exec(o)?.[1];
        const targetOf = (id?: string) => new RegExp(`<Relationship [^>]*Id="${id}"[^>]*>`).exec(strFromU8(rel))?.[0] ?? '';
        const r = targetOf(at(/<o:OLEObject[^>]* r:id="(\w+)"/)), target = /Target="([^"]+)"/.exec(r)?.[1] ?? '';
        const image = /Target="([^"]+)"/.exec(targetOf(at(/<v:imagedata[^>]* r:id="(\w+)"/)))?.[1];
        out.push({ progId: at(/ProgID="([^"]+)"/), style: at(/<v:shape [^>]*style="([^"]+)"/), type: /Type="[^"]*\/(\w+)"/.exec(r)?.[1], target, external: r.includes('External'), picture: !!zip[`word/${image}`],
          shape: at(/<v:shape id="(\w+)"/) === at(/ShapeID="(\w+)"/) ? at(/ShapeID="(\w+)"/) : null, id: at(/ObjectID="(\w+)"/),
          data: zip[`word/${target}`] && strFromU8(zip[`word/${target}`], true), typed: strFromU8(zip['[Content_Types].xml']).includes(`PartName="/word/${target}"`), orig: at(/w:dxaOrig="(\d+)"/), o });
      }
    }
    return out;
  };
  const FLOAT = 'position:absolute;margin-left:36pt;margin-top:12pt;width:144pt;height:72pt;z-index:1;mso-position-horizontal-relative:page;mso-position-vertical-relative:text';
  const LINK = 'Type="Link" ProgID="Excel.Sheet.12" UpdateMode="OnCall"', LOCAL = 'file:///C:\\data\\a.xlsx';

  it.each<[string, string, Record<string, any>, N]>([
    ['a workbook', para(object()), withPart('embeddings/book.xlsx', XLSX), { type: 'package', data: XLSX, target: 'embeddings/book.xlsx' }],
    ['an old equation', para(object(undefined, undefined, 'Type="Embed" ProgID="Equation.3"')), withPart('embeddings/oleObject1.bin', OLE_BIN), { type: 'oleObject', data: OLE_BIN, progId: 'Equation.3' }],
    ['a floating one', para(object(FLOAT)), withPart('embeddings/book.xlsx', XLSX), { data: XLSX, floats: true }],
    ['one in a w:pict', para(object().replace(/w:object[^>]*>/g, (t) => (t.startsWith('w:object ') ? 'w:pict>' : 'w:pict>'))), withPart('embeddings/book.xlsx', XLSX), { data: XLSX, orig: undefined }],
    ['one in a cell', `<w:tbl><w:tr><w:tc>${para(object())}</w:tc></w:tr></w:tbl>`, withPart('embeddings/book.xlsx', XLSX), { data: XLSX }],
    ['one in a text box', para(wpsBox(para(object()))), withPart('embeddings/book.xlsx', XLSX), { data: XLSX }],
    ['a link to a file', para(object(undefined, undefined, LINK)), withPart(LOCAL, '', true), { type: 'oleObject', external: true, target: LOCAL }],
    ['a part named outside the package', para(object()), withPart('../../../evil dir/a b.bin', OLE_BIN), { data: OLE_BIN, target: 'embeddings/a_b.bin' }],
  ])('keeps %s through two saves', async (_name, body, parts, want) => {
    let bytes = docxOf(body, { files: { ...files(), ...parts } });
    for (let save = 0; save < 2; save++) {
      const res = importDocx(bytes);
      expect(warned(res)).toBe(false);
      bytes = await buildDocx(editor(res.content));
      const [got, ...more] = objectsOf(bytes);
      const { floats, ...rest } = want;
      expect(more).toEqual([]);
      expect(got).toMatchObject({ progId: 'Excel.Sheet.12', picture: true, orig: '2880', typed: !want.external, external: false, ...rest });
      expect(got.shape).toBeTruthy();
      expect(got.style).toContain('width:144pt;height:72pt');
      if (floats) expect(got.style).toMatch(/margin-left:-36pt;margin-top:1[12][.\d]*pt.*horizontal-relative:margin/);
      if (hasXmllint) expect(validateDocx(unzipSync(bytes))).toEqual([]);
    }
  });

  it.each<[string, string, Record<string, any>]>([
    ['with macros', object(), withPart('embeddings/book.xlsm', strFromU8(zipSync({ 'xl/vbaProject.bin': strToU8('x') }), true))],
    ['with macros in a compound file', object(), withPart('embeddings/a.bin', `${OLE_BIN}${[...'_VBA_PROJECT'].join('\0')}\0`)],
    ['linked to the web', object(undefined, undefined, LINK), withPart('https://example.com/a.xlsx', '', true)],
    ['whose part is missing', object(), {}],
  ])('leaves out an object %s and says so', async (_name, body, parts) => {
    const res = importDocx(docxOf(para(body), { files: { ...files(), ...parts } }));
    expect(warned(res)).toBe(true);
    expect(imgs(res.content)).toEqual([[true, 192, 96, 'inline']]);
    expect(objectsOf(await buildDocx(editor(res.content)))).toEqual([]);
  });

  it('follows what the user does to the picture', async () => {
    const parts = { ...files(), ...withPart('embeddings/book.xlsx', XLSX) };
    const read = () => editor(importDocx(docxOf(para(object()), { files: parts })).content);
    const saved = async (change: (img: N, doc: N) => void) => {
      const doc = read();
      change(collect(doc, 'image')[0], doc);
      return { objects: objectsOf(await buildDocx(doc)), losses: ['docx', 'odt'].map((f) => formatLosses(doc as never, f)), parts: Object.keys(unzipSync(await buildDocx(doc))).filter((p) => p.includes('embeddings')) };
    };
    expect((await saved((i) => { i.attrs.width = 96; i.attrs.height = 48; i.attrs.rotation = 90; i.attrs.flipH = true; i.attrs.colorMode = 'greyscale'; })))
      .toMatchObject({ objects: [{ style: 'width:72pt;height:36pt;rotation:90;flip:x', data: XLSX }], losses: [[], ['objects']] });
    const two = await saved((_i, d) => { d.content.push(JSON.parse(JSON.stringify(d.content[0]))); });
    expect(two.objects.map((o) => o.data)).toEqual([XLSX, XLSX]);
    for (const k of ['shape', 'id', 'target']) expect(new Set(two.objects.map((o) => o[k])).size).toBe(2);
    for (const attrs of [{ crop: { l: 0.2, t: 0, r: 0, b: 0 } }, { shadow: { x: 3, y: 3, blur: 0, color: '#808080', opacity: 1 } }]) {
      expect(await saved((i) => Object.assign(i.attrs, attrs))).toMatchObject({ objects: [], parts: [], losses: [['objects'], ['objects']] });
    }
    expect(await saved((_i, d) => { d.content.splice(0, 1, { type: 'paragraph' }); })).toMatchObject({ objects: [], parts: [], losses: [[], []] });
    // The attribute also arrives by clipboard and session: names of another making are refused.
    const forged = (over: N) => saved((i) => { i.attrs.object = { ...i.attrs.object, ...over }; });
    for (const path of ['word/document.xml', 'word/embeddings/../document.xml', '/etc/x.bin']) {
      expect((await forged({ parts: [{ path, type: 'a/b', data: 'AAAA' }] })).objects).toEqual([]);
    }
  });

  it('keeps an imported crop, and drops the object once the crop changes', async () => {
    const cropped = object(undefined, '<v:imagedata r:id="rIdImg" cropleft="16384f" o:title=""/>');
    const doc = editor(importDocx(docxOf(para(cropped), { files: { ...files(), ...withPart('embeddings/book.xlsx', XLSX) } })).content);
    expect(objectsOf(await buildDocx(doc))[0].o).toContain('cropleft="16384f"');
    collect(doc, 'image')[0].attrs.crop = null;
    expect(objectsOf(await buildDocx(doc))).toEqual([]);
  });

  it('keeps one in a header', async () => {
    const res = importDocx(docxOf(ZONE_SECT('<w:headerReference w:type="default" r:id="rIdH"/>'), { files: { ...files(), ...withPart('embeddings/book.xlsx', XLSX),
      'word/header1.xml': `<?xml version="1.0"?><w:hdr ${NS} xmlns:o="urn:schemas-microsoft-com:office:office"><w:p><w:r>${object()}</w:r></w:p></w:hdr>` } }));
    expect(warned(res)).toBe(false);
    expect(objectsOf(await buildDocx(res.content, undefined, 'portrait', { ...EMPTY_HF_SET, header: res.header } as never))).toMatchObject([{ data: XLSX, picture: true }]);
  });

  it.each([['kept', {}, false], ['with macros left out', { 'Object 1/Basic/Standard/Module1.xml': strToU8('<x/>') }, true]])('in ODT, a spreadsheet is %s', async (_n, extra, lost) => {
    const NSO = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"'
      + ' xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"';
    const SHEET = '<office:document-content><office:body><office:spreadsheet/></office:body></office:document-content>', TYPE = 'application/vnd.oasis.opendocument.spreadsheet';
    let bytes = zipSync({
      mimetype: strToU8('application/vnd.oasis.opendocument.text'), 'ObjectReplacements/Object 1': PNG, 'Object 1/content.xml': strToU8(SHEET), ...extra,
      'META-INF/manifest.xml': strToU8(`<manifest:manifest><manifest:file-entry manifest:full-path="Object 1/" manifest:media-type="${TYPE}"/></manifest:manifest>`),
      'content.xml': strToU8(`<?xml version="1.0"?><office:document-content ${NSO}><office:body><office:text><text:p>a<draw:frame text:anchor-type="as-char" svg:width="5.08cm" svg:height="2.54cm">`
        + '<draw:object xlink:href="./Object 1"/><draw:image xlink:href="./ObjectReplacements/Object 1"/></draw:frame></text:p></office:text></office:body></office:document-content>'),
    });
    for (let save = 0; save < (lost ? 1 : 2); save++) {
      const res = importOdt(bytes);
      expect(warned(res)).toBe(lost);
      bytes = await buildOdt(editor(res.content));
      const zip = unzipSync(bytes);
      expect(strFromU8(zip['content.xml']).includes('<draw:object ')).toBe(!lost);
      if (!lost) expect([strFromU8(zip['Object 1/content.xml']), strFromU8(zip['META-INF/manifest.xml']).includes(`"Object 1/" manifest:media-type="${TYPE}"`)]).toEqual([SHEET, true]);
      expect(formatLosses(res.content as never, 'docx')).toEqual(lost ? [] : ['objects']);
    }
  });

  // A VML picture whose preview the browser cannot show still holds its place.
  it('keeps an unreadable VML picture as a placeholder of its size', () => {
    const res = read(para('<w:pict><v:shape style="width:144pt;height:72pt"><v:imagedata r:id="rIdBad"/></v:shape></w:pict>'), {
      'word/_rels/document.xml.rels': rels(['rIdBad', 'image', 'media/image2.xyz']),
      'word/media/image2.xyz': 'not a picture',
    });
    expect(imgs(res.content)).toEqual([[false, 192, 96, 'inline']]);
  });
});

// A paragraph frame (w:framePr: a letterhead's logo, an address block) is read as the
// paragraph's attributes and written back as they came, wherever the paragraph is.
describe('paragraph frames', () => {
  const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC'), (c) => c.charCodeAt(0));
  const LOGO = { hSpace: '141', wrap: 'around', vAnchor: 'text', hAnchor: 'page', x: '7000', y: '1' };
  const SIZED = { w: '2835', h: '567', hRule: 'exact', vSpace: '57', wrap: 'notBeside', hAnchor: 'margin', vAnchor: 'page', xAlign: 'right', yAlign: 'top', anchorLock: '1' };
  const CELL = { wrap: 'around', hAnchor: 'text', vAnchor: 'text', x: '113', y: '57' };
  const framePr = (f: Record<string, string>) => `<w:framePr ${Object.entries(f).map(([k, v]) => `w:${k}="${v}"`).join(' ')}/>`;
  const p = (f: Record<string, string> | null, inner: string) => `<w:p>${f ? `<w:pPr><w:pStyle w:val="Normal"/>${framePr(f)}<w:jc w:val="left"/></w:pPr>` : ''}${inner}</w:p>`;
  const text = (t: string) => `<w:r><w:t>${t}</w:t></w:r>`;
  const pic = '<w:r><w:drawing><wp:inline><wp:extent cx="2160000" cy="648000"/><wp:docPr id="1" name="Logo"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
    + '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:blipFill><a:blip r:embed="rIdLogo"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
  const body = p(SIZED, text('Framed body text')) + p(null, text('After it'))
    + `<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc>${p(CELL, text('Framed cell'))}</w:tc></w:tr></w:tbl>`
    + '<w:sectPr><w:headerReference w:type="default" r:id="rIdH"/><w:footerReference w:type="default" r:id="rIdF"/><w:pgSz w:w="11906" w:h="16838"/>'
    + '<w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708"/></w:sectPr>';
  const bytes = docxOf(body, { files: {
    'word/_rels/document.xml.rels': rels(['rIdH', 'header', 'header1.xml'], ['rIdF', 'footer', 'footer1.xml']),
    'word/header1.xml': `<?xml version="1.0"?><w:hdr ${NS}>${p(LOGO, pic)}${p(null, text('Sample Street 1'))}</w:hdr>`,
    'word/_rels/header1.xml.rels': rels(['rIdLogo', 'image', 'media/logo.png']),
    'word/footer1.xml': `<?xml version="1.0"?><w:ftr ${NS}>${p(LOGO, text('Framed footer text'))}</w:ftr>`,
    'word/media/logo.png': PNG,
  } });
  // Each paragraph's text (a picture as <image>) with its frame, through cells.
  const frames = (d: N): [string, unknown][] => collect(d, 'paragraph').map((n) => [(n.content ?? []).map((c: N) => c.text ?? `<${c.type}>`).join(''), n.attrs?.framePr ?? null]);
  const want = { header: [['<image>', LOGO], ['Sample Street 1', null]], footer: [['Framed footer text', LOGO]],
    body: [['Framed body text', SIZED], ['After it', null], ['Framed cell', CELL]] };

  it('reads and writes them back in header, footer, body and table cell', async () => {
    const res = importDocx(bytes);
    const read = { header: frames(res.header), footer: frames(res.footer), body: frames(res.content) };
    expect(read).toEqual(want);
    const out = unzipSync(await buildDocx(res.content as N, undefined, 'portrait', { ...EMPTY_HF_SET, header: res.header, footer: res.footer, pageCount: 1 } as N));
    const back = importDocx(zipSync(out));
    expect({ header: frames(back.header), footer: frames(back.footer), body: frames(back.content) }).toEqual(want);
    // In w:pPr after the keeps and before w:spacing and w:jc, as CT_PPrBase orders them.
    for (const part of ['word/document.xml', 'word/header1.xml', 'word/footer1.xml']) {
      const xml = strFromU8(out[part]);
      expect(xml.match(/<w:pPr>(?:(?!<\/w:pPr>)[\s\S])*<w:framePr/g)?.length).toBe(part === 'word/document.xml' ? 2 : 1);
      for (const pPr of xml.match(/<w:pPr>(?:(?!<\/w:pPr>)[\s\S])*<w:framePr[\s\S]*?<\/w:pPr>/g) ?? []) {
        const order = [...pPr.matchAll(/<w:(\w+)/g)].map((m) => m[1]).filter((n) => n !== 'pPr');
        const at = order.indexOf('framePr');
        expect(order.slice(at + 1).some((n) => ['pStyle', 'keepNext', 'keepLines', 'pageBreakBefore'].includes(n)), `${part}: ${order}`).toBe(false);
        expect(order.slice(0, at).some((n) => ['spacing', 'ind', 'jc', 'rPr', 'widowControl', 'numPr', 'tabs'].includes(n)), `${part}: ${order}`).toBe(false);
      }
      expect(xml).not.toMatch(/[\uE000-\uF8FF]/);
    }
    if (hasXmllint) expect(validateDocx(out).join('\n\n')).toBe('');
  });

  it('keeps the frame text and picture through ODT, which has no paragraph frame', async () => {
    const res = importDocx(bytes);
    const [, odt] = await roundTrips(res.content as N);
    expect(frames(odt).map(([t]) => t)).toEqual(want.body.map(([t]) => t));
    const header = importOdt(await buildOdt({ type: 'doc', content: [{ type: 'paragraph' }] } as N, undefined, 'portrait', { ...EMPTY_HF_SET, header: res.header, pageCount: 1 } as N)).header;
    expect(frames(header).map(([t]) => t)).toEqual(want.header.map(([t]) => t));
  });

  // A header's frame is drawn out of the flow, on the side its place leaves the text: from
  // its x without a width, against its right edge with one; a continuation stacks under
  // the frame it continues, a frame placed from the page after text lies over it.
  it('places a header frame by its anchor, width and wrap', () => {
    const geo = { pageW: 793.7, pageH: 1122.5, left: 94.47, right: 94.47, top: 94.47, bottom: 94.47 };
    const at = (f: Record<string, string>, o: { cont?: boolean; lead?: boolean } = {}) =>
      framePlacement(f, { cont: !!o.cont, lead: o.lead ?? true, geo });
    const cases: [Record<string, string>, { cont?: boolean; lead?: boolean }, string, Record<string, string | RegExp>][] = [
      [LOGO, {}, 'span', { float: 'right', 'margin-left': '9.4px', width: /^calc\(100% - \(\(0px - var\(--hf-page-x, 94\.47px\)\) \+ 466\.67px\)\)$/ }],
      [{ ...LOGO, x: '1700' }, {}, 'left', { float: 'left', 'margin-right': '9.4px', width: 'max-content' }],
      [{ w: '3000', xAlign: 'right', wrap: 'around' }, {}, 'right', { float: 'right', width: '200px', 'margin-right': 'calc(100% - (0px + 100%))' }],
      [{ w: '3000', x: '0', wrap: 'around' }, { cont: true }, 'left', { clear: 'left', 'margin-top': '0px' }],
      [SIZED, {}, 'line', { width: '189px', height: '37.8px', 'margin-left': 'calc(0px + 100% - 189px)', 'margin-bottom': '3.8px' }],
      [{ ...LOGO, wrap: 'through' }, {}, 'over', { position: 'absolute', left: /466\.67px/ }],
      [{ ...LOGO, vAnchor: 'page', y: '1500' }, {}, 'span', { 'margin-top': 'calc((0px - var(--hf-page-y, 0px)) + 100px)' }],
      [{ ...LOGO, vAnchor: 'page', y: '1500' }, { lead: false }, 'over', { top: 'calc((0px - var(--hf-page-y, 0px)) + 100px)' }],
      [{ ...LOGO, vAnchor: 'margin', yAlign: 'bottom' }, {}, 'over', { translate: '0 -100%' }],
      [{ wrap: 'auto', hAnchor: 'text', y: '1' }, {}, 'left', { 'margin-top': 'calc((var(--hf-margin-t, 94.47px) + (0px - var(--hf-page-y, 0px))) + 0.07px)' }],
    ];
    for (const [f, o, mode, style] of cases) {
      const got = at(f, o)!;
      expect(got.mode, JSON.stringify(f)).toBe(mode);
      for (const [k, v] of Object.entries(style)) expect(got.style[k], `${JSON.stringify(f)} ${k}`).toMatch(typeof v === 'string' ? new RegExp(`^${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) : v);
    }
    expect(at({ dropCap: 'drop', lines: '3' })).toBeNull();
    // In line with the text it is a paragraph as wide as the zone's column.
    expect(at({ wrap: 'auto', vAnchor: 'margin', yAlign: 'inline' })).toBeNull();
    // Placed from the margin (or naming no anchor), a frame keeps its room in the zone's flow.
    expect([undefined, 'margin', 'text', 'page'].map((vAnchor) => at({ wrap: 'auto', y: '1', ...(vAnchor ? { vAnchor } : {}) })!.room))
      .toEqual([true, true, false, false]);
  });

  // Enter carries the frame on, as both word processors keep a paragraph property; a copy keeps it too.
  it('carries the frame to the paragraph Enter opens and through the clipboard HTML', () => {
    const e = open({ type: 'doc', content: [{ type: 'paragraph', attrs: { framePr: LOGO }, content: [{ type: 'text', text: 'Logo' }] }] });
    e.commands.setTextSelection(5);
    e.commands.splitBlock();
    expect(e.getJSON().content!.map((b) => b.attrs?.framePr ?? null)).toEqual([LOGO, LOGO]);
    e.commands.setContent(e.getHTML());
    expect(e.getJSON().content!.map((b) => b.attrs?.framePr ?? null)).toEqual([LOGO, LOGO]);
    e.destroy();
  });
  // A frame a paragraph style states (a letter template's address block) stays the style's,
  // inherited along w:basedOn; a paragraph without a style name (in a cell) carries the chain's.
  it('keeps a paragraph style\'s frame, inherited through basedOn, without doubling it', async () => {
    const style = (id: string, basedOn: string, pPr: string) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${id}"/>`
      + `<w:basedOn w:val="${basedOn}"/><w:pPr>${pPr}</w:pPr></w:style>`;
    const styles = '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
      + style('Address', 'Normal', `<w:keepNext/>${framePr(LOGO)}<w:jc w:val="left"/>`) + style('Sender', 'Address', '<w:jc w:val="right"/>')
      + style('Mark', 'Sender', `<w:keepNext w:val="0"/>${framePr(SIZED)}<w:widowControl w:val="0"/>`);
    const sp = (id: string, t: string) => `<w:p><w:pPr><w:pStyle w:val="${id}"/></w:pPr>${text(t)}</w:p>`;
    const body = sp('Address', 'A') + sp('Sender', 'S') + sp('Mark', 'M') + p(null, text('Plain'))
      + `<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc>${sp('Sender', 'Cell')}</w:tc></w:tr></w:tbl>`;
    const own = (r: N) => ['Address', 'Sender', 'Mark'].map((n) => r.styles.paragraph[n]?.para.framePr ?? null);
    const read = [['A', null], ['S', null], ['M', null], ['Plain', null], ['Cell', LOGO]];
    const res = importDocx(docxOf(body, { styles }));
    expect(own(res)).toEqual([LOGO, null, SIZED]);
    expect(frames(res.content)).toEqual(read);
    const out = unzipSync(await buildDocx(res.content as N, undefined, 'portrait', undefined, null, 'A4', res.styles));
    const back = importDocx(zipSync(out));
    expect(own(back)).toEqual([LOGO, null, SIZED]);
    expect(frames(back.content)).toEqual(read);
    // Each frame once: the two styles' in styles.xml, the cell's on its paragraph.
    expect(strFromU8(out['word/styles.xml']).match(/<w:framePr\b/g)?.length).toBe(2);
    expect(strFromU8(out['word/document.xml']).match(/<w:framePr\b/g)?.length).toBe(1);
    if (hasXmllint) expect(validateDocx(out).join('\n\n')).toBe('');
    // ODT has no paragraph frame; the styles and text get through.
    const [, odt] = await roundTrips(res.content as N, res.styles);
    expect(frames(odt).map(([t]) => t)).toEqual(read.map(([t]) => t));
  });

  // A recorded paragraph format change keeps the frame its old w:pPr had, in the body and in
  // a text box, which writes its paragraphs itself.
  it('keeps the old frame of a recorded format change, also in a text box', async () => {
    const change = (old: string) => `<w:pPrChange w:id="7" w:author="A" w:date="2026-01-01T00:00:00Z"><w:pPr>${old}</w:pPr></w:pPrChange>`;
    const para = (live: Record<string, string> | null, old: Record<string, string> | null, t: string) =>
      `<w:p><w:pPr>${live ? framePr(live) : ''}<w:jc w:val="center"/>${change(`${old ? framePr(old) : ''}<w:jc w:val="left"/>`)}</w:pPr>${text(t)}</w:p>`;
    const box = '<w:p><w:r><w:drawing><wp:anchor allowOverlap="1"><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>'
      + '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="3600000" cy="720000"/><wp:wrapSquare wrapText="bothSides"/><wp:docPr id="1" name="Box"/>'
      + '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/>'
      + '<wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3600000" cy="720000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr>'
      + `<wps:txbx><w:txbxContent>${p(CELL, text('Boxed'))}${para(LOGO, SIZED, 'Boxed change')}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>`
      + '</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>';
    const body = para(SIZED, LOGO, 'Moved') + para(null, CELL, 'Unframed') + para(LOGO, null, 'Framed') + box
      + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417"/></w:sectPr>';
    // Text, frame now and frame before, of each paragraph a change or a box holds.
    const changes = (d: N) => collect(d, 'paragraph').filter((n) => !n.content?.some((c: N) => c.type === 'textBox'))
      .map((n) => [(n.content ?? []).map((c: N) => c.text).join(''), n.attrs?.framePr ?? null, n.attrs?.revFormat ? n.attrs.revFormat.old?.attrs?.framePr ?? null : '-']);
    const want = [['Moved', SIZED, LOGO], ['Unframed', null, CELL], ['Framed', LOGO, null], ['Boxed', CELL, '-'], ['Boxed change', LOGO, SIZED]];
    const res = importDocx(docxOf(body));
    expect(changes(res.content)).toEqual(want);
    const out = unzipSync(await buildDocx(res.content as N));
    expect(changes(importDocx(zipSync(out)).content)).toEqual(want);
    const xml = strFromU8(out['word/document.xml']);
    expect(xml.match(/<w:pPrChange\b[^>]*><w:pPr>(?:(?!<\/w:pPr>)[\s\S])*<w:framePr\b/g)?.length).toBe(3);
    expect(xml).not.toMatch(/[-]/);
    if (hasXmllint) expect(validateDocx(out).join('\n\n')).toBe('');
  });

  // A drop cap's change is its own paragraph's frame change: a cap the change added had no
  // frame before, one of other lines another; the cap stays as it was where only the block changed.
  it('keeps a recorded drop cap change on the cap paragraph, a framed paragraph beside it as it was', async () => {
    const change = (old: string) => `<w:pPrChange w:id="9" w:author="A" w:date="2026-01-01T00:00:00Z"><w:pPr>${old}</w:pPr></w:pPrChange>`;
    const capFrame = (lines: number) => framePr({ dropCap: 'drop', lines: String(lines), wrap: 'around', vAnchor: 'text', hAnchor: 'text' });
    const cap = (lines: number, old: number | null | undefined, t: string, own = '') => `<w:p><w:pPr>${capFrame(lines)}`
      + `${old === undefined ? '' : change(old ? capFrame(old) : '')}</w:pPr>${text(t[0])}</w:p><w:p>${own ? `<w:pPr>${own}</w:pPr>` : ''}${text(t.slice(1))}</w:p>`;
    const body = cap(3, null, 'Added') + cap(3, 2, 'Lines') + cap(2, undefined, 'Kept', `<w:jc w:val="center"/>${change('<w:jc w:val="left"/>')}`)
      + `<w:p><w:pPr>${framePr(SIZED)}<w:jc w:val="center"/>${change(`${framePr(LOGO)}<w:jc w:val="left"/>`)}</w:pPr>${text('Framed')}</w:p>`
      + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417"/></w:sectPr>';
    // Text, drop cap lines now and before, frame now and before.
    const caps = (d: N) => collect(d, 'paragraph').map((n) => { const old = n.attrs?.revFormat?.old?.attrs;
      return [(n.content ?? []).map((c: N) => c.text).join(''), n.attrs?.dropCap?.lines ?? null, old ? old.dropCap?.lines ?? null : '-', n.attrs?.framePr ?? null, old ? old.framePr ?? null : '-']; });
    const want = [['Added', 3, null, null, null], ['Lines', 3, 2, null, null], ['Kept', 2, 2, null, null], ['Framed', null, null, SIZED, LOGO]];
    const res = importDocx(docxOf(body));
    expect(caps(res.content)).toEqual(want);
    const out = unzipSync(await buildDocx(res.content as N));
    expect(caps(importDocx(zipSync(out)).content)).toEqual(want);
    // The editor's removed cap has no paragraph left; the block's own change is no change then.
    const removed = { type: 'doc', content: [{ type: 'paragraph', attrs: { revFormat: { id: '1', author: 'A', date: '', old: { type: 'paragraph', attrs: { dropCap: { lines: 3, length: 1, distance: 0, style: null } } } } },
      content: [{ type: 'text', text: 'Removed' }] }] };
    const gone = unzipSync(await buildDocx(removed as N));
    expect(caps(importDocx(zipSync(gone)).content)).toEqual([['Removed', null, '-', null, '-']]);
    for (const x of [out, gone]) {
      expect(strFromU8(x['word/document.xml'])).not.toMatch(/[-]/);
      if (hasXmllint) expect(validateDocx(x).join('\n\n')).toBe('');
    }
  });
});

// `margin` is the page's text area, whichever column the paragraph stands in; an x the text
// runs through counts from there.
describe('a frame in a section in columns', () => {
  const frames = [{ type: 'image', attrs: { src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', width: 50, height: 50 } },
    { type: 'textBox', attrs: { width: 80, height: 40 }, content: [{ type: 'paragraph' }] }];
  const across = (body: (p: unknown) => unknown) => ['right', 'topBottom', 'through'].flatMap((wrap) => [null, 1].flatMap((wrapOffset) => {
    const p = { type: 'paragraph', content: [...frames.map((f) => ({ ...f, attrs: { ...f.attrs, wrap, wrapOffset } })), { type: 'text', text: 'x' }] };
    return [buildDocx({ type: 'doc', content: [body(p)] } as never)];
  }));
  it.each([['column', (p: unknown) => ({ type: 'columns', attrs: { count: 2 }, content: [p] })], ['margin', (p: unknown) => p]])('is placed from the %s', async (want, body) => {
    const found = (await Promise.all(across(body))).flatMap((bytes) => [...strFromU8(unzipSync(bytes)['word/document.xml']).matchAll(/<wp:positionH relativeFrom="(\w+)"/g)].map((m) => m[1]));
    expect(found).toEqual([...Array(10).fill(want), 'margin', 'margin']);
  });
});

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
// Words that say only what the frame's wrap says are no placement of the file's own.
it('reads a frame without a place of its own back without one, in columns, cells and notes there', async () => {
  const T = (text: string) => ({ type: 'text', text }), P = (...content: N[]) => ({ type: 'paragraph', content });
  const cols = (...content: N[]) => ({ type: 'columns', attrs: { count: 2, gapCm: 0.5 }, content });
  const table = (box: N) => ({ type: 'table', content: [{ type: 'tableRow', content: [P(box, T('x')), P(T('y'))].map((p) => ({ type: 'tableCell', content: [p] })) }] });
  const ref = { type: 'noteRef', attrs: { id: 'n1', kind: 'footnote' } };
  const note = (b: N) => ({ type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n1', kind: 'footnote' }, content: [b, T('note')] }] });
  const places: Record<string, (box: N) => N[]> = { body: (b) => [P(b, T('x'))], cell: (b) => [table(b), P()], column: (b) => [cols(P(b, T('x')), P(T('y'))), P()], 'cell in a column': (b) => [cols(table(b), P(T('y'))), P()],
    'note in a column': (b) => [cols(P(T('x'), ref), P(T('y'))), note(b)], 'note in a cell': (b) => [table(ref), P(), note(b)] };
  for (const [place, around] of Object.entries(places)) for (const wrap of ['left', 'right', 'topBottom', 'through']) {
    const type = place.startsWith('note') ? 'image' : 'textBox';
    const doc = { type: 'doc', content: around(type === 'image' ? { type, attrs: { src: PIXEL, width: 100, height: 60, wrap } } : { type, attrs: { width: 100, height: 60, wrap }, content: [P(T('b'))] }) };
    for (const back of [importDocx(await buildDocx(doc)).content, importOdt(await buildOdt(doc)).content]) {
      const { attrs } = collect(back, type)[0];
      expect([attrs.wrap, attrs.frameAlign ?? null], `${wrap} in ${place}`).toEqual([wrap, null]);
    }
  }
});

// A box's own text holds pictures in its lines alone in DOCX, its table cells and ODT hold any.
it('names the wrap a picture or group in a text box loses in DOCX, and keeps the group there', async () => {
  const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const pic = (attrs: N = {}) => ({ type: 'image', attrs: { src, width: 60, height: 40, wrap: 'inline', ...attrs } });
  const at = { wrap: 'through', inFront: true, wrapOffset: 1, wrapOffsetY: 0.5 };
  const group = (attrs: N = {}) => ({ type: 'frameGroup', attrs: { width: 160, height: 60, wrap: 'inline', ...attrs }, content: [pic({ ...at, wrapOffset: 0, wrapOffsetY: 0 }), pic(at)] });
  const chart = { type: 'column', categories: ['a'], series: [{ name: 's', values: [1] }] };
  const line = (...c: N[]) => ({ type: 'paragraph', content: c });
  const text = { type: 'text', text: 'beside' };
  const cell = (p: N) => ({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p] }] }] });
  const item = (p: N) => ({ type: 'bulletList', content: [{ type: 'listItem', content: [p] }] });
  const boxed = (block: N) => ({ type: 'doc', content: [line({ type: 'textBox', attrs: { width: 300, height: 200 }, content: [block] })] });
  // Each picture's or group's wrap, but for a group's members.
  const wraps = (n: N): string[] => (n.type === 'image' || n.type === 'frameGroup' ? [n.attrs.wrap ?? 'inline'] : (n.content ?? []).flatMap(wraps));
  for (const [block, lost] of [
    [line(pic(), text), false],
    ...['left', 'right', 'topBottom', 'through'].map((wrap) => [line(pic({ ...at, wrap }), text), true]),
    [line(pic({ ...at, wrap: 'left', chart }), text), true],
    [item(line(pic({ ...at, wrap: 'left' }), text)), true],
    [cell(line(pic({ ...at, wrap: 'left' }), text)), false],
    [line(group(), text), false],
    [line(group({ ...at, wrap: 'left' }), text), true],
  ] as [N, boolean][]) {
    const doc = boxed(block), was = wraps(doc);
    const back = importDocx(await buildDocx(doc)).content as N;
    expect(wraps(back)).toEqual(lost ? ['inline'] : was);
    expect(collect(back, 'image').length).toBe(collect(doc, 'image').length);
    expect(wraps(importOdt(await buildOdt(doc)).content)).toEqual(was);
    // A document with VBA macros is a .docm.
    for (const format of ['docx', 'dotx', 'docm', 'dotm']) expect(formatLosses(doc, format)).toEqual(lost ? ['boxWrap'] : []);
    expect(formatLosses(doc, 'odt')).toEqual([]);
  }
  // A line of pictures alone goes out as one group: they keep their places, not a wrap.
  expect(formatLosses(boxed(line(pic(), pic(at))), 'docx')).toEqual([]);
  expect(formatLosses(boxed(line(pic(), pic({ ...at, wrap: 'left' }))), 'docx')).toEqual(['boxWrap']);
});
