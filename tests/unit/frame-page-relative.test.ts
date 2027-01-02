// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A frame whose vertical offset counts from the page the anchor lands on (Word's
// positionV relativeFrom="page", ODF's style:vertical-rel="page") keeps that relation
// through both formats — read as paragraph-relative it would move on every re-open.
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { keyDrawings } from '../../src/lib/utils/docxDrawing';
import { docxOf } from '../docxFixture';
import { hasXmllint, validateOdt } from '../schemaValidate';
import { EMPTY_HF_SET } from '../../src/lib/storage/headerFooter';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';

type N = any;

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAD0lEQVR4nGNgYPgPRmAKABf2A/1+6zfzAAAAAElFTkSuQmCC';

const doc: N = { type: 'doc', content: [
  { type: 'paragraph', content: [
    { type: 'image', attrs: { src: PNG, width: 200, height: 100, wrap: 'through', wrapOffset: 1, wrapOffsetY: 17.6, wrapFromPage: true } },
    { type: 'textBox', attrs: { width: 300, height: 120, wrap: 'through', wrapOffset: 0, wrapOffsetY: 5.5, wrapFromPage: true, fillColor: '#34ABA2' },
      content: [{ type: 'paragraph' }] },
  ] },
  { type: 'paragraph', content: [{ type: 'text', text: 'Body' }] },
] };

const find = (n: N, type: string): N => {
  if (n.type === type) return n;
  for (const c of n.content ?? []) { const hit = find(c, type); if (hit) return hit; }
  return null;
};

// A member of an in-line group counts from the in-line frame after it (the carrier).
const carried: N = { type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: 'center' }, content: [
  { type: 'text', text: 'Before ' },
  { type: 'image', attrs: { src: PNG, width: 40, height: 20, wrap: 'through', inFront: true, wrapOffset: 0, wrapOffsetY: 0, wrapFromCarrier: true } },
  { type: 'textBox', attrs: { width: 60, height: 30, wrap: 'through', inFront: true, wrapOffset: 1.5, wrapOffsetY: 0.5, wrapFromCarrier: true }, content: [{ type: 'paragraph' }] },
  { type: 'image', attrs: { src: PNG, width: 150, height: 110 } },
] }] };

describe.each([
  ['ODF', async (d: N) => importOdt(await buildOdt(d)).content as N],
  ['DOCX', async (d: N) => importDocx(await buildDocx(d)).content as N],
])('a frame placed against a reference, through %s', (_, trip) => {
  it.each([
    ['the page', doc, { image: { wrapFromPage: true, wrapOffsetY: 17.6 }, textBox: { wrapFromPage: true, wrapOffsetY: 5.5 } }],
    ['its carrier', carried, { image: { wrapFromCarrier: true, wrapOffset: 0, wrapOffsetY: 0 }, textBox: { wrapFromCarrier: true, wrapOffset: 1.5, wrapOffsetY: 0.5 } }],
  ])('keeps its place from %s', async (_, d, want) => {
    const back = await trip(d);
    expect(find(back, 'image').attrs).toMatchObject(want.image);
    expect(find(back, 'textBox').attrs).toMatchObject(want.textBox);
  });
});

// A picture on a page of its own keeps its place from the page's corner: ODF as the page
// anchor, DOCX (which has none) as a frame placed from the page, its x against the column.
describe('a picture anchored to its page', () => {
  const onPage: N = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'Body' },
    { type: 'image', attrs: { src: PNG, width: 100, height: 50, wrap: 'through', inFront: true, anchorPage: 1, wrapOffset: 5, wrapOffsetY: 7 } },
  ] }] };
  it.each([
    ['ODF', async (d: N) => importOdt(await buildOdt(d)).content as N, { anchorPage: 1, wrapOffset: 5, wrapOffsetY: 7 }],
    ['DOCX', async (d: N) => importDocx(await buildDocx(d)).content as N, { wrap: 'through', wrapFromPage: true, wrapOffset: 3, wrapOffsetY: 7 }],
  ])('through %s', async (_, trip, want) => {
    const once = await trip(onPage);
    expect(find(once, 'image').attrs).toMatchObject(want);
    // The paragraph the frame was given is its carrier from then on: a second trip adds none.
    const shape = (d: N) => d.content.map((b: N) => `${b.type}:${(b.content ?? []).map((c: N) => c.type).join(',')}`);
    expect(shape(await trip(once))).toEqual(shape(once));
  });
});

