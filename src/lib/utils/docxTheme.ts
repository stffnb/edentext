// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The theme of an opened DOCX and what refers to it. The importer notes on each properties
// element which of its colours and fonts came from the theme (`noteThemeLinks`), the note
// rides in the carried raw properties, and the export links what still has that very value,
// in a theme that says the same there (`linkTheme`). An edited value so loses its link.

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const W14 = 'http://schemas.microsoft.com/office/word/2010/wordml';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';

/** A properties element's note: its name among the carried ones, and the values it may have. */
export const THEME_NOTE = 'themeLink';
export const THEME_NOTE_VALUE = /^[\w.%!'()*~\-/+]{1,1500}$/;

// An entry is path/value/base/slot, up to two shifts and a stated value the theme overrules for
// a colour ('shd.fill/8FAADC/4472C4/accent1/t99/vFFFF00'), rFonts.slot/font/name for a font; entries are joined by '+'.
const COLOR = /^((?:\w+\.)?\w+\.(?:val|color|fill))\/([\dA-F]{6}|auto|)\/([\dA-F]{6})\/(\w{1,20})((?:\/[ts][\dA-F]{2}){0,2})(?:\/v([\dA-F]{6}))?$/;
const FONT = /^rFonts\.(ascii|hAnsi|eastAsia|cs)\/([^/+]*)\/((?:major|minor)(?:HAnsi|Ascii|EastAsia|Bidi))$/;
// A w14 effect's colour: the shown one, the slot's, the slot and its modifiers but the opacity ('satMod175000').
const EFFECT = /^fx\.(glow|shadow|textOutline)\/([\dA-F]{6})\/([\dA-F]{6})\/(\w{1,20})((?:\/[a-zA-Z]{3,6}-?\d{1,9}){0,6})$/;
const pathOf = (entry: string) => entry.slice(0, entry.indexOf('/'));
const entriesOf = (note: string | null | undefined) => (note ? note.split('+') : []);

/** `over`'s links on top of `base`'s. */
export function mergeThemeNotes(base: string | null | undefined, over: string | null | undefined): string | undefined {
  const own = entriesOf(over), paths = new Set(own.map(pathOf));
  return [...entriesOf(base).filter((e) => !paths.has(pathOf(e))), ...own].join('+') || undefined;
}
/** The links `other` does not have just so. */
export function themeNoteBeyond(note: string | null | undefined, other: string | null | undefined): string | undefined {
  const same = new Set(entriesOf(other));
  return entriesOf(note).filter((e) => !same.has(e)).join('+') || undefined;
}
/** The links whose path the test accepts, under the path it gives. */
export function pickThemeNote(note: string | null | undefined, to: (path: string, entry: string) => string | null): string | undefined {
  return entriesOf(note).flatMap((e) => {
    const path = to(pathOf(e), e);
    return path ? [path + e.slice(e.indexOf('/'))] : [];
  }).join('+') || undefined;
}

// ---- the theme ------------------------------------------------------------------

/** What a document's theme says: `slot` a colour by its w:themeColor or a:schemeClr name,
 *  `font` a typeface by its theme name, '' where the theme names none for the language. */
export type DocxTheme = { slot: (name: string) => string | undefined; font: (name: string) => string };

const SCHEME: Record<string, string> = { dark1: 'dk1', light1: 'lt1', dark2: 'dk2', light2: 'lt2', hyperlink: 'hlink', followedHyperlink: 'folHlink' };
// The names a document's w:clrSchemeMapping directs, each by its attribute and the usual slot.
const MAPPED: Record<string, [string, string]> = {
  text1: ['t1', 'dark1'], tx1: ['t1', 'dark1'], background1: ['bg1', 'light1'], bg1: ['bg1', 'light1'],
  text2: ['t2', 'dark2'], tx2: ['t2', 'dark2'], background2: ['bg2', 'light2'], bg2: ['bg2', 'light2'],
  hyperlink: ['hyperlink', 'hyperlink'], hlink: ['hyperlink', 'hyperlink'], followedHyperlink: ['followedHyperlink', 'followedHyperlink'], folHlink: ['followedHyperlink', 'followedHyperlink'],
  ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`accent${n}`, [`accent${n}`, `accent${n}`]])),
};
// The a:font script a theme lists a language's font under.
const SCRIPT: Record<string, string> = {
  ja: 'Jpan', ko: 'Hang', ar: 'Arab', fa: 'Arab', ur: 'Arab', he: 'Hebr', th: 'Thai', hi: 'Deva', mr: 'Deva', bn: 'Beng', ta: 'Taml', te: 'Telu',
  gu: 'Gujr', pa: 'Guru', kn: 'Knda', ml: 'Mlym', km: 'Khmr', lo: 'Laoo', vi: 'Viet', ug: 'Uigh', ka: 'Geor', am: 'Ethi', bo: 'Tibt', si: 'Sinh',
};
function scriptOf(lang: string | undefined): string | undefined {
  const [main, ...rest] = (lang ?? '').toLowerCase().split('-');
  if (main === 'zh') return rest.some((r) => /^(hant|tw|hk|mo)$/.test(r)) ? 'Hant' : 'Hans';
  return SCRIPT[main];
}

