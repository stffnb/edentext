// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The raster PDF's invisible text, which makes its pages searchable and copyable, in any
// script: a Type0 font whose two-byte codes are the UTF-16 code units and whose ToUnicode
// map gives them back. jsPDF's own text writes only Latin-1 with its standard fonts.
// Nothing is drawn (render mode 3), so the font needs no program (PDF/A exempts it too).
import { zlibSync } from 'fflate';
import { bidiLevels, hasRtlText } from '../utils/bidi';
import { appendUpdate, firstFreeId, objectDict, pagesOf, parse, refOf } from './pdfNav';

/** One line's text: x, y (its top) and width in pt from the page's top-left, size its height in pt;
 *  `turn` (90 clockwise, -90) turns it about that corner. */
export interface TextRun { str: string; x: number; y: number; w: number; size: number; rtl?: boolean; turn?: number }

const FONT = 'EdT';
// Supplementary characters take codes from the surrogate block, which no BMP character uses.
const EXTRA_FROM = 0xd800, EXTRA_TO = 0xdfff;
const num = (n: number) => String(Math.round(n * 100) / 100);
const hex4 = (n: number) => n.toString(16).toUpperCase().padStart(4, '0');

// Glyphs go out left to right as they show, as every PDF writer sets them: a reader turns a
// right-to-left stretch back into reading order.
function visualOrder(s: string, rtl: boolean): string {
  if (!hasRtlText(s)) return s;
  const levels = bidiLevels(s, rtl);
  const order = Array.from({ length: s.length }, (_, i) => i);
  for (let lv = Math.max(...levels); lv >= 1; lv--) {
    for (let i = 0; i < order.length;) {
      if (levels[order[i]] < lv) { i++; continue; }
      let j = i;
      while (j < order.length && levels[order[j]] >= lv) j++;
      order.splice(i, j - i, ...order.slice(i, j).reverse());
      i = j;
    }
  }
  return order.map((i) => s[i]).join('').replace(/([\udc00-\udfff])([\ud800-\udbff])/g, '$2$1');
}

function stream(data: string): string {
  const packed = zlibSync(Uint8Array.from(data, (c) => c.charCodeAt(0)));
  let s = '';
  for (let i = 0; i < packed.length; i += 0x8000) s += String.fromCharCode(...packed.subarray(i, i + 0x8000));
  return `<< /Length ${packed.length} /Filter /FlateDecode >>\nstream\n${s}\nendstream`;
}

