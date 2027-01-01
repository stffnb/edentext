// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The character an ODF decimal stop lines up at (style:char). The editor takes whichever of
// point and comma a number uses; a file has to name one, so each paragraph's amounts say it.
import { formatTabStops, parseTabStops, type TabStop } from '../editor/extensions/tabStops';
import { DEFAULT_STYLE, resolveStyle, type StyleSheet } from '../styles/styleSheet';
import { writerSigns } from '../utils/tableFormula';
import type { TiptapNode } from 'odf-kit';

// A number with a sign in it, or one closed by a sign and a dash ("12,-").
const SIGNED = /\d*(?:[.,]\d+)+(?:[.,](?=[-–—]))?|\d+[.,](?=[-–—])/;

// The decimal sign a number shows, null where it may be grouping digits ("12.480") or is a date.
function signOfNumber(number: string): string | null {
  const signs = number.replace(/\d/g, ''), last = signs.slice(-1), other = last === ',' ? '.' : ',';
  if (new Set(signs).size > 1) return last;
  const grouped = /^\d{1,3}(?:[.,]\d{3})+$/.test(number);
  if (signs.length > 1) return grouped ? other : null;
  return grouped && !number.startsWith('0') ? null : last;
}

// What the text behind the tabs says: first the piece at the stop's own place, then any other.
function signOfText(node: TiptapNode, stops: TabStop[]): string | null {
  const text = (node.content ?? []).map((n) => (n.type === 'hardBreak' ? '\n' : n.text ?? '\uFFFC')).join('');
  const seen = { own: [] as string[], any: [] as string[] };
  for (const line of text.split('\n')) {
    line.split('\t').slice(1).forEach((piece, i) => {
      const sign = signOfNumber(SIGNED.exec(piece)?.[0] ?? '0');
      if (sign) seen[stops[i]?.align === 'decimal' ? 'own' : 'any'].push(sign);
    });
  }
  const signs = seen.own.length ? seen.own : seen.any;
  const commas = signs.filter((s) => s === ',').length * 2;
  return commas === signs.length ? null : commas > signs.length ? ',' : '.';
}

const named = (stops: TabStop[], sign: string) =>
  formatTabStops(stops.map((s) => (s.align === 'decimal' ? { ...s, sign: s.sign ?? sign } : s)));

/** The decimal sign of a language, as Writer has it. */
export const signOfLanguage = (lang: unknown, fallback: string): string =>
  (typeof lang === 'string' && lang && lang !== 'zxx' ? writerSigns(lang).decimal : fallback);

/** Every paragraph's decimal stops with their sign; a style's own go onto the paragraph
 *  where its amounts use another sign than `fallback`, the one the style is written with. */
export function withTabSigns<T extends TiptapNode>(node: T, sheet: StyleSheet, fallback: string): T {
  const content = node.content?.map((n) => withTabSigns(n, sheet, fallback));
  const out = content ? { ...node, content } : node;
  if (node.type !== 'paragraph' && node.type !== 'heading') return out;
  const a = node.attrs ?? {};
  const style = resolveStyle(sheet, String(a.styleName || (node.type === 'heading' ? `Heading ${a.level ?? 1}` : DEFAULT_STYLE)), 'paragraph');
  const stops = parseTabStops(a.tabStops || style.para.tabStops);
  if (!stops.some((s) => s.align === 'decimal' && !s.sign)) return out;
  const sign = signOfText(node, stops) ?? signOfLanguage(a.lang || style.text.lang, fallback);
  if (!a.tabStops && sign === fallback) return out;
  return { ...out, attrs: { ...a, tabStops: named(stops, sign) } };
}
