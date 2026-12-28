// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { afterEach, describe, it, expect, vi } from 'vitest';
import { zipSync, zlibSync } from 'fflate';
import { convertUnsupportedImages, displayableImageMime, imageDataUrl, imageExtOf, isConvertibleImage, unzipArchive } from '../../src/lib/import/imageFormats';
import { boundedInt, IMPORT_LIMITS, parseImportXml } from '../../src/lib/import/importLimits';
import { decryptOdf } from '../../src/lib/crypto/odf';
import { PICTURE_MAX_SIDE, downscaledSize } from '../../src/lib/utils/pictureData';
import { pictureFileName } from '../../src/lib/components/pictureFile';

const bytesOf = (...b: number[]) => new Uint8Array(b);
const PNG = bytesOf(0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0);
const JPEG = bytesOf(0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0);
const BMP = bytesOf(0x42, 0x4d, 0, 0, 0, 0, 0, 0);
const SVM = bytesOf(0x56, 0x43, 0x4c, 0x4d, 0x54, 0x46, 1, 0); // "VCLMTF"
const TIFF = bytesOf(0x49, 0x49, 0x2a, 0x00, 0, 0, 0, 0);
const WEBP = bytesOf(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50);

describe('imageExtOf', () => {
  it('lowercases and strips query/fragment', () => {
    expect(imageExtOf('Pictures/A.PNG')).toBe('png');
    expect(imageExtOf('word/media/image1.jpeg?x=1')).toBe('jpeg');
    expect(imageExtOf('noext')).toBe('noext');
  });
});

describe('archive limits', () => {
  const crowded = (): Uint8Array => {
    const files: Record<string, Uint8Array> = {};
    for (let i = 0; i <= IMPORT_LIMITS.zipEntries; i++) files[`word/media/${i}`] = new Uint8Array(0);
    return zipSync(files);
  };
  // The end record's total count claims one entry; its per-disk count, which the inflater
  // walks, still holds them all.
  const forged = (): Uint8Array => {
    const zip = crowded(), eocd = zip.length - 22;
    new DataView(zip.buffer).setUint16(eocd + 10, 1, true);
    return zip;
  };
  it.each([
    ['too many entries', crowded],
    ['too many entries behind a forged total', forged],
  ])('rejects %s, imported or decrypted', async (_name, make) => {
    expect(() => unzipArchive(make())).toThrow(/exceeds supported limits/);
    await expect(decryptOdf(make(), 'x')).rejects.toThrow(/exceeds supported limits/);
  });
});

describe('boundedInt', () => {
  it('accepts only complete safe integers in range', () => {
    expect(boundedInt('12', 0, 20)).toBe(12);
    expect(boundedInt('12px', 0, 20)).toBeNull();
    expect(boundedInt('1.2', 0, 20)).toBeNull();
    expect(boundedInt('9007199254740992', 0, Number.MAX_SAFE_INTEGER)).toBeNull();
  });
});

describe('parseImportXml', () => {
  it('rejects declarations that could expand external entities', () => {
    expect(() => parseImportXml('<!DOCTYPE x [<!ENTITY y "z">]><x>&y;</x>', 'odt')).toThrow(/unsafe XML/);
    expect(() => parseImportXml('<!DOCTYPE x SYSTEM "x.dtd"><x/><!ENTITY y "z">', 'odt')).toThrow(/unsafe XML/);
    expect(parseImportXml('<x/>', 'docx').documentElement.localName).toBe('x');
  });

  it('reads a part whose doctype only names an external DTD', () => {
    const xml = '<?xml version="1.0" encoding="UTF-8"?>\n'
      + '<!DOCTYPE math:math PUBLIC "-//OpenOffice.org//DTD Modified W3C MathML 1.01//EN" "math.dtd">'
      + '<math:math xmlns:math="http://www.w3.org/1998/Math/MathML"><math:mi>a</math:mi></math:math>';
    expect(parseImportXml(xml, 'odt').documentElement.localName).toBe('math');
  });

  it('rejects excessive element nesting before DOM parsing', () => {
    const xml = '<x>'.repeat(513) + '</x>'.repeat(513);
    expect(() => parseImportXml(xml, 'odt')).toThrow(/too complex/);
    // Quoted '/>' and '>' neither end a tag nor hide its depth.
    const masked = '<x a="/>">'.repeat(513) + '<y b=">"/>'.repeat(513) + '</x>'.repeat(513);
    expect(() => parseImportXml(masked, 'odt')).toThrow(/too complex/);
    expect(parseImportXml('<x a="/>" b=\'>\'><y c="<"/></x>'.replace('<"', '&lt;"'), 'odt').documentElement.localName).toBe('x');
  });
});