// Every reference the Position menu offers, negative offsets included, survives both formats
// on a picture and a box alike; a page anchor past page 1 only ODF can state.
describe.each([
  ['ODF', async (d: N) => importOdt(await buildOdt(d)).content as N],
  ['DOCX', async (d: N) => importDocx(await buildDocx(d)).content as N],
])('position fields through %s', (format, trip) => {
  const place = (attrs: N): N => ({ type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'Body' },
    { type: 'image', attrs: { src: PNG, width: 100, height: 50, wrap: 'through', inFront: true, ...attrs } },
    { type: 'textBox', attrs: { width: 100, height: 50, wrap: 'through', inFront: true, ...attrs }, content: [{ type: 'paragraph' }] },
  ] }] });
  it.each([
    ['paragraph', { wrapOffset: -1.25, wrapOffsetY: -0.5 }],
    ['margin', { wrapFromBody: true, wrapOffset: 2.5, wrapOffsetY: 3.75 }],
    ['page', { wrapFromPage: true, wrapOffset: -0.5, wrapOffsetY: 26 }],
  ])('from the %s', async (_, attrs) => {
    const back = await trip(place(attrs));
    for (const type of ['image', 'textBox']) expect(find(back, type).attrs, type).toMatchObject(attrs);
  });
  it.skipIf(format === 'DOCX')('on page 2', async () => {
    const d = place({ wrapOffset: 4, wrapOffsetY: 6, anchorPage: 2 });
    d.content[0].content.splice(2, 1);
    const a = find(await trip(d), 'image').attrs;
    expect([a.anchorPage, a.wrapOffset.toFixed(3), a.wrapOffsetY.toFixed(3)]).toEqual([2, '4.000', '6.000']);
  });
});

// The strip below the body starts at the bottom margin, whatever the paragraph; in a table cell
// the page is the cell, which LibreOffice takes from flow-with-text and only there.
it('places a frame from the bottom margin, and keeps a cell\'s frame in its cell', async () => {
  const at = (attrs: N) => ({ type: 'paragraph', content: [{ type: 'image', attrs: { src: PNG, width: 100, height: 50, wrap: 'left', wrapFromPage: true, wrapOffsetY: 3, ...attrs } }, { type: 'text', text: 'Body' }] });
  const files = unzipSync(await buildDocx({ type: 'doc', content: [at({})] }));
  files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml'])
    .replace(/(<wp:positionV relativeFrom=")page("><wp:posOffset>)\d+/, '$1bottomMargin$2-720000').replace(/w:bottom="\d+"/, 'w:bottom="1701"'));
  expect(find(importDocx(zipSync(files)).content, 'image').attrs).toMatchObject({ wrapFromPage: true, wrapOffsetY: 24.7 });
  const flows = async (node: N) => /flow-with-text="true"/.test(strFromU8(unzipSync(await buildOdt({ type: 'doc', content: [node, { type: 'paragraph' }] }))['content.xml']));
  const inCell = (p: N): N => ({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p] }] }] });
  expect([await flows(at({})), await flows(inCell(at({})))]).toEqual([false, true]);
  // At the paragraph it still makes its row as tall, unless text runs over it or it stands out of the cell.
  const own = (attrs: N) => flows(inCell(at({ wrapFromPage: false, ...attrs })));
  expect([await own({}), await own({ wrap: 'topBottom' }), await own({ wrap: 'through' }), await own({ wrapOffsetY: -1 })]).toEqual([true, true, false, false]);
});

