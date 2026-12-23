// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Headers and footers of the vector PDF that are more than one plain line. A margin box holds
// text of one look, so each zone goes as drawn on the page into the page-sized picture of the
// corner box (printDecor.ts); only what a page field stands in is a margin box, at its place.

import { parseTabStops } from '../editor/extensions/tabStops';
import { embeddedFonts } from '../fonts/embeddedFonts';
import { HF_ZONE_KEYS, type HfDistances, type HfDoc, type HfSet, type HfZoneKey } from '../storage/headerFooter';
import { cmToPx, PX_PER_CM, type PageMargins } from '../storage/pageMargins';
import { drawnZoom } from '../utils/zoom';
import { esc } from './reviewPrint';
import { characters, textNodes } from './printNumbers';

type El = HTMLElement;
type Json = { type?: string; text?: string; marks?: unknown[]; attrs?: Record<string, unknown> | null; content?: Json[] };
export type ZoneSection = {
  zones: Pick<HfSet, HfZoneKey | 'differentFirstPage' | 'differentOddEven'>;
  size: { w: number; h: number }; margins: PageMargins; distances: HfDistances;
};
type Looks = [text: CSSStyleDeclaration, field: CSSStyleDeclaration];
type FieldBox = { content: string; align: 'left' | 'center' | 'right'; x: number; y: number; w: number; h: number; look: string; mixed: Looks | null };
/** `x` of the boxes and the picture count from the text's left edge; `reach` is in cm. */
export type DrawnZone = { markup: string; faces: Set<string>; boxes: FieldBox[]; fonts: string[]; reach: number };

const BLOCK = /^(P|H\d+)$/;
const FIELDS = new Set(['pageNumber', 'pageCount', 'chapterField', 'foreignField', 'docInfoField', 'variableField', 'conditionalText', 'mergeField', 'contentControl']);

// One paragraph of plain text and fields is a single margin box, as far as its look goes.
function plainZone(doc: HfDoc): boolean {
  const blocks = ((doc as Json | null)?.content ?? []);
  if (blocks.length !== 1 || blocks[0].type !== 'paragraph') return !blocks.length;
  const { attrs, content } = blocks[0];
  return Object.entries(attrs ?? {}).every(([k, v]) => k === 'textAlign' || k === 'dir' || v == null || v === false)
    && (content ?? []).every((n) => !n.marks?.length && (n.type === 'text' ? !n.text?.includes('\t') : FIELDS.has(n.type ?? '')));
}

const shownKeys = (z: ZoneSection['zones']) =>
  HF_ZONE_KEYS.filter((k) => (!k.endsWith('First') || z.differentFirstPage) && (!k.endsWith('Even') || z.differentOddEven));

const urls = new Map<string, Promise<string>>();
function dataUrl(src: string): Promise<string> {
  let p = src.startsWith('data:') ? Promise.resolve(src) : urls.get(src);
  if (!p) {
    p = fetch(src).then((r) => r.blob()).then(blobUrl);
    p.catch(() => urls.delete(src));
    if (!src.startsWith('blob:')) urls.set(src, p);
  }
  return p;
}
const blobUrl = (blob: Blob) => new Promise<string>((done, fail) => {
  const reader = new FileReader();
  reader.onload = () => done(String(reader.result));
  reader.onerror = () => fail(reader.error);
  reader.readAsDataURL(blob);
});

