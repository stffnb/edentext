// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Alignment tabs (w:ptab): tabs to the centre or edge of the line, whatever stops the paragraph
// has. A paragraph with nothing but these gets stops at those places, so every layout and format
// has them; the tabs themselves ride in its `docxParaRaw`, back to DOCX while the stops stay.

import { formatTabStops, type TabStop } from '../editor/extensions/tabStops';

type Attrs = Record<string, unknown>;
type JsonNode = { type: string; text?: string; attrs?: Attrs; content?: JsonNode[] };

const ALIGN = ['left', 'center', 'right'], BASE = ['margin', 'indent'];
const LEADER = ['none', 'dot', 'hyphen', 'underscore', 'middleDot'], DRAWN = [null, '.', '-', '_', '·'];
const BREAK = /^(?:br|cr)$/;
const asText = (stops: unknown): string => (typeof stops === 'string' ? stops.replace(/;/g, '/') : '');

/** What a paragraph's tabs say, in order, and the stops alignment tabs alone stand for. `items`
 *  are its tabs and line breaks, `begins` those with no text before them on their line, `left`
 *  and `right` its indents, `first` that of the first line and `width` the room of the line (cm).
 *  A left tab whose place the text is past breaks the line: `breaks` tells which tabs do. */
export function alignmentTabs(items: Element[], begins: boolean[], tabStops: unknown, width: number, left: number, right: number, first = left): { tabStops?: string; raw: string; breaks: boolean[] } | null {
  const attr = (el: Element, names: string[], name: string) => Math.max(0, names.indexOf(el.getAttributeNS(el.namespaceURI, name) ?? ''));
  const codes = items.map((t) => (t.localName === 'ptab' ? [attr(t, ALIGN, 'alignment'), attr(t, BASE, 'relativeTo'), attr(t, LEADER, 'leader')] : null));
  if (!codes.some(Boolean)) return null;
  const lines: (TabStop | null)[][] = [[]], breaks: boolean[] = [];
  let start = Math.max(0, first);
  items.forEach((item, i) => {
    const c = codes[i], line = lines[lines.length - 1];
    const from = c?.[1] ? left : 0;
    breaks[i] = !!c && !c[0] && !begins[i] && from <= start;
    if (breaks[i] || BREAK.test(item.localName)) { lines.push([]); start = Math.max(0, left); return; }
    // Measured in Word: a right one ends at the right indent whatever it names, a centred one of
    // the indents lies between the left indent and the margin, and a left one at its line's start is nothing.
    const pos = !c ? 0 : c[0] === 2 ? width - Math.max(0, right) : c[0] ? (from + width) / 2 : Math.max(from, start + 0.02);
    line.push(c && { pos, align: (['left', 'center', 'right'] as const)[c[0]], leader: DRAWN[c[2]] });
  });
  // One set of stops serves every line, so the lines' own must begin alike.
  const most = lines.reduce((a, b) => (b.length > a.length ? b : a));
  const drawn = most.length && lines.every((l) => l.every((s, i) => s && s.pos > (l[i - 1]?.pos ?? 0) && s.pos === most[i]?.pos && s.align === most[i]?.align)) ? formatTabStops(most as TabStop[]) : null;
  const at = drawn ?? tabStops, asBreaks = breaks.includes(true);
  const val = items.flatMap((t, i) => (BREAK.test(t.localName) ? (asBreaks ? ['b'] : []) : [`${codes[i]?.join('') ?? 't'}${breaks[i] ? 'b' : ''}`]));
  return { ...(drawn ? { tabStops: drawn } : {}), raw: `ptab:val=${val.join('.')},at=${asText(at)},from=${asText(tabStops)}`, breaks };
}

// While a paragraph is written, a character no text has stands for each of its alignment tabs.
const FIRST = 0x10ff00;
const HELD = /[\u{10ff00}-\u{10ff1d}]/u, TABS = /(\t|[\u{10ff00}-\u{10ff1d}])/u;
/** The paragraph as the file had it, its alignment tabs held, unless its stops were changed. */
export function heldAlignmentTabs<T extends JsonNode>(node: T, kept: Record<string, string> | undefined): T {
  if (!kept || asText(node.attrs?.tabStops) !== (kept.at ?? '')) return node;
  const list = kept.val.split('.'), broken = list.some((c) => c.endsWith('b'));
  // What the list counts: the tabs, and the line breaks where some stand for a tab.
  const met = (node.content ?? []).flatMap((c) => (c.type === 'hardBreak' ? (broken ? ['b'] : []) : [...(c.text ?? '')].filter((ch) => ch === '\t')));
  if ((broken || list.includes('t')) && (list.length !== met.length || list.some((c, i) => c.endsWith('b') !== (met[i] === 'b')))) return node;
  let i = 0;
  const held = (code: string) => String.fromCodePoint(FIRST + Number(code[0]) * 10 + Number(code[1]) * 5 + Number(code[2]));
  const content = node.content?.map((c) => {
    if (c.type === 'hardBreak' && broken) {
      const code = list[i++];
      return code === 'b' ? c : { ...c, type: 'text', text: held(code) };
    }
    return !c.text?.includes('\t') ? c : { ...c, text: c.text.replace(/\t/g, () => {
      const code = list[i++];
      return !code || code === 't' ? '\t' : held(code);
    }) };
  });
  return { ...node, attrs: { ...node.attrs, tabStops: kept.from ? kept.from.replace(/\//g, ';') : null }, ...(content ? { content } : {}) };
}
/** `text` cut at its tabs: the pieces, ordinary tabs as `\t` and alignment tabs as their attributes. */
export const hasTabs = (text: string): boolean => TABS.test(text);
export function tabPieces(text: string): (string | { relativeTo: string; alignment: string; leader: string })[] {
  return text.split(TABS).filter(Boolean).map((p) => {
    if (!HELD.test(p)) return p;
    const n = p.codePointAt(0)! - FIRST;
    return { relativeTo: BASE[Math.floor(n / 5) % 2], alignment: ALIGN[Math.floor(n / 10)], leader: LEADER[n % 5] };
  });
}