it('counts a frame laid out in its table cell from there, in the body and in a header', () => {
  const p = (on: string) => `<w:p><w:r><w:drawing><wp:anchor layoutInCell="${on}" allowOverlap="1" behindDoc="0" relativeHeight="1"><wp:positionH relativeFrom="page"><wp:posOffset>720000</wp:posOffset></wp:positionH>`
    + '<wp:positionV relativeFrom="margin"><wp:posOffset>36000</wp:posOffset></wp:positionV><wp:extent cx="720000" cy="720000"/><wp:wrapSquare wrapText="bothSides"/><wp:docPr id="1" name="B"/>'
    + '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr/><wps:txbx><w:txbxContent><w:p/></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>';
  const cell = (on: string) => `<w:tbl><w:tblGrid><w:gridCol w:w="5000"/></w:tblGrid><w:tr><w:tc>${p(on)}</w:tc></w:tr></w:tbl><w:p/>`;
  const place = (body: string) => { const a = find(importDocx(docxOf(body)).content, 'textBox').attrs; return [!!a.wrapFromBody, a.wrapOffset, a.wrapOffsetY]; };
  expect(place(cell('1'))).toEqual([false, 2, 0.1]);
  expect(place(cell('0'))[0]).toBe(true);
  expect(place(p('1'))[0]).toBe(true);
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const files = { 'word/header1.xml': strFromU8(unzipSync(docxOf(cell('1')))['word/document.xml']).replace(/w:document/g, 'w:hdr').replace(/<\/?w:body>/g, ''),
    'word/_rels/document.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="h" Type="${rel}/header" Target="header1.xml"/></Relationships>` };
  const read = importDocx(docxOf('<w:p/><w:sectPr><w:headerReference w:type="default" r:id="h"/></w:sectPr>', { files }));
  expect(find((read as N).hfSections[0].header, 'textBox').attrs.wrapFromBody).toBeFalsy();
});

// A box its text decides the height of has none of its own once read: the place its file worked
// out for the written height still counts as that alignment, which every save says again.
it('keeps a growing box at the bottom of the page through both formats', async () => {
  const lines = Array.from({ length: 6 }, () => ({ type: 'paragraph', content: [{ type: 'text', text: 'Line' }] }));
  const files = unzipSync(await buildDocx({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 300, wrap: 'through', wrapOffset: 0, wrapOffsetY: 5, wrapFromPage: true }, content: lines }] }] }));
  files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml'])
    .replace(/(<wp:positionV relativeFrom="page">)<wp:posOffset>-?\d+<\/wp:posOffset>/, '$1<wp:align>bottom</wp:align>'));
  const read = importDocx(zipSync(files)).content as N, xml = async (d: N) => strFromU8(unzipSync(await buildDocx(d))['word/document.xml']);
  expect(find(read, 'textBox').attrs.height ?? null).toBeNull();
  expect(await xml(read)).toMatch(/<wp:positionV relativeFrom="page"><wp:align>bottom/);
  const odt = unzipSync(await buildOdt(read));
  expect(strFromU8(odt['content.xml'])).toMatch(/style:vertical-pos="bottom" style:vertical-rel="page"/);
  // LibreOffice writes such a frame its least height only.
  odt['content.xml'] = strToU8(strFromU8(odt['content.xml']).replace(/(<draw:frame[^>]*?) svg:height="[^"]*"/, '$1').replace(/fo:min-height="[^"]*"/, 'fo:min-height="2cm"'));
  const back = importOdt(zipSync(odt)).content as N;
  expect(find(back, 'textBox').attrs.wrapOffsetY).toBeCloseTo(27.7, 1);
  expect(await xml(back)).toMatch(/<wp:positionV relativeFrom="page"><wp:align>bottom/);
});

