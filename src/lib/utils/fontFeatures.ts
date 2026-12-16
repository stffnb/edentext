// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// OpenType features of a run, stored in LibreOffice's spelling: the part of its font name
// after the colon ("Liberation Serif:dlig&-liga&ss01"), `tag` on, `-tag` off, `tag=n` a
// choice. Kerning is the separate `kerning` attr, as both formats have it apart.

export type FeatureMap = Map<string, number>;

const TAG = /^[A-Za-z0-9]{4}$/;
// The order the dialog lists them; others follow alphabetically.
export const FEATURE_ORDER = ['liga', 'clig', 'dlig', 'hlig', 'calt', 'lnum', 'onum', 'pnum', 'tnum', 'frac', 'zero', 'smcp', 'c2sc',
  ...Array.from({ length: 20 }, (_, i) => `ss${String(i + 1).padStart(2, '0')}`)];
const rank = (t: string) => { const i = FEATURE_ORDER.indexOf(t); return i < 0 ? FEATURE_ORDER.length : i; };

export function parseFeatures(v: unknown): FeatureMap {
  const out: FeatureMap = new Map();
  if (typeof v !== 'string') return out;
  for (const raw of v.split('&')) {
    const tok = raw.trim();
    const m = /^([+-]?)([^=]+?)(?:=(\d{1,3}))?$/.exec(tok);
    if (!m || !TAG.test(m[2])) continue; // lang=xx and the like are no OpenType feature
    out.set(m[2], m[1] === '-' ? 0 : m[3] != null ? Number(m[3]) : 1);
  }
  out.delete('kern');
  return out;
}

export function formatFeatures(map: FeatureMap): string | null {
  const tags = [...map.keys()].filter((t) => TAG.test(t) && t !== 'kern').sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const s = tags.map((t) => { const v = map.get(t)!; return v === 0 ? `-${t}` : v === 1 ? t : `${t}=${v}`; }).join('&');
  return s || null;
}

/** The stored form of any spelling, null for none. */
export const normalizeFeatures = (v: unknown): string | null => formatFeatures(parseFeatures(v));

/** One feature set, or with value null cleared to the font's default. */
export function withFeature(v: unknown, tag: string, value: number | null): string | null {
  const m = parseFeatures(v);
  if (value == null) m.delete(tag); else m.set(tag, value);
  return formatFeatures(m);
}

const DEFAULT_ON = ['liga', 'clig', 'calt'];

/** The own set that shows `shown` with `change` made (a null value: the font's default)
 *  over the inherited set `under`: null where it equals `under`. Emptied under a set, it
 *  writes the font's defaults out (off; ligatures and alternates on), else `under` shows. */
export function changedFeatures(shown: unknown, change: Record<string, number | null>, under: unknown): string | null {
  const m = parseFeatures(shown);
  for (const [k, v] of Object.entries(change)) if (v == null) m.delete(k); else m.set(k, v);
  const base = normalizeFeatures(under);
  const next = formatFeatures(m)
    ?? (base ? formatFeatures(new Map([...parseFeatures(base)].filter(([k, v]) => v || DEFAULT_ON.includes(k)).map(([k, v]) => [k, v ? 0 : 1]))) : null);
  return next === base ? null : next;
}

export function featuresCss(v: unknown): string | null {
  const m = parseFeatures(v);
  if (!m.size) return null;
  const tags = formatFeatures(m)!.split('&').map((t) => t.replace(/^-/, '').replace(/=.*/, ''));
  return `font-feature-settings: ${tags.map((t) => `"${t}" ${m.get(t)}`).join(', ')}`;
}

export function featuresFromCss(style: string): string | null {
  const decl = /font-feature-settings\s*:\s*([^;]+)/i.exec(style)?.[1];
  if (!decl) return null;
  const m: FeatureMap = new Map();
  for (const part of decl.split(',')) {
    const x = /^\s*["']([^"']{4})["']\s*(on|off|\d+)?\s*$/i.exec(part);
    if (!x) continue;
    const v = x[2] == null || /^on$/i.test(x[2]) ? 1 : /^off$/i.test(x[2]) ? 0 : Number(x[2]);
    m.set(x[1], v);
  }
  return formatFeatures(m);
}

