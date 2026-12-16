// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A Windows metafile drawn as SVG (import/emf.ts): the records a plot consists of —
// a pen, a polyline, a label — and the signature check that rejects anything else.
import { describe, it, expect } from 'vitest';
import { emfToSvg } from '../../src/lib/import/emf';
import { wmfToSvg } from '../../src/lib/import/wmf';
import { imageSizeCm, isConvertibleImage } from '../../src/lib/import/imageFormats';

function record(type: number, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + body.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, type, true);
  v.setUint32(4, out.length, true);
  out.set(body, 8);
  return out;
}

const body = (bytes: number, fill: (v: DataView) => void) => {
  const b = new Uint8Array(bytes);
  fill(new DataView(b.buffer));
  return b;
};

function header(): Uint8Array {
  return body(88, (v) => {
    v.setUint32(0, 1, true);
    v.setUint32(4, 88, true);
    [0, 0, 199, 99].forEach((n, i) => v.setInt32(8 + i * 4, n, true));   // rclBounds
    v.setUint32(40, 0x464d4520, true);
  });
}

function metafile(...records: Uint8Array[]): Uint8Array {
  const parts = [header(), ...records];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

const createPen = (handle: number, color: number) => record(0x26, body(20, (v) => {
  v.setUint32(0, handle, true);
  v.setUint32(4, 0, true);          // PS_SOLID
  v.setInt32(8, 2, true);           // width
  v.setUint32(16, color, true);     // 0x00bbggrr
}));

const selectObject = (handle: number) => record(0x25, body(4, (v) => v.setUint32(0, handle, true)));

const polyline16 = (points: [number, number][]) => record(0x57, body(20 + points.length * 4, (v) => {
  v.setUint32(16, points.length, true);
  points.forEach(([x, y], i) => { v.setInt16(20 + i * 4, x, true); v.setInt16(22 + i * 4, y, true); });
}));

const extTextOutW = (x: number, y: number, text: string) => record(0x54, body(68 + text.length * 2, (v) => {
  v.setInt32(28, x, true);          // EmrText.Reference
  v.setInt32(32, y, true);
  v.setUint32(36, text.length, true);
  v.setUint32(40, 76, true);        // offString, from the record's own start
  [...text].forEach((c, i) => v.setUint16(68 + i * 2, c.charCodeAt(0), true));
}));

const svgOf = (bytes: Uint8Array) => {
  const svg = emfToSvg(bytes);
  expect(svg).toBeTruthy();
  expect(new DOMParser().parseFromString(svg!, 'image/svg+xml').getElementsByTagName('parsererror').length).toBe(0);
  return svg!;
};

describe('a metafile', () => {
  it('draws a polyline in its pen’s colour, sized by the header bounds', () => {
    const svg = svgOf(metafile(createPen(1, 0x0000ff), selectObject(1), polyline16([[0, 0], [50, 60]])));
    expect(svg).toContain('width="200" height="100"');
    expect(svg).toContain('stroke="#ff0000"');   // COLORREF is 0x00bbggrr
    expect(svg).toContain('M 0 0 L 50 60');
  });

  it('writes out a label at its reference point', () => {
    const svg = svgOf(metafile(extTextOutW(10, 40, 'Coherence')));
    expect(svg).toContain('>Coherence<');
    expect(svg).toContain('x="10"');
  });

  it('declines bytes that are not a metafile', () => {
    expect(emfToSvg(new Uint8Array(200))).toBeNull();
    expect(emfToSvg(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

// The 16-bit Windows metafile before it (import/wmf.ts): old formula objects, spreadsheet
// previews and clip art. Records are word-sized, their parameters stored last-first.
describe('a WMF metafile', () => {
  const words = (...ws: number[]) => ws.flatMap((w) => [w & 0xff, (w >> 8) & 0xff]);
  const even = (b: number[]) => (b.length & 1 ? [...b, 0] : b);
  const rec = (fn: number, params: number[]) => {
    const size = 3 + params.length / 2;
    return [...words(size & 0xffff, size >>> 16, fn), ...params];
  };
  const header = words(1, 9, 0x300, 0, 0, 0, 0, 0, 0);
  const placeable = (w: number, h: number, inch: number) => [0xd7, 0xcd, 0xc6, 0x9a, ...words(0, 0, 0, w, h, inch, 0, 0, 0)];
  const wmf = (head: number[], ...records: number[][]) => new Uint8Array([...head, ...header, ...records.flat(), ...rec(0, [])]);
  const color = (rgb: number) => words(rgb & 0xffff, rgb >>> 16);

  const windowExt = (x: number, y: number) => rec(0x020c, words(y, x));
  const pen = (rgb: number) => rec(0x02fa, [...words(0, 1, 0), ...color(rgb)]);
  const brush = (rgb: number) => rec(0x02fc, [...words(0), ...color(rgb), ...words(0)]);
  const select = (i: number) => rec(0x012d, words(i));
  const polygon = (pts: [number, number][]) => rec(0x0324, words(pts.length, ...pts.flat()));
  const line = (x: number, y: number) => [...rec(0x0214, words(0, 0)), ...rec(0x0213, words(y, x))];
  const font = (face: string, height: number, charset = 0) => rec(0x02fb,
    [...words(-height, 0, 0, 0, 400), 0, 0, 0, charset, 0, 0, 0, 0, ...even([...face].map((c) => c.charCodeAt(0)).concat(0))]);
  const textOut = (x: number, y: number, s: string) =>
    rec(0x0521, [...words(s.length), ...even([...s].map((c) => c.charCodeAt(0))), ...words(y, x)]);
  // A 2×2 24-bit DIB stretched over (x, y, w, h).
  const stretchDib = (x: number, y: number, w: number, h: number) => {
    const info = [...words(40, 0, 2, 0, 2, 0, 1, 24), ...new Array(24).fill(0)];
    const pixels = [255, 0, 0, 0, 255, 0, 0, 0, 0, 0, 255, 255, 255, 255, 0, 0];
    return rec(0x0f43, [...words(0x0020, 0x00cc, 0, 2, 2, 0, 0, h, w, y, x), ...info, ...pixels]);
  };
  const parse = (bytes: Uint8Array) => {
    const svg = wmfToSvg(bytes);
    expect(svg).toBeTruthy();
    const doc = new DOMParser().parseFromString(svg!, 'image/svg+xml');
    expect(doc.getElementsByTagName('parsererror').length).toBe(0);
    return doc.documentElement;
  };
  const size = (root: Element) => [root.getAttribute('width'), root.getAttribute('height')];

  it('draws a placeable file at its box’s size, its window stretched over it', () => {
    const bytes = wmf(placeable(1440, 720, 1440), windowExt(200, 100),
      pen(0x0000ff), select(0), brush(0x00ff00), select(1), polygon([[0, 0], [200, 0], [100, 100]]));
    const root = parse(bytes);
    expect(size(root)).toEqual(['96', '48']);
    expect(imageSizeCm(bytes)).toEqual({ w: 2.54, h: 1.27 });
    expect(isConvertibleImage(bytes, 'ObjectReplacements/Object 1')).toBe(true);
    const path = root.getElementsByTagName('path')[0];
    expect(path.getAttribute('d')).toBe('M 0 0 L 96 0 L 48 48 Z');
    expect([path.getAttribute('stroke'), path.getAttribute('fill')]).toEqual(['#ff0000', '#00ff00']);
  });

  it('sizes a plain file by its window, or by what it draws', () => {
    expect(size(parse(wmf([], windowExt(300, 150), ...line(300, 150))))).toEqual(['300', '150']);
    const root = parse(wmf([], polygon([[10, 20], [110, 20], [110, 70]])));
    expect(size(root)).toEqual(['100', '50']);
    expect(root.getAttribute('viewBox')).toBe('10 20 100 50');
  });

  it('writes text in its font, a Symbol font’s letters as the Greek they stand for', () => {
    const root = parse(wmf(placeable(1000, 500, 1000), windowExt(1000, 500),
      font('Times New Roman', 100), select(0), textOut(10, 100, 'x = '),
      font('Symbol', 100, 2), select(1), textOut(400, 100, 'ap')));
    const texts = [...root.getElementsByTagName('text')];
    expect(texts.map((t) => [t.textContent, t.getAttribute('font-family')]))
      .toEqual([['x = ', 'Times New Roman'], ['απ', 'Symbol']]);
    expect(Number(texts[0].getAttribute('font-size'))).toBeCloseTo(9.6);
  });

  it('places an embedded bitmap over its destination', () => {
    const root = parse(wmf(placeable(100, 100, 96), stretchDib(25, 25, 50, 50)));
    const img = root.getElementsByTagName('image')[0];
    expect([img.getAttribute('x'), img.getAttribute('width')]).toEqual(['25', '50']);
    expect(img.getAttribute('href')).toMatch(/^data:image\/bmp;base64,/);
  });

  it('skips what it does not know and declines what is no metafile', () => {
    const root = parse(wmf([], rec(0x0626, words(15, 4, 1, 2)), rec(0x0999, words(1)), polygon([[0, 0], [10, 0], [10, 10]])));
    expect(root.getElementsByTagName('path').length).toBe(1);
    expect(wmfToSvg(new Uint8Array(64))).toBeNull();
    expect(wmfToSvg(wmf([], rec(0x0626, words(1, 0))))).toBeNull();
  });
});
