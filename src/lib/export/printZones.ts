// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Headers and footers of the vector PDF. A margin box holds text of one look, so each zone goes
// as drawn on the page into the page-sized picture of the corner box (printDecor.ts); only what
// a page field stands in is a margin box, at its place.

import { pageFieldText, shownChapters, shownPageNumbers } from '../editor/extensions/pageField';
import { layOutZoneTabs, parseTabStops } from '../editor/extensions/tabStops';
import { embeddedFonts } from '../fonts/embeddedFonts';
import { hfIsEmpty, HF_ZONE_KEYS, type HfDistances, type HfSet, type HfZoneKey } from '../storage/headerFooter';
import { cmToPx, PX_PER_CM, type PageMargins } from '../storage/pageMargins';
import { chapterOn, type ChapterDisplay } from '../utils/chapterField';
import { duotoneDefs } from '../utils/pictureLook';
import { drawnZoom } from '../utils/zoom';
import { esc } from './reviewPrint';
import { characters, textNodes } from './printNumbers';

type El = HTMLElement;
export type ZoneSection = {
  zones: Pick<HfSet, HfZoneKey | 'differentFirstPage' | 'differentOddEven'>;
  size: { w: number; h: number }; margins: PageMargins; distances: HfDistances;
  /** What its first page has of its own. */
  first?: { margins: PageMargins; distances: HfDistances };
};
type Looks = [text: CSSStyleDeclaration, field: CSSStyleDeclaration];
type FieldBox = { content: string; align: 'left' | 'center' | 'right'; x: number; y: number; w: number; h: number; room: number; look: string; mixed: Looks | null };
/** `x` of the boxes and the picture count from the text's left edge; `reach` is in cm; `fonts` are
 *  the print page's own rules: a box's faces and counter styles. `turned` is the zone of a left
 *  page of mirrored margins, where a frame counted from the sheet stands elsewhere beside the text. */
export type DrawnZone = { markup: string; faces: Set<string>; boxes: FieldBox[]; fonts: string[]; reach: number; turned?: DrawnZone };

const BLOCK = /^(P|H\d+)$/;

const shownKeys = ({ zones: z, first }: ZoneSection) =>
  HF_ZONE_KEYS.filter((k) => (!k.endsWith('First') || z.differentFirstPage || first) && (!k.endsWith('Even') || z.differentOddEven));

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

