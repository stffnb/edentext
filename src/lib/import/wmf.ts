// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A Windows Metafile (the 16-bit format before EMF) drawn as SVG: what old formula objects,
// spreadsheet previews and clip art consist of — shapes, text, embedded bitmaps. Records it
// does not know are skipped; loaded lazily beside emf.ts (imageFormats.ts).
import { colorRef, esc, n, penDash, symbolChar } from './emf';
import { isSymbolFont } from '../utils/symbolFonts';
import { isWmfBytes, PLACEABLE_KEY, plainHeaderAt } from './imageFormats';

type Pen = { color: string; width: number; dash: string | null; none: boolean };
type Brush = { color: string; none: boolean };
type Font = { family: string; height: number; weight: number; italic: boolean; escapement: number; charset: number };
type GdiObject = Pen | Brush | Font | null;
type State = {
  winOrg: [number, number]; winExt: [number, number] | null;
  pen: Pen; brush: Brush; font: Font;
  textColor: string; textAlign: number; fillRule: 'evenodd' | 'nonzero'; mapMode: number;
};

const BLACK_PEN: Pen = { color: '#000000', width: 0, dash: null, none: false };
const NO_BRUSH: Brush = { color: '#000000', none: true };

// LOGFONT charsets as the browser's text decoders name them; the rest read as ANSI.
const CHARSET_ENCODING: Record<number, string> = {
  77: 'macintosh', 128: 'shift_jis', 129: 'euc-kr', 134: 'gbk', 136: 'big5', 161: 'windows-1253',
  162: 'windows-1254', 163: 'windows-1258', 177: 'windows-1255', 178: 'windows-1256',
  186: 'windows-1257', 204: 'windows-1251', 222: 'windows-874', 238: 'windows-1250',
};

function decodeText(raw: Uint8Array, font: Font): string {
  if (isSymbolFont(font.family)) return Array.from(raw, (c) => symbolChar(c, font.family)).join('');
  // Any other symbol font keeps its bytes: they index that font's own glyphs.
  if (font.charset === 2) return String.fromCharCode(...raw);
  try { return new TextDecoder(CHARSET_ENCODING[font.charset] ?? 'windows-1252').decode(raw); }
  catch { return String.fromCharCode(...raw); }
}

// A packed DIB (BITMAPINFO + bits) as a data URI: a .bmp around it, or the JPEG/PNG it holds.
function dibDataUrl(dib: Uint8Array): string | null {
  if (dib.length < 16) return null;
  const v = new DataView(dib.buffer, dib.byteOffset, dib.byteLength);
  const hs = v.getUint32(0, true);
  if (hs !== 12 && (hs < 40 || hs > dib.length)) return null;
  const core = hs === 12;
  const bits = core ? v.getUint16(10, true) : v.getUint16(14, true);
  const compression = core ? 0 : v.getUint32(16, true);
  if (compression === 4 || compression === 5) {
    const size = v.getUint32(20, true);
    const payload = dib.subarray(hs, size ? hs + size : dib.length);
    return `data:image/${compression === 4 ? 'jpeg' : 'png'};base64,${base64(payload)}`;
  }
  const used = core ? 0 : v.getUint32(32, true);
  const entries = used || (bits <= 8 ? 1 << bits : 0);
  const palette = entries * (core ? 3 : 4) + (compression === 3 && hs === 40 ? 12 : 0);
  if (hs + palette >= dib.length) return null;
  const file = new Uint8Array(14 + dib.length);
  const f = new DataView(file.buffer);
  file[0] = 0x42; file[1] = 0x4d;
  f.setUint32(2, file.length, true);
  f.setUint32(10, 14 + hs + palette, true);
  file.set(dib, 14);
  return `data:image/bmp;base64,${base64(file)}`;
}

