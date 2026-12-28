// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { convertUnsupportedImages, keptPictureFor, keptPictureOf } from '../../src/lib/import/imageFormats';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { importRtf } from '../../src/lib/import/rtf';
import { getSchema } from '@tiptap/core';
import { DOMParser as PMDOMParser } from '@tiptap/pm/model';
import { extensions } from '../../src/lib/editor/extensions';
import { boxClipboardSerializer } from '../../src/lib/editor/extensions/textBox';
import { htmlDocument } from '../../src/lib/export/textExport';
import { epubPackage } from '../../src/lib/export/epub';
import { rtfDocument } from '../../src/lib/export/rtf';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';

type N = { type: string; attrs: Record<string, any>; marks?: { type: string; attrs: any }[]; content?: N[] };
const all = (v: any, type: string): N[] => Array.isArray(v) ? v.flatMap((x) => all(x, type))
  : v && typeof v === 'object' ? [...(v.type === type ? [v] : []), ...Object.values(v).flatMap((x) => all(x, type))] : [];

const text = (head: string) => strToU8(`${head} nothing here can decode this`, true);
// A TIFF of 60000 x 60000 pixels at 300 dpi, beyond the import limit: only its directory.
const TIFF = (() => {
  const out = new Uint8Array(120), d = new DataView(out.buffer);
  out.set([0x49, 0x49, 42, 0, 8, 0, 0, 0, 5, 0]);
  [[256, 4, 60000], [257, 4, 60000], [282, 5, 100], [283, 5, 100], [296, 3, 2]].forEach(([tag, type, v], i) => {
    const at = 10 + 12 * i;
    d.setUint16(at, tag, true); d.setUint16(at + 2, type, true); d.setUint32(at + 4, 1, true); d.setUint32(at + 8, v, true);
  });
  d.setUint32(100, 300, true); d.setUint32(104, 1, true);
  return out;
})();

const A = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"';
const PIC = 'uri="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const spPr = '<pic:spPr><a:xfrm rot="5400000" flipH="1"><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm></pic:spPr>';
const picXml = '<pic:pic><pic:nvPicPr><pic:cNvPr id="4" name="m" descr="Alt text"/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rP"/><a:srcRect l="10000" t="20000"/></pic:blipFill>' + `${spPr}</pic:pic>`;
const inner = `<wp:extent cx="952500" cy="952500"/><wp:wrapSquare wrapText="bothSides"/><wp:docPr id="1" name="n" descr="Alt text"><a:hlinkClick r:id="rL"/></wp:docPr><a:graphic><a:graphicData ${PIC}>${picXml}</a:graphicData></a:graphic>`;
const at = '<wp:positionH relativeFrom="column"><wp:posOffset>720000</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>360000</wp:posOffset></wp:positionV>';
const anchored = `<w:drawing><wp:anchor behindDoc="0">${at}${inner}</wp:anchor></w:drawing>`;
const inline = `<w:drawing><wp:inline>${inner}</wp:inline></w:drawing>`;
const shape = (uri: string, body: string) => `<w:drawing><wp:anchor behindDoc="0">${at}<wp:extent cx="1905000" cy="1905000"/><wp:wrapNone/><wp:docPr id="2" name="b"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/${uri}">${body}</a:graphicData></a:graphic></wp:anchor></w:drawing>`;
const box = shape('wordprocessingShape', `<wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1905000" cy="1905000"/></a:xfrm><a:prstGeom prst="rect"/></wps:spPr><wps:txbx><w:txbxContent><w:p><w:r>${inline}</w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>`);
const group = shape('wordprocessingGroup', `<wpg:wgp><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1905000" cy="1905000"/><a:chOff x="0" y="0"/><a:chExt cx="1905000" cy="1905000"/></a:xfrm></wpg:grpSpPr>${picXml}<wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="952500" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm><a:prstGeom prst="rect"/></wps:spPr><wps:bodyPr/></wps:wsp></wpg:wgp>`);
const vml = (id: string) => `<w:pict><v:shape id="${id}" alt="Alt text" href="https://example.org/" style="width:75pt;height:75pt"><v:imagedata r:id="rP" cropleft="6554f" croptop="13107f"/></v:shape></w:pict>`;