// The runs of a block that a page number, count or chapter stands in: from tab to tab on one line.
function fieldRuns(block: El): Char[][] {
  const nodes = textNodes(block), all: Char[] = [];
  const starts = nodes.map((n) => { const at = all.length; for (let i = 0; i < n.length; i++) all.push({ node: n, at: i, ch: n.data[i], rect: new DOMRect(), field: n.parentElement!.closest('[data-page-field]') }); return at; });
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

// A number or count in a format of its own; '' where the engine's counter will do.
function ownFormat(field: Element, id: string, styles: string[]): string {
  if (!field.hasAttribute('data-num-format')) return '';
  const total = shownPageNumbers().labels.length, texts = shownPageNumbers().labels.map((_, i) => quoted(pageFieldText(field, i + 1, total)));
  return field.getAttribute('data-page-field') === 'count' ? texts[0] : namedPages(texts, id, styles);
}

// The engine counts sheets: where the pages count otherwise (a restart, roman numbers) each
// sheet has its label from the page.
const SHEETS = 'edentext-sheets';
/** The counter style the page numbers are written in, empty where the sheet's own number will do. */
export function numberStyle(): string {
  const { labels } = shownPageNumbers();
  return labels.every((l, i) => l === String(i + 1)) ? '' : `@counter-style ${SHEETS} { system: fixed 1; symbols: ${labels.map(quoted).join(' ')}; }`;
}

const quoted = (t: string) => `"${t.replace(/\\/g, '\\5c ').replace(/"/g, '\\22 ')}"`;

const chapterText = (field: Element, page: number, footer: boolean) => chapterOn(shownChapters(), page, Number(field.getAttribute('data-level')) || 1,
  footer ? 'footer' : 'header', (field.getAttribute('data-display') as ChapterDisplay | null) ?? 'name');

// A chapter is a counter too, each sheet's name its label; a sheet past the editor's has the last.
function chapterStyle(field: Element, footer: boolean, id: string, styles: string[]): string {
  return namedPages(shownPageNumbers().labels.map((_, i) => quoted(chapterText(field, i + 1, footer))), id, styles);
}

function namedPages(names: string[], id: string, styles: string[]): string {
  const name = `chapter-${id}-${styles.length}`;
  styles.push(`@counter-style ${name}-last { system: cyclic; symbols: ${names[names.length - 1]}; }`,
    `@counter-style ${name} { system: fixed 1; symbols: ${names.join(' ')}; fallback: ${name}-last; }`);
  return `counter(page, ${name})`;
}

// `done`: the fields an earlier line of the paragraph has printed whole.
function fieldBox(run: Char[], block: El, k: number, corner: DOMRect, footer: boolean, id: string, done: Set<Element>, styles: string[]): { box: FieldBox; hidden: Char[] } {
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
    if (done.has(field)) continue;
    done.add(field);
    const kind = field.getAttribute('data-page-field');
    parts.push(ownFormat(field, id, styles) || (kind === 'count' ? 'counter(pages)' : kind === 'chapter' ? chapterStyle(field, footer, id, styles) : `counter(page${numberStyle() ? `, ${SHEETS}` : ''})`));
  }
  if (text) parts.push(quoted(text));
  const first = hidden.find((c) => c.field)!, look = getComputedStyle(first.node.parentElement!), r = first.rect;
  const from = Math.min(...hidden.map((c) => c.rect.left)), to = Math.max(...hidden.map((c) => c.rect.right));
  const props = ['font-family', 'font-size', 'font-weight', 'font-style', 'font-variant', 'color', 'letter-spacing', 'text-transform', 'direction'].map((p) => `${p}: ${look.getPropertyValue(p)};`).join(' ');
  // Text beside the number in another face: "Page" light, its number bold.
  const beside = hidden.find((c) => !c.field && c.ch.trim()), other = beside && getComputedStyle(beside.node.parentElement!);
  const face = (c: CSSStyleDeclaration) => [c.fontFamily, c.fontWeight, c.fontStyle].join();
  const chapter = hidden.some((c) => c.field?.getAttribute('data-page-field') === 'chapter');
  const mixed: Looks | null = other && !chapter && face(other) !== face(look) && !hidden.some((c) => !c.field && /\d/.test(c.ch)) ? [other, look] : null;
  let line = '';
  for (let e: Element | null = first.node.parentElement; e && e !== block; e = e.parentElement) line ||= getComputedStyle(e).textDecorationLine.replace('none', '');
  return {
    hidden: hidden.filter(top),
    box: { mixed, content: parts.join(' ') || '""', align, room: chapter ? 400 : 60, x: (from - corner.left) / k, y: (r.top - corner.top) / k, w: (to - from) / k, h: r.height / k, look: props + (line ? ` text-decoration: ${line};` : '') },
  };
}