const childNamed = (el: Element | null | undefined, name: string) => Array.from(el?.children ?? []).find((c) => c.localName === name);

/** A theme part read with the document's own mapping and theme languages. */
export function readTheme(doc: Document | null, mapping: Record<string, string> = {}, langs: { eastAsia?: string; bidi?: string } = {}): DocxTheme | null {
  const elements = childNamed(doc?.documentElement, 'themeElements');
  const colors = childNamed(elements, 'clrScheme'), fonts = childNamed(elements, 'fontScheme');
  if (!colors && !fonts) return null;
  const hex = new Map<string, string>();
  for (const el of Array.from(colors?.children ?? [])) {
    const c = el.firstElementChild, v = c?.getAttribute(c.localName === 'sysClr' ? 'lastClr' : 'val');
    if (v && /^[\da-f]{6}$/i.test(v)) hex.set(el.localName, v.toUpperCase());
  }
  return {
    slot: (name) => {
      const m = Object.hasOwn(MAPPED, name) ? MAPPED[name] : null, slot = m ? mapping[m[0]] ?? m[1] : name;
      return hex.get(SCHEME[slot] ?? slot);
    },
    font: (name) => {
      const m = /^(major|minor)(HAnsi|Ascii|EastAsia|Bidi)$/.exec(name);
      const of = m && childNamed(fonts, `${m[1]}Font`);
      if (!of) return '';
      const kind = m[2] === 'EastAsia' ? 'ea' : m[2] === 'Bidi' ? 'cs' : 'latin';
      const named = childNamed(of, kind)?.getAttribute('typeface');
      if (named || kind === 'latin') return named ?? '';
      const script = scriptOf(kind === 'ea' ? langs.eastAsia : langs.bidi);
      return (script && Array.from(of.children).find((c) => c.localName === 'font' && c.getAttribute('script') === script)?.getAttribute('typeface')) || '';
    },
  };
}

/** A slot's colour made lighter (t) or darker (s) by a w:themeTint or w:themeShade, which act on its luminance. */
const shifted = (base: string, shifts: string): string => withLuminance(base, (start) => {
  let l = start;
  for (const [, kind, v] of shifts.matchAll(/([ts])([\dA-F]{2})/g)) {
    const f = parseInt(v, 16) / 255;
    l = kind === 't' ? l * f + 1 - f : l * f;
  }
  return l;
});

type Rgb = [number, number, number];
const rgbOf = (hex: string): Rgb => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb;
const hexOf = (rgb: Rgb): string => rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
function toHsl([r, g, b]: Rgb): Rgb {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2, d = max - min;
  return [!d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l];
}
function fromHsl([h, s, light]: Rgb): Rgb {
  const l = Math.max(0, Math.min(1, light));
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h % 2) - 1)), m = l - c / 2;
  return [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(h) % 6].map((v) => v + m) as Rgb;
}