type Media = [name: string, bytes: Uint8Array];
const rels = ([name]: Media, target: string, more = '') => strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rP" Type="x/image" Target="${target}${name}"/><Relationship Id="rL" Type="x/hyperlink" Target="https://example.org/" TargetMode="External"/>${more}</Relationships>`);
function docx(media: Media, run = anchored, { target = 'media/', header = '', bullet = false } = {}): Uint8Array {
  const item = bullet ? '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>item</w:t></w:r></w:p>' : '';
  return zipSync({
    'word/document.xml': strToU8(`<w:document ${A}><w:body><w:p><w:r>${run}</w:r></w:p>${item}<w:sectPr>${header ? '<w:headerReference w:type="default" r:id="rH"/>' : ''}<w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`),
    'word/_rels/document.xml.rels': rels(media, target, header ? `<Relationship Id="rH" Type="x/header" Target="header1.xml"/>` : ''),
    ...(header ? { 'word/header1.xml': strToU8(`<w:hdr ${A}><w:p><w:r>${header}</w:r></w:p></w:hdr>`), 'word/_rels/header1.xml.rels': rels(media, target) } : {}),
    ...(bullet ? {
      'word/numbering.xml': strToU8(`<w:numbering ${A}><w:numPicBullet w:numPicBulletId="0">${vml('_x0000_i1025')}</w:numPicBullet><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlPicBulletId w:val="0"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`),
      'word/_rels/numbering.xml.rels': rels(media, target),
    } : {}),
    [`word/media/${media[0]}`]: media[1],
  });
}
const odt = (files: Media[], images = files.map(([n]) => `<draw:image xlink:href="Pictures/${n}"/>`).join(''), size = 'svg:width="2cm" svg:height="2cm"') => zipSync({
  'content.xml': strToU8(`<office:document-content xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"><office:automatic-styles><style:style style:name="f" style:family="graphic"><style:graphic-properties style:wrap="parallel" style:horizontal-pos="from-left" style:vertical-pos="from-top" fo:clip="rect(0.5cm, 0cm, 0cm, 0.25cm)"/></style:style></office:automatic-styles><office:body><office:text><text:p><draw:a xlink:href="https://example.org/"><draw:frame draw:style-name="f" svg:x="2cm" svg:y="1cm" ${size} text:anchor-type="paragraph">${images}<svg:desc>Alt text</svg:desc></draw:frame></draw:a></text:p></office:text></office:body></office:document-content>`),
  ...Object.fromEntries(files.map(([n, b]) => [`Pictures/${n}`, b])),
});

const open = async (format: 'docx' | 'odt', file: Uint8Array) => (format === 'docx' ? importDocx : importOdt)(file, await convertUnsupportedImages(file)) as any;
const save = async (format: 'docx' | 'odt', res: any) => {
  const hf = { header: res.header, footer: null, pageCount: 1 } as any;
  return new Uint8Array(await (format === 'docx' ? buildDocx : buildOdt)(res.content, undefined, undefined, hf, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, res.decor));
};
// The pictures of a package with the type it lists for each.
const media = (file: Uint8Array): { bytes: Uint8Array; type?: string }[] => {
  const files = unzipSync(file), types = files['[Content_Types].xml'], xml = strFromU8(types ?? files['META-INF/manifest.xml']);
  return Object.keys(files).filter((p) => /^(word\/media|Pictures)\/./.test(p)).map((p) => {
    const tag = new RegExp(types ? `<Default[^>]*Extension="${p.split('.').pop()}"[^>]*>` : `<manifest:file-entry[^>]*full-path="${p}"[^>]*>`).exec(xml)?.[0] ?? '';
    return { bytes: files[p], type: /(?:ContentType|media-type)="([^"]*)"/.exec(tag)?.[1] };
  });
};
const looks = ({ attrs: a, marks }: N) => ({
  size: [a.width, a.height].map(Math.round), at: [a.wrap, a.wrapOffset, a.wrapOffsetY], alt: a.alt, rotation: a.rotation ?? 0, flipH: a.flipH ?? false,
  crop: Object.values(a.crop ?? {}).map((v) => Math.round((v as number) * 100)), link: marks?.find((m) => m.type === 'link')?.attrs.href,
});

