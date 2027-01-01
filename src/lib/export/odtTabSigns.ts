// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The character an ODF decimal stop lines up at (style:char). The editor takes whichever of
// point and comma a number uses; a file has to name one, so each paragraph's amounts say it.
import { formatTabStops, parseTabStops, type TabStop } from '../editor/extensions/tabStops';
import { DEFAULT_STYLE, resolveStyle, type StyleSheet } from '../styles/styleSheet';
import { signOfLanguage, signOfText } from '../utils/decimalSign';
import type { TiptapNode } from 'odf-kit';

const named = (stops: TabStop[], sign: string) =>
  formatTabStops(stops.map((s) => (s.align === 'decimal' ? { ...s, sign: s.sign ?? sign } : s)));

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
  const text = (node.content ?? []).map((n) => (n.type === 'hardBreak' ? '\n' : n.text ?? '\uFFFC')).join('');
  const sign = signOfText(text, stops) ?? signOfLanguage(a.lang || style.text.lang, fallback);
  if (!a.tabStops && sign === fallback) return out;
  return { ...out, attrs: { ...a, tabStops: named(stops, sign) } };
}