// A turned or vertical box, a shape and WordArt keep their extent as the least height, and still
// say that they grow with their text; a height set by hand overrules it.
it('saves a turned, vertical or shaped box that grows with its text as one', async () => {
  const box = (attrs: N): N => ({ type: 'textBox', attrs: { width: 200, height: 90, ...attrs }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Text' }] }] });
  const looks: N[] = [{ rotation: 30 }, { textVertical: true }, { shapeKind: 'ellipse' }, { textWarp: 'textArchUp' }];
  const files = unzipSync(await buildDocx({ type: 'doc', content: looks.map((a) => ({ type: 'paragraph', content: [box(a)] })) }));
  files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']).replaceAll('<a:noAutofit/>', '<a:spAutoFit/>'));
  const fits = async (d: N) => strFromU8(unzipSync(await buildDocx(d))['word/document.xml']).match(/(?<=<a:)(spAutoFit|noAutofit)/g);
  const read = importDocx(zipSync(files)).content as N;
  expect(await fits(read)).toEqual(looks.map(() => 'spAutoFit'));
  const first = find(read.content[0], 'textBox');
  first.attrs = { ...first.attrs, height: 300 };
  expect((await fits(read))![0]).toBe('noAutofit');
  // Grown in the editor past the least height; a vertical one would grow in width.
  const made = (more: N) => ({ type: 'doc', content: looks.slice(0, 3).map((a) => ({ type: 'paragraph', content: [box({ ...a, ...more })] })) });
  expect(await fits(made({ shownHeight: 150 }))).toEqual(['spAutoFit', 'noAutofit', 'spAutoFit']);
  expect(await fits(made({ shownHeight: 0 }))).toEqual(looks.slice(0, 3).map(() => 'noAutofit'));
  // As LibreOffice writes a growing shape (a vertical box is a frame), and as VML does.
  const odt = unzipSync(await buildOdt(made({})));
  odt['content.xml'] = strToU8(strFromU8(odt['content.xml']).replaceAll('draw:auto-grow-height="false"', 'draw:auto-grow-height="true"'));
  expect(await fits(importOdt(zipSync(odt)).content)).toEqual(['spAutoFit', 'noAutofit', 'spAutoFit']);
  const vml = (fit: string) => docxOf(['v:rect style="width:150pt;height:60pt;rotation:30"', 'v:oval style="width:150pt;height:60pt"'].map((v) => `<w:p><w:r><w:pict><${v} xmlns:v="urn:schemas-microsoft-com:vml">`
    + `<v:textbox${fit}><w:txbxContent><w:p><w:r><w:t>Text</w:t></w:r></w:p></w:txbxContent></v:textbox></${v.split(' ')[0]}></w:pict></w:r></w:p>`).join(''));
  expect(await fits(importDocx(vml(' style="mso-fit-shape-to-text:t"')).content)).toEqual(['spAutoFit', 'spAutoFit']);
  expect(await fits(importDocx(vml('')).content)).toEqual(['noAutofit', 'noAutofit']);
});

// LibreOffice lays a floating frame that only states fo:min-width at the width its anchor
// leaves it; as a character it stays at its minimum.
describe('a text box that grows with its text', () => {
  const autoWidth = async (anchor: string) => {
    const files = unzipSync(await buildOdt(doc));
    const xml = strFromU8(files['content.xml'])
      .replace(/(<draw:frame\b[^>]*?)\ssvg:width="[^"]*"([^>]*>\s*<draw:text-box)/, '$1$2 fo:min-width="0.5cm"')
      .replace(/(<draw:frame\b[^>]*text:anchor-type=")[^"]*("[^>]*>\s*<draw:text-box)/, `$1${anchor}$2`);
    expect(xml).toMatch(/fo:min-width="0.5cm"/);
    files['content.xml'] = strToU8(xml);
    return find(importOdt(zipSync(files)).content as N, 'textBox').attrs.width;
  };

  it('spans the column when floating', async () => {
    expect(await autoWidth('paragraph')).toBeGreaterThan(600);
  });

  it('keeps its minimum as a character', async () => {
    expect(await autoWidth('as-char')).toBeLessThan(30);
  });
});

// A cover picture aligned to the page's top left rather than placed by coordinate
// (style:horizontal-pos="left", vertical-pos="top", both against the page) sits at its corner.
describe('a frame aligned to the page corner', () => {
  it('is placed from the page corner', async () => {
    const files = unzipSync(await buildOdt({ type: 'doc', content: [doc.content[0].content[0]].map((i: N) => ({ type: 'paragraph', content: [i] })) }));
    const xml = strFromU8(files['content.xml'])
      .replace(/style:horizontal-pos="[^"]*"/g, 'style:horizontal-pos="left"')
      .replace(/style:horizontal-rel="[^"]*"/g, 'style:horizontal-rel="page"')
      .replace(/style:vertical-pos="[^"]*"/g, 'style:vertical-pos="top"')
      .replace(/style:vertical-rel="[^"]*"/g, 'style:vertical-rel="page"');
    expect(xml).toMatch(/horizontal-pos="left"/);
    files['content.xml'] = strToU8(xml);
    expect(find(importOdt(zipSync(files)).content as N, 'image').attrs)
      .toMatchObject({ wrapFromPage: true, wrapOffsetY: 0, wrapOffset: -2 });
  });
});

// A frame its file aligns by words stands where they put it and saves with them, in both
// formats, until it is moved: then its new place counts.
describe('a frame aligned by words, without text wrapping', () => {
  const words = (files: Record<string, Uint8Array>): string[] => [...strFromU8(files['word/document.xml'])
    .matchAll(/<wp:position([HV]) relativeFrom="(\w+)"><wp:(?:align>(\w+)|posOffset)/g)].map((m) => `${m[1]} ${m[2]} ${m[3] ?? '-'}`);
  const box = (attrs: N) => ({ width: 100, height: 50, wrap: 'through', inFront: true, wrapOffset: 1, wrapOffsetY: 1, wrapFromPage: true, ...attrs });
  // A4 with 2 cm margins; the frame is 2.646 x 1.323 cm.
  it.each<[string, string, string, string, number, number]>([
    ['page', 'right', 'page', 'bottom', 21 - 2.646 - 2, 29.7 - 1.323],
    ['page', 'center', 'margin', 'center', (21 - 2.646) / 2 - 2, (25.7 - 1.323) / 2],
    ['page', 'left', 'page', 'center', -2, (29.7 - 1.323) / 2],
    ['rightMargin', 'left', 'margin', 'bottom', 17, 25.7 - 1.323],
    ['margin', 'right', 'margin', 'top', 17 - 2.646, 0],
  ])('%s %s, %s %s', async (hFrom, h, vFrom, v, x, y) => {
    const files = unzipSync(await buildDocx({ type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'image', attrs: { src: PNG, ...box({}) } }, { type: 'textBox', attrs: box({}), content: [{ type: 'paragraph' }] }, { type: 'text', text: 'Body' },
    ] }] }));
    files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml'])
      .replace(/<wp:positionH .*?<\/wp:positionH>/g, `<wp:positionH relativeFrom="${hFrom}"><wp:align>${h}</wp:align></wp:positionH>`)
      .replace(/<wp:positionV .*?<\/wp:positionV>/g, `<wp:positionV relativeFrom="${vFrom}"><wp:align>${v}</wp:align></wp:positionV>`));
    const said = [`H ${hFrom} ${h}`, `V ${vFrom} ${v}`];
    const read = importDocx(zipSync(files)).content as N;
    const placed = (d: N) => {
      for (const type of ['image', 'textBox']) {
        const a = find(d, type).attrs;
        expect(a.wrapOffset ?? (a.wrapAlign === 'right' ? 17 - 2.646 : 0), type).toBeCloseTo(x, 1);
        expect(a.wrapOffsetY, type).toBeCloseTo(y, 1);
      }
    };
    placed(read);
    const saved = await buildDocx(read);
    expect(words(unzipSync(saved))).toEqual([...said, ...said]);
    placed(importDocx(saved).content);
    const viaOdt = importOdt(await buildOdt(read)).content as N;
    placed(viaOdt);
    expect(words(unzipSync(await buildDocx(viaOdt)))).toEqual([...said, ...said]);
    for (const type of ['image', 'textBox']) Object.assign(find(read, type).attrs, { wrapOffset: 3, wrapOffsetY: 4 });
    expect(words(unzipSync(await buildDocx(read))).filter((w) => !w.endsWith('-'))).toEqual([]);
  });
});

