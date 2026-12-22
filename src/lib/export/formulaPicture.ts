// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import stixUrl from '../../assets/fonts/STIXTwoMath-Regular.woff2?url';
import { parseLatex } from '../math/latex';
import { mathmlDocument, type FormulaSpacing } from '../math/mathml';
import { fitFences, fitRadicals, fittedBlank, lowerAccents } from '../math/engineFit';
import { applyFormulaFonts, type FormulaFonts } from '../math/formulaFonts';
import { loadFont } from '../fonts/loadFont';

// A formula as a picture, typeset by the browser itself: its MathML in an SVG's
// foreignObject, drawn to a canvas, which no engine taints for a data: SVG (probed in
// Chromium, Firefox and WebKit). html2canvas draws MathML blank (Chromium) or as loose text
// without bars, roots or stretched fences (Firefox, WebKit); RTF's `\mmathPict` wants one.

export interface FormulaPicture {
  /** PNG as a data: address and its bytes. */
  url: string;
  png: Uint8Array;
  /** The picture's box in CSS px, from the <math> element's own top left. */
  x: number; y: number; width: number; height: number;
}

let face: Promise<string> | null = null;
// An SVG picture loads nothing from outside, so the math face goes in as data.
function mathFace(): Promise<string> {
  face ??= fetch(stixUrl).then((r) => r.arrayBuffer()).then((buf) => {
    const u = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode(...u.subarray(i, i + 0x8000));
    return `data:font/woff2;base64,${btoa(bin)}`;
  }).catch((err) => { face = null; throw err; });
  return face;
}

const faceData = new Map<string, Promise<string | null>>();
// The page's own faces of `families` (a formula object's text fonts) as data @font-face rules.
async function textFaces(doc: Document, families: Set<string>): Promise<string> {
  if (!families.size) return '';
  const rules: string[] = [];
  for (const sheet of Array.from(doc.styleSheets)) {
    let list: CSSRuleList;
    try { list = sheet.cssRules; } catch { continue; }
    for (const rule of Array.from(list)) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const family = rule.style.getPropertyValue('font-family').trim().replace(/^["']|["']$/g, '');
      const url = /url\(["']?([^"')]+)["']?\)/.exec(rule.style.getPropertyValue('src'))?.[1];
      if (!families.has(family) || family === 'STIX Two Math' || !url) continue;
      if (!faceData.has(url)) faceData.set(url, fetch(url).then((r) => r.blob()).then((b) => new Promise<string>((ok) => {
        const fr = new FileReader(); fr.onload = () => ok(fr.result as string); fr.readAsDataURL(b);
      })).catch(() => null));
      const data = await faceData.get(url);
      if (data) rules.push(`@font-face { font-family: '${family}'; src: url(${data}); font-style: ${rule.style.getPropertyValue('font-style') || 'normal'}; font-weight: ${rule.style.getPropertyValue('font-weight') || 'normal'}; }`);
    }
  }
  return rules.join('');
}

// What the formula covers: an inline <math>'s own box is only its line's in Firefox, and a
// stretched fence or a limit reaches past it, so every part counts. A fitted radical's or
// fence's box still holds its blank (engineFit.ts), which its margins say.
function inkBox(math: Element): DOMRect {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const el of [math, ...Array.from(math.querySelectorAll('*'))]) {
    const box = el.getBoundingClientRect();
    if (!box.width && !box.height) continue;
    const blank = fittedBlank(el);
    l = Math.min(l, box.left + blank.left); t = Math.min(t, box.top); r = Math.max(r, box.right - blank.right); b = Math.max(b, box.bottom);
  }
  return l === Infinity ? new DOMRect() : new DOMRect(l, t, r - l, b - t);
}

// A probe cell's side (px) in the strip under a picture.
const PROBE = 24;