/** RRGGBB with its HSL luminance (0 to 1) changed, hue and saturation kept. */
export function withLuminance(base: string, change: (l: number) => number): string {
  const [h, s, l] = toHsl(rgbOf(base));
  return hexOf(fromHsl([h, s, change(l)]));
}

const HSL_CHANGE: Record<string, (hsl: Rgb, f: number) => Rgb> = {
  lumMod: ([h, s, l], f) => [h, s, l * f],
  lumOff: ([h, s, l], f) => [h, s, l + f],
  satMod: ([h, s, l], f) => [h, s * f, l],
  satOff: ([h, s, l], f) => [h, s ? Math.max(0, s + f) : 0, l],
};
const LIGHT_CHANGE: Record<string, (v: number, f: number) => number> = { tint: (v, f) => v * f + 1 - f, shade: (v, f) => v * f };
const toLight = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLight = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** RRGGBB under DrawingML's modifiers (1 = 100%) in their order: a tint and a shade act on
 *  linear light, the rest in HSL, where a saturation may pass 1 and only the result is cut. */
export function modifiedColor(base: string, mods: [name: string, by: number][]): string {
  let rgb = rgbOf(base), hsl: Rgb | null = null;
  for (const [name, f] of mods) {
    if (HSL_CHANGE[name]) hsl = HSL_CHANGE[name](hsl ?? toHsl(rgb), f);
    else if (LIGHT_CHANGE[name]) {
      if (hsl) rgb = fromHsl(hsl);
      hsl = null;
      rgb = rgb.map((v) => fromLight(LIGHT_CHANGE[name](toLight(Math.max(0, Math.min(1, v))), f))) as Rgb;
    }
  }
  return hexOf(hsl ? fromHsl(hsl) : rgb);
}

// ---- open -----------------------------------------------------------------------

const SIDES = ['top', 'left', 'start', 'bottom', 'right', 'end', 'insideH', 'insideV', 'tl2br', 'tr2bl', 'between', 'bar'];
const EDGE: Record<string, string> = { start: 'left', end: 'right' };
const FONT_ATTR = { ascii: 'asciiTheme', hAnsi: 'hAnsiTheme', eastAsia: 'eastAsiaTheme', cs: 'cstheme' } as const;
type FontSlot = keyof typeof FONT_ATTR;

// Colours set to the theme's where the value beside the link said another (Word shows the
// theme's), by their document: what goes back as it stood is read with them undone.
type Overruled = { el: Element; attr: string; stated: string; shown: string };
const overruled = new WeakMap<Document, Overruled[]>();
export function asStated<T>(doc: Document | null, read: () => T): T {
  const all = (doc && overruled.get(doc)) ?? [];
  for (const o of all) o.el.setAttributeNS(W, `w:${o.attr}`, o.stated);
  try { return read(); } finally { for (const o of all) o.el.setAttributeNS(W, `w:${o.attr}`, o.shown); }
}
// A writer's rounding of the same colour is up to two steps a channel off (probed: one).
const isOther = (a: string, b: string) => [0, 2, 4].some((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) > 2);