/** A LibreOffice font name split into the family, its features and its kerning switch. */
export function splitFontName(name: string): { family: string; features: string | null; kerning: boolean | null } {
  const at = name.indexOf(':');
  if (at <= 0) return { family: name, features: null, kerning: null };
  const tail = name.slice(at + 1);
  const kern = /(?:^|&)([+-]?)kern(?:=(\d))?(?:&|$)/.exec(tail);
  return {
    family: name.slice(0, at).trim(),
    features: normalizeFeatures(tail),
    kerning: kern ? !(kern[1] === '-' || kern[2] === '0') : null,
  };
}

/** The family with features appended, as LibreOffice names the font. */
export function joinFontName(family: string, features: unknown): string {
  const f = normalizeFeatures(features);
  return f ? `${family}:${f}` : family;
}

/** Two feature sets as one, the nearer one's tags winning (a run over its style). */
export function mergeFeatures(base: unknown, over: unknown): string | null {
  const m = parseFeatures(base);
  for (const [k, v] of parseFeatures(over)) m.set(k, v);
  return formatFeatures(m);
}

// Word 2010's w14 typography elements. Word draws no ligature and no contextual alternate
// unless asked, the browser and LibreOffice draw the standard and contextual ones: an
// element Word leaves out is read as the font's default (docs/architecture/font-features.md).
const LIGS = [['standard', 'liga'], ['contextual', 'clig'], ['historical', 'hlig'], ['discretional', 'dlig']] as const;

export type W14Typography = { ligatures?: string; numForm?: string; numSpacing?: string; stylisticSets?: number[]; cntxtAlts?: boolean };

export function featuresFromW14(w: W14Typography): string | null {
  const m: FeatureMap = new Map();
  if (w.ligatures) {
    const v = w.ligatures.toLowerCase();
    for (const [word, tag] of LIGS) {
      const on = v === 'all' || v.includes(word);
      if (on) m.set(tag, 1);
      else if (tag === 'liga' || tag === 'clig') m.set(tag, 0);
    }
  }
  if (w.numForm === 'lining') m.set('lnum', 1);
  else if (w.numForm === 'oldStyle') m.set('onum', 1);
  if (w.numSpacing === 'proportional') m.set('pnum', 1);
  else if (w.numSpacing === 'tabular') m.set('tnum', 1);
  for (const n of w.stylisticSets ?? []) if (n >= 1 && n <= 20) m.set(`ss${String(n).padStart(2, '0')}`, 1);
  if (w.cntxtAlts != null) m.set('calt', w.cntxtAlts ? 1 : 0);
  return formatFeatures(m);
}

export function featuresToW14(v: unknown): W14Typography {
  const m = parseFeatures(v);
  const out: W14Typography = {};
  if (LIGS.some(([, tag]) => m.has(tag))) {
    const on = LIGS.filter(([, tag]) => (m.get(tag) ?? (tag === 'liga' || tag === 'clig' ? 1 : 0)) > 0).map(([w]) => w);
    out.ligatures = on.length === 4 ? 'all' : on.length === 0 ? 'none'
      : on.map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w)).join('');
  }
  if (m.get('onum')) out.numForm = 'oldStyle';
  else if (m.get('lnum')) out.numForm = 'lining';
  if (m.get('tnum')) out.numSpacing = 'tabular';
  else if (m.get('pnum')) out.numSpacing = 'proportional';
  const sets = [...m].filter(([k, val]) => /^ss\d\d$/.test(k) && val > 0).map(([k]) => Number(k.slice(2))).filter((n) => n >= 1 && n <= 20);
  if (sets.length) out.stylisticSets = sets.sort((a, b) => a - b);
  if (m.has('calt')) out.cntxtAlts = m.get('calt')! > 0;
  return out;
}

/** The features DOCX has no element for (they stay in ODT only). */
export const featuresBeyondDocx = (v: unknown): string[] =>
  [...parseFeatures(v).keys()].filter((t) => !['smcp', 'liga', 'clig', 'hlig', 'dlig', 'calt', 'lnum', 'onum', 'pnum', 'tnum'].includes(t) && !/^ss(0[1-9]|1\d|20)$/.test(t));