const unquote = (s: string) => s.trim().replace(/^["']|["']$/g, '');

// The `@font-face` rule a run is set in, its file inside: a picture loads nothing.
async function faceRule(look: CSSStyleDeclaration): Promise<string | null> {
  const bold = Number(look.fontWeight) >= 600, italic = look.fontStyle !== 'normal';
  for (const family of look.fontFamily.split(',').map((f) => unquote(f).toLowerCase())) {
    const own = embeddedFonts().filter((f) => f.family.toLowerCase() === family);
    const file = own.find((f) => (f.weight === 'bold') === bold && (f.style === 'italic') === italic) ?? own[0];
    if (file) return `@font-face{font-family:"${file.family}";font-weight:${file.weight};font-style:${file.style};src:url("${await blobUrl(new Blob([file.data as BlobPart]))}")}`;
    let found: CSSFontFaceRule | null = null;
    for (const sheet of Array.from(document.styleSheets)) {
      let rules: CSSRuleList;
      try { rules = sheet.cssRules; } catch { continue; }
      for (const r of Array.from(rules)) {
        if (!(r instanceof CSSFontFaceRule) || unquote(r.style.getPropertyValue('font-family')).toLowerCase() !== family) continue;
        const weight = r.style.getPropertyValue('font-weight');
        const fits = (weight === 'bold' || Number(weight) >= 600) === bold && (r.style.getPropertyValue('font-style') === 'italic') === italic;
        if (!found || fits) found = r;
        if (fits) break;
      }
    }
    if (!found) continue;
    let css = found.cssText;
    for (const [whole, src] of Array.from(css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g))) {
      css = css.replace(whole, `url("${await dataUrl(new URL(src, found.parentStyleSheet?.href ?? document.baseURI).href)}")`);
    }
    return css;
  }
  return null;
}

const SKIP = /^(--|inline-size|block-size|min-inline|min-block|max-inline|max-block|perspective|transform-origin|cursor|transition|animation|pointer-events|user-select|-webkit-user|content$|counter|zoom|margin-(inline|block)|padding-(inline|block)|border-(inline|block|start|end)|inset-)/;
const HTML_NS = 'http://www.w3.org/1999/xhtml';

// What an element draws, against the same element without any style sheet: `bare` is a
// document that has none.
function lookOf(css: CSSStyleDeclaration, tag: { ns: string | null; name: string }, over: CSSStyleDeclaration | null, bare: Document, known: Map<string, Map<string, string>>): string {
  const key = `${tag.ns}|${tag.name}`;
  let base = known.get(key);
  if (!base) {
    const el = bare.body.appendChild(bare.createElementNS(tag.ns, tag.name));
    const own = bare.defaultView!.getComputedStyle(el);
    base = new Map(Array.from(own).map((p) => [p, own.getPropertyValue(p)]));
    el.remove();
    known.set(key, base);
  }
  return Array.from(css).flatMap((p) => {
    const v = css.getPropertyValue(p);
    return SKIP.test(p) || (v === base!.get(p) && (!over || over.getPropertyValue(p) === v)) ? [] : [`${p}:${v}`];
  }).join(';');
}

const generated = (css: CSSStyleDeclaration): string | null =>
  /^"/.test(css.content) ? css.content.slice(1, -1).replace(/\\([0-9a-f]{1,6}) ?|\\(.)/gi, (_, hex, ch) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : ch)) : null;

type Char = { node: Text; at: number; ch: string; rect: DOMRect; field: Element | null };

// The runs of a block that a page number or count stands in: from tab to tab on one line.
function fieldRuns(block: El): Char[][] {
  const nodes = textNodes(block), all: Char[] = [];
  const starts = nodes.map((n) => { const at = all.length; for (let i = 0; i < n.length; i++) all.push({ node: n, at: i, ch: n.data[i], rect: new DOMRect(), field: n.parentElement!.closest('[data-page-field]:not([data-page-field="chapter"])') }); return at; });
  if (!starts.length || !all.some((c) => c.field)) return [];
  const shown: Char[] = [];
  for (const { at, rect } of characters(nodes)) shown.push(Object.assign(all[at], { rect }));
  const runs: Char[][] = [[]];
  for (const c of shown) {
    const run = runs[runs.length - 1], last = run[run.length - 1];
    const apart = last && (c.rect.top >= last.rect.bottom || c.rect.bottom <= last.rect.top
      || Math.max(c.rect.left - last.rect.right, last.rect.left - c.rect.right) > 1);
    if (c.ch === '\t') runs.push([]);
    else if (apart) runs.push([c]);
    else run.push(c);
  }
  return runs.filter((r) => r.some((c) => c.field));
}

const quoted = (t: string) => `"${t.replace(/\\/g, '\\5c ').replace(/"/g, '\\22 ')}"`;

function fieldBox(run: Char[], block: El, k: number, corner: DOMRect): { box: FieldBox; hidden: Char[] } {
  const css = getComputedStyle(block), rtl = css.direction === 'rtl', edge = block.getBoundingClientRect();
  const left = Math.min(...run.map((c) => c.rect.left)), right = Math.max(...run.map((c) => c.rect.right)), mid = (left + right) / 2;
  const top = (c: Char) => c.rect.top < run[0].rect.bottom && c.rect.bottom > run[0].rect.top;
  const tabbed = Array.from(block.querySelectorAll('.tab-set')).some((t) => { const r = t.getBoundingClientRect(); return r.top < run[0].rect.bottom && r.bottom > run[0].rect.top && (rtl ? r.left >= right - 1 : r.right <= left + 1); });
  let align = (css.textAlign === 'center' ? 'center' : css.textAlign === 'right' || css.textAlign === (rtl ? 'start' : 'end') ? 'right' : 'left') as FieldBox['align'];
  if (tabbed) {
    align = rtl ? 'right' : 'left';
    for (const stop of parseTabStops(block.dataset.tabStops)) {
      const from = stop.pos * PX_PER_CM * k, x = rtl ? edge.right - parseFloat(css.paddingRight) * k - from : edge.left + parseFloat(css.paddingLeft) * k + from;
      if (stop.align === 'center' && Math.abs(x - mid) < 2) align = 'center';
      else if (stop.align !== 'left' && stop.align !== 'center' && Math.abs(x - (rtl ? left : right)) < 2) align = rtl ? 'left' : 'right';
    }
  }
  // The text whose place no number moves stays in the picture.
  const at = run.map((c) => !!c.field);
  const hidden = align === 'left' && !rtl ? run.slice(at.indexOf(true)) : align === 'right' && !rtl ? run.slice(0, at.lastIndexOf(true) + 1) : run;
  const parts: string[] = [];
  let text = '', field: Element | null = null;
  for (const c of hidden) {
    if (c.field && c.field === field) continue;
    field = c.field;
    if (!field) { text += c.ch; continue; }
    if (text) parts.push(quoted(text));
    text = '';
    parts.push(field.getAttribute('data-page-field') === 'count' ? 'counter(pages)' : 'counter(page)');
  }
  if (text) parts.push(quoted(text));
  const first = hidden.find((c) => c.field)!, look = getComputedStyle(first.node.parentElement!), r = first.rect;
  const from = Math.min(...hidden.map((c) => c.rect.left)), to = Math.max(...hidden.map((c) => c.rect.right));
  const props = ['font-family', 'font-size', 'font-weight', 'font-style', 'font-variant', 'color', 'letter-spacing', 'text-transform', 'direction'].map((p) => `${p}: ${look.getPropertyValue(p)};`).join(' ');
  // Text beside the number in another face: "Page" light, its number bold.
  const beside = hidden.find((c) => !c.field && c.ch.trim()), other = beside && getComputedStyle(beside.node.parentElement!);
  const face = (c: CSSStyleDeclaration) => [c.fontFamily, c.fontWeight, c.fontStyle].join();
  const mixed: Looks | null = other && face(other) !== face(look) && !hidden.some((c) => !c.field && /\d/.test(c.ch)) ? [other, look] : null;
  let line = '';
  for (let e: Element | null = first.node.parentElement; e && e !== block; e = e.parentElement) line ||= getComputedStyle(e).textDecorationLine.replace('none', '');
  return {
    hidden: hidden.filter(top),
    box: { mixed, content: parts.join(' '), align, x: (from - corner.left) / k, y: (r.top - corner.top) / k, w: (to - from) / k, h: r.height / k, look: props + (line ? ` text-decoration: ${line};` : '') },
  };
}

async function drawZone(source: El, footer: boolean, s: ZoneSection, labels: (root: El) => void, bare: Document, known: Map<string, Map<string, string>>): Promise<DrawnZone | null> {
  if (!source.querySelector('.tiptap')) return null;
  const width = cmToPx(s.size.w - s.margins.left - s.margins.right);
  // What the screen alone shows; the styles are all read before the first wait.
  const paper = source.closest('.paper'), screen = ['field-shading', 'show-formatting-marks', 'hf-editing'].filter((c) => paper?.classList.contains(c));
  paper?.classList.remove(...screen);
  const holder = source.parentElement!.appendChild(document.createElement('div'));
  holder.setAttribute('data-pdf-export', '');
  holder.style.cssText = `position:absolute;left:-20000px;top:0;width:${width}px;--color-page-bg:#fff;--color-page-text:#000`;
  const zone = holder.appendChild(source.cloneNode(true) as El);
  zone.classList.remove('hf-has-bg', 'hf-measure-box');
  Object.assign(zone.style, { position: 'relative', left: '0', top: '0', width: `${width}px` });
  try {
    const k = drawnZoom(zone) || 1;
    const clipped = zone.classList.contains('hf-clipped');
    const box = zone.getBoundingClientRect();
    const height = clipped ? box.height / k : Math.max(...Array.from(zone.children, (c) => c.getBoundingClientRect().height)) / k;
    const top = footer ? cmToPx(s.size.h - s.distances.footer) - box.height / k : cmToPx(s.distances.header);
    labels(zone);
    const boxes: FieldBox[] = [], hidden = new Map<Text, Set<number>>();
    for (const block of Array.from(zone.querySelectorAll<El>('*')).filter((e) => BLOCK.test(e.tagName))) {
      for (const run of fieldRuns(block)) {
        const made = fieldBox(run, block, k, box);
        boxes.push({ ...made.box, y: made.box.y + top });
        for (const c of made.hidden) hidden.set(c.node, (hidden.get(c.node) ?? new Set()).add(c.at));
      }
    }
    const faces = new Map<string, CSSStyleDeclaration>(), pictures: Promise<void>[] = [];
    const span = (css: CSSStyleDeclaration, over: CSSStyleDeclaration, text: string) => {
      const out = bare.createElement('span');
      out.setAttribute('style', lookOf(css, { ns: HTML_NS, name: 'span' }, over, bare, known));
      out.textContent = text;
      faces.set([css.fontFamily, css.fontWeight, css.fontStyle].join(), css);
      return out;
    };
    const copy = (el: Element, over: CSSStyleDeclaration | null): Element => {
      const css = getComputedStyle(el), out = bare.importNode(el, false);
      const html = el.namespaceURI === HTML_NS;
      for (const { name } of Array.from(out.attributes)) if (html ? !/^(src|colspan|rowspan|start|value)$/.test(name) : /^(class|style|data-.*)$/.test(name)) out.removeAttribute(name);
      out.setAttribute('style', lookOf(css, { ns: el.namespaceURI, name: el.localName }, over, bare, known));
      if (el instanceof HTMLImageElement) pictures.push(dataUrl(el.currentSrc || el.src).then((u) => out.setAttribute('src', u), () => out.removeAttribute('src')));
      else if (el.hasAttribute('href') && el.localName === 'image') pictures.push(dataUrl(el.getAttribute('href')!).then((u) => out.setAttribute('href', u), () => {}));
      const pseudo = (which: '::before' | '::after') => {
        const own = html && el !== zone && !el.querySelector(':scope > [data-pdf-marker]') ? getComputedStyle(el, which) : null, text = own && own.display !== 'none' ? generated(own) : null;
        if (text != null) out.append(span(own!, css, text));
      };
      pseudo('::before');
      for (const n of Array.from(el.childNodes)) {
        if (n instanceof Element) out.append(copy(n, css));
        else if (n instanceof Text) {
          const gone = hidden.get(n);
          faces.set([css.fontFamily, css.fontWeight, css.fontStyle].join(), css);
          if (!gone) { out.append(n.data); continue; }
          for (let i = 0, j = 0; i < n.length; i = j) {
            for (j = i + 1; j < n.length && gone.has(j) === gone.has(i); j++);
            const part = n.data.slice(i, j);
            if (!gone.has(i)) out.append(part);
            else { const s = bare.createElement('span'); s.style.visibility = 'hidden'; s.append(part); out.append(s); }
          }
        }
      }
      // The ¶ behind a paragraph is the editor's.
      if (!BLOCK.test(el.tagName)) pseudo('::after');
      return out;
    };
    const drawn = copy(zone, null) as El;
    Object.assign(drawn.style, { position: 'absolute', left: '0px', top: `${top}px`, margin: '0' });
    paper?.classList.add(...screen);
    await Promise.all(pictures);
    const rules = await Promise.all(Array.from(faces.values(), (css) => faceRule(css).catch(() => null)));
    const fonts = await mixFaces(boxes);
    return {
      fonts,
      markup: new XMLSerializer().serializeToString(drawn), boxes, faces: new Set(rules.filter((r): r is string => !!r)),
      reach: (footer ? s.distances.footer : s.distances.header) + height / PX_PER_CM,
    };
  } finally {
    paper?.classList.add(...screen);
    holder.remove();
  }
}

// A margin box has one font: a family of its digits' face and its letters' face draws both.
async function mixFaces(boxes: FieldBox[]): Promise<string[]> {
  const out: string[] = [];
  for (const b of boxes) {
    if (!b.mixed) continue;
    const [text, digits] = await Promise.all(b.mixed.map((l) => faceRule(l).catch(() => null)));
    if (!text || !digits || text === digits) continue;
    const name = `zone-face-${++mixes}`;
    const as = (rule: string, range: string) => rule.replace(/(font-family|font-weight|font-style|unicode-range)\s*:[^;}]*;?/g, '').replace('{', `{font-family:${name};unicode-range:${range};`);
    out.push(as(text, 'U+0-2F,U+3A-10FFFF'), as(digits, 'U+30-39'));
    b.look += ` font-family: ${name}, ${b.mixed[1].fontFamily}; font-weight: 400; font-style: normal;`;
  }
  return out;
}
let mixes = 0;

