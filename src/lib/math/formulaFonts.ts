// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The fonts an ODF formula object sets its letters in (its settings.xml, LibreOffice's
// Format ▸ Fonts and Font Size): variables, function names, numbers and text, each italic or
// bold, the base size, and whether every bracket scales. Operators and brackets stay in the math font. See formulas-lo.md.

import { cssFontFamily } from '../styles/styleSheet';

export type FontKey = 'variables' | 'functions' | 'numbers' | 'text';
/** Faces by name, the base size in pt, the italic/bold switches that differ from LibreOffice's
 *  and its "scale all brackets" (Format ▸ Spacing ▸ Brackets). */
export type FormulaFonts = Partial<Record<FontKey, string>> & {
  size?: number; italic?: Partial<Record<FontKey, boolean>>; bold?: Partial<Record<FontKey, boolean>>; scaleAll?: boolean;
  /** GreekCharStyle where not LibreOffice's 2 (small letters italic): 0 upright, 1 italic. */
  greek?: 0 | 1;
};
export const FORMULA_FONT_KEYS = ['variables', 'functions', 'numbers', 'text'] as const;
const CONFIG: Record<FontKey, string> = { variables: 'Variables', functions: 'Functions', numbers: 'Numbers', text: 'Text' };
// LibreOffice's defaults, left out as importers leave every default: Liberation Serif for all
// four, 12pt, variables italic, nothing bold.
const DEFAULT_FONT = 'Liberation Serif';
const DEFAULT_SIZE = 12;
const italicByDefault = (k: FontKey) => k === 'variables';

/** The fonts a formula object's settings.xml names, null where all are the default. */
export function readFormulaFonts(settings: Document | null): FormulaFonts | null {
  if (!settings) return null;
  const items = Array.from(settings.getElementsByTagName('*')).filter((e) => e.localName === 'config-item');
  const item = (name: string) => items.find((e) => e.getAttribute('config:name') === name)?.textContent?.trim();
  const out: FormulaFonts = {};
  for (const key of FORMULA_FONT_KEYS) {
    const v = item(`FontName${CONFIG[key]}`);
    if (v && v !== DEFAULT_FONT) out[key] = v;
    const it = item(`Font${CONFIG[key]}IsItalic`), b = item(`Font${CONFIG[key]}IsBold`);
    if (it && (it === 'true') !== italicByDefault(key)) (out.italic ??= {})[key] = it === 'true';
    if (b === 'true') (out.bold ??= {})[key] = true;
  }
  const size = parseFloat(item('BaseFontHeight') ?? '');
  if (size > 0 && size !== DEFAULT_SIZE) out.size = size;
  if (item('IsScaleAllBrackets') === 'true') out.scaleAll = true;
  // Without the item LibreOffice sets Greek upright (its own default, 0; probed in a guide).
  const greek = item('GreekCharStyle') ?? '0';
  if (greek === '0' || greek === '1') out.greek = +greek as 0 | 1;
  return formulaFonts(out);
}

function flags(v: unknown): Partial<Record<FontKey, boolean>> | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const out: Partial<Record<FontKey, boolean>> = {};
  for (const key of FORMULA_FONT_KEYS) {
    const f = (v as Record<string, unknown>)[key];
    if (typeof f === 'boolean') out[key] = f;
  }
  return Object.keys(out).length ? out : undefined;
}

/** A node's `fonts` attr: the four names, the size and the switches, nothing else. */
export function formulaFonts(v: unknown): FormulaFonts | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const out: FormulaFonts = {};
  for (const key of FORMULA_FONT_KEYS) {
    const s = o[key];
    if (typeof s === 'string' && s.trim()) out[key] = s.trim();
  }
  if (typeof o.size === 'number' && o.size >= 1 && o.size <= 999) out.size = o.size;
  const italic = flags(o.italic), bold = flags(o.bold);
  if (italic) out.italic = italic;
  if (bold) out.bold = bold;
  if (o.scaleAll === true) out.scaleAll = true;
  if (o.greek === 0 || o.greek === 1) out.greek = o.greek;
  return Object.keys(out).length ? out : null;
}

const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A formula object's settings.xml with its fonts, size and switches; LibreOffice keeps its defaults for the rest. */
/** The object's text mode (Format ▸ Text Mode): drawn as in a line, limits beside the sign. */
export const formulaTextMode = (settings: Document | null): boolean =>
  !!settings && Array.from(settings.getElementsByTagName('*')).some((e) => e.localName === 'config-item' && e.getAttribute('config:name') === 'IsTextMode' && e.textContent?.trim() === 'true');