/** One colour of an element as an entry; a value the element leaves out is filled in. */
function colorEntry(el: Element, path: string, attr: string, theme: DocxTheme): string | null {
  const fill = attr === 'fill' ? 'themeFill' : 'theme';
  const slot = el.getAttributeNS(W, attr === 'fill' ? 'themeFill' : 'themeColor');
  const base = slot && slot !== 'none' ? theme.slot(slot) : undefined;
  if (!base) return null;
  const shift = (name: string, kind: string) => {
    const v = el.getAttributeNS(W, fill + name)?.toUpperCase();
    return v && /^[\dA-F]{1,2}$/.test(v) && v !== 'FF' ? `/${kind}${v.padStart(2, '0')}` : '';
  };
  const shifts = shift('Tint', 't') + shift('Shade', 's');
  let value = (el.getAttributeNS(W, attr) ?? '').toUpperCase();
  const shown = attr !== 'color' || el.localName !== 'shd' || !/^(clear|nil)$/.test(el.getAttributeNS(W, 'val') ?? '');
  let stated = '';
  if (/^[\dA-F]{6}$/.test(value)) {
    const own = shifted(base, shifts);
    if (shown && isOther(value, own)) {
      overruled.set(el.ownerDocument, [...(overruled.get(el.ownerDocument) ?? []), { el, attr, stated: el.getAttributeNS(W, attr)!, shown: own }]);
      stated = `/v${value}`;
      el.setAttributeNS(W, `w:${attr}`, value = own);
    }
  } else {
    if (shown) el.setAttributeNS(W, `w:${attr}`, value = shifted(base, shifts));
    else value = value === 'AUTO' ? 'auto' : '';
  }
  return `${path}.${attr}/${value}/${base}/${slot}${shifts}${stated}`;
}

function fontEntries(el: Element, theme: DocxTheme): string[] {
  return (Object.keys(FONT_ATTR) as FontSlot[]).flatMap((slot) => {
    const name = el.getAttributeNS(W, FONT_ATTR[slot]);
    if (!name || !/^(major|minor)(HAnsi|Ascii|EastAsia|Bidi)$/.test(name)) return [];
    const font = theme.font(name);
    // The theme's font wins over a name beside it; the importer reads a Latin one by its kind.
    if (font && slot !== 'cs') {
      // One Latin font is modelled, the ascii slot's: a named hAnsi would stand in for it.
      if (/HAnsi|Ascii/.test(name) && slot !== 'eastAsia') for (const s of slot === 'ascii' ? ['ascii', 'hAnsi'] : [slot]) el.removeAttributeNS(W, s);
      else el.setAttributeNS(W, `w:${slot}`, font);
    } else if (font) el.setAttributeNS(W, 'w:cs', font);
    return [`rFonts.${slot}/${encodeURIComponent(font)}/${name}`];
  });
}

// The colour of a glow, a shadow or an outline's solid fill.
function effectEntry(el: Element, theme: DocxTheme, shift: (hex: string, el: Element, ns: string) => string): string | null {
  const c = childNamed(childNamed(el, 'solidFill') ?? el, 'schemeClr'), slot = c?.getAttributeNS(W14, 'val');
  const base = slot ? theme.slot(slot) : undefined;
  if (!c || !base) return null;
  const more = Array.from(c.children).filter((m) => m.localName !== 'alpha').map((m) => `/${m.localName}${m.getAttributeNS(W14, 'val') ?? ''}`).join('');
  return `fx.${el.localName}/${shift(`#${base}`, c, W14).slice(1).toUpperCase()}/${base}/${slot}${more}`;
}

/** Notes on every properties element of a part what of it comes from the theme; `shift`
 *  applies a DrawingML colour's modifiers. `linked` false (the theme does not travel with the
 *  document) only sets the values. */