// An x the file counts from the sheet is saved as one, for the text edge it is drawn from is
// another on an even page of mirrored margins; a move or other margins count instead.
it('keeps an x counted from the sheet in body and footer of mirrored margins', async () => {
  const margins = { top: 2, bottom: 2, left: 3.5, right: 2, mirrored: true };
  const attrs = { width: 100, height: 50, wrap: 'through', inFront: true, wrapOffset: 1, wrapOffsetY: 1, wrapFromPage: true };
  const frames = (): N => ({ type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'image', attrs: { src: PNG, ...attrs } }, { type: 'textBox', attrs, content: [{ type: 'paragraph' }] },
    { type: 'image', attrs: { src: PNG, ...attrs, rotation: 90 } }, { type: 'text', text: 'Text' },
  ] }] });
  const hf = (footer: N) => ({ ...EMPTY_HF_SET, footer, pageCount: 1 }) as N;
  const docx = (d: N, m = margins) => buildDocx(d.content, m, 'portrait', hf(d.footer));
  const odt = (d: N, m = margins) => buildOdt(d.content, m, 'portrait', hf(d.footer));
  const places = (bytes: Uint8Array) => Object.entries(unzipSync(bytes)).filter(([n]) => /document|footer\d/.test(n) && n.endsWith('.xml')).sort()
    .flatMap(([, xml]) => [...strFromU8(xml).matchAll(/<wp:positionH relativeFrom="(\w+)"><wp:posOffset>(\d+)/g)].map((m) => `${m[1]} ${+(+m[2] / 360000).toFixed(2)}`));
  const files = unzipSync(await docx({ content: frames(), footer: frames() }));
  for (const n of Object.keys(files)) {
    if (/document|footer\d/.test(n) && n.endsWith('.xml')) files[n] = strToU8(strFromU8(files[n]).replace(/<wp:positionH .*?<\/wp:positionH>/g, '<wp:positionH relativeFrom="page"><wp:posOffset>3960000</wp:posOffset></wp:positionH>'));
  }
  const all = Array(6).fill('page 11');
  const read = importDocx(zipSync(files)) as N;
  expect(find(read.footer, 'textBox').attrs.wrapOffset).toBe(7.5);
  expect(places(await docx(read))).toEqual(all);
  const viaOdt = importOdt(await odt(read)) as N;
  expect(places(await docx(viaOdt))).toEqual(all);
  // From here they are the text's: 7.5 cm from an edge at 3 cm, then at 8 cm.
  expect(places(await docx(read, { ...margins, left: 3 }))).toEqual(Array(6).fill('margin 7.5'));
  for (const d of [read.content, read.footer]) for (const n of d.content[0].content) if (n.attrs) n.attrs = { ...n.attrs, wrapOffset: 8 };
  expect(places(await docx(read))).toEqual(Array(6).fill('margin 8'));
});

