// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Which OpenType features a font has, for the Character dialog's Font features tab: read
// from the GSUB/GPOS feature lists of the bytes the browser draws, where those are known
// (a document's embedded face, a bundled @font-face file); null where they are not.
import { unzlibSync } from 'fflate';
import { embeddedFonts } from './embeddedFonts';
import { loadFont } from './loadFont';

const tag = (b: DataView, o: number) => String.fromCharCode(b.getUint8(o), b.getUint8(o + 1), b.getUint8(o + 2), b.getUint8(o + 3));

// One sfnt's tables: tag -> [offset, length], in `view`.
function tables(view: DataView, at: number): Map<string, [number, number]> {
  const out = new Map<string, [number, number]>();
  const n = view.getUint16(at + 4);
  for (let i = 0; i < n; i++) {
    const o = at + 12 + 16 * i;
    out.set(tag(view, o), [view.getUint32(o + 8), view.getUint32(o + 12)]);
  }
  return out;
}

function featureList(view: DataView, off: number, into: Set<string>) {
  const list = off + view.getUint16(off + 6);
  const count = view.getUint16(list);
  for (let i = 0; i < count; i++) into.add(tag(view, list + 2 + 6 * i));
}

/** Whether a TrueType/OpenType font has a glyph for the character, by its Unicode character
 *  maps (formats 4 and 12); null where the file has none this can read. */
export function fontFileHas(bytes: Uint8Array, char: string): boolean | null {
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const cp = char.codePointAt(0)!, at = tables(view, 0).get('cmap')?.[0];
    if (at === undefined) return null;
    let read = false;
    for (let i = 0; i < view.getUint16(at + 2); i++) {
      const o = at + 4 + 8 * i, platform = view.getUint16(o), encoding = view.getUint16(o + 2);
      if (platform !== 0 && !(platform === 3 && (encoding === 1 || encoding === 10))) continue;
      const map = at + view.getUint32(o + 4), format = view.getUint16(map);
      if (format === 12) {
        read = true;
        for (let g = 0; g < view.getUint32(map + 12); g++) {
          const from = view.getUint32(map + 16 + 12 * g);
          if (cp >= from && cp <= view.getUint32(map + 20 + 12 * g)) return true;
        }
      } else if (format === 4) {
        read = true;
        const size = view.getUint16(map + 6);
        for (let g = 0; g < size; g += 2) {
          if (cp > view.getUint16(map + 14 + g)) continue;
          if (cp < 0xffff && cp >= view.getUint16(map + 16 + size + g)) return true;
          break;
        }
      }
    }
    return read ? false : null;
  } catch {
    return null;
  }
}

/** The feature tags of a TrueType/OpenType font, a collection (all its faces) or a WOFF;
 *  null for a format this cannot read (WOFF2). */
export function fontFileFeatures(bytes: Uint8Array): Set<string> | null {
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const sig = tag(view, 0);
    const out = new Set<string>();
    if (sig === 'wOFF') {
      const n = view.getUint16(12);
      for (let i = 0; i < n; i++) {
        const o = 44 + 20 * i, t = tag(view, o);
        if (t !== 'GSUB' && t !== 'GPOS') continue;
        const off = view.getUint32(o + 4), comp = view.getUint32(o + 8), orig = view.getUint32(o + 12);
        const raw = bytes.subarray(off, off + comp);
        const data = comp < orig ? unzlibSync(raw) : raw;
        featureList(new DataView(data.buffer, data.byteOffset, data.byteLength), 0, out);
      }
      return out;
    }
    if (sig === 'wOF2') return null;
    const faces = sig === 'ttcf'
      ? Array.from({ length: view.getUint32(8) }, (_, i) => view.getUint32(12 + 4 * i))
      : [0];
    for (const at of faces) {
      for (const [t, [off]] of tables(view, at)) if (t === 'GSUB' || t === 'GPOS') featureList(view, off, out);
    }
    return out;
  } catch {
    return null;
  }
}