export function formulaSettingsXml(fonts: FormulaFonts, textMode = false): string {
  const item = (name: string, type: string, v: string) => `<config:config-item config:name="${name}" config:type="${type}">${v}</config:config-item>`;
  // A named face starts upright and light in LibreOffice, so its switches follow it even at their defaults.
  const items = FORMULA_FONT_KEYS.map((k) => (fonts[k] ? item(`FontName${CONFIG[k]}`, 'string', xmlEsc(fonts[k]!)) : '')
    + (fonts.italic?.[k] != null || fonts[k] ? item(`Font${CONFIG[k]}IsItalic`, 'boolean', String(fonts.italic?.[k] ?? italicByDefault(k))) : '')
    + (fonts.bold?.[k] != null || fonts[k] ? item(`Font${CONFIG[k]}IsBold`, 'boolean', String(fonts.bold?.[k] ?? false)) : '')).join('')
    + (fonts.size ? item('BaseFontHeight', 'short', String(Math.round(fonts.size))) : '')
    + (fonts.scaleAll ? item('IsScaleAllBrackets', 'boolean', 'true') : '')
    + item('GreekCharStyle', 'short', String(fonts.greek ?? 2))
    + (textMode ? item('IsTextMode', 'boolean', 'true') : '');
  // LibreOffice resolves the set's name `ooo:configuration-settings` as a QName: without the
  // ooo namespace it ignores every item (probed).
  return '<?xml version="1.0" encoding="UTF-8"?><office:document-settings xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"'
    + ' xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0" xmlns:ooo="http://openoffice.org/2004/office" office:version="1.3"><office:settings>'
    + `<config:config-item-set config:name="ooo:configuration-settings">${items}</config:config-item-set></office:settings></office:document-settings>`;
}

// A MathML element's style (a DOM without MathMLElement has only the attribute).
function setStyle(el: Element, prop: string, value: string): void {
  const st = (el as HTMLElement).style;
  if (st) st.setProperty(prop, value);
  else el.setAttribute('style', `${el.getAttribute('style') ?? ''}${prop}: ${value};`);
}

/** Sets the typeset <math> under `root` at the object's size, its tokens in their faces and
 *  styles. An italic letter in a text face is that face's italic (mathvariant normal and
 *  font-style), since a text face has no mathematical letters. */
export function applyFormulaFonts(root: Element, fonts: FormulaFonts | null): void {
  if (!fonts) return;
  const math = root.localName === 'math' ? root : root.querySelector('math');
  if (math && fonts.size) {
    math.setAttribute('data-size', `${fonts.size}pt`);
    setStyle(math, 'font-size', `${fonts.size}pt`);
  }
  const stack = (name: string) => `${cssFontFamily(name)}, 'STIX Two Math', math`;
  for (const el of Array.from(root.querySelectorAll('mi, mn, mtext'))) {
    const s = el.textContent ?? '';
    // Mathematical letters (\mathbb, \mathit's) and Greek keep the math font; text is text.
    if (el.localName === 'mtext' ? /[\u{1D400}-\u{1D7FF}]/u.test(s) : !/^[\p{Script=Latin}\d\s.,'’-]+$/u.test(s)) continue;
    const variant = el.getAttribute('mathvariant');
    const key: FontKey = el.localName === 'mn' ? 'numbers' : el.localName === 'mtext' ? 'text'
      : variant === 'normal' ? (el.parentElement?.querySelector(':scope > mo')?.textContent === '⁡' ? 'functions' : 'text') : 'variables';
    const name = fonts[key], italic = fonts.italic?.[key], bold = fonts.bold?.[key];
    if (!name && italic == null && !bold) continue;
    if (name) setStyle(el, 'font-family', stack(name));
    if (bold) setStyle(el, 'font-weight', 'bold');
    // A variable is italic unless switched off: in a text face (or upright) by font-style alone.
    const slanted = italic ?? italicByDefault(key);
    if (key !== 'variables' || name || !slanted) {
      el.setAttribute('mathvariant', 'normal');
      setStyle(el, 'font-style', slanted ? 'italic' : 'normal');
    }
  }
}
