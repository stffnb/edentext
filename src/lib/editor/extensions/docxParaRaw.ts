// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { normalizeColor } from '../../utils/color';
import { mergeThemeNotes, THEME_NOTE, THEME_NOTE_VALUE, themeNoteBeyond } from '../../utils/docxTheme';

/** One kept tab: its three values as digits, `t` for an ordinary one between them. */
const PTAB_LIST = /^(?:t|b|[0-2][01][0-4]b?)(?:\.(?:t|b|[0-2][01][0-4]b?))*$/;
/** A set of stops, in the form a kept property may hold. */
const PTAB_STOPS = /^[^;:,=]*$/;

// The DOCX paragraph properties the editor does not draw, carried from open to save as one
// text of listed names ('kinsoku:val=0;shd:val=pct25,color=C00000,fill=FFFF00'). A block
// holds it as an attribute, a paragraph style in its ParaProps; no other format reads it.

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const ON_OFF = { val: /^[01]$/ };
const TWIPS = /^-?\d{1,6}$/;
const HEX = /^([0-9A-F]{6}|auto)$/;
const LINE = {
  val: /^(single|thick|double|dotted|dashed|dotDash|dotDotDash|triple|(thinThick|thickThin|thinThickThin)(Small|Medium|Large)Gap|wave|doubleWave|dashSmallGap|dashDotStroked|threeDEmboss|threeDEngrave|outset|inset)$/,
  color: HEX, sz: /^\d{1,3}$/, space: /^\d{1,2}$/,
};
export const SHD_ATTRS = { val: /^(solid|(horz|vert|reverseDiag|diag|thinHorz|thinVert|thinReverseDiag|thinDiag)Stripe|(horz|diag|thinHorz|thinDiag)Cross|pct(5|10|12|15|20|25|30|35|37|40|45|50|55|60|62|65|70|75|80|85|87|90|95))$/, color: HEX, fill: HEX };
// Name → its attributes and, where stating it says nothing new, the default. In CT_PPrBase's
// order. `fill` and the twips of `ind` are the editor's own: kept to tell an edited value.
const SPEC: Record<string, { attrs: Record<string, RegExp>; usual?: string }> = {
  suppressLineNumbers: { attrs: ON_OFF, usual: '0' },
  'pBdr/left': { attrs: { ...LINE, frame: /^0$/ } },
  'pBdr/between': { attrs: LINE },
  'pBdr/right': { attrs: { ...LINE, frame: /^0$/ } },
  'pBdr/bar': { attrs: LINE },
  shd: { attrs: SHD_ATTRS },
  suppressAutoHyphens: { attrs: ON_OFF, usual: '0' },
  kinsoku: { attrs: ON_OFF, usual: '1' },
  wordWrap: { attrs: ON_OFF, usual: '1' },
  overflowPunct: { attrs: ON_OFF, usual: '1' },
  topLinePunct: { attrs: ON_OFF, usual: '0' },
  autoSpaceDE: { attrs: ON_OFF, usual: '1' },
  autoSpaceDN: { attrs: ON_OFF, usual: '1' },
  adjustRightInd: { attrs: ON_OFF, usual: '1' },
  snapToGrid: { attrs: ON_OFF, usual: '1' },
  ind: { attrs: { left: TWIPS, leftChars: TWIPS, right: TWIPS, rightChars: TWIPS, hanging: TWIPS, hangingChars: TWIPS, firstLine: TWIPS, firstLineChars: TWIPS } },
  mirrorIndents: { attrs: ON_OFF, usual: '0' },
  suppressOverlap: { attrs: ON_OFF, usual: '0' },
  textDirection: { attrs: { val: /^(tb|rl|lr|tbV|rlV|lrV|btLr|lrTb|lrTbV|tbLrV|tbRl|tbRlV)$/ } },
  textAlignment: { attrs: { val: /^(auto|top|center|baseline|bottom)$/ }, usual: 'auto' },
  textboxTightWrap: { attrs: { val: /^(none|allLines|firstAndLastLine|firstLineOnly|lastLineOnly)$/ }, usual: 'none' },
  // The alignment tabs among the block's tabs (docxPtab.ts): no element of the w:pPr.
  ptab: { attrs: { val: PTAB_LIST, at: PTAB_STOPS, from: PTAB_STOPS } },
  // Which colours of the block's lines and shading come from the theme (docxTheme.ts).
  [THEME_NOTE]: { attrs: { val: THEME_NOTE_VALUE } },
};
// A side rule is a block's own attribute; only one Word hides in a cell is kept here (hiddenRule).
const HIDDEN_RULES = ['pBdr/left', 'pBdr/right'];
type Props = Record<string, Record<string, string>>;