const KINDS: [kind: string, file: Media, type: string][] = [
  ['a TIFF beyond the limits', ['a.tif', TIFF], 'image/tiff'],
  ['a damaged TIFF', ['a.tiff', text('II')], 'image/tiff'],
  ['a damaged WMF', ['a.wmf', text('w')], 'image/x-wmf'],
  ['a damaged EMF', ['a.emf', text('e')], 'image/x-emf'],
  ['EPS', ['a.eps', text('%!PS-Adobe-3.0 EPSF-3.0')], 'image/x-eps'],
  ['PCX', ['a.pcx', text('\n')], 'image/x-pcx'],
  ['PICT', ['a.pct', text('p')], 'image/pict'],
  ['SVM', ['a.svm', text('VCLMTF')], 'image/x-svm'],
  ['HD Photo', ['a.wdp', text('II\xbc')], 'image/vnd.ms-photo'],
  ['PDF', ['a.pdf', text('%PDF-1.4')], 'application/pdf'],
  ['HEIC', ['a.heic', text('h')], 'image/heic'],
  ['JPEG XL', ['a.jxl', text('\xff\x0a')], 'image/jxl'],
  ['an unknown kind', ['a.xyz', text('?')], 'image/x-xyz'],
  ['one named like a part of the package', ['a.xml2', text('?')], 'image/x-xml2'],
];

describe('a picture shown as a placeholder', () => {
  it.each(KINDS)('keeps its file and its look through both formats: %s', async (_kind, file, type) => {
    for (const [from, source] of [['docx', docx(file)], ['odt', odt([file])]] as const) {
      let res = await open(from, source);
      const first = all(res.content, 'image')[0];
      expect(first.attrs.src).toMatch(/^data:image\/svg\+xml/);
      expect(looks(first)).toMatchObject({ alt: 'Alt text', link: 'https://example.org/', at: ['left', 2, 1] });
      expect(looks(first).crop).not.toEqual([]);
      for (const to of ['docx', 'odt', 'odt', 'docx'] as const) {
        const saved = await save(to, res);
        expect(media(saved)).toEqual([{ bytes: file[1], type }]);
        res = await open(to, saved);
        expect(looks(all(res.content, 'image')[0])).toEqual(looks(first));
      }
    }
  });

  it('keeps it in a text box, a group, a VML picture, a header, a bullet and a watermark', async () => {
    const file: Media = ['a.tif', TIFF];
    for (const run of [box, group, vml('p')]) {
      const res = await open('docx', docx(file, run));
      const first = looks(all(res.content, 'image')[0]);
      expect(first).toMatchObject({ alt: 'Alt text', crop: [10, 20, 0, 0], ...(run === vml('p') ? {} : { rotation: 90, flipH: true }), ...(run === group ? {} : { link: 'https://example.org/' }) });
      for (const to of ['docx', 'odt'] as const) {
        const saved = await save(to, res);
        expect(media(saved)).toEqual([{ bytes: TIFF, type: 'image/tiff' }]);
        expect(looks(all((await open(to, saved)).content, 'image')[0])).toMatchObject({ alt: 'Alt text', crop: [10, 20, 0, 0], link: first.link });
      }
    }
    const res = await open('docx', docx(file, inline, { header: inline + vml('WordPictureWatermark1'), bullet: true }));
    for (const to of ['docx', 'odt'] as const) {
      const saved = await save(to, res);
      const kept = media(saved).filter((m) => m.type === 'image/tiff');
      expect(kept).toHaveLength(4);
      for (const m of kept) expect(m.bytes).toEqual(TIFF);
      const back = await open(to, saved);
      expect(back.decor.picture.original).toBe(res.decor.picture.original);
      expect(all(back.content, 'bulletList')[0].attrs.bulletImage.original).toBe(res.decor.picture.original);
    }
  });

  it('leaves nothing behind once the picture is replaced', async () => {
    const res = await open('docx', docx(['a.tif', TIFF]));
    const node = all(res.content, 'image')[0];
    Object.assign(node.attrs, { src: 'data:image/png;base64,iVBORw0KGgo=', original: null });
    for (const to of ['docx', 'odt'] as const) expect(media(await save(to, res)).map((m) => m.type)).toEqual(['image/png']);
  });

  it('is found behind a relationship that starts at the package root', async () => {
    const res = await open('docx', docx(['a.tif', TIFF], anchored, { target: '/word/media/' }));
    expect(all(res.content, 'image')[0].attrs.original).toMatch(/^data:image\/tiff;/);
  });

  it('is not skipped in a frame that states no size', async () => {
    const res = await open('odt', odt([['a.tif', TIFF]], undefined, 'style:rel-width="50%"'));
    expect(media(await save('odt', res))).toEqual([{ bytes: TIFF, type: 'image/tiff' }]);
  });
});