const unquote = (s: string) => s.trim().replace(/^["']|["']$/g, '');

// The sources of an @font-face family's face in the page's style sheets: the one of that
// weight and style, else the first.
function faceSources(family: string, bold = false, italic = false): { src: string; base: string } | null {
  const want = family.toLowerCase();
  let found: CSSFontFaceRule | null = null;
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try { rules = sheet.cssRules; } catch { continue; }
    for (const r of Array.from(rules)) {
      if (!(r instanceof CSSFontFaceRule) || unquote(r.style.getPropertyValue('font-family')).toLowerCase() !== want) continue;
      const weight = r.style.getPropertyValue('font-weight').trim(), style = r.style.getPropertyValue('font-style').trim();
      const isBold = weight === 'bold' || Number(weight) >= 600, isItalic = style === 'italic' || style === 'oblique';
      const fits = isBold === bold && isItalic === italic;
      if (!found || fits) found = r;
      if (fits) break;
    }
  }
  return found ? { src: found.style.getPropertyValue('src'), base: found.parentStyleSheet?.href ?? document.baseURI } : null;
}

// A face's src with every url() made absolute, for a FontFace of the page's.
const absoluteSrc = (src: string, base: string) =>
  src.replace(/url\(\s*["']?([^"')]+)["']?\s*\)/g, (_, u: string) => `url("${new URL(u, base).href}")`);

const baked = new Map<string, Promise<string | null>>();
let bakedCount = 0;

/** A family that draws `family` with `settings` (a font-feature-settings value) built into
 *  the face, for canvas text, which has no feature property: from the same bytes or sources
 *  as the page's face. Null where none loads. */
export function featureFace(family: string, bold: boolean, italic: boolean, settings: string): Promise<string | null> {
  const own = embeddedFonts();
  const key = [family.toLowerCase(), bold, italic, settings, own.length].join('|');
  let p = baked.get(key);
  if (!p) {
    p = (async () => {
      if (typeof FontFace === 'undefined') return null;
      const desc = { weight: bold ? 'bold' : 'normal', style: italic ? 'italic' : 'normal', featureSettings: settings };
      const data = own.find((f) => f.family.toLowerCase() === family.toLowerCase() && (f.weight === 'bold') === bold && (f.style === 'italic') === italic)?.data;
      const rule = data ? null : faceSources(family, bold, italic);
      // Letters only: html2canvas writes the families unquoted into the canvas font.
      const name = `EdenText Features ${(++bakedCount).toString(26).replace(/./g, (d) => String.fromCharCode(97 + parseInt(d, 26)))}`;
      const face = new FontFace(name, data ? (data as BufferSource) : rule ? absoluteSrc(rule.src, rule.base) : `local("${family.replace(/"/g, '')}")`, desc);
      try { await face.load(); } catch { return null; }
      document.fonts.add(face);
      return name;
    })();
    baked.set(key, p);
  }
  return p;
}

// Whether the family draws with a font file: where a face lists local() names first, an
// installed font of that name is drawn instead. Metric-compatible fonts share the widths,
// not the shapes, so the glyphs' ink boxes tell them apart.
const SHAPES = ['g', 'a', '&', 'Q', '@', '3', 'y'];
let probes = 0;
async function drawsFile(family: string, bytes: Uint8Array): Promise<boolean> {
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx || typeof FontFace === 'undefined') return false;
  const face = new FontFace(`EdenText Probe ${++probes}`, bytes as BufferSource);
  try {
    await face.load();
    document.fonts.add(face);
    await loadFont(`100px "${family}"`);
    const boxes = (f: string) => {
      ctx.font = `100px "${f}"`;
      return SHAPES.map((c) => { const m = ctx.measureText(c); return [m.width, m.actualBoundingBoxLeft, m.actualBoundingBoxRight, m.actualBoundingBoxAscent, m.actualBoundingBoxDescent].map((v) => Math.round(v * 4)).join(); }).join(';');
    };
    return boxes(family) === boxes(face.family);
  } catch {
    return false;
  } finally {
    document.fonts.delete(face);
  }
}

// Per family, for the open document's embedded faces (a new document starts afresh).
const caches = new WeakMap<object, Map<string, Promise<Set<string> | null>>>();

async function probe(family: string): Promise<Set<string> | null> {
  const own = embeddedFonts().filter((f) => f.family.toLowerCase() === family.toLowerCase());
  const face = own.find((f) => f.weight === 'normal' && f.style === 'normal') ?? own[0];
  if (face) return fontFileFeatures(face.data);
  const rule = faceSources(family);
  const rel = rule && /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(rule.src)?.[1];
  if (!rule || !rel) return null;
  const url = new URL(rel, rule.base).href;
  const res = await fetch(url);
  if (!res.ok) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (/local\(/.test(rule.src.slice(0, rule.src.indexOf('url('))) && !(await drawsFile(family, bytes))) return null;
  return fontFileFeatures(bytes);
}

/** The feature tags the font a family draws with has, null where its file is unknown
 *  (an installed system font): then every feature is offered. */
export function fontFeatureSupport(family: string): Promise<Set<string> | null> {
  const own = embeddedFonts();
  const cache = caches.get(own) ?? new Map<string, Promise<Set<string> | null>>();
  caches.set(own, cache);
  const key = family.toLowerCase();
  let p = cache.get(key);
  if (!p) {
    p = typeof document === 'undefined' ? Promise.resolve(null) : probe(family).catch(() => null);
    cache.set(key, p);
  }
  return p;
}