export function noteThemeLinks(doc: Document, theme: DocxTheme, shift: (hex: string, el: Element, ns: string) => string, linked = true): void {
  const notes = new Map<Element, string[]>();
  const add = (el: Element, entries: (string | null)[]) => {
    const said = entries.filter((e) => e !== null);
    if (!said.length || !el.parentElement) return;
    const box = /Borders$|^pBdr$/.test(el.parentElement.localName) ? el.parentElement.parentElement : el.parentElement;
    if (box) notes.set(box, [...(notes.get(box) ?? []), ...said]);
  };
  const all = (name: string) => Array.from(doc.getElementsByTagNameNS(W, name));
  for (const el of all('rFonts')) add(el, fontEntries(el, theme));
  for (const el of all('color')) add(el, [colorEntry(el, 'color', 'val', theme)]);
  for (const name of ['u', 'bdr']) for (const el of all(name)) add(el, [colorEntry(el, name, 'color', theme)]);
  for (const el of all('shd')) add(el, [colorEntry(el, 'shd', 'color', theme), colorEntry(el, 'shd', 'fill', theme)]);
  for (const side of SIDES) {
    for (const el of all(side)) {
      if (el.hasAttributeNS(W, 'themeColor')) add(el, [colorEntry(el, `${el.parentElement!.localName}.${EDGE[side] ?? side}`, 'color', theme)]);
    }
  }
  for (const el of all('background')) if (el.hasAttributeNS(W, 'themeColor')) add(el, [colorEntry(el, 'background', 'color', theme)]);
  for (const name of ['glow', 'shadow', 'textOutline']) {
    for (const el of Array.from(doc.getElementsByTagNameNS(W14, name))) add(el, [effectEntry(el, theme, shift)]);
  }
  if (linked) for (const [box, entries] of notes) {
    const el = doc.createElementNS(W, `w:${THEME_NOTE}`);
    el.setAttributeNS(W, 'w:val', entries.join('+'));
    box.insertBefore(el, box.firstChild);
  }
}

/** The note on a properties element. */
export const themeNoteOf = (props: Element | null | undefined): string | undefined =>
  childNamed(props, THEME_NOTE)?.getAttributeNS(W, 'val') ?? undefined;

/** The links of the page background and the page borders, as an entry of the carried settings:
 *  a colour one section links and another only states has none. */
export function pageThemeEntry(doc: Document): string | null {
  const links = new Map<string, string | null>();
  const take = (key: string, link: string | undefined) => links.set(key, link && (links.get(key) ?? link) === link && links.get(key) !== null ? link : null);
  const root = doc.documentElement;
  take('background', pickThemeNote(themeNoteOf(root), (p) => (p === 'background.color' ? p : null)));
  for (const borders of Array.from(doc.getElementsByTagNameNS(W, 'pgBorders'))) {
    for (const el of Array.from(borders.children)) {
      const path = `pgBorders.${el.localName}.color`;
      take(`${path}/${el.getAttributeNS(W, 'color')?.toUpperCase()}`, themeLinkOf(el, 'color', path));
    }
  }
  const note = [...links.values()].filter(Boolean).join('+');
  return note ? noteXml(note) : null;
}
const noteXml = (note: string) => `<w:${THEME_NOTE} w:val="${note}"/>`;
/** That entry read from storage or a session; null for anything else. */
export function carriedPageEntry(entry: string): string | null {
  const note = new RegExp(`^${NOTE.source}$`).exec(entry)?.[1];
  return note && THEME_NOTE_VALUE.test(note) ? entry : null;
}

/** The link of one element's colour (a border side, a w:shd's fill), under another path. */
export function themeLinkOf(el: Element | null | undefined, attr: 'color' | 'fill', path: string): string | undefined {
  const parent = el?.parentElement;
  if (!el || !parent) return undefined;
  const inBorders = /Borders$|^pBdr$/.test(parent.localName), side = EDGE[el.localName] ?? el.localName;
  const own = `${inBorders ? `${parent.localName}.` : ''}${side}.${attr}`;
  return pickThemeNote(themeNoteOf(inBorders ? parent.parentElement : parent), (p) => (p === own ? path : null));
}
/** Whether a link is to the given colour, as '#RRGGBB'. */
export const linksColor = (note: string | undefined, color: string): boolean => note?.split('/')[1] === color.slice(1).toUpperCase();

// ---- save -----------------------------------------------------------------------

const attrOf = (tag: string, name: string) => new RegExp(` w:${name}="([^"]*)"`).exec(tag)?.[1];
const unescape = (v: string) => v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

