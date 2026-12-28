// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { convertUnsupportedImages, imageSizeCm } from '../../src/lib/import/imageFormats';
import { cropShift } from '../../src/lib/editor/extensions/image';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';

// A PNG header only (676×422 px, pHYs 4330 px/m = 110dpi): the size is all a crop reads.
function png(w: number, h: number, ppm?: number): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: number[]) => [...u32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]),
    ...(ppm ? chunk('pHYs', [...u32(ppm), ...u32(ppm), 1]) : []),
    ...chunk('IEND', []),
  ]);
}
// An EMF header record: type 1, the frame in 0.01mm at byte 24, ' EMF' at byte 40.
function emf(w: number, h: number): Uint8Array {
  const b = new Uint8Array(88), d = new DataView(b.buffer);
  d.setUint32(0, 1, true); d.setUint32(4, 88, true);
  d.setInt32(32, w, true); d.setInt32(36, h, true);
  d.setUint32(40, 0x464d4520, true);
  return b;
}
const dataUrl = (b: Uint8Array) => `data:image/png;base64,${btoa(String.fromCharCode(...b))}`;

const crop = { l: 0.1, t: 0.01932, r: 0.05, b: 0.2 };
const doc = { type: 'doc', content: [{ type: 'paragraph', content: [
  { type: 'image', attrs: { src: dataUrl(png(676, 422, 4330)), width: 300, height: 200, crop } },
] }] } as never;

const imageOf = (json: { content?: unknown[] }): { attrs: Record<string, unknown> } =>
  JSON.parse(JSON.stringify(json)).content.flatMap((b: { content?: unknown[] }) => b.content ?? [])
    .find((n: { type: string }) => n.type === 'image');