/** Each section's zones as the page shows them, by `section:key`; null where every one is a
 *  plain line. `labels` writes the list and heading numbers of a copy as text. */
export async function drawZones(sections: ZoneSection[], labels: (root: El) => void): Promise<Map<string, DrawnZone> | null> {
  if (sections.every((s) => shownKeys(s.zones).every((k) => plainZone(s.zones[k])))) return null;
  const frame = document.body.appendChild(document.createElement('iframe'));
  frame.style.cssText = 'position:fixed;left:-1000px;width:500px;height:500px;visibility:hidden';
  const bare = frame.contentDocument!;
  bare.open();
  bare.write('<!doctype html><body></body>');
  bare.close();
  const out = new Map<string, DrawnZone>(), known = new Map<string, Map<string, string>>();
  try {
    for (const [i, s] of sections.entries()) {
      for (const key of shownKeys(s.zones)) {
        const id = `${i}:${key}`;
        const source = document.querySelector<El>(`.hf-layer [data-zone="${id}"]`) ?? document.querySelector<El>(`.hf-measure [data-zone="${id}"]`);
        const zone = source && await drawZone(source, key.startsWith('footer'), s, labels, bare, known);
        if (zone) out.set(id, zone);
      }
    }
  } finally {
    frame.remove();
  }
  return out;
}

