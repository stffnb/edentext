// The fonts an ODF formula object sets its letters in (its settings.xml, LibreOffice's
// Format ▸ Fonts): variables, function names, numbers and text. Operators and brackets
// stay in the math font. See docs/architecture/formulas-lo.md.

import { cssFontFamily } from '../styles/styleSheet';

export type FormulaFonts = { variables?: string; functions?: string; numbers?: string; text?: string };
export const FORMULA_FONT_KEYS = ['variables', 'functions', 'numbers', 'text'] as const;
const CONFIG_NAME: Record<keyof FormulaFonts, string> = {
  variables: 'FontNameVariables', functions: 'FontNameFunctions', numbers: 'FontNameNumbers', text: 'FontNameText',
};
// LibreOffice's own default for all four: left out, as importers leave every default.
const DEFAULT_FONT = 'Liberation Serif';

/** The fonts a formula object's settings.xml names, null where all are the default. */
export function readFormulaFonts(settings: Document | null): FormulaFonts | null {
  if (!settings) return null;
  const items = Array.from(settings.getElementsByTagName('*')).filter((e) => e.localName === 'config-item');
  const out: FormulaFonts = {};
  for (const key of FORMULA_FONT_KEYS) {
    const v = items.find((e) => e.getAttribute('config:name') === CONFIG_NAME[key])?.textContent?.trim();
    if (v && v !== DEFAULT_FONT) out[key] = v;
  }
  return Object.keys(out).length ? out : null;
}

/** A node's `fonts` attr, only the four keys and only names. */
export function formulaFonts(v: unknown): FormulaFonts | null {
  if (!v || typeof v !== 'object') return null;
  const out: FormulaFonts = {};
  for (const key of FORMULA_FONT_KEYS) {
    const s = (v as Record<string, unknown>)[key];
    if (typeof s === 'string' && s.trim()) out[key] = s.trim();
  }
  return Object.keys(out).length ? out : null;
}

const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A formula object's settings.xml naming its fonts; LibreOffice keeps its defaults for the rest. */
export function formulaSettingsXml(fonts: FormulaFonts): string {
  const items = FORMULA_FONT_KEYS.filter((k) => fonts[k])
    .map((k) => `<config:config-item config:name="${CONFIG_NAME[k]}" config:type="string">${xmlEsc(fonts[k]!)}</config:config-item>`).join('');
  return '<?xml version="1.0" encoding="UTF-8"?><office:document-settings xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"'
    + ' xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0" office:version="1.3"><office:settings>'
    + `<config:config-item-set config:name="ooo:configuration-settings">${items}</config:config-item-set></office:settings></office:document-settings>`;
}

// A MathML element's style (a DOM without MathMLElement has only the attribute).
function setStyle(el: Element, prop: string, value: string): void {
  const st = (el as HTMLElement).style;
  if (st) st.setProperty(prop, value);
  else el.setAttribute('style', `${el.getAttribute('style') ?? ''}${prop}: ${value};`);
}

/** Sets the typeset <math>'s tokens in their fonts. An italic letter is drawn as the font's
 *  italic (mathvariant normal + font-style), since a text face has no mathematical letters. */
export function applyFormulaFonts(root: Element, fonts: FormulaFonts | null): void {
  if (!fonts) return;
  const stack = (name: string) => `${cssFontFamily(name)}, 'STIX Two Math', math`;
  for (const el of Array.from(root.querySelectorAll('mi, mn, mtext'))) {
    const s = el.textContent ?? '';
    // Mathematical letters (\mathbb, \mathit's) and Greek keep the math font.
    if (!/^[\p{Script=Latin}\d\s.,'’-]+$/u.test(s)) continue;
    const variant = el.getAttribute('mathvariant');
    const key: keyof FormulaFonts = el.localName === 'mn' ? 'numbers' : el.localName === 'mtext' ? 'text'
      : variant === 'normal' ? (el.parentElement?.querySelector(':scope > mo')?.textContent === '⁡' ? 'functions' : 'text') : 'variables';
    const name = fonts[key];
    if (!name) continue;
    setStyle(el, 'font-family', stack(name));
    if (key === 'variables') {
      el.setAttribute('mathvariant', 'normal');
      setStyle(el, 'font-style', 'italic');
    }
  }
}