// A device-dependent Bitmap16 (rows top-down, word-aligned): monochrome or true colour only.
function bitmap16DataUrl(b: Uint8Array): string | null {
  if (b.length < 10) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const w = v.getInt16(2, true), h = v.getInt16(4, true), stride = v.getInt16(6, true);
  const planes = b[8], bpp = b[9];
  if (w <= 0 || h <= 0 || planes !== 1 || ![1, 24, 32].includes(bpp) || 10 + stride * h > b.length) return null;
  const row = Math.ceil((w * bpp) / 32) * 4;
  const pal = bpp === 1 ? 8 : 0;
  const dib = new Uint8Array(40 + pal + row * h);
  const d = new DataView(dib.buffer);
  d.setUint32(0, 40, true); d.setInt32(4, w, true); d.setInt32(8, -h, true);
  d.setUint16(12, 1, true); d.setUint16(14, bpp, true);
  if (bpp === 1) dib.set([0, 0, 0, 0, 255, 255, 255, 0], 40);
  for (let y = 0; y < h; y++)
    dib.set(b.subarray(10 + y * stride, 10 + y * stride + Math.min(stride, row)), 40 + pal + y * row);
  return dibDataUrl(dib);
}

function base64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// Hatch styles HS_HORIZONTAL…HS_DIAGCROSS as the lines of an 8px tile.
const HATCH = ['M0 4H8', 'M4 0V8', 'M0 0L8 8', 'M0 8L8 0', 'M0 4H8M4 0V8', 'M0 0L8 8M0 8L8 0'];
// Metric and imperial map modes (MM_LOMETRIC…MM_TWIPS): CSS px per unit; y grows upwards.
const MAP_MODE_PX: Record<number, number> = { 2: 96 / 254, 3: 96 / 2540, 4: 0.96, 5: 0.096, 6: 96 / 1440 };