// The longest value a custom property may bring in (Chromium: 2 MiB).
const VAR_LIMIT = 2_000_000;

/** What the margin boxes need, in the page itself where no one sees it: they are set once
 *  printing began, too late for a font to load, those inside their pictures included. Each
 *  picture is written once. */
export function loadArt(css: string, zones: Map<string, DrawnZone>): { css: string; body: string } {
  const names = new Map<string, string>();
  const short = css.replace(/url\("data:image\/svg[^"]*"\)/g, (url) => {
    if (!names.has(url)) names.set(url, url.length < VAR_LIMIT ? `var(--page-art-${names.size})` : url);
    return names.get(url)!;
  });
  const vars = [...names].filter(([url, name]) => name !== url).map(([url, name]) => `${name.slice(4, -1)}: ${url};`).join('\n');
  const looks = new Set([...zones.values()].flatMap((z) => z.boxes.map((b) => b.look)));
  const attr = (v: string) => esc(v).replace(/"/g, '&quot;');
  const spans = [...looks].map((l) => `<span style="${attr(l)}">Aa 0123456789</span>`);
  const pictures = [...names.values()].map((v) => `<span style="position:absolute;width:1px;height:1px;content:${attr(v)}"></span>`);
  return {
    css: `:root { ${vars} }\n${short}`,
    body: `<div aria-hidden="true" style="position:absolute;height:0;overflow:hidden;visibility:hidden">${[...spans, ...pictures].join('')}</div>`,
  };
}