describe('a picture the editor shows', () => {
  const PNG = text('\x89PNG');
  it('is what a frame writes where the undrawn one is only its alternative', async () => {
    const res = await open('odt', odt([['a.png', PNG], ['b.emf', text('e')]]));
    expect(all(res.content, 'image')[0].attrs.original).toBeUndefined();
    const primary = await open('odt', odt([['b.jxl', text('j')], ['a.png', PNG]]));
    expect(media(await save('odt', primary)).map((m) => m.type)).toEqual(['image/jxl']);
    expect(media(await save('docx', primary)).map((m) => m.type)).toEqual(['image/png']);
  });

  it('keeps no second copy of a TIFF turned into a PNG', () => {
    expect(keptPictureOf(TIFF, 'a.tif', true)).toBeNull();
  });

  it.each([['webp'], ['avif'], ['svg']])('is in a DOCX though no canvas could draw it: %s', async (ext) => {
    const file: Media = [`a.${ext}`, text('damaged')];
    for (const run of [anchored, box, group]) {
      const saved = await save('docx', await open('docx', docx(file, run)));
      expect(media(saved)).toEqual([{ bytes: file[1], type: ext === 'svg' ? 'image/svg+xml' : `image/${ext}` }]);
    }
  });

  it('keeps the metafile an RTF holds', () => {
    const hex = [...text('w')].map((b) => b.toString(16).padStart(2, '0')).join('');
    const res = importRtf(strToU8(`{\\rtf1 {\\pict\\wmetafile8\\picwgoal1440\\pichgoal720 ${hex}}\\par}`)) as any;
    expect(keptPictureFor(all(res.content, 'image')[0].attrs, 'docx')?.bytes).toEqual(text('w'));
  });
});

it('takes no pasted original of a kind the package uses for something else', () => {
  for (const mime of ['image/x-xml', 'image/x-rels', 'image/x-png', 'text/html', 'image/x-a"b'])
    expect(keptPictureFor({ original: `data:${mime};base64,AAAA`, src: '' }, 'odt')).toBeNull();
});

