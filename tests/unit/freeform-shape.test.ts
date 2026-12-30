// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A drawing the editor cannot author but must keep: a polygon, a polyline, a bezier
// curve and a connector's elbow. Each imports as a box drawing the file's own outline,
// and both exports write that outline back.
import { describe, it, expect } from 'vitest';
import { zipSync, strToU8, unzipSync, strFromU8 } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { presetGeometry } from '../../src/lib/utils/shapePresets';
import { pathHeadPaths } from '../../src/lib/utils/shapes';
import { withoutGroups } from '../../src/lib/utils/frameGroups';

type N = any;

const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"'
  + ' xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"'
  + ' xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"'
  + ' xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"'
  + ' xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"'
  + ' xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';

function odt(body: string, styles = ''): Uint8Array {
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS} office:version="1.3">`
    + '<office:automatic-styles><style:style style:name="gr1" style:family="graphic">'
    + '<style:graphic-properties draw:fill="solid" draw:fill-color="#FFD320" draw:stroke="solid"'
    + ` svg:stroke-color="#3465A4" style:wrap="none"/></style:style>${styles}</office:automatic-styles>`
    + `<office:body><office:text>${body}</office:text></office:body></office:document-content>`;
  return zipSync({
    'mimetype': strToU8('application/vnd.oasis.opendocument.text'),
    'content.xml': strToU8(content),
    'styles.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${NS} office:version="1.3"/>`),
  });
}

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const VML = 'urn:schemas-microsoft-com:vml';

const docx = (body: string): Uint8Array => zipSync({
  'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="${W}" xmlns:v="${VML}">`
    + `<w:body>${body}</w:body></w:document>`),
});

const shape = (r: N): N => {
  const find = (n: N): N => n?.type === 'textBox' ? n : (n?.content ?? []).map(find).find(Boolean);
  return find((withoutGroups(r.content) as N));
};
const margins = { top: 2, bottom: 2, left: 2, right: 2 };

describe('a freeform drawing', () => {
  it('reads a polygon as its own closed outline', () => {
    const r = importOdt(odt('<text:p>x</text:p><text:p><draw:polygon draw:style-name="gr1"'
      + ' text:anchor-type="paragraph" svg:width="4cm" svg:height="3cm"'
      + ' svg:viewBox="0 0 4000 3000" draw:points="0,0 4000,1000 2000,3000"/></text:p>'));
    expect(shape(r).attrs.shapePath).toBe('M 0 0 L 100 33.333 L 50 100 Z');
    expect(shape(r).attrs.fillColor).toBe('#FFD320');
  });

  it('leaves a polyline open, so it is stroked and not filled', () => {
    const r = importOdt(odt('<text:p><draw:polyline draw:style-name="gr1"'
      + ' text:anchor-type="paragraph" svg:width="4cm" svg:height="2cm"'
      + ' svg:viewBox="0 0 4000 2000" draw:points="0,0 1000,2000 4000,1000"/></text:p>'));
    expect(shape(r).attrs.shapePath).toBe('M 0 0 L 25 100 L 100 50');
  });

  it('reads the relative bezier LibreOffice writes for a curve', () => {
    const r = importOdt(odt('<text:p><draw:path draw:style-name="gr1" text:anchor-type="paragraph"'
      + ' svg:width="4cm" svg:height="3cm" svg:viewBox="0 0 4000 3000"'
      + ' svg:d="M0 0c1000 0 3000 3000 4000 1500l-4000 1500z"/></text:p>'));
    expect(shape(r).attrs.shapePath).toBe('M 0 0 C 25 0 75 100 100 50 L 0 100 Z');
  });

  it("takes a connector's elbow, and the box its endpoints span", () => {
    const r = importOdt(odt('<text:p><draw:connector draw:style-name="gr1" text:anchor-type="paragraph"'
      + ' draw:type="standard" svg:x1="1cm" svg:y1="0cm" svg:x2="6cm" svg:y2="2cm"'
      + ' svg:viewBox="0 0 5000 2000" svg:d="M1000 0h2500v2000h2500"/></text:p>'));
    const a = shape(r).attrs;
    expect(a.shapePath).toBe('M 20 0 L 70 0 L 70 100 L 120 100');
    // 5cm × 2cm at 96dpi.
    expect(a.width).toBe(189);
    expect(a.height).toBe(75.59);
  });

  it('round-trips through ODF as a non-primitive custom shape', async () => {
    const doc: N = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'before' }] },
        { type: 'paragraph', content: [{
          type: 'textBox',
          attrs: { width: 200, height: 150, shapePath: 'M 0 0 C 25 0 75 100 100 50 L 0 100 Z' },
          content: [{ type: 'paragraph' }],
        }] },
      ],
    };
    const bytes = await buildOdt(doc, margins, 'portrait');
    const xml = strFromU8(unzipSync(bytes)['content.xml']);
    expect(xml).toContain('draw:type="non-primitive"');
    expect(xml).toContain('draw:enhanced-path="M 0 0 C 5400 0 16200 21600 21600 10800 L 0 21600 Z N"');
    expect(shape(importOdt(bytes)).attrs.shapePath).toBe('M 0 0 C 25 0 75 100 100 50 L 0 100 Z');
  });

  it('round-trips through DOCX as a custGeom', async () => {
    const doc: N = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'before' }] },
        { type: 'paragraph', content: [{
          type: 'textBox',
          attrs: { width: 200, height: 100, shapePath: 'M 0 0 L 100 50 L 0 100 Z' },
          content: [{ type: 'paragraph' }],
        }] },
      ],
    };
    const bytes = await buildDocx(doc, margins, 'portrait');
    const xml = strFromU8(unzipSync(bytes)['word/document.xml']);
    expect(xml).toContain('<a:custGeom><a:avLst/><a:pathLst><a:path');
    expect(xml).toContain('<a:moveTo><a:pt x="0" y="0"/></a:moveTo>');
    expect(shape(importDocx(bytes)).attrs.shapePath).toBe('M 0 0 L 100 50 L 0 100 Z');
  });

  it('reads the VML path LibreOffice writes into a .docx', () => {
    const body = '<w:p><w:r><w:pict>'
      + '<v:shape id="s1" coordsize="4000,3000" fillcolor="#ffd320"'
      + ' style="position:absolute;width:113.35pt;height:85.05pt"'
      + ' path="m0,0l4000,1000l2000,3000l0,0e"><v:stroke color="#3465a4"/></v:shape>'
      + '</w:pict></w:r></w:p>';
    const r = importDocx(docx(body));
    expect(shape(r).attrs.shapePath).toBe('M 0 0 L 100 33.333 L 50 100 L 0 0');
    expect(shape(r).attrs.fillColor).toBe('#FFD320');
  });

  it('drops a formula that names no equation', () => {
    const r = importOdt(odt('<text:p><draw:custom-shape draw:style-name="gr1" text:anchor-type="paragraph"'
      + ' svg:width="4cm" svg:height="3cm"><text:p/><draw:enhanced-geometry draw:type="mso-spt100"'
      + ' svg:viewBox="0 0 21600 21600" draw:enhanced-path="M 0 0 L ?f0 ?f1 Z N"/></draw:custom-shape></text:p>'));
    expect(shape(r)).toBeUndefined();
    expect(r.warnings.some((w: string) => /shapes/i.test(w))).toBe(true);
  });
});