function parse(v: unknown): Props {
  const out: Props = {};
  if (typeof v !== 'string' || v.length > 4000) return out;
  for (const part of v.split(';')) {
    const [name, list = ''] = part.split(':');
    if (!Object.hasOwn(SPEC, name) || out[name]) continue;
    const attrs = Object.fromEntries(list.split(',').map((kv) => kv.split('=')).filter(([k, x]) => Object.hasOwn(SPEC[name].attrs, k) && SPEC[name].attrs[k].test(x ?? '')));
    if (SPEC[name].attrs.val ? attrs.val : Object.keys(attrs).some((k) => k.endsWith('Chars'))) out[name] = attrs;
  }
  return out;
}
const format = (p: Props): string | null => Object.keys(SPEC).filter((n) => p[n])
  .map((n) => `${n}:${Object.keys(SPEC[n].attrs).filter((k) => p[n][k] != null).map((k) => `${k}=${p[n][k]}`).join(',')}`).join(';') || null;
const pick = (p: Props, keep: (name: string) => boolean): Props => Object.fromEntries(Object.entries(p).filter(([n]) => keep(n)));

/** The stored text with only what the list above allows; null for nothing. */
export const normalizeParaRaw = (v: unknown): string | null => format(parse(v));

/** `over`'s properties on top of `base`'s, a name whole. */
export function mergeParaRaw(base: string | null, over: string | null): string | null {
  const b = parse(base), o = parse(over);
  return format(withNote({ ...b, ...o }, mergeThemeNotes(b[THEME_NOTE]?.val, o[THEME_NOTE]?.val)));
}
function withNote(p: Props, val: string | undefined): Props {
  const { [THEME_NOTE]: _, ...rest } = p;
  return val ? { ...rest, [THEME_NOTE]: { val } } : rest;
}
/** `raw` without what `other` says just so. */
export function paraRawBeyond(raw: string | null, other: string | null): string | null {
  const o = parse(other), all = parse(raw), p = withNote(all, themeNoteBeyond(all[THEME_NOTE]?.val, o[THEME_NOTE]?.val));
  return format(pick(p, (n) => !o[n] || format({ [n]: p[n] }) !== format({ [n]: o[n] })));
}
/** `raw` without the names given. */
export const withoutParaRaw = (raw: string | null, names: string[]): string | null => format(pick(parse(raw), (n) => !names.includes(n)));

/** `raw` without the defaults that change nothing `above` states. */
export function withoutUsualParaRaw(raw: string | null, above: string | null): string | null {
  const p = parse(raw), o = parse(above);
  return format(pick(p, (n) => SPEC[n].usual == null || p[n].val !== SPEC[n].usual || (!!o[n] && o[n].val !== p[n].val)));
}

/** The listed properties a w:pPr states, defaults included. */
export function readParaRaw(ppr: Element | null | undefined): string | null {
  const out: Props = {};
  for (const [name, { attrs }] of Object.entries(SPEC)) {
    if (HIDDEN_RULES.includes(name)) continue;
    const el = name.split('/').reduce<Element | null>((at, n) => (at && Array.from(at.children).find((c) => c.localName === n && c.namespaceURI === W_NS)) ?? null, ppr ?? null);
    if (!el) continue;
    const said: Record<string, string> = {};
    for (const k of Object.keys(attrs)) {
      let v = el.getAttributeNS(W_NS, k) ?? (name === 'ind' && /^(left|right)/.test(k) ? el.getAttributeNS(W_NS, k.replace('left', 'start').replace('right', 'end')) : null);
      if (attrs === ON_OFF) v = v == null || /^(1|true|on)$/.test(v) ? '1' : '0';
      if (v != null) said[k] = attrs[k] === HEX && v !== 'auto' ? v.toUpperCase() : v;
    }
    if (name === 'shd') said.fill ??= 'auto';
    out[name] = said;
  }
  return normalizeParaRaw(format(out));
}

/** A w:left or w:right rule that is not drawn, as a kept property; null for one it cannot keep.
 *  Its default w:frame is written out: that tells it from a drawn rule when our file is read. */
export const hiddenRule = (el: Element): string | null => normalizeParaRaw(`pBdr/${el.localName === 'start' ? 'left' : el.localName === 'end' ? 'right' : el.localName}:${
  [...Object.keys(LINE).map((k) => [k, el.getAttributeNS(W_NS, k)]), ['frame', '0']].filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join(',')}`);

type Block = Record<string, unknown>;
const cm = (v: unknown) => (typeof v === 'number' ? (v / 2.54) * 1440 : 0);
/** The properties as elements to write: without those whose own value the user changed since
 *  (`shown` with, `own` without what the style above gives). */