function toUnicode(extra: Map<number, number>): string {
  const lines: string[] = [];
  for (let hi = 0; hi < 0x100; hi++) {
    if (hi >= EXTRA_FROM >> 8 && hi <= EXTRA_TO >> 8) continue;
    lines.push(`<${hex4(hi << 8)}> <${hex4((hi << 8) | 0xff)}> <${hex4(hi << 8)}>`);
  }
  const blocks: string[] = [];
  for (let i = 0; i < lines.length; i += 100) {
    const part = lines.slice(i, i + 100);
    blocks.push(`${part.length} beginbfrange\n${part.join('\n')}\nendbfrange`);
  }
  const chars = [...extra].map(([cp, code]) => {
    const u = cp - 0x10000;
    return `<${hex4(code)}> <${hex4(0xd800 + (u >> 10))}${hex4(0xdc00 + (u & 0x3ff))}>`;
  });
  for (let i = 0; i < chars.length; i += 100) {
    const part = chars.slice(i, i + 100);
    blocks.push(`${part.length} beginbfchar\n${part.join('\n')}\nendbfchar`);
  }
  return '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n'
    + '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n'
    + '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n'
    + '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n'
    + `${blocks.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
}

/** The PDF with `pages[i]`'s runs as invisible text on its i-th page; the pages' drawing stays. */
export function addTextLayer(bytes: Uint8Array, pages: TextRun[][]): Uint8Array {
  if (!pages.some((runs) => runs.some((r) => r.str.trim()))) return bytes;
  const p = parse(bytes);
  const rootId = refOf(p.trailer, 'Root');
  if (rootId === null) throw new Error('PDF has no catalog');
  const pagesId = refOf(objectDict(p, rootId), 'Pages');
  const list = pagesId === null ? [] : pagesOf(p, pagesId, null);
  let nextId = firstFreeId(p);
  const objects = new Map<number, string>();
  const extra = new Map<number, number>();
  const encode = (s: string) => {
    let out = '';
    for (const ch of s) {
      let cp = ch.codePointAt(0)!;
      if (cp > 0xffff) {
        if (!extra.has(cp) && EXTRA_FROM + extra.size <= EXTRA_TO) extra.set(cp, EXTRA_FROM + extra.size);
        cp = extra.get(cp) ?? 0xfffd;
      } else if (cp >= EXTRA_FROM && cp <= EXTRA_TO) cp = 0xfffd;
      out += hex4(cp);
    }
    return out;
  };

  const fontId = nextId++;
  const resourcesDone = new Set<number>();
  // The font joins the page's resources, which jsPDF shares among its pages.
  const withFont = (dict: string) => /\/Font\s*<</.test(dict)
    ? dict.replace(/\/Font\s*<</, `/Font << /${FONT} ${fontId} 0 R `)
    : `${dict.slice(0, -2)} /Font << /${FONT} ${fontId} 0 R >> >>`;  pages.forEach((runs, i) => {
    const pg = list[i];
    const shown = runs.filter((r) => r.str.trim() && r.size > 0);
    if (!pg || !shown.length) return;
    const ops = shown.map((r) => {
      const codes = encode(visualOrder(r.str, !!r.rtl));
      // A glyph is half an em wide (/DW 500); the scaling stretches the line to its measured width.
      const scale = r.w > 0 ? (100 * r.w) / ((codes.length / 4) * r.size * 0.5) : 100;
      const base = r.size * 0.8, y = pg.height - r.y;
      const at = !r.turn ? `1 0 0 1 ${num(r.x)} ${num(y - base)}`
        : r.turn > 0 ? `0 -1 1 0 ${num(r.x - base)} ${num(y)}` : `0 1 -1 0 ${num(r.x + base)} ${num(y)}`;
      return `/${FONT} ${num(r.size)} Tf ${num(scale)} Tz ${at} Tm <${codes}> Tj`;
    });
    const contentId = nextId++;
    objects.set(contentId, stream(`q BT 3 Tr\n${ops.join('\n')}\nET Q`));
    let dict = objects.get(pg.id) ?? objectDict(p, pg.id);
    dict = dict.replace(/\/Contents\s*(\d+\s+0\s+R|\[([^\]]*)\])/, (_, one: string, many?: string) =>
      `/Contents [${many ?? one} ${contentId} 0 R]`);
    const res = refOf(dict, 'Resources');
    if (res === null) {
      dict = /\/Font\s*<</.test(dict)
        ? dict.replace(/\/Font\s*<</, `/Font << /${FONT} ${fontId} 0 R `)
        : dict.replace(/\/Resources\s*<</, `/Resources << /Font << /${FONT} ${fontId} 0 R >>`);
    } else if (!resourcesDone.has(res)) {
      resourcesDone.add(res);
      const rd = objectDict(p, res);
      const fontRef = refOf(rd, 'Font');
      if (fontRef !== null) objects.set(fontRef, `${objectDict(p, fontRef).slice(0, -2)} /${FONT} ${fontId} 0 R >>`);
      else objects.set(res, withFont(rd));
    }
    objects.set(pg.id, dict);
  });
  if (!objects.size) return bytes;

  const cidId = nextId++, descId = nextId++, cmapId = nextId++;
  objects.set(fontId, `<< /Type /Font /Subtype /Type0 /BaseFont /EdentextText /Encoding /Identity-H /DescendantFonts [${cidId} 0 R] /ToUnicode ${cmapId} 0 R >>`);
  objects.set(cidId, '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /EdentextText /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> '
    + `/FontDescriptor ${descId} 0 R /DW 500 /CIDToGIDMap /Identity >>`);
  objects.set(descId, '<< /Type /FontDescriptor /FontName /EdentextText /Flags 4 /FontBBox [0 -200 1000 800] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>');
  objects.set(cmapId, stream(toUnicode(extra)));
  return appendUpdate(bytes, p, objects, rootId, refOf(p.trailer, 'Info'), nextId);
}
