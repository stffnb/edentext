// Which OpenType features a font has, for the Character dialog's Font features tab: read
// from the GSUB/GPOS feature lists of the bytes the browser draws, where those are known
// (a document's embedded face, a bundled @font-face file); null where they are not.
import { unzlibSync } from 'fflate';
import { embeddedFonts } from './embeddedFonts';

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

// The regular face's sources of an @font-face family in the page's style sheets.
function faceSources(family: string): { src: string; base: string } | null {
  const want = family.toLowerCase();
  let found: CSSFontFaceRule | null = null;
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try { rules = sheet.cssRules; } catch { continue; }
    for (const r of Array.from(rules)) {
      if (!(r instanceof CSSFontFaceRule) || unquote(r.style.getPropertyValue('font-family')).toLowerCase() !== want) continue;
      const weight = r.style.getPropertyValue('font-weight').trim(), style = r.style.getPropertyValue('font-style').trim();
      const regular = (!weight || weight === 'normal' || weight === '400') && (!style || style === 'normal');
      if (!found || regular) found = r;
      if (regular) break;
    }
  }
  return found ? { src: found.style.getPropertyValue('src'), base: found.parentStyleSheet?.href ?? document.baseURI } : null;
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
    await document.fonts.load(`100px "${family}"`);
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