const shapes = (r: N): N[] => {
  const out: N[] = [];
  const walk = (n: N) => { if (n?.type === 'textBox') out.push(n); (n?.content ?? []).forEach(walk); };
  // A group opens as one node; dissolved, its members stand where they did as frames.
  walk(withoutGroups(r.content));
  return out;
};

describe('a Word connector preset', () => {
  it('draws the elbow its formula and adjust values give', () => {
    const outline = (name: string, adj = {}, flips = {}) => presetGeometry({ name, adj, ...flips }, 3600, 3600).path;
    expect(outline('bentConnector3')).toBe('M 0 0 L 50 0 L 50 100 L 100 100');
    expect(outline('bentConnector3', { adj1: 25000 }, { flipV: true })).toBe('M 0 100 L 25 100 L 25 0 L 100 0');
    expect(outline('bentConnector2', {}, { flipH: true })).toBe('M 100 0 L 0 0 L 0 100');
    expect(outline('curvedConnector3')).toBe('M 0 0 C 25 0 50 25 50 50 C 50 75 75 100 100 100');
    expect(outline('noSuchPreset')).toBe('');
  });

  it('imports as a box drawing that outline', () => {
    const body = '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="1800000" cy="720000"/>'
      + '<a:graphic><a:graphicData><wps:wsp><wps:cNvCnPr/><wps:spPr>'
      + '<a:xfrm flipV="1"><a:off x="0" y="0"/><a:ext cx="1800000" cy="720000"/></a:xfrm>'
      + '<a:prstGeom prst="bentConnector3"><a:avLst><a:gd name="adj1" fmla="val 25000"/></a:avLst></a:prstGeom>'
      + '<a:ln w="12700"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill><a:tailEnd type="triangle"/></a:ln></wps:spPr><wps:bodyPr/>'
      + '</wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
    const r = importDocx(zipSync({
      'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="${W}"`
        + ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"'
        + ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
        + ' xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">'
        + `<w:body>${body}</w:body></w:document>`),
    }));
    expect(shape(r).attrs.shapePath).toBe('M 0 100 L 25 100 L 25 0 L 100 0');
    expect(shape(r).attrs.strokeColor).toBe('#FF0000');
    expect(shape(r).attrs.arrowHeads).toBe('end');
    expect([...r.warnings]).toEqual([]);
  });
});

describe("an open outline's arrow heads", () => {
  it('point along the first and last segment, in real pixels', () => {
    expect(pathHeadPaths('M 0 0 L 100 0', 100, 10, 'end', 10)).toEqual(['M 100,0 L 90,3.5 L 90,-3.5 Z']);
    expect(pathHeadPaths('M 0 0 C 0 50 50 100 100 100', 100, 100, 'start', 10)).toEqual(['M 0,0 L 3.5,10 L -3.5,10 Z']);
    expect(pathHeadPaths('M 0 0 L 100 0 L 50 50 Z', 100, 100, 'both', 10)).toEqual([]);
  });

  it('come from the style ODF names them in', () => {
    const r = importOdt(odt('<text:p><draw:connector draw:style-name="grA" text:anchor-type="paragraph"'
      + ' svg:x1="1cm" svg:y1="0cm" svg:x2="6cm" svg:y2="2cm"'
      + ' svg:viewBox="0 0 5000 2000" svg:d="M0 0h2500v2000h2500"/></text:p>',
    '<style:style style:name="grA" style:family="graphic"><style:graphic-properties draw:stroke="solid"'
      + ' svg:stroke-color="#000000" draw:marker-start="Arrow" draw:marker-end="Arrow"/></style:style>'));
    expect(shape(r).attrs.arrowHeads).toBe('both');
  });

  it('round-trip through both formats', async () => {
    const box = { type: 'textBox', attrs: { width: 200, height: 100, shapePath: 'M 0 0 L 50 0 L 50 100 L 100 100',
      arrowHeads: 'start', strokeColor: '#000000' }, content: [{ type: 'paragraph' }] };
    const doc: N = { type: 'doc', content: [{ type: 'paragraph', content: [box] }] };
    const odtBytes = await buildOdt(doc, margins, 'portrait');
    expect(strFromU8(unzipSync(odtBytes)['styles.xml'])).toContain('draw:name="Arrow"');
    expect(shape(importOdt(odtBytes)).attrs.arrowHeads).toBe('start');
    const docxBytes = await buildDocx(doc, margins, 'portrait');
    expect(strFromU8(unzipSync(docxBytes)['word/document.xml'])).toContain('<a:headEnd type="triangle"/></a:ln>');
    expect(shape(importDocx(docxBytes)).attrs.arrowHeads).toBe('start');
  });
});