/** The zones' part of the corner box's picture, `left` px from the sheet's edge. */
export function zoneSvg(zones: (DrawnZone | undefined)[], size: { w: number; h: number }, left: number): string {
  const drawn = zones.filter((z) => !!z);
  if (!drawn.length) return '';
  const w = cmToPx(size.w), h = cmToPx(size.h);
  const faces = [...new Set(drawn.flatMap((z) => [...z.faces]))].join('');
  return `<style>${esc(faces)}</style><foreignObject x="0" y="0" width="${w}" height="${h}"><div xmlns="${HTML_NS}" style="position:absolute;left:${left}px;top:0;width:${w}px;height:${h}px">${drawn.map((z) => z.markup).join('')}</div></foreignObject>`;
}

// The margin boxes a page has for the lines with fields; the engine puts each somewhere, and
// its margins move it, the opposite one by as much the other way.
const SPOTS = {
  top: ['top-left', 'top-center', 'top-right', 'top-right-corner', 'left-top', 'right-top'],
  bottom: ['bottom-left', 'bottom-center', 'bottom-right', 'bottom-left-corner', 'bottom-right-corner', 'left-bottom', 'right-bottom'],
};

/** The margin boxes of a page's fields. `margins` are the ones its `@page` leaves the engine,
 *  `left` where its text begins, both px. */