function linkColor(tag: string, attr: string, value: string, base: string, slot: string, shifts: string, stated: string | undefined, theme: DocxTheme): string {
  if (theme.slot(slot) !== base || (attrOf(tag, attr) ?? '').toUpperCase() !== value.toUpperCase()) return tag;
  const name = attr === 'fill' ? 'themeFill' : 'themeColor';
  if (attrOf(tag, name) != null) return tag;
  const more = [...shifts.matchAll(/([ts])([\dA-F]{2})/g)].map(([, kind, v]) => ` w:${attr === 'fill' ? 'themeFill' : 'theme'}${kind === 't' ? 'Tint' : 'Shade'}="${v}"`).join('');
  return (stated ? tag.replace(new RegExp(` w:${attr}="[^"]*"`), ` w:${attr}="${stated}"`) : tag).replace('/>', ` w:${name}="${slot}"${more}/>`);
}

function fontOf(encoded: string): string | null {
  try { return decodeURIComponent(encoded); } catch { return null; }
}

function linkFonts(tag: string, entries: RegExpExecArray[], theme: DocxTheme): string {
  let out = tag;
  const edited = entries.some((e) => e[1] === 'ascii' && fontOf(e[2]) !== unescape(attrOf(tag, 'ascii') ?? ''));
  for (const [, slot, encoded, name] of entries) {
    const font = fontOf(encoded);
    if (font == null || theme.font(name) !== font) continue;
    const said = attrOf(tag, slot), now = said == null ? null : unescape(said);
    // The writer puts the Latin font into the complex slot too, which then says nothing.
    const filler = slot === 'cs' && !edited && said != null && said === attrOf(tag, 'ascii');
    if (slot === 'ascii' || slot === 'hAnsi' ? now !== font : now != null && now !== font && !filler) continue;
    if (filler) out = out.replace(/ w:cs="[^"]*"/, () => (font ? ` w:cs="${font.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')}"` : ''));
    out = out.replace('/>', ` w:${FONT_ATTR[slot as FontSlot]}="${name}"/>`);
  }
  return out;
}

const NOTE = new RegExp(`<w:${THEME_NOTE} w:val="([^"]*)"/>`);
// Where the content of a noted properties element ends: a nested one has a note of its own.
const END = /<\/w:(?:rPr|pPr|tcPr|tblPr|tblPrEx|trPr|sectPr)>|<w:(?:rPr|sectPr|\w+Change)\b/;

/** A part's notes turned into theme attributes where the value is still the noted one. */
export function linkTheme(xml: string, theme: DocxTheme | null): string {
  const parts = xml.split(NOTE);
  if (parts.length === 1) return xml;
  let out = parts[0];
  for (let i = 1; i < parts.length; i += 2) {
    const rest = parts[i + 1], end = END.exec(rest)?.index ?? rest.length;
    out += (theme ? linkProps(rest.slice(0, end), unescape(parts[i]), theme) : rest.slice(0, end)) + rest.slice(end);
  }
  return out;
}

// A drawing's colour with its slot beside it (docxDrawing.ts), and what leans on a shape
// style's references: the style goes in another theme, the fill it stands for in its own.
const DRAWN = /<a:srgbClr((?: xmlns:\w+="[^"]*")*) val="(\w*)" themeLink="(\w*)"(\/>|>[\s\S]*?<\/a:srgbClr>)/g;
const LEANING = /<(wps:style|a:solidFill) themeRef="([\w.]*)">([\s\S]*?)<\/\1>/g;
function linkDrawings(xml: string, theme: DocxTheme | null): string {
  const holds = (slot: string, base: string) => theme?.slot(slot) === base.toUpperCase();
  return xml.replace(LEANING, (_m, tag: string, links: string, inner: string) => {
    const whole = !!theme && links.split('_').every((l) => !l || holds(l.slice(0, l.indexOf('.')), l.slice(l.indexOf('.') + 1)));
    return whole === (tag === 'wps:style') ? `<${tag}>${inner}</${tag}>` : '';
  }).replace(DRAWN, (_m, ns: string, base: string, slot: string, rest: string) => (holds(slot, base)
    ? `<a:schemeClr${ns} val="${slot}"${rest.replace('</a:srgbClr>', '</a:schemeClr>')}` : `<a:srgbClr${ns} val="${base}"${rest}`));
}

const PAGE_PARTS = /<w:background [^>]*\/>|<w:pgBorders[ >][\s\S]*?<\/w:pgBorders>/g;

function linkEffect(xml: string, [, name, value, base, slot, more]: RegExpExecArray, theme: DocxTheme): string {
  if (theme.slot(slot) !== base) return xml;
  const mods = [...more.matchAll(/\/([a-zA-Z]+)(-?\d+)/g)].map(([, n, v]) => `<w14:${n} w14:val="${v}"/>`).join('');
  return xml.replace(new RegExp(`(<w14:${name} [^>]*>(?:<w14:solidFill>)?)<w14:srgbClr w14:val="${value}"(?:/>|>(<w14:alpha [^>]*/>)</w14:srgbClr>)`),
    (_, head: string, alpha = '') => `${head}<w14:schemeClr w14:val="${slot}"${alpha || mods ? `>${alpha}${mods}</w14:schemeClr>` : '/>'}`);
}

function linkProps(inner: string, note: string, theme: DocxTheme): string {
  let out = inner;
  const fonts: RegExpExecArray[] = [];
  for (const entry of entriesOf(note)) {
    const font = FONT.exec(entry);
    if (font) { fonts.push(font); continue; }
    const effect = EFFECT.exec(entry);
    if (effect) { out = linkEffect(out, effect, theme); continue; }
    const m = COLOR.exec(entry);
    if (!m) continue;
    const [, path, value, base, slot, shifts, stated] = m, names = path.split('.'), attr = names.pop()!;
    const el = names.pop()!, alias = el === 'left' ? '(?:left|start)' : el === 'right' ? '(?:right|end)' : el;
    const link = (tag: string) => linkColor(tag, attr, value, base, slot, shifts, stated, theme);
    const tag = new RegExp(`<w:${alias} [^>]*/>`);
    if (names.length) out = out.replace(new RegExp(`<w:${names[0]}(?: [^>]*)?>[\\s\\S]*?</w:${names[0]}>`), (box) => box.replace(tag, link));
    else out = out.replace(tag, link);
  }
  if (!fonts.length) return out;
  const at = /<w:rFonts [^>]*\/>/.exec(out);
  if (at) return out.replace(at[0], () => linkFonts(at[0], fonts, theme));
  // Only the slots nothing was written for: what the Latin one is, the style says.
  const more = linkFonts('<w:rFonts/>', fonts, theme);
  return more === '<w:rFonts/>' ? out : out.replace(/^(\s*<w:rStyle [^>]*\/>)?/, (head) => head + more);
}

// ---- the part ---------------------------------------------------------------------

const MAX_THEME = 65536;
const THEME_ROOT = `<a:theme xmlns:a="${A}"`;
/** An entry of the carried settings that is the document's theme. */
export const isThemeEntry = (entry: string): boolean => entry.startsWith(THEME_ROOT);

// What a theme may hold: DrawingML without what names another part (pictures, links, sounds)
// or another program's extension.
const DROPPED = /^(extLst|hlinkClick|hlinkHover|hlinkMouseOver|snd|custData|buBlip|blip)$/;
const PLAIN = /^(?!.*:\/\/)[^\u0000-\u001f\u007f\ufffe\uffff]{0,255}$/;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function themeXml(el: Element, depth = 0): string {
  if (el.namespaceURI !== A || DROPPED.test(el.localName) || !/^\w{1,40}$/.test(el.localName) || depth > 16) return '';
  // A picture fill needs its picture: the plain fill keeps the list's three places.
  if (el.localName === 'blipFill') return '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const attrs = Array.from(el.attributes).filter((a) => !a.namespaceURI && /^\w{1,40}$/.test(a.name) && PLAIN.test(a.value)).map((a) => ` ${a.name}="${esc(a.value)}"`).join('');
  const inner = Array.from(el.children).map((c) => themeXml(c, depth + 1)).join('');
  const open = `<a:${el.localName}${depth ? '' : ` xmlns:a="${A}"`}${attrs}`;
  return inner ? `${open}>${inner}</a:${el.localName}>` : `${open}/>`;
}

function parseTheme(entry: string): Document | null {
  if (!isThemeEntry(entry) || entry.length > MAX_THEME || /<[!?]/.test(entry)) return null;
  const doc = new DOMParser().parseFromString(entry, 'application/xml');
  return doc.getElementsByTagName('parsererror').length ? null : doc;
}

/** A theme part as an entry of the carried settings; null for one a reader could not use. */
export function carriedTheme(doc: Document | null): string | null {
  const root = doc?.documentElement;
  if (root?.namespaceURI !== A || root.localName !== 'theme') return null;
  const elements = childNamed(root, 'themeElements');
  if (!['clrScheme', 'fontScheme', 'fmtScheme'].every((n) => childNamed(elements, n))) return null;
  const xml = themeXml(root);
  return xml.length <= MAX_THEME ? xml : null;
}

const known = new Map<string, string | null>();
/** A stored entry read by the same rules; null where it is no theme. */
export function carriedThemeEntry(entry: string): string | null {
  if (!isThemeEntry(entry)) return null;
  let out = known.get(entry);
  if (out === undefined) {
    if (known.size > 8) known.clear();
    known.set(entry, out = carriedTheme(parseTheme(entry)));
  }
  return out;
}

/** The theme the carried settings hold, with their mapping and theme languages. */
export function themeOfEntries(entries: readonly string[]): { xml: string; theme: DocxTheme } | null {
  const xml = entries.map(carriedThemeEntry).find(Boolean);
  const theme = xml ? themeWithSettings(parseTheme(xml), entries) : null;
  return xml && theme ? { xml, theme } : null;
}
/** A theme part read with the mapping and languages among the carried settings. */
export function themeWithSettings(doc: Document | null, entries: readonly string[]): DocxTheme | null {
  const mapping = Object.fromEntries([...(entries.find((e) => e.startsWith('<w:clrSchemeMapping ')) ?? '').matchAll(/ w:(\w+)="(\w+)"/g)].map((m) => [m[1], m[2]]));
  const [, eastAsia, bidi] = (entries.find((e) => e.startsWith('themeFontLang=')) ?? '').slice('themeFontLang='.length).split('|');
  return readTheme(doc, mapping, { eastAsia, bidi });
}

/** The theme added to a package's files, and every part's notes turned into links. */
export function withTheme(files: Record<string, Uint8Array>, entries: readonly string[], text: (b: Uint8Array) => string, bytes: (s: string) => Uint8Array): boolean {
  const own = themeOfEntries(entries), page = NOTE.exec(entries.find(carriedPageEntry) ?? '')?.[1];
  let changed = false;
  for (const [path, data] of Object.entries(files)) {
    if (!/^word\/[^/]+\.xml$/.test(path)) continue;
    let xml = text(data);
    const paged = own && page && path === 'word/document.xml';
    const drawn = / theme(?:Link|Ref)="/.test(xml);
    if (!paged && !drawn && !xml.includes(`<w:${THEME_NOTE} `)) continue;
    if (paged) xml = xml.replace(PAGE_PARTS, (part) => linkProps(part, page, own.theme));
    if (drawn) xml = linkDrawings(xml, own?.theme ?? null);
    files[path] = bytes(linkTheme(xml, own?.theme ?? null));
    changed = true;
  }
  if (!own) return changed;
  // The package writes a stock theme of its own, which the document's replaces.
  const there = !!files['word/theme/theme1.xml'];
  files['word/theme/theme1.xml'] = bytes(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${own.xml}`);
  if (there) return true;
  const types = text(files['[Content_Types].xml']);
  files['[Content_Types].xml'] = bytes(types.replace('</Types>', '<Override PartName="/word/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/></Types>'));
  const rels = text(files['word/_rels/document.xml.rels']);
  files['word/_rels/document.xml.rels'] = bytes(rels.replace('</Relationships>', '<Relationship Id="rIdTheme1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/></Relationships>'));
  return true;
}