// Between columns an x counts from the frame's column or from the text area: both formats keep which.
it.each(['wrapNone', 'wrapSquare wrapText="bothSides"'])('keeps what an x counts from in a section of columns (%s)', async (wrap) => {
  const refs: [string, string][] = [['column', '360000'], ['margin', '720000'], ['column', 'right'], ['margin', 'left'], ['margin', 'right']];
  const anchor = ([from, pos]: [string, string], i: number) => `<w:p><w:r><w:drawing><wp:anchor xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" behindDoc="0" layoutInCell="1" allowOverlap="1"><wp:positionH relativeFrom="${from}">${/\d/.test(pos) ? `<wp:posOffset>${pos}</wp:posOffset>` : `<wp:align>${pos}</wp:align>`}</wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>360000</wp:posOffset></wp:positionV><wp:extent cx="1080000" cy="360000"/><wp:${wrap}/><wp:docPr id="${i + 1}" name="B"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvSpPr txBox="1"/><wps:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr><wps:txbx><w:txbxContent><w:p><w:r><w:t>B</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`;
  const read = importDocx(docxOf(`${refs.map(anchor).join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418"/><w:cols w:num="2" w:space="708"/></w:sectPr>`)) as N;
  const said = async (d: N) => [...strFromU8(unzipSync(await buildDocx(d.content, d.margins))['word/document.xml'])
    .matchAll(/<wp:positionH relativeFrom="(\w+)"><wp:(?:posOffset|align)>(-?\w+)/g)].map((m) => [m[1], m[2]]);
  expect(await said(read)).toEqual(refs);
  expect(await said(importOdt(await buildOdt(read.content, read.margins)))).toEqual(refs);
});