function live(raw: unknown, own: Block, shown: Block): Props {
  const { ptab: _, ...p } = parse(raw);
  const stated = (said: string | undefined, attr: string, sign = 1) => (said == null ? own[attr] == null : Math.abs(cm(shown[attr]) - sign * Number(said)) < 12);
  if (p.shd) {
    const color = (o: Block) => /^#(\w{6})$/.exec(normalizeColor(o.backgroundColor) ?? '')?.[1] ?? 'auto';
    if (p.shd.fill === 'auto' || !p.shd.fill ? color(own) !== 'auto' : color(shown) !== p.shd.fill) delete p.shd;
  }
  // Moved in from the cell's edge, a hidden rule would come out.
  for (const [name, attr] of [['pBdr/left', 'indent'], ['pBdr/right', 'indentRight']]) if (p[name] && cm(shown[attr]) > 20 * Number(p[name].space ?? 0)) delete p[name];
  if (p.ind) {
    const { left, right, hanging, firstLine, ...chars } = p.ind;
    if (!stated(left, 'indent')) delete chars.leftChars;
    if (!stated(right, 'indentRight')) delete chars.rightChars;
    if (!stated(hanging ?? firstLine, 'indentFirst', hanging != null ? -1 : 1)) { delete chars.hangingChars; delete chars.firstLineChars; }
    if (Object.keys(chars).length) p.ind = chars; else delete p.ind;
  }
  return p;
}

/** A block's or style's carried properties, as placeParaRaw takes them. */
export const paraRawPayload = (raw: unknown, own: Block, shown: Block = own): string => format(live(raw, own, shown)) ?? '';

/** Whether the text carries the property. */
export const paraRawHas = (raw: unknown, name: string): boolean => !!parse(raw)[name];

/** The alignment tabs a block was read with. */
export const paraRawTabs = (raw: unknown): Record<string, string> | undefined => parse(raw).ptab;

/** The character indents of a style that a block's own indents have to switch off. */
export const paraRawIndents = (raw: unknown): string[] => Object.keys(parse(raw).ind ?? {}).filter((k) => k.endsWith('Chars'));

const PPR_ORDER = ['pStyle', 'keepNext', 'keepLines', 'pageBreakBefore', 'framePr', 'widowControl', 'numPr', 'suppressLineNumbers', 'pBdr', 'shd', 'tabs',
  'suppressAutoHyphens', 'kinsoku', 'wordWrap', 'overflowPunct', 'topLinePunct', 'autoSpaceDE', 'autoSpaceDN', 'bidi', 'adjustRightInd', 'snapToGrid', 'spacing',
  'ind', 'contextualSpacing', 'mirrorIndents', 'suppressOverlap', 'jc', 'textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle'];

/** A payload's elements put into the content of a w:pPr where CT_PPr has them. One already
 *  there is the editor's own and stays, but for a between line, which the export only derives;
 *  a pattern, a border and an indent join theirs. */
export function placeParaRaw(inner: string, payload: string): string {
  const cut = inner.search(/<w:(?:rPr|sectPr|pPrChange)\b/);
  const tail = cut < 0 ? '' : inner.slice(cut);
  const els = [...(cut < 0 ? inner : inner.slice(0, cut)).matchAll(/<w:(\w+)\b[^>]*?(?:\/>|>[\s\S]*?<\/w:\1>)/g)].map((m) => ({ n: m[1], xml: m[0] }));
  for (const [name, attrs] of Object.entries(parse(payload))) {
    const [n, side] = name.split('/');
    const list = Object.entries(attrs).map(([k, v]) => ` w:${k}="${v}"`).join('');
    const at = els.findIndex((e) => e.n === n);
    if (side) {
      const line = `<w:${side}${list}/>`;
      if (at < 0) els.splice(placeOf(els, n), 0, { n, xml: `<w:pBdr>${line}</w:pBdr>` });
      else if (side === 'between' && els[at].xml.includes('<w:between')) els[at].xml = els[at].xml.replace(/<w:between\b[^>]*\/>/, line);
      else if (!els[at].xml.includes(`<w:${side}`)) els[at].xml = els[at].xml.endsWith('/>') ? `<w:pBdr>${line}</w:pBdr>` : els[at].xml.replace(side === 'between' ? /(?=<w:bar\b|<\/w:pBdr>)/ : /(?=<\/w:pBdr>)/, line);
    } else if (at < 0) els.splice(placeOf(els, n), 0, { n, xml: `<w:${n}${list}/>` });
    else if (n === 'shd') els[at].xml = `<w:shd${list}/>`;
    else if (n === 'ind' && !/Chars=/.test(els[at].xml)) els[at].xml = els[at].xml.replace('/>', `${list}/>`);
  }
  return els.map((e) => e.xml).join('') + tail;
}
function placeOf(els: { n: string }[], name: string): number {
  const rank = PPR_ORDER.indexOf(name), at = els.findIndex((e) => PPR_ORDER.indexOf(e.n) > rank);
  return at < 0 ? els.length : at;
}

// Enter and a copy carry it on, as any paragraph property; clearing the formatting drops it.
export const DocxParaRaw = Extension.create({
  name: 'docxParaRaw',
  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading', 'note'],
      attributes: {
        docxParaRaw: {
          default: null,
          parseHTML: (el: HTMLElement) => normalizeParaRaw(el.getAttribute('data-docx-para-raw')),
          renderHTML: (attrs: Record<string, unknown>) => {
            const raw = normalizeParaRaw(attrs.docxParaRaw);
            return raw ? { 'data-docx-para-raw': raw } : {};
          },
        },
      },
    }];
  },
});