describe('picture crop and colour mode', () => {
  it('measures a picture at its own size: a bitmap at its resolution, a metafile by its frame, an SVG by its lengths', () => {
    expect(imageSizeCm(png(676, 422, 4330))!.h).toBeCloseTo(9.746, 3);
    expect(imageSizeCm(png(96, 48))).toEqual({ w: 2.54, h: 1.27 });
    expect(imageSizeCm(emf(6770, 3400))).toEqual({ w: 6.77, h: 3.4 });
    expect(imageSizeCm(new TextEncoder().encode('%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 10 20 82 56\n'))).toEqual({ w: 2.54, h: 1.27 });
    const pcx = new Uint8Array(130);
    pcx.set([10, 5, 1, 8, 0, 0, 0, 0, 95, 0, 47, 0, 96, 0, 96, 0]);
    expect(imageSizeCm(pcx)).toEqual({ w: 2.54, h: 1.27 });
    expect(imageSizeCm(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="5cm" height="96">'))).toEqual({ w: 5, h: 2.54 });
  });

  // An embedded object's metafile replacement is decoded like a picture's.
  it('pre-decodes a metafile in an image folder or an object\'s replacement', async () => {
    // The header, a RECTANGLE record over its bounds and the EOF record.
    const drawn = new Uint8Array(88 + 24 + 20), d = new DataView(drawn.buffer);
    drawn.set(emf(6770, 3400));
    d.setInt32(16, 99, true); d.setInt32(20, 49, true);
    d.setUint32(88, 0x2b, true); d.setUint32(92, 24, true); d.setInt32(104, 99, true); d.setInt32(108, 49, true);
    d.setUint32(112, 0x0e, true); d.setUint32(116, 20, true);
    const got = await convertUnsupportedImages(zipSync({ 'Pictures/a.emf': drawn, 'ObjectReplacements/Object 1': drawn, 'other/b.emf': drawn }));
    expect([...got.keys()].sort()).toEqual(['ObjectReplacements/Object 1', 'Pictures/a.emf']);
  });

  // A metafile's clip, also where the frame's bitmap fallback is what gets drawn.
  it('reads an ODF clip against a metafile frame', async () => {
    const odt = await buildOdt(doc);
    const files = unzipSync(odt);
    const pic = Object.keys(files).find((k) => k.startsWith('Pictures/'))!;
    const xml = strFromU8(files['content.xml']);
    const frame = /<draw:frame[\s\S]*?<\/draw:frame>/.exec(xml)![0];
    files['Pictures/meta.emf'] = emf(6770, 3400);
    files['content.xml'] = strToU8(xml.replace(frame, frame.replace(/<draw:image /, `<draw:image xlink:href="Pictures/meta.emf"/><draw:image `))
      .replace(/fo:clip="[^"]*"/, 'fo:clip="rect(0.34cm, 1.354cm, 0cm, 0.677cm)"'));
    expect(pic).toBeTruthy();
    const got = imageOf(importOdt(zipSync(files)).content as never).attrs.crop as typeof crop;
    expect(got.l).toBeCloseTo(0.1, 3);
    expect(got.r).toBeCloseTo(0.2, 3);
    expect(got.t).toBeCloseTo(0.1, 3);
  });

  it('round-trips through DOCX as a:srcRect', async () => {
    const got = imageOf(importDocx(await buildDocx(doc)).content as never).attrs.crop as typeof crop;
    for (const k of ['l', 't', 'r', 'b'] as const) expect(got[k]).toBeCloseTo(crop[k], 5);
  });

  it('round-trips through ODT as fo:clip', async () => {
    const got = imageOf(importOdt(await buildOdt(doc)).content as never).attrs.crop as typeof crop;
    for (const k of ['l', 't', 'r', 'b'] as const) expect(got[k]).toBeCloseTo(crop[k], 3);
  });

  // Cropping a placed picture's top or left moves its offsets so the kept part stays on the
  // page (cropShift): the whole picture's middle, turned and mirrored, stays where it was,
  // and the moved offsets come back from both formats with the crop.
  it.each([[0, false, false], [30, true, false], [90, false, true], [200, true, true]])('keeps the kept part in place at %s° (flipH %s, flipV %s) and round-trips it', async (rotation, flipH, flipV) => {
    const a = { src: dataUrl(png(676, 422, 4330)), width: 300, height: 200, wrap: 'through', inFront: true, wrapOffset: 3, wrapOffsetY: 2, rotation, flipH, flipV };
    const c1 = { l: 0.2, t: 0.25, r: 0.1, b: 0 }, none = { l: 0, t: 0, r: 0, b: 0 };
    const w1 = 300 * 0.7, h1 = 200 * 0.75, by = cropShift(a, none, c1, w1, h1, false);
    // The whole picture's middle on the page: the frame's middle less the kept part's own offset in it.
    const middle = (x: number, y: number, w: number, h: number, c: typeof c1) => {
      let u = (-(300 * (c.l - c.r))) / 2, v = (-(200 * (c.t - c.b))) / 2;
      if (flipH) u = -u;
      if (flipV) v = -v;
      const th = (rotation * Math.PI) / 180;
      return [x + w / 2 + u * Math.cos(th) - v * Math.sin(th), y + h / 2 + u * Math.sin(th) + v * Math.cos(th)];
    };
    const before = middle(0, 0, 300, 200, none), after = middle(by.x, by.y, w1, h1, c1);
    expect(after[0]).toBeCloseTo(before[0], 6);
    expect(after[1]).toBeCloseTo(before[1], 6);
    const cm = (v: number, px: number) => Math.round((v + (px * 2.54) / 96) * 1000) / 1000;
    const attrs = { ...a, crop: c1, width: w1, height: h1, wrapOffset: cm(3, by.x), wrapOffsetY: cm(2, by.y) };
    const cropped = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'image', attrs }] }] } as never;
    for (const back of [importDocx(await buildDocx(cropped)), importOdt(await buildOdt(cropped))]) {
      const got = imageOf(back.content as never).attrs;
      expect(got.wrapOffset as number).toBeCloseTo(attrs.wrapOffset, 2);
      expect(got.wrapOffsetY as number).toBeCloseTo(attrs.wrapOffsetY, 2);
      for (const k of ['l', 't', 'r'] as const) expect((got.crop as typeof c1)[k]).toBeCloseTo(c1[k], 3);
    }
  });

  // A colour mode rides the same picture properties: ODF's draw:color-mode, Word's blip effect.
  it.each(['greyscale', 'mono', 'watermark'])('round-trips the %s colour mode through both formats', async (mode) => {
    const moded = JSON.parse(JSON.stringify(doc));
    moded.content[0].content[0].attrs.colorMode = mode;
    expect(imageOf(importDocx(await buildDocx(moded)).content as never).attrs).toMatchObject({ colorMode: mode, crop: expect.anything() });
    expect(imageOf(importOdt(await buildOdt(moded)).content as never).attrs).toMatchObject({ colorMode: mode, crop: expect.anything() });
  });

  // The mirror too: DrawingML's a:xfrm flipH/flipV, ODF's style:mirror, beside a rotation.
  it.each([[true, false], [false, true], [true, true], [false, false]])('round-trips flipH %s, flipV %s through both formats', async (flipH, flipV) => {
    const flipped = JSON.parse(JSON.stringify(doc));
    Object.assign(flipped.content[0].content[0].attrs, { flipH, flipV, rotation: 90 });
    for (const back of [importDocx(await buildDocx(flipped)), importOdt(await buildOdt(flipped))]) {
      const a = imageOf(back.content as never).attrs;
      expect({ flipH: !!a.flipH, flipV: !!a.flipV, rotation: a.rotation, crop: !!a.crop }).toEqual({ flipH, flipV, rotation: 90, crop: true });
    }
  });

  // Outline, see-through share, levels and shadow: DrawingML's a:ln, a:alphaModFix, a:lum and
  // a:outerShdw, ODF's fo:border, draw:image-opacity, draw:luminance/-contrast and style:shadow.
  const look = { border: { widthPt: 3, color: '#FF0000', dash: 'dash' }, opacity: 0.6, brightness: 20, contrast: -30,
    shadow: { x: 3.78, y: 3.78, blur: 0, color: '#808080', opacity: 1 } };
  it.each([['inline', null], ['square', null], ['inline', 'greyscale']])('round-trips a %s picture\'s look (colour mode %s) through both formats', async (wrap, colorMode) => {
    const looked = JSON.parse(JSON.stringify(doc));
    Object.assign(looked.content[0].content[0].attrs, look, { wrap, colorMode });
    for (const back of [importDocx(await buildDocx(looked)), importOdt(await buildOdt(looked))]) {
      const a = imageOf(back.content as never).attrs;
      expect(a).toMatchObject({ ...look, ...(colorMode ? { colorMode } : {}), crop: expect.anything() });
    }
  });
});