describe('an ODF shape group', () => {
  const group = '<style:style style:name="grG" style:family="graphic"><style:graphic-properties'
    + ' style:wrap="run-through" style:run-through="foreground" style:vertical-pos="from-top"'
    + ' style:vertical-rel="paragraph" style:horizontal-pos="from-left" style:horizontal-rel="paragraph"/></style:style>';

  it('opens as its members, placed where they sit in the anchor', () => {
    const r = importOdt(odt('<text:p>a<draw:g text:anchor-type="paragraph" draw:style-name="grG">'
      + '<draw:rect draw:style-name="gr1" svg:x="5cm" svg:y="1cm" svg:width="2cm" svg:height="1cm"><text:p/></draw:rect>'
      + '<draw:g><draw:ellipse draw:style-name="gr1" svg:x="8cm" svg:y="3cm" svg:width="1cm" svg:height="1cm"><text:p/></draw:ellipse></draw:g>'
      + '</draw:g></text:p>', group));
    const [rect, ellipse] = shapes(r);
    // A rectangle that does not grow with its text keeps its height (a thin bar as a rule).
    expect(rect.attrs).toMatchObject({ wrap: 'through', inFront: true, wrapOffset: 5, wrapOffsetY: 1, fillColor: '#FFD320', fixedHeight: true });
    expect(ellipse.attrs).toMatchObject({ shapeKind: 'ellipse', wrap: 'through', inFront: true, wrapOffset: 8, wrapOffsetY: 3 });
    expect([...r.warnings]).toEqual([]);
  });

  it('keeps an as-char group in the line, its other members over the first', () => {
    const r = importOdt(odt('<text:p>a<draw:g text:anchor-type="as-char" draw:style-name="grG">'
      + '<draw:rect draw:style-name="gr1" svg:x="0cm" svg:y="0cm" svg:width="2cm" svg:height="1cm"><text:p/></draw:rect>'
      + '<draw:line draw:style-name="gr1" svg:x1="1cm" svg:y1="0.5cm" svg:x2="3cm" svg:y2="2cm"><text:p/></draw:line>'
      + '</draw:g></text:p>', group));
    const para = (withoutGroups(r.content) as N).content[0];
    // The members' union box, 3cm by 2cm, is the group's place in the line: no member
    // fills it, so a picture holds it and both run through over it from its corner.
    const [rect, line] = para.content.filter((n: N) => n.type === 'textBox');
    expect(rect.attrs).toMatchObject({ wrap: 'through', wrapOffset: 0, wrapOffsetY: 0, wrapFromCarrier: true });
    expect(line.attrs).toMatchObject({ shapeKind: 'line', wrap: 'through', wrapOffset: 1, wrapOffsetY: 0.5 });
    const held = para.content.filter((n: N) => n.type === 'image' && !n.attrs.wrap);
    expect(held.map((n: N) => [Math.round(n.attrs.width / 37.8), Math.round(n.attrs.height / 37.8)])).toEqual([[3, 2]]);
  });

  it('wraps text round the whole group box, every member running over it (probed)', () => {
    const r = importOdt(odt('<text:p><draw:g text:anchor-type="paragraph" draw:style-name="grG">'
      + '<draw:rect draw:style-name="gr1" svg:x="2cm" svg:y="1cm" svg:width="2cm" svg:height="1cm"><text:p/></draw:rect>'
      + '<draw:rect draw:style-name="gr1" svg:x="8cm" svg:y="3cm" svg:width="2cm" svg:height="2cm"><text:p/></draw:rect>'
      + '</draw:g>a</text:p>', group.replace('run-through', 'parallel')));
    const held = (withoutGroups(r.content) as N).content[0].content.filter((n: N) => n.type === 'image');
    expect(held.map((n: N) => [n.attrs.wrap, n.attrs.wrapOffset, n.attrs.wrapOffsetY, Math.round(n.attrs.width / 37.8)]))
      .toEqual([[expect.not.stringMatching('through'), 2, 1, 8]]);
    expect(shapes(r).map((n: N) => [n.attrs.wrap, n.attrs.wrapOffset, n.attrs.wrapOffsetY])).toEqual([['through', 2, 1], ['through', 8, 3]]);
  });
});