// A picture whose file holds only its address: one of `docx()`'s, its media taken out.
const escapeAttr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
function linkedDocx(address: string, run = anchored, header = '', embedded?: Media): Uint8Array {
  const files = unzipSync(docx(embedded ?? ['a.png', text('x')], run, { header }));
  if (!embedded) delete files['word/media/a.png'];
  for (const path of Object.keys(files)) {
    const xml = strFromU8(files[path], path.includes('media'));
    if (path.endsWith('.rels')) files[path] = strToU8(xml.replace(/<Relationship Id="rP"[^>]*>/, (rel) => `${embedded ? rel : ''}<Relationship Id="rK" Type="x/image" Target="${escapeAttr(address)}" TargetMode="External"/>`));
    else if (path.endsWith('.xml')) files[path] = strToU8(xml.replace(/r:embed="rP"/g, embedded ? 'r:embed="rP" r:link="rK"' : 'r:link="rK"').replace(/imagedata r:id="rP"/g, 'imagedata r:href="rK"'));
  }
  return zipSync(files);
}
const linkedOdt = (address: string, size?: string) => odt([], `<draw:image xlink:href="${escapeAttr(address)}"/>`, size);
// The addresses a package links a picture to, and that every part of it is well-formed.
const addresses = (file: Uint8Array): string[] => {
  const files = unzipSync(file), out: string[] = [];
  for (const [path, bytes] of Object.entries(files)) {
    if (!/\.(xml|rels)$/.test(path)) continue;
    const doc = new DOMParser().parseFromString(strFromU8(bytes), 'application/xml');
    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
    for (const e of Array.from(doc.getElementsByTagName('*'))) {
      if (e.localName === 'Relationship' && /\/image$/.test(e.getAttribute('Type')!) && e.getAttribute('TargetMode') === 'External') out.push(e.getAttribute('Target')!);
      const href = e.localName === 'image' ? e.getAttribute('xlink:href') : null;
      if (href && !/^(\.\/)?Pictures\//.test(href)) out.push(href);
    }
  }
  return out;
};

describe('a picture the file only links to', () => {
  const URL_ = 'https://example.com/a b/pic.png?x=1&y="<2>"&z=$&$`$1#f';
  it.each([
    [URL_, URL_], ['http://example.com/p.jpg', 'http://example.com/p.jpg'],
    ['file:///C:/Pictures/p.png', 'file:///C:/Pictures/p.png'], ['file:///C:\\Pictures\\p.png', 'file:///C:\\Pictures\\p.png'],
    ['pics/p%20q.png', '../pics/p%20q.png'], ['../p.png', '../../p.png'], ['\\\\server\\share\\p.png', 'file://server/share/p.png'],
  ])('keeps its address and its look through both formats: %s', async (address, inOdf) => {
    for (const [from, source] of [['docx', linkedDocx(address)], ['odt', linkedOdt(inOdf)]] as const) {
      let res = await open(from, source);
      const first = all(res.content, 'image')[0];
      expect(first.attrs.src).toMatch(/^data:image\/svg\+xml/);
      expect(looks(first)).toMatchObject({ alt: 'Alt text', link: 'https://example.org/', at: ['left', 2, 1] });
      expect(looks(first).crop).not.toEqual([]);
      for (const to of ['docx', 'odt', 'odt', 'docx'] as const) {
        const saved = await save(to, res);
        // A server's share is a file URL in ODF, which a DOCX then takes as it is.
        const want = to === 'odt' ? [inOdf] : inOdf.startsWith('file:') ? [address, inOdf] : [address];
        const got = addresses(saved);
        expect(got).toHaveLength(1);
        expect(want).toContain(got[0]);
        expect(media(saved)).toEqual([]);
        res = await open(to, saved);
        expect(looks(all(res.content, 'image')[0])).toEqual(looks(first));
      }
    }
  });

  it('keeps it in a text box, a group, a VML picture and a header', async () => {
    for (const [run, header] of [[box, ''], [group, ''], [vml('p'), ''], [inline, inline]]) {
      const res = await open('docx', linkedDocx(URL_, run, header));
      const first = looks(all(res.content, 'image')[0]);
      for (const to of ['docx', 'odt'] as const) {
        const saved = await save(to, res);
        expect(addresses(saved)).toEqual(header ? [URL_, URL_] : [URL_]);
        expect(looks(all((await open(to, saved)).content, 'image')[0])).toMatchObject({ alt: 'Alt text', crop: [10, 20, 0, 0], link: first.link });
      }
    }
  });

  it('shows the embedded copy beside it, and a DOCX keeps both', async () => {
    for (const file of [['a.png', text('\x89PNG')], ['a.tif', TIFF]] as Media[]) for (const run of [anchored, box, group]) {
      const res = await open('docx', linkedDocx(URL_, run, '', file));
      expect(all(res.content, 'image')[0].attrs.linked).toBe(URL_);
      const saved = await save('docx', res);
      expect(addresses(saved)).toEqual([URL_]);
      expect(media(saved).map((m) => m.bytes)).toEqual([file[1]]);
      const inOdt = await save('odt', res);
      expect(addresses(inOdt)).toEqual([]);
      expect(media(inOdt).map((m) => m.bytes)).toEqual([file[1]]);
    }
  });

  it('comes in at a size of its own where the frame states none', async () => {
    expect(addresses(await save('odt', await open('odt', linkedOdt('../p.png', 'style:rel-width="50%"'))))).toEqual(['../p.png']);
  });

  const BAD = ['javascript:alert(1)', ' java script:alert(1)', 'data:image/png;base64,AA==', 'vbscript:x', 'mailto:a@example.com', 'idb:abc', 'https://example.com/\u0001', 'https://example.com/\ue037' + '0\ue037', '\ud800', '#x', '', `https://example.com/${'a'.repeat(5000)}`, 7, { a: 1 }];
  it('writes no other address, whoever put it on the node', async () => {
    for (const bad of BAD) for (const run of [anchored, box]) {
      const res = await open('docx', linkedDocx(URL_, run));
      all(res.content, 'image')[0].attrs.linked = bad;
      for (const to of ['docx', 'odt'] as const) expect(addresses(await save(to, res))).toEqual([]);
    }
    // eslint-disable-next-line no-control-regex
    for (const bad of BAD.filter((b): b is string => typeof b === 'string' && !!b && !/[\u0000-\u001f\ud800]/.test(b))) {
      for (const [from, source] of [['docx', linkedDocx(bad)], ['odt', linkedOdt(bad)]] as const)
        expect(all((await open(from, source)).content, 'image')[0].attrs.linked).toBeUndefined();
    }
  });

  it('is text in the editor’s own clipboard and in no other output', async () => {
    const schema = getSchema(extensions);
    const doc = schema.nodeFromJSON((await open('docx', linkedDocx(URL_))).content);
    const host = document.createElement('div');
    host.appendChild(boxClipboardSerializer(schema).serializeFragment(doc.content));
    const loads = [...host.querySelectorAll('*')].flatMap((e) => [...e.attributes]).filter((a) => a.value.includes('example.com'));
    expect(loads.map((a) => a.name)).toEqual(['data-linked']);
    const linkedOf = (html: string) => {
      const out: unknown[] = [];
      PMDOMParser.fromSchema(schema).parse(new DOMParser().parseFromString(html, 'text/html').body).descendants((n) => { if (n.type.name === 'image') out.push(n.attrs.linked); });
      return out;
    };
    expect(linkedOf(host.innerHTML)).toEqual([URL_]);
    const img = host.querySelector('img')!;
    for (const bad of BAD) { img.setAttribute('data-linked', String(bad)); expect(linkedOf(host.innerHTML).filter((v) => v && v !== '7' && v !== '[object Object]')).toEqual([]); }
    // Behind a picture that shows, a pasted page's address would go unseen.
    img.setAttribute('data-linked', URL_); img.setAttribute('src', 'data:image/png;base64,AA==');
    expect(linkedOf(host.innerHTML)).toEqual([null]);
    // A copied box holds its picture as JSON, which is checked alike.
    const boxed = async (attrs: Record<string, unknown>) => {
      const res = await open('docx', linkedDocx(URL_, box));
      Object.assign(all(res.content, 'image')[0].attrs, attrs);
      const out = document.createElement('div');
      out.appendChild(boxClipboardSerializer(schema).serializeFragment(schema.nodeFromJSON(res.content).content));
      return linkedOf(out.innerHTML);
    };
    expect(await boxed({})).toEqual([URL_]);
    expect(await boxed({ linked: 'javascript:alert(1)' })).toEqual([null]);
    expect(await boxed({ src: 'data:image/png;base64,AA==' })).toEqual([null]);

    const look = { vars: () => null, body: { fontFamily: 'Arial', fontSize: '12pt' }, headings: {} };
    const meta = { title: 't', lang: 'en', rtl: false };
    const texts = [rtfDocument(doc, { widthCm: 21, heightCm: 29.7, margins: { top: 2, right: 2, bottom: 2, left: 2 } }, meta), htmlDocument(doc, look, meta),
      ...Object.values(unzipSync(epubPackage(doc, look, meta))).map((b) => strFromU8(b, true))];
    for (const t of texts) expect(t).not.toContain('example.com');
  });
});

it('keeps a dollar sign in the address a picture opens', async () => {
  const href = 'https://example.org/?a=$&b=$`$1';
  for (const run of [anchored, box]) {
    const res = await open('docx', docx(['a.tif', TIFF], run));
    all(res.content, 'image')[0].marks = [{ type: 'link', attrs: { href } }];
    const saved = await save('docx', res);
    expect(addresses(saved)).toEqual([]);
    expect(looks(all((await open('docx', saved)).content, 'image')[0]).link).toBe(href);
  }
});
