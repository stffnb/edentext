// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Alignment tabs (w:ptab): tabs to the centre or edge of the line, whatever stops the paragraph
// has. A paragraph with nothing but these gets stops at those places, so every layout and format
// has them; the tabs themselves ride in its `docxParaRaw`, back to DOCX while the stops stay.

import { formatTabStops, type TabStop } from '../editor/extensions/tabStops';

type Attrs = Record<string, unknown>;
type JsonNode = { type: string; text?: string; attrs?: Attrs; content?: JsonNode[] };

const ALIGN = ['left', 'center', 'right'], BASE = ['margin', 'indent'];
const LEADER = ['none', 'dot', 'hyphen', 'underscore', 'middleDot'], DRAWN = [null, '.', '-', '_', '·'];
/** One kept tab: its three values as digits, `t` for an ordinary one between them. */
export const PTAB_LIST = /^(?:t|[0-2][01][0-4])(?:\.(?:t|[0-2][01][0-4]))*$/;
/** A set of stops, in the form a kept property may hold. */
export const PTAB_STOPS = /^[^;:,=]*$/;
const asText = (stops: unknown): string => (typeof stops === 'string' ? stops.replace(/;/g, '/') : '');

/** What a paragraph's tabs say, in order, and the stops alignment tabs alone stand for. `left`
 *  and `right` are its indents and `width` the room of the line (cm); null without such a tab. */
export function alignmentTabs(tabs: Element[], tabStops: unknown, width: number, left: number, right: number): { tabStops?: string; raw: string } | null {
  const attr = (el: Element, names: string[], name: string) => Math.max(0, names.indexOf(el.getAttributeNS(el.namespaceURI, name) ?? ''));
  const codes = tabs.map((t) => (t.localName === 'ptab' ? [attr(t, ALIGN, 'alignment'), attr(t, BASE, 'relativeTo'), attr(t, LEADER, 'leader')] : null));
  if (!codes.some(Boolean)) return null;
  const stops = codes.map((c): TabStop | null => {
    if (!c?.[0]) return null;
    const [from, to] = c[1] ? [left, width - right] : [0, width];
    return { pos: c[0] === 2 ? to : (from + to) / 2, align: c[0] === 2 ? 'right' : 'center', leader: DRAWN[c[2]] };
  });
  const drawn = stops.every((s, i) => s && s.pos > (stops[i - 1]?.pos ?? 0)) ? formatTabStops(stops as TabStop[]) : null;
  const at = drawn ?? tabStops;
  return { ...(drawn ? { tabStops: drawn } : {}), raw: `ptab:val=${codes.map((c) => c?.join('') ?? 't').join('.')},at=${asText(at)},from=${asText(tabStops)}` };
}

// While a paragraph is written, a character no text has stands for each of its alignment tabs.
const FIRST = 0x10ff00;
const HELD = /[\u{10ff00}-\u{10ff1d}]/u, TABS = /(\t|[\u{10ff00}-\u{10ff1d}])/u;
/** The paragraph as the file had it, its alignment tabs held, unless its stops were changed. */
export function heldAlignmentTabs<T extends JsonNode>(node: T, kept: Record<string, string> | undefined): T {
  if (!kept || asText(node.attrs?.tabStops) !== (kept.at ?? '')) return node;
  const list = kept.val.split('.');
  const count = (node.content ?? []).reduce((n, c) => n + (c.text?.split('\t').length ?? 1) - 1, 0);
  if (list.includes('t') && list.length !== count) return node;
  let i = 0;
  const content = node.content?.map((c) => (!c.text?.includes('\t') ? c : { ...c, text: c.text.replace(/\t/g, () => {
    const code = list[i++];
    if (!code || code === 't') return '\t';
    return String.fromCodePoint(FIRST + Number(code[0]) * 10 + Number(code[1]) * 5 + Number(code[2]));
  }) }));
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