describe('displayableImageMime', () => {
  it('resolves renderable formats by extension', () => {
    expect(displayableImageMime(PNG, 'a.png')).toBe('image/png');
    expect(displayableImageMime(JPEG, 'a.jfif')).toBe('image/jpeg');
    expect(displayableImageMime(new Uint8Array(4), 'a.avif')).toBe('image/avif');
  });
  it('returns null for formats the browser cannot display', () => {
    expect(displayableImageMime(SVM, 'a.svm')).toBeNull();
    expect(displayableImageMime(TIFF, 'a.tiff')).toBeNull();
    expect(displayableImageMime(bytesOf(0,0,0,0), 'a.wmf')).toBeNull();
    expect(displayableImageMime(bytesOf(0,0,0,0), 'a.emf')).toBeNull();
  });
  it('recovers a renderable format from magic bytes when the extension is unknown', () => {
    expect(displayableImageMime(PNG, 'blob')).toBe('image/png');
    expect(displayableImageMime(BMP, 'Pictures/x')).toBe('image/bmp');
    expect(displayableImageMime(WEBP, 'x')).toBe('image/webp');
  });
  it('does not mislabel a metafile as a bitmap when the extension is unknown', () => {
    expect(displayableImageMime(SVM, 'Pictures/x')).toBeNull();
  });
});

const TIFF_LE = bytesOf(0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0);
const TIFF_BE = bytesOf(0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8);

describe('isConvertibleImage', () => {
  it('flags TIFF (by extension or magic) as client-side convertible', () => {
    expect(isConvertibleImage(TIFF_LE, 'scan.tiff')).toBe(true);
    expect(isConvertibleImage(TIFF_BE, 'scan.tif')).toBe(true);
    expect(isConvertibleImage(TIFF_LE, 'noext')).toBe(true); // magic-byte fallback
    expect(isConvertibleImage(bytesOf(0, 0, 0, 0), 'a.wmf')).toBe(true); // metafiles too
  });
  it('does not flag renderable or truly-unsupported formats', () => {
    expect(isConvertibleImage(PNG, 'a.png')).toBe(false); // already displayable
    expect(isConvertibleImage(SVM, 'a.svm')).toBe(false); // no client-side decoder
  });
});

// A little-endian TIFF: one frame of the given fields (LONG, in ascending order), the pixel
// data right after the header.
const GREY = { 256: [4], 257: [2], 258: [8], 259: [1], 262: [1], 273: [8], 277: [1], 278: [2], 279: [8] };
function tiff(fields: Record<number, number[]> = {}, data = new Uint8Array(8).fill(200)): Uint8Array {
  const all = Object.entries({ ...GREY, ...fields });
  const start = 8 + data.length, long = all.reduce((n, [, v]) => n + (v.length > 1 ? v.length : 0), 0);
  const out = new Uint8Array(start + 6 + 12 * all.length + 4 * long);
  const d = new DataView(out.buffer);
  out.set([0x49, 0x49, 42, 0]); d.setUint32(4, start, true); out.set(data, 8);
  d.setUint16(start, all.length, true);
  let far = start + 6 + 12 * all.length;
  all.forEach(([tag, v], i) => {
    const at = start + 2 + 12 * i;
    d.setUint16(at, +tag, true); d.setUint16(at + 2, 4, true); d.setUint32(at + 4, v.length, true);
    if (v.length === 1) d.setUint32(at + 8, v[0], true);
    else { d.setUint32(at + 8, far, true); for (const n of v) { d.setUint32(far, n, true); far += 4; } }
  });
  return out;
}