// Copies what `root` holds with its looks written out; `hidden` are the characters to keep only the place of.
// `looks` gathers the fonts, `pictures` the pictures still loading.
function copier(root: El, bare: Document, known: Map<string, Map<string, string>>, hidden = new Map<Text, Set<number>>()) {
  const looks = new Map<string, CSSStyleDeclaration>(), pictures: Promise<void>[] = [];
  const span = (css: CSSStyleDeclaration, over: CSSStyleDeclaration, text: string) => {
    const out = bare.createElement('span');
    out.setAttribute('style', lookOf(css, { ns: HTML_NS, name: 'span' }, over, bare, known));
    out.textContent = text;
    looks.set([css.fontFamily, css.fontWeight, css.fontStyle].join(), css);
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
      const own = html && el !== root && !el.querySelector(':scope > [data-pdf-marker]') ? getComputedStyle(el, which) : null, label = html && which === '::before' ? (el as El).style.getPropertyValue('--pdf-outline') : '',
        text = own && own.display !== 'none' ? (label ? JSON.parse(label) as string : generated(own)) : null;
      if (text != null) out.append(span(own!, css, text));
    };
    pseudo('::before');
    for (const n of Array.from(el.childNodes)) {
      if (n instanceof Element) out.append(copy(n, css));
      else if (n instanceof Text) {
        const gone = hidden.get(n);
        looks.set([css.fontFamily, css.fontWeight, css.fontStyle].join(), css);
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
  return { copy, looks, pictures };
}

async function drawZone(source: El, footer: boolean, s: ZoneSection, labels: (root: El) => void, bare: Document, known: Map<string, Map<string, string>>, turned = false): Promise<DrawnZone | null> {
  if (!source.querySelector('.tiptap')) return null;
  const width = cmToPx(s.size.w - s.margins.left - s.margins.right);
  // What the screen alone shows; the styles are all read before the first wait.
  const paper = source.closest('.paper'), screen = ['field-shading', 'show-formatting-marks', 'hf-editing'].filter((c) => paper?.classList.contains(c));
  paper?.classList.remove(...screen);
  const holder = source.parentElement!.appendChild(document.createElement('div'));
  holder.setAttribute('data-pdf-export', '');
  holder.style.cssText = `position:absolute;left:-20000px;top:0;width:${width}px;--color-page-bg:#fff;--color-page-text:${paper?.classList.contains('ink-light') ? 'var(--ink-light)' : '#000'}`;
  const zone = holder.appendChild(source.cloneNode(true) as El);
  zone.classList.remove('hf-has-bg', 'hf-measure-box');
  Object.assign(zone.style, { position: 'relative', left: '0', top: '0', width: `${width}px` });
  if (s.margins.mirrored) {
    zone.style.setProperty('--hf-page-x', `${cmToPx(turned ? s.margins.right : s.margins.left)}px`);
    zone.style.setProperty('--hf-mirror', `${turned ? cmToPx(s.margins.right) - cmToPx(s.margins.left) : 0}px`);
  }
  try {
    const k = drawnZoom(zone) || 1;
    const clipped = zone.classList.contains('hf-clipped');
    const box = zone.getBoundingClientRect();
    // The room the page keeps for it, the space around its paragraphs included.
    const kept = document.querySelector<El>(`.hf-measure [data-zone="${source.dataset.zone}"]`);
    const height = clipped || !kept ? box.height / k : parseFloat(getComputedStyle(kept).height);
    const top = footer ? cmToPx(s.size.h - s.distances.footer) - box.height / k : cmToPx(s.distances.header);
    labels(zone);
    // Its place is read off a chapter's name, which the page drawn may lack.
    const blank = Array.from(zone.querySelectorAll('[data-page-field="chapter"]')).filter((f) => !f.textContent?.trim());
    for (const f of blank) f.textContent = shownPageNumbers().labels.map((_, i) => chapterText(f, i + 1, footer)).find((t) => t) ?? '';
    if (blank.length) layOutZoneTabs([zone]);
    const id = source.dataset.zone!.replace(':', '-') + (turned ? '-turned' : ''), styles: string[] = [], done = new Set<Element>();
    const boxes: FieldBox[] = [], hidden = new Map<Text, Set<number>>();
    const lines = Array.from(zone.querySelectorAll<El>('*')).filter((e) => BLOCK.test(e.tagName))
      .flatMap((block) => fieldRuns(block).map((run) => ({ block, run })));
    // The page count is the same on every page: with many fields it stays in the picture.
    const numbered = (run: Char[]) => run.some((c) => c.field && c.field.getAttribute('data-page-field') !== 'count');
    for (const { block, run } of lines.length > SPOTS.length / 2 ? lines.filter((l) => numbered(l.run)) : lines) {
      const made = fieldBox(run, block, k, box, footer, id, done, styles);
      boxes.push({ ...made.box, y: made.box.y + top });
      for (const c of made.hidden) hidden.set(c.node, (hidden.get(c.node) ?? new Set()).add(c.at));
    }
    const { copy, looks, pictures } = copier(zone, bare, known, hidden);
    const drawn = copy(zone, null) as El;
    drawn.querySelectorAll('img').forEach((img) => duotoneDefs(img.style.filter, drawn));
    Object.assign(drawn.style, { position: 'absolute', left: '0px', top: `${top}px`, margin: '0' });
    paper?.classList.add(...screen);
    await Promise.all(pictures);
    const rules = await Promise.all(Array.from(looks.values(), (css) => faceRule(css).catch(() => null)));
    const fonts = await mixFaces(boxes, id);
    return {
      fonts: [...styles, ...fonts],
      markup: new XMLSerializer().serializeToString(drawn), boxes, faces: new Set(rules.filter((r): r is string => !!r)),
      reach: (footer ? s.distances.footer : s.distances.header) + height / PX_PER_CM,
    };
  } finally {
    paper?.classList.add(...screen);
    holder.remove();
  }
}

// A margin box has one font: a family of its digits' face and its letters' face draws both.
async function mixFaces(boxes: FieldBox[], id: string): Promise<string[]> {
  const out: string[] = [];
  for (const [i, b] of boxes.entries()) {
    if (!b.mixed) continue;
    const [text, digits] = await Promise.all(b.mixed.map((l) => faceRule(l).catch(() => null)));
    if (!text || !digits || text === digits) continue;
    const name = `zone-face-${id}-${i}`;
    const as = (rule: string, range: string) => rule.replace(/(font-family|font-weight|font-style|unicode-range)\s*:[^;}]*;?/g, '').replace('{', `{font-family:${name};unicode-range:${range};`);
    out.push(as(text, 'U+0-2F,U+3A-10FFFF'), as(digits, 'U+30-39'));
    b.look += ` font-family: ${name}, ${b.mixed[1].fontFamily}; font-weight: 400; font-style: normal;`;
  }
  return out;
}

// A document without styles, for what an element looks like of its own (`lookOf`).
function bareDocument(): { frame: HTMLIFrameElement; bare: Document } {
  const frame = document.body.appendChild(document.createElement('iframe'));
  frame.style.cssText = 'position:fixed;left:-1000px;width:500px;height:500px;visibility:hidden';
  const bare = frame.contentDocument!;
  bare.open();
  bare.write('<!doctype html><body></body>');
  bare.close();
  return { frame, bare };
}

/** Each section's zones as the page shows them, by `section:key`. `labels` writes the list and heading numbers of a copy as text.
 *  `sets`: how many sections have zones of their own in the editor; a later one shows the last of them. */
export async function drawZones(sections: ZoneSection[], labels: (root: El) => void, sets = sections.length): Promise<Map<string, DrawnZone>> {
  if (sections.every((s) => shownKeys(s).every((k) => hfIsEmpty(s.zones[k])))) return new Map();
  const { frame, bare } = bareDocument();
  const out = new Map<string, DrawnZone>(), known = new Map<string, Map<string, string>>();
  try {
    for (const [i, section] of sections.entries()) {
      for (const key of shownKeys(section)) {
        const opens = key.endsWith('First'), s = opens && section.first ? { ...section, ...section.first } : section;
        // A first page that differs in its margins alone shows the running zone.
        const id = `${Math.min(i, sets - 1)}:${opens && !section.zones.differentFirstPage ? key.slice(0, -5) : key}`;
        const source = document.querySelector<El>(`.hf-layer [data-zone="${id}"]`) ?? document.querySelector<El>(`.hf-measure [data-zone="${id}"]`);
        const zone = source && await drawZone(source, key.startsWith('footer'), s, labels, bare, known);
        if (!zone) continue;
        if (s.margins.mirrored && source!.querySelector('[data-sheet-x], [data-frame-pr]')) {
          zone.turned = await drawZone(source!, key.startsWith('footer'), s, labels, bare, known, true) ?? undefined;
          zone.fonts.push(...zone.turned?.fonts ?? []);
        }
        out.set(`${i}:${key}`, zone);
      }
    }
  } finally {
    frame.remove();
  }
  return out;
}

/** Takes a frame for the picture of its page's margins: what shows of it in the `bands` (top and bottom, px down the sheet). */
export type MarginFrames = { draw: (frame: El, page: number, bands: [number, number][]) => void; pages: Set<number>; done: () => Promise<Map<number, string>> };

/** The frames standing in the top and bottom margins, drawn as the zones are, as the engine cuts them out of the text's area. */
export function marginFrames(labels: (root: El) => void): MarginFrames {
  const pages = new Set<number>(), parts: Promise<{ page: number; markup: string; faces: (string | null)[] }>[] = [];
  const known = new Map<string, Map<string, string>>();
  let tools: ReturnType<typeof bareDocument> | null = null;
  const draw: MarginFrames['draw'] = (frame, page, bands) => {
    const paper = frame.closest<El>('.paper')!, sheet = paper.querySelectorAll('.page-sheet')[page - 1].getBoundingClientRect();
    const { bare } = tools ??= bareDocument();
    const k = drawnZoom(frame) || 1, r = frame.getBoundingClientRect(), z = getComputedStyle(frame).zIndex;
    const screen = ['field-shading', 'show-formatting-marks', 'hf-editing'].filter((c) => paper.classList.contains(c));
    paper.classList.remove(...screen);
    const holder = paper.appendChild(document.createElement('div'));
    try {
      holder.setAttribute('data-pdf-export', '');
      holder.style.cssText = `position:absolute;left:-20000px;top:0;width:${paper.offsetWidth}px;--color-page-bg:#fff;--color-page-text:${paper.classList.contains('ink-light') ? 'var(--ink-light)' : '#000'}`;
      // In the elements around it, whose styles it inherits.
      const own = frame.cloneNode(true) as El;
      let top = own;
      for (let p = frame.parentElement; p && p !== paper; p = p.parentElement) {
        const around = p.cloneNode(false) as El;
        around.append(top);
        top = around;
      }
      holder.append(top);
      own.style.width = `${parseFloat(getComputedStyle(frame).width)}px`;
      own.querySelectorAll('.image-resize-handle, .image-rotate-handle, .textbox-hidden-mark').forEach((e) => e.remove());
      for (const e of [own, ...own.querySelectorAll('.ProseMirror-selectednode')]) e.classList.remove('ProseMirror-selectednode');
      own.querySelectorAll<El>('.image-crop, .textbox-rotor').forEach((e) => { e.style.outline = 'none'; });
      labels(own);
      const { copy, looks, pictures } = copier(own, bare, known), drawn = copy(own, null) as El;
      drawn.querySelectorAll('img').forEach((img) => duotoneDefs(img.style.filter, drawn));
      const [x, y] = [(r.left - sheet.left) / k, (r.top - sheet.top) / k];
      const rules = Array.from(looks.values(), (css) => faceRule(css).catch(() => null));
      const markup = () => bands.map(([from, to]) => {
        Object.assign(drawn.style, { position: 'absolute', float: 'none', transform: 'none', margin: '0', left: `${x}px`, top: `${y - from}px`, zIndex: 'auto' });
        return `<div style="position:absolute;left:0;top:${from}px;width:100%;height:${to - from}px;overflow:hidden;z-index:${z}">${new XMLSerializer().serializeToString(drawn)}</div>`;
      }).join('');
      parts.push(Promise.all([Promise.all(rules), Promise.all(pictures)]).then(([faces]) => ({ page, markup: markup(), faces })));
      pages.add(page);
    } finally {
      paper.classList.add(...screen);
      holder.remove();
    }
  };
  const done = async () => {
    const drawn = await Promise.all(parts), out = new Map<number, string>();
    tools?.frame.remove();
    for (const page of pages) {
      const own = drawn.filter((d) => d.page === page), faces = [...new Set(own.flatMap((d) => d.faces))].filter((f) => !!f).join('');
      out.set(page, `<style>${esc(faces)}</style><foreignObject x="0" y="0" width="100%" height="100%"><div xmlns="${HTML_NS}" style="position:relative;width:100%;height:100%;overflow:hidden">${own.map((d) => d.markup).join('')}</div></foreignObject>`);
    }
    return out;
  };
  return { draw, pages, done };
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

// The margin boxes a page has for the lines with fields, the header's taken from the front and
// the footer's from the back, so further ones find no room only past 15 together. The engine
// puts each somewhere, and its margins move it, the opposite one by as much the other way.
const SPOTS = [
  'top-left', 'top-center', 'top-right', 'top-right-corner', 'left-top', 'right-top', 'left-middle', 'right-middle',
  'right-bottom', 'left-bottom', 'bottom-right-corner', 'bottom-left-corner', 'bottom-right', 'bottom-center', 'bottom-left',
];

/** The margin boxes of a page's fields. `margins` are the ones its `@page` leaves the engine,
 *  `left` where its text begins, both px. */
export function fieldBoxes(header: DrawnZone | undefined, footer: DrawnZone | undefined, size: { w: number; h: number }, margins: { top: number; right: number; bottom: number; left: number }, left: number): string {
  const W = cmToPx(size.w), H = cmToPx(size.h);
  return SPOTS.map((spot, i) => {
    const f = header?.boxes[i] ?? footer?.boxes[SPOTS.length - 1 - i];
    if (!f) return `@${spot} { content: none; }`;
    // Room for more digits, or a longer name, than the page shown has.
    const { room } = f, w = f.w + 2 * room, x = left + f.x - (f.align === 'left' ? 0 : f.align === 'center' ? room : 2 * room);
    const atX = /right-corner|^right/.test(spot) ? W - margins.right : /left-corner|^left/.test(spot) ? margins.left - w
      : spot.endsWith('left') ? margins.left : spot.endsWith('right') ? W - margins.right - w : (margins.left + W - margins.right - w) / 2;
    const [first, last] = [margins.top, H - margins.bottom - f.h];
    const atY = spot.startsWith('top') ? margins.top - f.h : spot.startsWith('bottom') ? H - margins.bottom
      : spot.endsWith('top') ? first : spot.endsWith('bottom') ? last : (first + last) / 2;
    // Measured places differ in the last digits from one drawing of a page to the next.
    const [wide, high, dx, dy] = [w, f.h, x - atX, f.y - atY].map((v) => Math.round(v * 100) / 100 || 0);
    return `@${spot} { content: ${f.content}; ${f.look} box-sizing: border-box; padding: 0; width: ${wide}px; height: ${high}px; line-height: ${high}px; margin: ${dy}px ${-dx}px ${-dy}px ${dx}px; text-align: ${f.align}; vertical-align: top; white-space: pre; }`;
  }).join('\n');
}