describe('a DOCX shape group', () => {
  const E = (cm: number) => Math.round(cm * 360000);
  const fillOf = (f: string) => f === 'grp' ? '<a:grpFill/>' : `<a:solidFill><a:srgbClr val="${f}"/></a:solidFill>`;
  const xfrm = (t: string, [x, y, w, h, cx, cy, cw, ch]: number[]) => `<a:xfrm ${t}><a:off x="${E(x)}" y="${E(y)}"/><a:ext cx="${E(w)}" cy="${E(h)}"/>`
    + `<a:chOff x="${E(cx)}" y="${E(cy)}"/><a:chExt cx="${E(cw)}" cy="${E(ch)}"/></a:xfrm>`;
  const wsp = (x: number, y: number, w: number, h: number, f: string) => `<wps:wsp><wps:spPr><a:xfrm><a:off x="${E(x)}" y="${E(y)}"/>`
    + `<a:ext cx="${E(w)}" cy="${E(h)}"/></a:xfrm><a:prstGeom prst="rect"/>${fillOf(f)}</wps:spPr><wps:bodyPr/></wps:wsp>`;
  // An 8x4cm group at 2cm/1cm whose child space is half that, holding a 2x1 shape at its
  // child corner (1,1) and a 1x1 one in a nested group that halves its own space again.
  const open = (t: string, fill = '', behind = '0', wrap = '<wp:wrapNone/>', inline = false) => importDocx(zipSync({
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="${W}"`
      + ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"'
      + ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
      + ' xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'
      + ' xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"><w:body><w:p><w:r><w:drawing>'
      + (inline ? `<wp:inline><wp:extent cx="${E(8)}" cy="${E(4)}"/>` : `<wp:anchor behindDoc="${behind}"><wp:positionH relativeFrom="column"><wp:posOffset>${E(2)}</wp:posOffset></wp:positionH>`
      + `<wp:positionV relativeFrom="paragraph"><wp:posOffset>${E(1)}</wp:posOffset></wp:positionV><wp:extent cx="${E(8)}" cy="${E(4)}"/>${wrap}`)
      + `<a:graphic><a:graphicData><wpg:wgp><wpg:grpSpPr>${xfrm(t, [0, 0, 8, 4, 1, 1, 4, 2])}${fill}</wpg:grpSpPr>${wsp(1, 1, 1, 0.5, 'grp')}`
      + `<wpg:grpSp><wpg:grpSpPr>${xfrm('', [3, 1.5, 2, 1.5, 0, 0, 4, 3])}${fillOf('00FF00')}</wpg:grpSpPr>${wsp(2, 1, 2, 2, 'grp')}</wpg:grpSp>`
      + `</wpg:wgp></a:graphicData></a:graphic></wp:${inline ? 'inline' : 'anchor'}></w:drawing></w:r></w:p></w:body></w:document>`),
  }));
  const place = (n: N) => [n.attrs.wrapOffset ?? 2, n.attrs.wrapOffsetY ?? 1, Math.round(n.attrs.width / 3.78) / 10, n.attrs.rotation ?? 0];

  // Probed: LibreOffice draws each of these where the transform puts it.
  it.each([
    ['plain', '', [[2, 1, 2, 0], [8, 3, 2, 0]]],
    ['mirrored', 'flipH="1"', [[8, 1, 2, 0], [2, 3, 2, 0]]],
    ['turned', 'rot="5400000"', [[6.5, -0.5, 2, 90], [4, 5, 2, 90]]],
  ])('places every member through the %s transform, a nested group\'s too', (_, t, want) => {
    expect(shapes(open(t)).map(place)).toEqual(want);
  });

  it('fills a grpFill member from the nearest group that has a fill', () => {
    expect(shapes(open('', fillOf('FF0000'))).map((n: N) => n.attrs.fillColor)).toEqual(['#FF0000', '#00FF00']);
    expect(shapes(open('')).map((n: N) => n.attrs.fillColor)).toEqual([null, '#00FF00']);
  });

  it('puts every member on the side of the text the group is on', () => {
    expect(shapes(open('', '', '1')).map((n: N) => n.attrs.inFront)).toEqual([false, false]);
  });

  // The same group in VML: an 8x4cm box at 2cm/1cm whose coordinate space starts at 1000,1000
  // and spans 4000x2000, the nested one spanning 4000x3000 over its 2000x1500.
  const pt = (cm: number) => (cm * 72 / 2.54).toFixed(3);
  const vrect = (st: string) => `<v:rect style="position:absolute;${st}" fillcolor="#ff0000"><v:textbox>`
    + '<w:txbxContent><w:p/></w:txbxContent></v:textbox></v:rect>';
  const vml = (wrap: string, turn = '', inline = false) => importDocx(zipSync({
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="${W}" xmlns:v="${VML}" xmlns:w10="urn:schemas-microsoft-com:office:word">`
      + `<w:body><w:p><w:r><w:pict><v:group style="${inline ? '' : 'position:absolute;'}margin-left:${pt(2)}pt;margin-top:${pt(1)}pt;width:${pt(8)}pt;height:${pt(4)}pt;`
      + `mso-position-horizontal-relative:text;mso-position-vertical-relative:text${turn}" coordorigin="1000,1000" coordsize="4000,2000">`
      + `${vrect('left:1000;top:1000;width:1000;height:500')}<v:group style="position:absolute;left:3000;top:1500;width:2000;height:1500" coordsize="4000,3000">`
      + `${vrect('left:2000;top:1000;width:2000;height:2000')}</v:group>${wrap}</v:group></w:pict></w:r></w:p></w:body></w:document>`),
  }));

  // Probed: LibreOffice turns the members about the group's centre (within 1mm).
  it.each([
    ['plain', '', [[2, 1, 2, 0], [8, 3, 2, 0]]],
    ['turned', ';rotation:90', [[6.5, -0.5, 2, 90], [4, 5, 2, 90]]],
    // Its box centred in the default 15.92cm column, not each member on its own.
    ['centred', ';mso-position-horizontal:center', [[4.25, 1, 2, 0], [10.25, 3, 2, 0]]],
  ])('places every member of a %s VML group through its coordinate space, a nested group\'s too', (_, turn, want) => {
    expect(shapes(vml('', turn as string)).map(place)).toEqual(want);
    expect(shapes(vml('')).map((n: N) => [n.attrs.wrap, n.attrs.fillColor])).toEqual([['through', '#FF0000'], ['through', '#FF0000']]);
  });

  // Probed: LibreOffice draws a named colour, the short form and one with a palette index.
  it.each([
    ['yellow', 'red', ['#FFFF00', '#FF0000']],
    ['#f80', '#00ff00 [3]', ['#FF8800', '#00FF00']],
    ['windowText', 'window [65]', ['#000000', '#FFFFFF']],
  ])('reads VML fill %s and stroke %s as hex', (fill, stroke, want) => {
    const r = importDocx(docx(`<w:p><w:r><w:pict><v:rect style="width:50pt;height:20pt" fillcolor="${fill}"${stroke ? ` strokecolor="${stroke}"` : ''}>`
      + '<v:textbox><w:txbxContent><w:p/></w:txbxContent></v:textbox></v:rect></w:pict></w:r></w:p>'));
    expect([shape(r).attrs.fillColor ?? null, shape(r).attrs.strokeColor]).toEqual(want);
  });

  // Probed: LibreOffice sets an in-line group's box in the line, members over it (within 0.5mm).
  it.each([
    ['DrawingML', () => open('', '', '0', '', true)],
    ['VML', () => vml('', '', true)],
  ])('counts an in-line %s group\'s members from the picture holding its box in the line', (_, read) => {
    const doc = read().content as N;
    expect(doc.content[0].content.map((n: N) => n.type)).toEqual(['frameGroup']);
    const para = (withoutGroups(doc) as N).content[0].content;
    expect(para.map((n: N) => n.type)).toEqual(['textBox', 'textBox', 'image']);
    expect(shapes({ content: { content: para } } as N).map((n: N) => [n.attrs.wrapFromCarrier, ...place(n).slice(0, 3)]))
      .toEqual([[true, 0, 0, 2], [true, 6, 2, 2]]);
  });

  // Probed: LibreOffice wraps text round the whole group box, not round its first member.
  it.each([
    ['DrawingML', () => open('', '', '0', '<wp:wrapSquare wrapText="bothSides"/>')],
    ['VML', () => vml('<w10:wrap type="square"/>')],
  ])('wraps text round a %s group\'s whole box, every member running over it', (_, read) => {
    const r = read();
    const held = (withoutGroups(r.content) as N).content[0].content.filter((n: N) => n.type === 'image');
    expect(held.map((n: N) => [n.attrs.wrap, n.attrs.wrapOffset, n.attrs.wrapOffsetY, Math.round(n.attrs.width / 3.78) / 10]))
      .toEqual([[expect.not.stringMatching('through'), 2, 1, 8]]);
    expect(shapes(r).map((n: N) => [n.attrs.wrap, ...place(n).slice(0, 3)])).toEqual([['through', 2, 1, 2], ['through', 8, 3, 2]]);
  });
});

