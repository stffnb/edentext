// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The DOCX run properties the editor neither draws nor maps, carried from open to save on a
// run (`docxRunRaw` of the textStyle mark) or in a style's TextProps; no other format reads them.
import { SHD_ATTRS } from '../editor/extensions/docxParaRaw';
import type { W14El } from '../editor/extensions/textEffects';
import { langSlot } from '../storage/documentLanguage';
import { normalizeColor } from './color';
import { mergeThemeNotes, pickThemeNote, THEME_NOTE, THEME_NOTE_VALUE, themeNoteBeyond } from './docxTheme';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const ON_OFF = { val: /^(0|1|true|false|on|off)$/ };
// Name → its attributes and the one it says nothing without. A font's and a language's other
// attributes, and the shading's fill, are the editor's own.
const SPEC: Record<string, { attrs: Record<string, RegExp>; needs?: string }> = {
  rFonts: { attrs: { hint: /^(default|eastAsia|cs)$/ }, needs: 'hint' },
  noProof: { attrs: ON_OFF },
  snapToGrid: { attrs: ON_OFF },
  webHidden: { attrs: ON_OFF },
  shd: { attrs: SHD_ATTRS, needs: 'val' },
  lang: { attrs: { bidi: /^[A-Za-z0-9]{1,8}([-_][A-Za-z0-9]{1,8}){0,4}$/ }, needs: 'bidi' },
  specVanish: { attrs: ON_OFF },
  // Which colours and fonts of the run come from the theme (docxTheme.ts).
  [THEME_NOTE]: { attrs: { val: THEME_NOTE_VALUE }, needs: 'val' },
};
// The importer maps these two; a document autosaved before it did holds them here.
const STORED: typeof SPEC = {
  effect: { attrs: { val: /^(blinkBackground|lights|antsBlack|antsRed|shimmer|sparkle|none)$/ }, needs: 'val' },
  eastAsianLayout: { attrs: { id: /^-?\d{1,10}$/, combine: ON_OFF.val, combineBrackets: /^(none|round|square|angle|curly)$/, vert: ON_OFF.val, vertCompress: ON_OFF.val } },
};

/** The stored elements the list above allows, one per name in its order; null for none. */
export function normalizeRunRaw(v: unknown): W14El[] | null {
  if (typeof v === 'string') { try { v = v.length > 4000 ? null : JSON.parse(v); } catch { return null; } }
  if (!Array.isArray(v)) return null;
  const out: W14El[] = [];
  for (const [n, { attrs, needs }] of Object.entries({ ...SPEC, ...STORED })) {
    const given = v.find((e) => e?.n === n)?.a ?? (v.some((e) => e?.n === n) ? {} : null);
    if (!given || typeof given !== 'object') continue;
    const said = Object.keys(attrs).filter((k) => Object.hasOwn(given, k));
    if (said.some((k) => typeof given[k] !== 'string' || !attrs[k].test(given[k])) || (needs && !said.includes(needs))) continue;
    out.push({ n, ...(said.length ? { a: Object.fromEntries(said.map((k) => [k, given[k]])) } : {}) });
  }
  return out.length ? out : null;
}

/** The listed properties a w:rPr states. A shading under a highlight does not show, so the
 *  pattern would come up where the user takes the highlight off: it stays behind. */
export function readRunRaw(rPr: Element): W14El[] | null {
  const els = Array.from(rPr.children).filter((c) => c.namespaceURI === W_NS && Object.hasOwn(SPEC, c.localName));
  const penned = Array.from(rPr.children).some((c) => c.namespaceURI === W_NS && c.localName === 'highlight' && c.getAttributeNS(W_NS, 'val') !== 'none');
  return normalizeRunRaw(els.filter((el) => el.localName !== 'shd' || !penned).map((el) => {
    const a: Record<string, string> = {};
    for (const k of Object.keys(SPEC[el.localName].attrs)) {
      const v = el.getAttributeNS(W_NS, k);
      if (v != null) a[k] = el.localName === 'shd' && k !== 'val' && v !== 'auto' ? v.toUpperCase() : v;
    }
    if (el.localName === 'shd') a.fill ??= 'auto';
    return { n: el.localName, a };
  }));
}

/** `over`'s elements on top of `base`'s, an element whole. */
export const mergeRunRaw = (base: W14El[], over: W14El[]): W14El[] =>
  normalizeRunRaw([...withNote(over, mergeThemeNotes(noteOf(base), noteOf(over))), ...base.filter((b) => !over.some((o) => o.n === b.n))]) ?? [];
const noteOf = (raw: W14El[] | undefined) => raw?.find((e) => e.n === THEME_NOTE)?.a?.val;
const withNote = (raw: W14El[], val: string | undefined): W14El[] => [...raw.filter((e) => e.n !== THEME_NOTE), ...(val ? [{ n: THEME_NOTE, a: { val } }] : [])];
/** `raw` without what `other` says just so, and without the names given. */
export function runRawBeyond(raw: W14El[] | undefined, other: W14El[] | undefined, without: string[] = []): W14El[] | undefined {
  const same = new Set((other ?? []).map((e) => JSON.stringify(e)));
  const out = withNote(raw ?? [], themeNoteBeyond(noteOf(raw), noteOf(other))).filter((e) => !without.includes(e.n) && !same.has(JSON.stringify(e)));
  return out.length ? out : undefined;
}

/** `raw` with the theme fonts of `full`, for a run that states a font of its own. */
export function withThemeFonts(raw: W14El[] | undefined, full: W14El[] | undefined): W14El[] | undefined {
  const fonts = pickThemeNote(noteOf(full), (path) => (path.startsWith('rFonts.') ? path : null));
  return fonts ? withNote(raw ?? [], mergeThemeNotes(noteOf(raw), fonts)) : raw;
}

/** The elements to write: a pattern only over the highlight the text still has, a western tag in
 *  the complex-script slot, which such text shows as its language, only beside itself, and the
 *  link of the Asian font, which a run may leave to its style, only where the text still shows it. */
export function liveRunRaw(raw: unknown, highlight: unknown, lang: unknown, asian: unknown): W14El[] {
  const shown = /^#(\w{6})$/.exec(normalizeColor(highlight) ?? '')?.[1].toUpperCase() ?? 'auto';
  const els = normalizeRunRaw(raw) ?? [], fits = `/${encodeURIComponent(typeof asian === 'string' ? asian : '')}/`;
  const note = pickThemeNote(noteOf(els), (path, entry) => (path !== 'rFonts.eastAsia' || entry.includes('//') || entry.includes(fits) ? path : null));
  return withNote(els, note).filter((e) => (e.n === 'shd' ? e.a?.fill === shown
    : e.n !== 'lang' || !lang || e.a!.bidi === lang || langSlot(e.a!.bidi) === 'complex'));
}