export function fieldBoxes(header: DrawnZone | undefined, footer: DrawnZone | undefined, size: { w: number; h: number }, margins: { top: number; right: number; bottom: number; left: number }, left: number): string {
  const W = cmToPx(size.w), H = cmToPx(size.h);
  return ([['top', header], ['bottom', footer]] as const).flatMap(([edge, zone]) => SPOTS[edge].map((spot, i) => {
    const f = zone?.boxes[i];
    if (!f) return `@${spot} { content: none; }`;
    // Room for more digits than the page shown has.
    const room = 60, w = f.w + 2 * room, x = left + f.x - (f.align === 'left' ? 0 : f.align === 'center' ? room : 2 * room);
    const atX = /right-corner|^right/.test(spot) ? W - margins.right : /left-corner|^left/.test(spot) ? margins.left - w
      : spot.endsWith('left') ? margins.left : spot.endsWith('right') ? W - margins.right - w : (margins.left + W - margins.right - w) / 2;
    const atY = spot.startsWith('top') ? margins.top - f.h : spot.startsWith('bottom') ? H - margins.bottom : edge === 'top' ? margins.top : H - margins.bottom - f.h;
    const dx = x - atX, dy = f.y - atY;
    return `@${spot} { content: ${f.content}; ${f.look} box-sizing: border-box; padding: 0; width: ${w}px; height: ${f.h}px; line-height: ${f.h}px; margin: ${dy}px ${-dx}px ${-dy}px ${dx}px; text-align: ${f.align}; vertical-align: top; white-space: pre; }`;
  })).join('\n');
}