// Legacy VML drawings (a document in compatibility mode 11): a line comes in as the line kind,
// a polyline and a curve as freeforms, each at the frame its points span, in a group too.
describe('a VML line, polyline and curve', () => {
  const pos = 'position:absolute;z-index:1;mso-position-horizontal-relative:text;mso-position-vertical-relative:text';
  const read = (pict: string) => importDocx(zipSync({
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="${W}" xmlns:v="${VML}" xmlns:w10="urn:schemas-microsoft-com:office:word">`
      + `<w:body><w:p><w:r><w:t>x</w:t></w:r><w:r><w:pict>${pict}</w:pict></w:r></w:p></w:body></w:document>`),
  }));
  const cm = (px: number) => Math.round(px / 3.78) / 10;
  const look = (n: N) => [n.attrs.shapeKind ?? n.attrs.shapePath ?? 'box', cm(n.attrs.width ?? 0), cm(n.attrs.height ?? 0),
    !!n.attrs.flipH, !!n.attrs.flipV, n.attrs.wrapOffset ?? 0, n.attrs.wrapOffsetY ?? 0];

  it.each([
    // From (72pt, 36pt) back to (0, 108pt): a 1-inch square at the column's edge, 0.5in down, run right to left.
    ['a line, with its head and pen', `<v:line style="${pos}" from="72pt,36pt" to="0,108pt" strokecolor="red" strokeweight="2pt"><v:stroke endarrow="block"/></v:line>`,
      [['lineArrow', 2.5, 2.5, true, false, 0, 1.27]]],
    ['a polyline', `<v:polyline style="${pos}" points="0,0,72pt,36pt,144pt,0" filled="f"/>`, [['M 0 0 L 50 100 L 100 0', 5.1, 1.3, false, false, 0, 0]]],
    ['a curve', `<v:curve style="${pos}" from="0,0" control1="36pt,72pt" control2="108pt,72pt" to="144pt,0" filled="f"/>`,
      [['M 0 0 C 25 100 75 100 100 0', 5.1, 2.5, false, false, 0, 0]]],
    // A 2in × 1in group at 0.5in spanning 2000 × 1000: its line runs from 1000,0 to 2000,1000.
    ['a line in a group', `<v:group style="${pos};margin-left:36pt;width:144pt;height:72pt" coordsize="2000,1000">`
      + '<v:rect style="position:absolute;left:0;top:0;width:1000;height:1000" fillcolor="red"/><v:line from="1000,0" to="2000,1000"/></v:group>',
      [['box', 2.5, 2.5, false, false, 1.27, 0], ['line', 2.5, 2.5, false, false, 3.81, 0]]],
  ])('reads %s, and DOCX keeps it', async (_, pict, want) => {
    const r = read(pict);
    expect([...r.warnings]).toEqual([]);
    expect(shapes(r).map(look)).toEqual(want);
    expect(shapes(importDocx(await buildDocx(withoutGroups(r.content) as N))).map(look)).toEqual(want);
  });

  it('takes the pen of a line', () => {
    const a = shape(read(`<v:line style="${pos}" from="0,0" to="72pt,0" strokecolor="red" strokeweight="2pt"/>`)).attrs;
    expect(a.strokeColor).toBe('#FF0000');
    expect(a.fillColor ?? null).toBeNull();
  });
});

describe('a group of frames', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII=';
  const px = (cm: number) => Math.round((cm * 96 / 2.54) * 1000) / 1000;
  const box = { type: 'textBox', attrs: { width: px(3), height: px(2), wrap: 'through', inFront: true, wrapOffset: 0, wrapOffsetY: 0, fillColor: '#FF0000' },
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'in the group' }] }] };
  const pic = { type: 'image', attrs: { src: PNG, width: px(2), height: px(1), wrap: 'through', inFront: true, wrapOffset: 3, wrapOffsetY: 2 } };
  // In a cell, a paragraph's own size goes onto every run, the group's marks included.
  const doc = (place: Record<string, unknown>, cell = false) => {
    const para = { type: 'paragraph', ...(cell ? { attrs: { fontSize: '9pt' } } : {}), content: [
      { type: 'text', text: 'before ' }, { type: 'frameGroup', attrs: { ...place, width: px(5), height: px(3) }, content: [box, pic] }, { type: 'text', text: ' after' }] };
    return { type: 'doc', content: [cell ? { type: 'table', content: [{ type: 'tableRow', content: [
      { type: 'tableCell', attrs: { colspan: 1, rowspan: 1 }, content: [para] }] }] } : para] };
  };
  const toOdt = async (d: N) => importOdt(await buildOdt(d, margins, 'portrait')).content as N;
  const toDocx = async (d: N) => importDocx(await buildDocx(d, margins, 'portrait')).content as N;
  const groupsOf = (d: N): N[] => {
    const out: N[] = [];
    const walk = (n: N) => { if (n?.type === 'frameGroup') out.push(n); else (n?.content ?? []).forEach(walk); };
    walk(d);
    return out;
  };
  const r1 = (v: unknown) => Math.round(((v as number) ?? 0) * 10) / 10;
  const shape = (g: N) => ({
    place: [g.attrs.wrap ?? 'inline', g.attrs.wrap ? r1(g.attrs.wrapOffset) : null, g.attrs.wrap ? r1(g.attrs.wrapOffsetY) : null, r1(g.attrs.width / 37.795), r1(g.attrs.height / 37.795)],
    members: g.content.map((m: N) => [m.type, r1(m.attrs.wrapOffset), r1(m.attrs.wrapOffsetY), r1(m.attrs.width / 37.795), r1(m.attrs.height / 37.795)]),
  });
  const want = (place: unknown[]) => ({ place: [...place, 5, 3], members: [['textBox', 0, 0, 3, 2], ['image', 3, 2, 2, 1]] });

  it.each([
    ['in front of the text', { wrap: 'through', inFront: true, wrapOffset: 2, wrapOffsetY: 1 }, ['through', 2, 1]],
    ['in the line', {}, ['inline', null, null]],
    ['with the text round it', { wrap: 'left', wrapOffset: 1, wrapOffsetY: 0.5, wrapDist: 0.3 }, ['left', 1, 0.5]],
    ['in a sized table cell', {}, ['inline', null, null], true],
  ])('keeps a group %s through ODT, DOCX and across', async (_, place, at, cell = false) => {
    const d = doc(place, cell);
    const trips: [string, (x: N) => Promise<N>][] = [['odt', toOdt], ['docx', toDocx],
      ['odt-docx', async (x) => toDocx(await toOdt(x))], ['docx-odt', async (x) => toOdt(await toDocx(x))]];
    for (const [name, trip] of trips) {
      const groups = groupsOf(await trip(d));
      expect({ name, groups: groups.map(shape) }).toEqual({ name, groups: [want(at)] });
      expect(groups[0].content[0].content[0].content[0].text).toBe('in the group');
    }
  });

  // Turned, a member reaches past its own box, so its offsets start left of the group's corner.
  it.each([['free', { wrap: 'through', inFront: true, wrapOffset: 2, wrapOffsetY: 1 }], ['in the line', {}], ['wrapped', { wrap: 'left', wrapOffset: 1, wrapOffsetY: 0.5 }]])('keeps the box round a turned member, %s', async (_, place) => {
    const turned = { ...pic, attrs: { ...pic.attrs, rotation: 90, wrapOffset: -0.5, wrapOffsetY: 0.5 } };
    const d = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'frameGroup', attrs: { ...place, width: px(6), height: px(4) }, content: [turned, { ...box, attrs: { ...box.attrs, wrapOffset: 3, wrapOffsetY: 2 } }] }] }] };
    for (const [name, x] of [['odt', await toOdt(d)], ['docx', await toDocx(d)]] as const) {
      expect([name, groupsOf(x).map(shape)]).toEqual([name, groupsOf(d).map(shape)]);
    }
  });

  // Overlapping members lie over each other as before: by rank, then as they stand in the group.
  it.each([['by rank', [2, 0, 1], 'BCA'], ['as they stand', [0, 0, 0], 'ABC']])('keeps which member lies over which, %s', async (_, ranks, order) => {
    const members = ['A', 'B', 'C'].map((name, i) => ({ ...box, attrs: { ...box.attrs, wrapOffset: i, zIndex: ranks[i] }, content: [{ type: 'paragraph', content: [{ type: 'text', text: name }] }] }));
    const d = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'frameGroup', attrs: { wrap: 'through', inFront: true, wrapOffset: 1, wrapOffsetY: 1, width: px(5), height: px(2) }, content: members }] }] };
    const painted = (x: N) => [...groupsOf(x)[0].content].sort((m: N, n: N) => (m.attrs.zIndex ?? 0) - (n.attrs.zIndex ?? 0)).map((m: N) => m.content[0].content[0].text).join('');
    for (const [name, x] of [['odt', await toOdt(d)], ['docx', await toDocx(d)], ['odt-docx', await toDocx(await toOdt(d))], ['docx-odt', await toOdt(await toDocx(d))]] as const) {
      expect([name, painted(x)]).toEqual([name, order]);
    }
  });
});

// Kinds of drawing the editor has no model for: what they hold must still open and be saved.
describe('a drawing of another kind', () => {
  const text = (n: N): string => n?.text ?? (n?.content ?? []).map(text).join('|');
  const saves = async (doc: N) => [importDocx(await buildDocx(doc)).content, importOdt(await buildOdt(doc)).content];
  const FRAME = 'draw:style-name="gr1" text:anchor-type="paragraph" svg:x="1cm" svg:y="1cm" svg:width="4cm" svg:height="4cm"';

  it.each([
    ['circle', ''], ['ellipse', 'draw:kind="section" draw:start-angle="0" draw:end-angle="90"'], ['caption', ''],
    ['polygon', 'svg:viewBox="0 0 10 10" draw:points="0,0 10,0 5,10"'],
    ['connector', 'svg:viewBox="0 0 10 10" svg:d="M0 0H5V10H10"'],
  ])('keeps the text of an ODF %s', async (name, own) => {
    const doc = importOdt(odt(`<text:p>x<draw:${name} ${FRAME} ${own}><text:p>inside</text:p></draw:${name}></text:p>`)).content as N;
    for (const d of [doc, ...await saves(doc)]) expect(text(d)).toContain('inside');
  });

  const LINE = 'draw:style-name="gr1" text:anchor-type="paragraph" svg:x1="1cm" svg:y1="1cm" svg:x2="5cm"';
  it.each([
    ['line', `${LINE} svg:y2="1cm"`], ['line', `${LINE} svg:y2="3cm"`], ['measure', `${LINE} svg:y2="1cm"`],
    ['connector', `${LINE} svg:y2="1cm" svg:viewBox="0 0 4001 1" svg:d="M0 0h4000"`],
    ['regular-polygon', `${FRAME} draw:corners="6"`], ['custom-shape', FRAME],
  ])('keeps the text of an ODF %s (%s)', async (name, own) => {
    const el = `<draw:${name} ${own}><text:p>inside</text:p></draw:${name}>`;
    for (const body of [`<text:p>x${el}</text:p>`, `<text:p>x<draw:g text:anchor-type="paragraph">${el}<draw:rect ${FRAME}/></draw:g></text:p>`]) {
      const doc = importOdt(odt(body)).content as N;
      for (const d of [doc, ...await saves(doc)]) expect(text(d)).toContain('inside');
    }
  });

  it('keeps a level connector, with and without text', () => {
    const at = (inner: string) => shape(importOdt(odt(`<text:p>x<draw:connector ${LINE} svg:y2="1cm" svg:viewBox="0 0 4001 1" svg:d="M0 0h4000">${inner}</draw:connector></text:p>`))).attrs;
    expect(at('')).toMatchObject({ shapeKind: 'line', width: 151.18, height: 0 });
    expect(at('<text:p>a</text:p>')).toMatchObject({ shapePath: 'M 0 50 L 100 50', width: 151.18 });
  });

  it('keeps what a form control shows, but no password, and reports a 3D scene', async () => {
    const FORM = 'xmlns:form="urn:oasis:names:tc:opendocument:xmlns:form:1.0"';
    const controls = ['<form:fixed-text form:id="c0" form:label="Name:"/>', '<form:text form:id="c1" form:value="old" form:current-value="Ada"/>',
      '<form:textarea form:id="c2"><text:p>first</text:p><text:p>second</text:p></form:textarea>', '<form:checkbox form:id="c3" form:label="Yes" form:current-state="checked"/>',
      '<form:listbox form:id="c4"><form:option form:label="red"/><form:option form:label="blue" form:current-selected="true"/></form:listbox>',
      '<form:password form:id="c5" form:value="secret"/>'];
    const { content, warnings } = importOdt(odt(`<office:forms ${FORM}><form:form>${controls.join('')}</form:form></office:forms>`
      + controls.map((_, i) => `<text:p>x<draw:control ${FRAME} draw:control="c${i}"/></text:p>`).join('')));
    for (const d of [content, ...await saves(content)]) {
      const t = text(d as N);
      for (const said of ['Name:', 'Ada', 'first', 'second', '☒ Yes', 'blue']) expect(t).toContain(said);
      expect(t).not.toMatch(/secret|old|red/);
    }
    expect(warnings).toHaveLength(1);
    expect(importOdt(odt('<text:p>x<dr3d:scene xmlns:dr3d="urn:oasis:names:tc:opendocument:xmlns:dr3d:1.0"/></text:p>')).warnings).toHaveLength(1);
  });

  it('draws the part of an ellipse draw:kind names', () => {
    const path = (own: string) => shape(importOdt(odt(`<text:p>x<draw:ellipse ${FRAME} ${own}/></text:p>`))).attrs.shapePath;
    expect(path('draw:kind="section" draw:start-angle="0" draw:end-angle="90"')).toMatch(/^M 100 50 C .* 50 0 L 50 50 Z$/);
    expect(path('draw:kind="full"')).toBeFalsy();
  });

  const OFFICE = 'http://schemas.microsoft.com/office';
  const DML = 'http://schemas.openxmlformats.org/drawingml/2006';
  const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
  const xfrm = (x: number) => `<a:xfrm><a:off x="${x}" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm>`;
  const box = (t: string, x: number, more = '') => `<wps:wsp><wps:cNvSpPr/><wps:spPr>${xfrm(x)}<a:prstGeom prst="rect"/></wps:spPr><wps:txbx><w:txbxContent><w:p><w:r><w:t>${t}</w:t></w:r></w:p>${more}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>`;
  const pic = `<pic:pic><pic:blipFill><a:blip r:embed="rP"/></pic:blipFill><pic:spPr>${xfrm(1905000)}</pic:spPr></pic:pic>`;
  const drawing = (inner: string, uri = 'x') => `<w:drawing><wp:inline><wp:extent cx="2857500" cy="952500"/><a:graphic><a:graphicData uri="${uri}">${inner}</a:graphicData></a:graphic></wp:inline></w:drawing>`;
  const beside = (inner: string, fallback: string) => `<mc:AlternateContent><mc:Choice Requires="x">${inner}</mc:Choice><mc:Fallback>${fallback}</mc:Fallback></mc:AlternateContent>`;
  const group = (inner: string) => `<wpg:wgp><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1905000" cy="952500"/><a:chOff x="0" y="0"/><a:chExt cx="1905000" cy="952500"/></a:xfrm></wpg:grpSpPr>${inner}</wpg:wgp>`;
  const word = (run: string) => importDocx(zipSync({
    'word/document.xml': strToU8(`<w:document xmlns:w="${W}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="${DML}/wordprocessingDrawing" xmlns:a="${DML}/main" xmlns:pic="${DML}/picture" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="${OFFICE}/word/2010/wordprocessingShape" xmlns:wpg="${OFFICE}/word/2010/wordprocessingGroup" xmlns:wpc="${OFFICE}/word/2010/wordprocessingCanvas" xmlns:w14="${OFFICE}/word/2010/wordml" xmlns:cx="${OFFICE}/drawing/2014/chartex"><w:body><w:p><w:r>${run}</w:r></w:p></w:body></w:document>`),
    'word/_rels/document.xml.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rP" Type="x/image" Target="media/i.png"/><Relationship Id="rX" Type="x/chartEx" Target="charts/chartEx1.xml"/></Relationships>'),
    'word/media/i.png': PNG, 'word/charts/chartEx1.xml': strToU8('<cx:chartSpace xmlns:cx="x"/>'),
  })).content as N;
  const pictures = (n: N): N[] => (n?.type === 'image' && !/^data:image\/svg/.test(n.attrs.src) ? [n] : []).concat((n?.content ?? []).flatMap(pictures));

  it('opens every member of a Word drawing canvas', async () => {
    const doc = word(drawing(`<wpc:wpc><wpc:bg/>${box('one', 0)}${group(box('two', 952500))}${beside('<w14:contentPart/>', pic)}</wpc:wpc>`));
    expect(shapes({ content: doc }).map((s) => s.attrs.wrapOffset)).toEqual([0, 2.646]);
    for (const d of [doc, ...await saves(doc)]) {
      expect(text(d)).toMatch(/one.*two/);
      expect(pictures(d).filter((p) => p.attrs.width === 100)).toHaveLength(1);
    }
  });

  it("keeps a text box whose text holds a group", () => {
    const doc = word(drawing(box('outer', 0, `<w:p><w:r>${drawing(group(box('inner', 0)))}</w:r></w:p>`)));
    expect(text(doc)).toMatch(/outer.*inner/);
  });

  it.each([['ink', '<w14:contentPart/>'], ['a chart of Office 2016', '<cx:chart r:id="rX"/>']])('shows the picture Word saves beside %s', async (_, inner) => {
    const doc = word(beside(drawing(inner), drawing(pic)));
    for (const d of [doc, ...await saves(doc)]) expect(pictures(d)).toHaveLength(1);
    expect(Object.keys(unzipSync(new Uint8Array(await buildDocx(doc)))).filter((f) => /chart/i.test(f))).toEqual([]);
  });
});