export function wmfToSvg(bytes: Uint8Array): string | null {
  if (!isWmfBytes(bytes)) return null;
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const placeable = d.getUint32(0, true) === PLACEABLE_KEY;
  const start = placeable ? 22 : 0;
  if (!plainHeaderAt(d, start)) return null;
  const first = start + d.getUint16(start + 2, true) * 2;

  // The output's size: the placeable box at its resolution, else the first window set.
  let W = 0, H = 0;
  let win: { org: [number, number]; ext: [number, number] } | null = null;
  if (placeable) {
    const [l, t, r, b] = [6, 8, 10, 12].map((o) => d.getInt16(o, true));
    const inch = d.getUint16(14, true) || 1440;
    W = (Math.abs(r - l) / inch) * 96; H = (Math.abs(b - t) / inch) * 96;
    if (r !== l && b !== t) win = { org: [l, t], ext: [r - l, b - t] };
  }
  let org: [number, number] = win?.org ?? [0, 0];
  for (let off = first; off + 6 <= bytes.length;) {
    const size = d.getUint32(off, true) * 2, fn = d.getUint16(off + 4, true);
    if (size < 6 || fn === 0) break;
    if (fn === 0x020b) org = [d.getInt16(off + 8, true), d.getInt16(off + 6, true)];
    if (fn === 0x020c) {
      const ext: [number, number] = [d.getInt16(off + 8, true), d.getInt16(off + 6, true)];
      if (ext[0] && ext[1]) {
        if (!win) win = { org, ext };
        if (!placeable) {
          const k = Math.min(1, 1000 / Math.max(Math.abs(ext[0]), Math.abs(ext[1])));
          W = Math.abs(ext[0]) * k; H = Math.abs(ext[1]) * k;
        }
        break;
      }
    }
    off += size;
  }
  if (W > 20000 || H > 20000) return null;
  const framed = win !== null && W > 0 && H > 0;

  const out: string[] = [];
  const defs: string[] = [];
  const objects: (GdiObject | undefined)[] = [];
  const stack: State[] = [];
  let st: State = {
    winOrg: win?.org ?? [0, 0], winExt: win?.ext ?? null,
    pen: BLACK_PEN, brush: { color: '#ffffff', none: false },
    font: { family: 'sans-serif', height: 12, weight: 400, italic: false, escapement: 0, charset: 0 },
    textColor: '#000000', textAlign: 0, fillRule: 'evenodd', mapMode: 1,
  };
  let cur: [number, number] = [0, 0];
  const box = [Infinity, Infinity, -Infinity, -Infinity];

  // Logical units onto the output: the current window stretched over the whole picture.
  // Unframed, a metric or imperial map mode has its own unit and turns y upwards.
  const sx = () => (framed && st.winExt ? W / st.winExt[0] : MAP_MODE_PX[st.mapMode] ?? 1);
  const sy = () => (framed && st.winExt ? H / st.winExt[1] : MAP_MODE_PX[st.mapMode] ? -MAP_MODE_PX[st.mapMode] : 1);
  const map = (x: number, y: number): [number, number] => {
    const p: [number, number] = framed ? [(x - st.winOrg[0]) * sx(), (y - st.winOrg[1]) * sy()] : [x * sx(), y * sy()];
    box[0] = Math.min(box[0], p[0]); box[1] = Math.min(box[1], p[1]);
    box[2] = Math.max(box[2], p[0]); box[3] = Math.max(box[3], p[1]);
    return p;
  };
  const i16 = (o: number) => d.getInt16(o, true);

  const stroke = () => {
    if (st.pen.none) return '';
    const w = st.pen.width ? Math.max(0.4, st.pen.width * Math.abs(sx())) : 1;
    return ` stroke="${st.pen.color}" stroke-width="${n(w)}"` + (st.pen.dash ? ` stroke-dasharray="${st.pen.dash}"` : '');
  };
  const fill = () => (st.brush.none ? ' fill="none"' : ` fill="${st.brush.color}" fill-rule="${st.fillRule}"`);
  const path = (dStr: string, filled: boolean) => {
    const paint = (filled ? fill() : ' fill="none"') + stroke();
    if (dStr && paint !== ' fill="none"') out.push(`<path d="${dStr}"${paint}/>`);
  };
  const points = (at: number, count: number) => {
    const list: [number, number][] = [];
    for (let i = 0; i < count && at + i * 4 + 4 <= bytes.length; i++) list.push(map(i16(at + i * 4), i16(at + i * 4 + 2)));
    return list;
  };
  const polyD = (list: [number, number][], close: boolean) =>
    list.length ? `M ${list.map(([x, y]) => `${n(x)} ${n(y)}`).join(' L ')}${close ? ' Z' : ''}` : '';
  // Parameters come last-first: bottom, right, top, left.
  const rectAt = (at: number) => {
    const [x0, y0] = map(i16(at + 6), i16(at + 4)), [x1, y1] = map(i16(at + 2), i16(at));
    return { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
  };
  // A bitmap stretched over its destination (y, x, then width and height), mirrored where
  // the mapping turns that box around, as the device would.
  const image = (url: string | null, at: number, destW: number, destH: number) => {
    if (!url) return;
    const [x0, y0] = map(i16(at + 2), i16(at)), [x1, y1] = map(i16(at + 2) + destW, i16(at) + destH);
    const flip = [x1 < x0 ? `translate(${n(x0 + x1)} 0) scale(-1 1)` : '', y1 < y0 ? `translate(0 ${n(y0 + y1)}) scale(1 -1)` : '']
      .filter(Boolean).join(' ');
    out.push(`<image${flip ? ` transform="${flip}"` : ''} x="${n(Math.min(x0, x1))}" y="${n(Math.min(y0, y1))}"`
      + ` width="${n(Math.abs(x1 - x0))}" height="${n(Math.abs(y1 - y0))}" preserveAspectRatio="none" href="${url}"/>`);
  };
  // A new object takes the lowest free slot of the table; one it cannot draw holds it as null.
  const addObject = (o: GdiObject) => {
    let i = 0;
    while (objects[i] !== undefined) i++;
    objects[i] = o;
  };
  const patternBrush = (url: string | null, w: number, h: number): Brush => {
    if (!url || w <= 0 || h <= 0) return { color: '#808080', none: false };
    const id = `p${defs.length}`;
    defs.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" width="${w}" height="${h}">`
      + `<image width="${w}" height="${h}" href="${url}"/></pattern>`);
    return { color: `url(#${id})`, none: false };
  };

  let off = first;
  for (let guard = 0; off + 6 <= bytes.length && guard < 500000; guard++) {
    const size = d.getUint32(off, true) * 2;
    const fn = d.getUint16(off + 4, true);
    if (fn === 0x0000 || size < 6 || off + size > bytes.length) break;
    const p = off + 6;
    switch (fn) {
      case 0x0103: st.mapMode = d.getUint16(p, true); break;                       // SETMAPMODE
      case 0x020b: st.winOrg = [i16(p + 2), i16(p)]; break;                         // SETWINDOWORG
      case 0x020c: if (i16(p) && i16(p + 2)) st.winExt = [i16(p + 2), i16(p)]; break; // SETWINDOWEXT
      case 0x0209: st.textColor = colorRef(d.getUint32(p, true)); break;            // SETTEXTCOLOR
      case 0x012e: st.textAlign = d.getUint16(p, true); break;                      // SETTEXTALIGN
      case 0x0106: st.fillRule = d.getUint16(p, true) === 2 ? 'nonzero' : 'evenodd'; break;
      case 0x001e: stack.push({ ...st }); break;                                    // SAVEDC
      case 0x0127: {                                                                // RESTOREDC
        const k = i16(p);
        const at = k < 0 ? stack.length + k : k - 1;
        if (at >= 0 && at < stack.length) { st = stack[at]; stack.length = at; }
        break;
      }
      case 0x02fa: {                                                                // CREATEPENINDIRECT
        const style = d.getUint16(p, true), w = Math.abs(i16(p + 2));
        addObject({ color: colorRef(d.getUint32(p + 6, true)), width: w, dash: penDash(style, w || 1), none: (style & 0xf) === 5 });
        break;
      }
      case 0x02fc: {                                                                // CREATEBRUSHINDIRECT
        const style = d.getUint16(p, true), color = colorRef(d.getUint32(p + 2, true));
        if (style === 2) {
          const id = `p${defs.length}`;
          defs.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" width="8" height="8">`
            + `<path d="${HATCH[d.getUint16(p + 6, true)] ?? HATCH[0]}" stroke="${color}" fill="none"/></pattern>`);
          addObject({ color: `url(#${id})`, none: false });
        } else addObject({ color, none: style === 1 });
        break;
      }
      case 0x02fb: {                                                                // CREATEFONTINDIRECT
        let family = '';
        for (let i = 0; i < 32 && p + 18 + i < off + size && bytes[p + 18 + i]; i++) family += String.fromCharCode(bytes[p + 18 + i]);
        addObject({
          family: family || 'sans-serif', height: Math.abs(i16(p)) || 12, escapement: i16(p + 4),
          weight: i16(p + 8) || 400, italic: bytes[p + 10] !== 0, charset: bytes[p + 13],
        });
        break;
      }
      case 0x0142: {                                                                // DIBCREATEPATTERNBRUSH
        const dib = bytes.subarray(p + 4, off + size);
        const dv = new DataView(dib.buffer, dib.byteOffset, dib.byteLength);
        const core = dib.length >= 12 && dv.getUint32(0, true) === 12;
        const w = dib.length >= 12 ? (core ? dv.getUint16(4, true) : dv.getInt32(4, true)) : 0;
        const h = dib.length >= 12 ? Math.abs(core ? dv.getUint16(6, true) : dv.getInt32(8, true)) : 0;
        addObject(patternBrush(dibDataUrl(dib), w, h));
        break;
      }
      case 0x01f9: {                                                                // CREATEPATTERNBRUSH
        const bm = bytes.subarray(p, off + size);
        addObject(patternBrush(bitmap16DataUrl(bm), bm.length >= 6 ? i16(p + 2) : 0, bm.length >= 6 ? i16(p + 4) : 0));
        break;
      }
      case 0x00f7: case 0x06ff: addObject(null); break;                            // CREATEPALETTE / CREATEREGION
      case 0x012d: {                                                                // SELECTOBJECT
        const o = objects[d.getUint16(p, true)];
        if (!o) break;
        if ('family' in o) st.font = o;
        else if ('width' in o) st.pen = o;
        else st.brush = o;
        break;
      }
      case 0x01f0: {                                                                // DELETEOBJECT
        const i = d.getUint16(p, true);
        if (i < objects.length) objects[i] = undefined;
        break;
      }
      case 0x0214: cur = map(i16(p + 2), i16(p)); break;                            // MOVETO
      case 0x0213: {                                                                // LINETO
        const q = map(i16(p + 2), i16(p));
        path(`M ${n(cur[0])} ${n(cur[1])} L ${n(q[0])} ${n(q[1])}`, false);
        cur = q;
        break;
      }
      case 0x041b: case 0x0418: case 0x061c: {                                      // RECTANGLE / ELLIPSE / ROUNDRECT
        const r = rectAt(fn === 0x061c ? p + 4 : p);
        const paint = fill() + stroke();
        if (fn === 0x0418) out.push(`<ellipse cx="${n(r.x + r.w / 2)}" cy="${n(r.y + r.h / 2)}" rx="${n(r.w / 2)}" ry="${n(r.h / 2)}"${paint}/>`);
        else {
          const round = fn === 0x061c ? ` rx="${n(Math.abs(i16(p + 2) * sx()) / 2)}" ry="${n(Math.abs(i16(p) * sy()) / 2)}"` : '';
          out.push(`<rect x="${n(r.x)}" y="${n(r.y)}" width="${n(r.w)}" height="${n(r.h)}"${round}${paint}/>`);
        }
        break;
      }
      case 0x0817: case 0x081a: case 0x0830: {                                      // ARC / PIE / CHORD
        const r = rectAt(p + 8);
        const [ex, ey] = map(i16(p + 2), i16(p)), [bx, by] = map(i16(p + 6), i16(p + 4));
        const rx = r.w / 2, ry = r.h / 2, cx = r.x + rx, cy = r.y + ry;
        if (!rx || !ry) break;
        // Counter-clockwise as seen, from the start radial to the end one.
        const a0 = Math.atan2((by - cy) / ry, (bx - cx) / rx), a1 = Math.atan2((ey - cy) / ry, (ex - cx) / rx);
        let sweep = a0 - a1;
        while (sweep <= 0) sweep += 2 * Math.PI;
        const at = (a: number) => `${n(cx + rx * Math.cos(a))} ${n(cy + ry * Math.sin(a))}`;
        const arc = sweep >= 2 * Math.PI - 1e-9
          ? `M ${at(a0)} A ${n(rx)} ${n(ry)} 0 1 0 ${at(a0 + Math.PI)} A ${n(rx)} ${n(ry)} 0 1 0 ${at(a0)}`
          : `M ${at(a0)} A ${n(rx)} ${n(ry)} 0 ${sweep > Math.PI ? 1 : 0} 0 ${at(a0 - sweep)}`;
        if (fn === 0x0817) path(arc, false);
        else path(fn === 0x081a ? `M ${n(cx)} ${n(cy)} L${arc.slice(1)} Z` : `${arc} Z`, true);
        break;
      }
      case 0x0324: case 0x0325:                                                    // POLYGON / POLYLINE
        path(polyD(points(p + 2, i16(p)), fn === 0x0324), fn === 0x0324);
        break;
      case 0x0538: {                                                                // POLYPOLYGON
        const count = d.getUint16(p, true);
        let at = p + 2 + count * 2;
        let dStr = '';
        for (let i = 0; i < count && at < off + size; i++) {
          const k = d.getUint16(p + 2 + i * 2, true);
          dStr += (dStr ? ' ' : '') + polyD(points(at, k), true);
          at += k * 4;
        }
        path(dStr, true);
        break;
      }
      case 0x0521: {                                                                // TEXTOUT
        const len = i16(p);
        const s = p + 2 + len + (len & 1);
        if (len > 0 && s + 4 <= off + size) text(i16(s + 2), i16(s), bytes.subarray(p + 2, p + 2 + len), 0);
        break;
      }
      case 0x0a32: {                                                                // EXTTEXTOUT
        const len = i16(p + 4), opts = d.getUint16(p + 6, true);
        const s = p + 8 + (opts & 6 ? 8 : 0);
        if (len <= 0 || s + len > off + size) break;
        const dx = s + len + (len & 1);
        let width = 0;
        if (dx + len * 2 <= off + size) for (let i = 0; i < len; i++) width += i16(dx + i * 2);
        text(i16(p + 2), i16(p), bytes.subarray(s, s + len), width);
        break;
      }
      case 0x0f43: {                                                                // STRETCHDIB
        image(dibDataUrl(bytes.subarray(p + 22, off + size)), p + 18, i16(p + 16), i16(p + 14));
        break;
      }
      case 0x0b41: case 0x0b23: {                                                   // DIBSTRETCHBLT / STRETCHBLT
        if (size <= 28) { blit(); break; }
        const data = bytes.subarray(p + 20, off + size);
        image(fn === 0x0b41 ? dibDataUrl(data) : bitmap16DataUrl(data), p + 16, i16(p + 14), i16(p + 12));
        break;
      }
      case 0x0940: case 0x0922: {                                                   // DIBBITBLT / BITBLT
        if (size <= 24) { blit(); break; }
        const data = bytes.subarray(p + 16, off + size);
        image(fn === 0x0940 ? dibDataUrl(data) : bitmap16DataUrl(data), p + 12, i16(p + 10), i16(p + 8));
        break;
      }
      default: break;                                                              // ESCAPE and the rest
    }
    off += size;

    // A blit without a bitmap paints the brush (PATCOPY) over its destination, the last
    // four words: height, width, y, x.
    function blit() {
      if (d.getUint32(p, true) !== 0x00f00021 || st.brush.none) return;
      const e = off + size - 8;
      const [x0, y0] = map(i16(e + 6), i16(e + 4)), [x1, y1] = map(i16(e + 6) + i16(e + 2), i16(e + 4) + i16(e));
      out.push(`<rect x="${n(Math.min(x0, x1))}" y="${n(Math.min(y0, y1))}" width="${n(Math.abs(x1 - x0))}"`
        + ` height="${n(Math.abs(y1 - y0))}" fill="${st.brush.color}"/>`);
    }
  }

  // The reference point, the string in its font's charset and, where given, the advances —
  // their sum is the run's own width, which keeps a formula's pieces where they belong.
  function text(x: number, y: number, raw: Uint8Array, width: number) {
    const f = st.font;
    const updateCp = (st.textAlign & 1) === 1;
    const [rx, ry] = updateCp ? cur : map(x, y);
    if (updateCp && width) cur = [rx + width * sx(), ry];
    const str = decodeText(raw, f);
    if (!str.trim()) return;
    const size = f.height * Math.abs(sy());
    const anchor = (st.textAlign & 6) === 2 ? 'end' : (st.textAlign & 6) === 6 ? 'middle' : 'start';
    const dy = (st.textAlign & 24) === 24 ? 0 : (st.textAlign & 8) === 8 ? -size * 0.2 : size * 0.8;
    const len = width ? ` textLength="${n(Math.abs(width * sx()))}" lengthAdjust="spacingAndGlyphs"` : '';
    const flip = Math.sign(sx()) * Math.sign(sy()) < 0 ? 1 : -1;
    const rot = f.escapement ? ` transform="rotate(${n((flip * f.escapement) / 10)} ${n(rx)} ${n(ry)})"` : '';
    box[0] = Math.min(box[0], rx); box[2] = Math.max(box[2], rx + Math.abs(width * sx()));
    box[1] = Math.min(box[1], ry + dy - size); box[3] = Math.max(box[3], ry + dy);
    out.push(`<text x="${n(rx)}" y="${n(ry + dy)}" font-family="${esc(f.family)}" font-size="${n(size)}"`
      + (f.weight >= 600 ? ' font-weight="bold"' : '') + (f.italic ? ' font-style="italic"' : '')
      + ` fill="${st.textColor}" text-anchor="${anchor}"${len}${rot}${/\s\s|^\s|\s$/.test(str) ? ' xml:space="preserve"' : ''}>${esc(str)}</text>`);
  }

  if (!out.length) return null;
  const body = (defs.length ? `<defs>${defs.join('')}</defs>` : '') + out.join('');
  if (framed) {
    const w = Math.max(1, Math.round(W)), h = Math.max(1, Math.round(H));
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${n(W)} ${n(H)}">${body}</svg>`;
  }
  // No frame anywhere: the picture is what was drawn.
  const bw = Math.max(1, box[2] - box[0]), bh = Math.max(1, box[3] - box[1]);
  if (!Number.isFinite(bw + bh) || bw > 20000 || bh > 20000) return null;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(bw)}" height="${Math.round(bh)}"`
    + ` viewBox="${n(box[0])} ${n(box[1])} ${n(bw)} ${n(bh)}">${body}</svg>`;
}