// WebKit resolves an SVG picture's decode() before its own faces are in, and draws their text
// blank till then (a root lost its sign and scripts): wait until each face's probe letter shows.
async function facesShown(img: HTMLImageElement, top: number, width: number, faces: number, limitMs = 3000): Promise<void> {
  const probe = document.createElement('canvas');
  probe.width = width;
  probe.height = PROBE;
  const ctx = probe.getContext('2d', { willReadFrequently: true })!;
  const start = performance.now();
  for (;;) {
    ctx.clearRect(0, 0, width, PROBE);
    ctx.drawImage(img, 0, top, width, PROBE, 0, 0, width, PROBE);
    const px = ctx.getImageData(0, 0, width, PROBE).data;
    const inked = (cell: number) => {
      for (let y = 0; y < PROBE; y++) for (let x = cell * PROBE; x < (cell + 1) * PROBE; x++) if (px[(y * width + x) * 4 + 3] > 64) return true;
      return false;
    };
    if (Array.from({ length: faces }, (_, i) => i).every(inked) || performance.now() - start > limitMs) return;
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** A laid-out <math> as a PNG at `scale` device px per CSS px, null where nothing shows. */
export async function formulaPicture(math: Element, scale = 2): Promise<FormulaPicture | null> {
  const doc = math.ownerDocument;
  const cs = getComputedStyle(math);
  const own = math.getBoundingClientRect(), ink = inkBox(math);
  if (!ink.width || !ink.height) return null;
  // The copy is laid out once on the page to learn where its ink starts in its holder,
  // which the SVG then shifts to its padded corner.
  const copy = math.cloneNode(true) as Element;
  copy.removeAttribute('class');
  // A token in a text font (formulaFonts.ts) takes its resolved family, which the picture embeds.
  const families = new Set<string>();
  const orig = Array.from(math.querySelectorAll('*')), copied = Array.from(copy.querySelectorAll('*'));
  orig.forEach((el, i) => {
    if (!(el as HTMLElement).style?.fontFamily) return;
    const family = getComputedStyle(el).fontFamily;
    (copied[i] as HTMLElement).style.fontFamily = family;
    for (const f of family.split(',')) families.add(f.trim().replace(/^["']|["']$/g, ''));
  });
  copy.setAttribute('style', `font-family: 'STIX Two Math', math, serif; font-size: ${cs.fontSize}; font-style: ${cs.fontStyle}; `
    + `font-weight: ${cs.fontWeight}; letter-spacing: ${cs.letterSpacing}; word-spacing: ${cs.wordSpacing}; color: ${cs.color}; `
    + `display: ${cs.display}; margin: 0; padding: 0; position: static; transform: none`);
  const holderCss = 'width: max-content; white-space: nowrap; line-height: normal; margin: 0; padding: 0';
  const host = doc.createElement('div');
  host.style.cssText = `position: fixed; left: 0; top: 0; visibility: hidden; pointer-events: none; ${holderCss}`;
  host.appendChild(copy);
  doc.body.appendChild(host);
  const hostBox = host.getBoundingClientRect(), hostInk = inkBox(copy);
  host.remove();
  const pad = Math.ceil(parseFloat(cs.fontSize) * 0.25);
  const w = Math.ceil(ink.width + 2 * pad), h = Math.ceil(ink.height + 2 * pad);
  const dx = pad - (hostInk.left - hostBox.left), dy = pad - (hostInk.top - hostBox.top);
  // Scaled by a transform: WebKit draws a foreignObject's HTML at 1:1 whatever the viewBox.
  // Under the formula a strip with a letter in each face, which the canvas leaves out.
  const faces = ['STIX Two Math', ...families];
  const W = Math.max(w * scale, faces.length * PROBE), H = h * scale + PROBE;
  const probes = faces.map((f) => `<span style="display: inline-block; width: ${PROBE}px; text-align: center; font-family: '${f.replace(/['"<&]/g, '')}'">x</span>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">`
    + `<style>@font-face { font-family: 'STIX Two Math'; src: url(${await mathFace()}) format('woff2'); }${await textFaces(doc, families)}</style>`
    + `<foreignObject x="0" y="0" width="${W}" height="${H}"><div xmlns="http://www.w3.org/1999/xhtml" `
    + `style="transform-origin: 0 0; transform: scale(${scale}) translate(${dx}px, ${dy}px); ${holderCss}">`
    + `${new XMLSerializer().serializeToString(copy)}</div><div xmlns="http://www.w3.org/1999/xhtml" style="position: absolute; left: 0; top: ${h * scale}px; `
    + `font-size: ${PROBE * 0.6}px; line-height: ${PROBE}px; color: #000; white-space: nowrap; margin: 0; padding: 0">${probes}</div></foreignObject></svg>`;
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  await facesShown(img, h * scale, W, faces.length);
  const canvas = doc.createElement('canvas');
  canvas.width = w * scale;
  canvas.height = h * scale;
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
  const url = canvas.toDataURL('image/png');
  const png = Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0));
  return { url, png, x: ink.left - own.left - pad, y: ink.top - own.top - pad, width: w, height: h };
}

/** Each formula under `root` drawn over its <math>, for a copy html2canvas draws. The
 *  <math> keeps its place and text (the PDF's text layer reads it), only transparent. */
export async function bakeFormulas(root: HTMLElement, scale: number): Promise<void> {
  const maths = Array.from(root.querySelectorAll('math')).filter((m) => !m.parentElement?.closest('math'));
  await Promise.all(maths.map(async (math) => {
    const holder = math.parentElement;
    if (!holder) return;
    const pic = await formulaPicture(math, scale).catch(() => null);
    if (!pic) return;
    const at = holder.getBoundingClientRect(), own = math.getBoundingClientRect(), hcs = getComputedStyle(holder);
    if (hcs.position === 'static') holder.style.position = 'relative';
    const img = document.createElement('img');
    img.src = pic.url;
    img.alt = '';
    img.style.cssText = `position: absolute; margin: 0; padding: 0; border: 0; max-width: none; `
      + `left: ${own.left - at.left - parseFloat(hcs.borderLeftWidth) + pic.x}px; top: ${own.top - at.top - parseFloat(hcs.borderTopWidth) + pic.y}px; `
      + `width: ${pic.width}px; height: ${pic.height}px`;
    // A coloured part (\textcolor) sets its own colour, which would show through the picture.
    for (const el of [math, ...Array.from(math.querySelectorAll('[style*="color"]'))]) (el as HTMLElement).style.setProperty('color', 'transparent', 'important');
    holder.appendChild(img);
  }));
}

/** A formula from its source at `sizePt`, typeset off screen as the page sets it (spacing, the
 *  object's base size and faces too: LibreOffice's at 12pt unless it names its own). */
export async function latexPicture(latex: string, display: boolean, sizePt: number, displayStyle: boolean | null = null, spacing: FormulaSpacing = null, own: FormulaFonts | null = null, scale = 3): Promise<FormulaPicture | null> {
  const fonts = spacing === 'lo' && !own?.size ? { ...own, size: 12 } : own;
  const host = document.createElement('div');
  host.style.cssText = `position: fixed; left: -100000px; top: 0; font-size: ${sizePt}pt; white-space: nowrap; color: #000`;
  host.innerHTML = mathmlDocument(parseLatex(latex), display, undefined, undefined, displayStyle, spacing, fonts && { base: fonts.size, scaleAll: fonts.scaleAll });
  const math = host.firstElementChild as HTMLElement | null;
  if (!math) return null;
  applyFormulaFonts(math, fonts);
  math.style.fontFamily = "'STIX Two Math', math, serif";
  if (display) math.style.display = 'inline math';
  document.body.appendChild(host);
  try {
    await loadFont(`${sizePt}pt 'STIX Two Math'`).catch(() => null);
    lowerAccents(math);
    fitRadicals(math);
    fitFences(math);
    return await formulaPicture(math, scale);
  } finally { host.remove(); }
}