// Text that follows a frame's outline: wp:wrapTight and wrapThrough, ODF's style:wrap-contour.
describe('a frame with text along its outline', () => {
  const ring = [[10800, 0], [0, 10800], [10800, 21600], [21600, 10800], [10800, 0]];
  const outline = (n: string) => ({ s: { wrap: { x: [{ n, a: { wrapText: 'bothSides' }, c: [{ n: 'wp:wrapPolygon', a: { edited: '0' },
    c: ring.map(([x, y], i) => ({ n: i ? 'wp:lineTo' : 'wp:start', a: { x: String(x), y: String(y) } })) }] }] } } });
  const frames: N = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'image', attrs: { src: PNG, width: 100, height: 50, wrap: 'left', wrapSide: 'both', wrapOffset: 3, docxDrawing: outline('wp:wrapTight') } },
    { type: 'textBox', attrs: { width: 100, height: 50, wrap: 'left', wrapSide: 'both', wrapOffset: 9, shapeKind: 'ellipse', docxDrawing: outline('wp:wrapThrough') }, content: [{ type: 'paragraph' }] },
    { type: 'text', text: 'Body' },
  ] }] };
  const said = (bytes: Uint8Array) => (strFromU8(unzipSync(bytes)['word/document.xml']).match(/<wp:wrap(Tight|Through)\b.*?<\/wp:wrap\1>/g) ?? [])
    .map((x) => [/^<wp:(\w+)/.exec(x)![1], x.match(/<wp:(start|lineTo)/g)!.length]);

  it('keeps it through ODF and DOCX, and drops it with the wrap', async () => {
    keyDrawings(frames);
    const odt = await buildOdt(frames), files = unzipSync(odt), xml = strFromU8(files['content.xml']);
    expect(xml.match(/style:wrap-contour-mode="\w+"/g)).toEqual(['style:wrap-contour-mode="outside"', 'style:wrap-contour-mode="full"']);
    // Against the picture's own pixels.
    expect(xml).toContain(`<draw:contour-polygon svg:width="2px" svg:height="2px" svg:viewBox="0 0 21600 21600" draw:points="${ring.map((p) => p.join()).join(' ')}"`);
    if (hasXmllint) expect(validateOdt(files).join('\n\n')).toBe('');
    const back = importOdt(odt).content as N;
    // ODF leaves a shape's outline to the shape itself: an ellipse in 24 steps.
    const docx = await buildDocx(back);
    expect(said(docx)).toEqual([['wrapTight', 5], ['wrapThrough', 25]]);
    expect(said(await buildDocx(importDocx(docx).content))).toEqual(said(docx));
    find(back, 'image').attrs.wrap = 'topBottom';
    expect(strFromU8(unzipSync(await buildOdt(back))['content.xml']).match(/style:wrap-contour=/g)).toHaveLength(1);
  });

  it('reads a contour path', async () => {
    const files = unzipSync(await buildOdt(frames));
    files['content.xml'] = strToU8(strFromU8(files['content.xml']).replace(/<draw:contour-polygon.*?\/>/,
      '<draw:contour-path svg:width="2px" svg:height="2px" svg:viewBox="0 0 20 20" svg:d="M10 0l-10 10 10 10zM15 5V15H20Z" draw:recreate-on-edit="false"/>'));
    expect(find(importOdt(zipSync(files)).content, 'image').attrs.docxDrawing.s.wrap.x[0].c[0].c.map((p: N) => `${p.a.x},${p.a.y}`))
      .toEqual(['10800,0', '0,10800', '10800,21600', '10800,0', '16200,5400', '16200,16200', '21600,16200', '16200,5400', '10800,0']);
  });
});