describe('TIFF pictures', () => {
  // jsdom has no canvas: this one notes the pixels it is handed.
  const drawn: { w: number; h: number; first: number[] }[] = [];
  const canvas = () => {
    drawn.length = 0;
    vi.stubGlobal('ImageData', class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ putImageData: (i: ImageData) => {
      drawn.push({ w: i.width, h: i.height, first: [...i.data.slice(0, 4)] });
    } } as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA==');
  };
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  const converted = async (...files: Uint8Array[]) => {
    canvas();
    return [...(await convertUnsupportedImages(zipSync(Object.fromEntries(files.map((f, i) => [`word/media/${i}.tif`, f]))))).keys()];
  };

  it('become a PNG of their own size', async () => {
    expect(await converted(tiff())).toHaveLength(1);
    expect(drawn).toEqual([{ w: 4, h: 2, first: [200, 200, 200, 255] }]);
    const deflated = zlibSync(new Uint8Array(8).fill(90));
    expect(await converted(tiff({ 259: [8], 279: [deflated.length] }, deflated))).toHaveLength(1);
    expect(drawn[0].first).toEqual([90, 90, 90, 255]);
    expect(await converted(tiff({ 258: [8], 262: [2], 277: [3], 279: [24] }, new Uint8Array(24).fill(7)))).toHaveLength(1);
  });
});

describe('imageDataUrl', () => {
  it('emits a data-URI for renderable bytes, null otherwise', () => {
    expect(imageDataUrl(PNG, 'a.png')).toMatch(/^data:image\/png;base64,/);
    expect(imageDataUrl(SVM, 'a.svm')).toBeNull();
  });

  // The encoder the browser brings and the loop that stands in for it must agree,
  // padding included — a picture is bytes, and a wrong tail is a broken picture.
  it('encodes alike with and without the native encoder', () => {
    const proto = Uint8Array.prototype as Uint8Array & { toBase64?: () => string };
    const native = proto.toBase64;
    for (const len of [70000, 70001, 70002]) {
      const bytes = new Uint8Array(len).map((_, i) => (i * 7) % 256);
      const want = `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
      expect(imageDataUrl(bytes, 'a.png')).toBe(want);
      try {
        delete proto.toBase64;
        expect(imageDataUrl(bytes, 'a.png')).toBe(want);
      } finally {
        if (native) proto.toBase64 = native;
      }
    }
  });
});

describe('unzipArchive', () => {
  it('inflates one archive once: the pre-pass and the importer share the entries', () => {
    const zip = zipSync({ 'content.xml': new Uint8Array([1, 2, 3]) });
    const once = unzipArchive(zip);
    expect(unzipArchive(zip)).toBe(once);
    expect(unzipArchive(zipSync({ 'content.xml': new Uint8Array([1, 2, 3]) }))).not.toBe(once);
  });
});

describe('a picture entering or leaving the document', () => {
  it('keeps its longest side within the limit and its ratio', () => {
    expect(downscaledSize(1200, 800)).toEqual({ width: 1200, height: 800 });
    const big = downscaledSize(6000, 4000);
    expect(Math.max(big.width, big.height)).toBe(PICTURE_MAX_SIDE);
    expect(big.width / big.height).toBeCloseTo(1.5, 3);
    expect(downscaledSize(400, 9000).height).toBe(PICTURE_MAX_SIDE);
  });

  it('is saved under its alt text where that names a file', () => {
    expect(pictureFileName('holiday.jpg', 'image/jpeg')).toBe('holiday.jpg');
    expect(pictureFileName('scan.png', 'image/jpeg')).toBe('scan.jpg');
    expect(pictureFileName('A red / blue logo', 'image/png')).toBe('A red _ blue logo.png');
    expect(pictureFileName('', 'image/svg+xml')).toBe('picture.svg');
  });
});