// A wrapped frame set above its paragraph's top is drawn at that top, but its offset stays the
// file's: every kind of frame, wrap and place, over three saves in either format.
describe('a wrapped frame above its paragraph', () => {
  const KINDS: Record<string, N> = {
    picture: { type: 'image', attrs: { src: PNG } },
    chart: { type: 'image', attrs: { src: PNG, chart: { kind: 'bar', stacked: false, title: '', legend: false, categories: ['A', 'B'], series: [{ name: 'S', color: '#4472C4', values: [1, 2] }] } } },
    box: { type: 'textBox', attrs: { strokeColor: null }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Box' }] }] },
    shape: { type: 'textBox', attrs: { shapeKind: 'ellipse', strokeColor: '#4472C4', strokeWidth: 3, fixedHeight: true }, content: [{ type: 'paragraph' }] },
  };
  const WRAPS = [['left', -0.8], ['right', -0.02], ['topBottom', -1.25]] as const;
  const blocks = (kind: string): N[] => WRAPS.map(([wrap, wrapOffsetY]) => ({ type: 'paragraph', content: [
    { ...KINDS[kind], attrs: { ...KINDS[kind].attrs, width: 100, height: 50, wrap, wrapOffsetY } }, { type: 'text', text: 'Body' }] }));
  const offsets = (n: N): N[] => (n.attrs?.wrap && n.attrs.wrap !== 'inline' ? [[n.attrs.wrap, n.attrs.wrapOffsetY]] : (n.content ?? []).flatMap(offsets));
  const end = { type: 'paragraph' };
  const trips: Record<string, (content: N, hf: N) => Promise<N>> = {
    ODF: async (content, hf) => importOdt(await buildOdt(content, undefined, undefined, hf)),
    DOCX: async (content, hf) => importDocx(await buildDocx(content, undefined, undefined, hf)),
  };
  it.each(Object.keys(trips).flatMap((f) => Object.keys(KINDS).flatMap((k) => ['body', 'cell', 'header'].map((p) => [f, k, p]))))('keeps its offset through %s (%s, %s)', async (format, kind, place) => {
    const inner = blocks(kind);
    let content: N = { type: 'doc', content: place === 'body' ? inner : place === 'cell'
      ? [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: inner }] }] }, end] : [end] };
    let hf: N = place === 'header' ? { ...EMPTY_HF_SET, header: { type: 'doc', content: inner } } : EMPTY_HF_SET;
    for (let round = 1; round <= 3; round++) {
      const back = await trips[format](content, hf);
      content = back.content;
      if (place === 'header') hf = { ...EMPTY_HF_SET, ...back.hfSections[0] };
      expect(offsets(place === 'header' ? hf.header : content), `save ${round}`).toEqual(WRAPS.map((w) => [...w]));
    }
  });
});

// A wrapped frame cannot stand above its anchor, so a paragraph split ahead of one placed from the page leaves it up.
describe('a paragraph split right ahead of a wrapped frame', () => {
  const split = (wrapper: string, attrs: N, run: (e: Editor) => void, before = '') => {
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
    const text = (t: string) => (t ? [{ type: 'text', text: t }] : []);
    const block = { type: wrapper === 'heading' ? 'heading' : 'paragraph', content: [...text(before), { type: 'textBox', attrs: { width: 90, height: 40, wrapOffsetY: 4, ...attrs }, content: [{ type: 'paragraph' }] }, ...text('Dear')] };
    const inner = wrapper === 'bulletList' ? { type: wrapper, content: [{ type: 'listItem', content: [block] }] }
      : wrapper === 'table' ? { type: wrapper, content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [block] }] }] } : block;
    const editor = new Editor({ element: document.createElement('div'), extensions, content: { type: 'doc', content: [inner] } });
    let at = 0;
    editor.state.doc.descendants((n, pos) => { if (n.type.name === 'textBox') at = pos; });
    editor.commands.setTextSelection(at);
    const start = editor.state.doc;
    run(editor);
    editor.state.doc.check();
    const out: string[] = [];
    editor.state.doc.descendants((n) => {
      if (!n.isTextblock) return true;
      let s = '';
      n.forEach((c) => { s += c.isText ? c.text : '#'; });
      out.push(s);
      return false;
    });
    editor.commands.undo();
    expect(editor.state.doc.eq(start)).toBe(true);
    return out.filter((s, i) => s || i < out.length - 1);
  };
  const enter = (e: Editor) => { e.commands.splitListItem('listItem') || e.commands.splitBlock(); };
  const page = { wrap: 'topBottom', wrapFromPage: true };

  it.each([
    ['from the page', 'paragraph', page, ['#', 'Dear']],
    ['from the margin, in a heading', 'heading', { wrap: 'left', wrapFromBody: true }, ['#', 'Dear']],
    ['from the page, in a list', 'bulletList', page, ['#', 'Dear']],
    // These move with their text, as their place counts from it.
    ['from its paragraph', 'paragraph', { wrap: 'topBottom' }, ['', '#Dear']],
    ['from the page, in a cell', 'table', page, ['', '#Dear']],
  ] as const)('placed %s', (_name, wrapper, attrs, want) => {
    expect(split(wrapper, attrs, enter)).toEqual(want);
  });

  it('by text pasted in several lines, but not by a page break, which takes it along', () => {
    expect(split('paragraph', page, (e) => e.view.pasteText('A\nB', new Event('paste') as ClipboardEvent))).toEqual(['#A', 'BDear']);
    expect(split('paragraph', page, (e) => e.commands.insertPageBreak(), 'ab')).toEqual(['ab', '#Dear']);
  });
});
