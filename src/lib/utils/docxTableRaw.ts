// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Table, row and cell properties of a DOCX that the editor does not draw, kept as one
// `docxRaw` attribute per node and written back by the DOCX export. Fixed names, plain
// values and no relationship: what is not listed here is neither read nor written.

import { THEME_NOTE, THEME_NOTE_VALUE } from './docxTheme';

/** `k`: what the editor showed for the property when it was read; another value drops it. */
export type TableRawEl = { n: string; a?: Record<string, string>; c?: TableRawEl[]; k?: string };
export type TableRawPlace = 'table' | 'row' | 'cell';

type Spec = { a?: Record<string, RegExp>; need?: string[]; c?: Record<string, Spec> };
const HEX = /^(auto|[0-9A-Fa-f]{6})$/;
const MEASURE = /^-?\d{1,6}(\.\d{1,3})?(%|mm|cm|in|pt|pc|pi)?$/;
const NUMBER = /^-?\d{1,6}$/;
const FLAG: Spec = {};
const WIDTH: Spec = { a: { w: MEASURE, type: /^(dxa|pct|nil|auto)$/ }, need: ['w'] };
// ST_Shd, and ST_Border without its page art: a value outside them makes a file invalid.
const PATTERN = /^(nil|clear|solid|(horz|vert|reverseDiag|diag)Stripe|(horz|diag)Cross|thin(Horz|Vert|ReverseDiag|Diag)Stripe|thin(Horz|Diag)Cross|pct(5|10|12|15|20|25|30|35|37|40|45|50|55|60|62|65|70|75|80|85|87|90|95))$/;
const LINE = /^(nil|none|single|thick|double|dotted|dashed|dotDash|dotDotDash|triple|(thinThick|thickThin|thinThickThin)(Small|Medium|Large)Gap|wave|doubleWave|dashSmallGap|dashDotStroked|threeDEmboss|threeDEngrave|outset|inset)$/;
const SHADING: Spec = { a: { val: PATTERN, color: HEX, fill: HEX }, need: ['val'] };
const BORDER: Spec = { a: { val: LINE, sz: /^\d{1,3}$/, space: /^\d{1,2}$/, color: HEX }, need: ['val'] };
const JC: Spec = { a: { val: /^(left|start|center|right|end)$/ }, need: ['val'] };
// Which colours of the element come from the theme (docxTheme.ts).
const THEMED = { [THEME_NOTE]: { a: { val: THEME_NOTE_VALUE }, need: ['val'] } };
const sides = (names: string, spec: Spec) => ({ c: Object.fromEntries(names.split(' ').map((n) => [n, spec])) });

/** Not an element: which of the node's own properties only its table style stated, so that the
 *  save leaves them to it (export/docxTableStyles.ts) and keeps what the file said itself. */
export const BY_STYLE = 'byStyle';
const INHERITED: Spec = { a: { val: /^(jc|cantSplit|tblHeader|cantSplit tblHeader)$/ }, need: ['val'] };
const BAND: Spec = { a: { val: /^\d{1,3}$/ }, need: ['val'] };
// Every list in the schema's order.
const SPECS: Record<TableRawPlace, Record<string, Spec>> = {
  table: {
    [BY_STYLE]: INHERITED,
    ...THEMED,
    tblpPr: { a: { horzAnchor: /^(text|margin|page)$/, vertAnchor: /^(text|margin|page)$/, tblpXSpec: /^(left|center|right|inside|outside)$/, tblpX: NUMBER,
      tblpYSpec: /^(inline|top|center|bottom|inside|outside)$/, tblpY: NUMBER,
      leftFromText: NUMBER, rightFromText: NUMBER, topFromText: NUMBER, bottomFromText: NUMBER } },
    tblOverlap: { a: { val: /^never$/ }, need: ['val'] },
    tblStyleRowBandSize: BAND,
    tblStyleColBandSize: BAND,
    tblW: { a: { w: MEASURE, type: /^pct$/ }, need: ['w', 'type'] },
    // The leading edge said over a style that sets another; beside a floating table's place in a
    // cell or box also what the file says of it, as the place alone is shown (as tblInd).
    jc: JC,
    tblCellSpacing: WIDTH,
    tblInd: WIDTH,
    shd: SHADING,
  },
  row: {
    [BY_STYLE]: INHERITED,
    tblPrEx: { c: {
      ...THEMED,
      tblW: { a: { w: MEASURE, type: /^(dxa|pct)$/ }, need: ['w'] }, jc: JC, tblCellSpacing: WIDTH, tblInd: WIDTH,
      tblBorders: sides('top start left bottom end right insideH insideV', BORDER), shd: SHADING,
      tblLayout: { a: { type: /^(fixed|autofit)$/ }, need: ['type'] }, tblCellMar: sides('top start left bottom end right', WIDTH),
    } },
    tblCellSpacing: WIDTH,
    jc: JC,
    hidden: FLAG,
  },
  cell: {
    // Not an element: the cell stands for grid columns the row leaves out (w:gridBefore/After).
    gridGap: FLAG,
    ...THEMED,
    tcBorders: sides('insideH insideV', BORDER),
    shd: SHADING,
    textDirection: { a: { val: /^(lrTbV|tbLrV|tbRlV)$/ }, need: ['val'] },
    vAlign: { a: { val: /^both$/ }, need: ['val'] },
    hideMark: FLAG,
  },
};

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function normalizeEls(v: unknown, specs: Record<string, Spec>): TableRawEl[] {
  if (!Array.isArray(v)) return [];
  const byName = new Map(v.slice(0, 40).filter(isRecord).map((o) => [o.n, o]));
  return Object.entries(specs).flatMap(([n, spec]) => {
    const o = byName.get(n);
    if (!o) return [];
    const given = isRecord(o.a) ? o.a : {};
    const a = Object.fromEntries(Object.entries(spec.a ?? {}).flatMap(([name, valid]) => {
      const val = Object.hasOwn(given, name) ? given[name] : undefined;
      return typeof val === 'string' && valid.test(val) ? [[name, val]] : [];
    })) as Record<string, string>;
    if (spec.need?.some((name) => !(name in a)) || (spec.a && !Object.keys(a).length)) return [];
    const c = spec.c ? normalizeEls(o.c, spec.c) : [];
    if (spec.c && !c.length) return [];
    return [{ n, ...(spec.a ? { a } : {}), ...(c.length ? { c } : {}), ...(typeof o.k === 'string' && o.k.length < 120 ? { k: o.k } : {}) }];
  });
}

/** The known properties of a `docxRaw` value (its JSON too), whoever wrote it; null for none. */
export function normalizeTableRaw(place: TableRawPlace, v: unknown): TableRawEl[] | null {
  if (v == null) return null;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return null; } }
  const out = normalizeEls(v, SPECS[place]);
  return out.length ? out : null;
}

/** The known properties among an element's children in its own namespace. */
export function readTableRaw(place: TableRawPlace, parent: Element | null): TableRawEl[] {
  if (!parent) return [];
  const on = (el: Element) => !/^(0|false|off)$/.test(el.getAttributeNS(el.namespaceURI, 'val') ?? '');
  const tree = (el: Element, specs: Record<string, Spec>): TableRawEl[] => Array.from(el.children)
    .filter((c) => c.namespaceURI === el.namespaceURI && Object.hasOwn(specs, c.localName) && (specs[c.localName] !== FLAG || on(c)))
    .map((c) => ({
      n: c.localName,
      a: Object.fromEntries(Array.from(c.attributes).filter((x) => x.namespaceURI === el.namespaceURI).map((x) => [x.localName, x.value])),
      c: tree(c, specs[c.localName].c ?? {}),
    }));
  return normalizeEls(tree(parent, SPECS[place]), SPECS[place]);
}

/** One property as markup; its values passed the list's patterns, so none needs escaping. */
export function tableRawXml(e: TableRawEl): string {
  const attrs = Object.entries(e.a ?? {}).map(([k, v]) => ` w:${k}="${v}"`).join('');
  return e.c ? `<w:${e.n}${attrs}>${e.c.map(tableRawXml).join('')}</w:${e.n}>` : `<w:${e.n}${attrs}/>`;
}

type Attrs = Record<string, unknown> | null | undefined;
type JsonNode = { type: string; text?: string; attrs?: Record<string, unknown>; content?: JsonNode[] };
const plain = (v: unknown) => (v == null || v === false || v === 0 ? '' : String(v));
const place = (a: Attrs, names: string[]) => names.map((n) => plain(a?.[n])).join('|');

/** What the editor shows now for each keyed property of a node. */
export function cellRawKeys(cell: Attrs): Record<string, string> {
  return { shd: plain(cell?.backgroundColor).toUpperCase(), textDirection: plain(cell?.textFlow), vAlign: plain(cell?.verticalAlign) };
}
export function tableRawKeys(table: JsonNode, frame?: Attrs): Record<string, string> {
  // The table's shading comes out under a cell with none of its own, so clearing one drops it.
  const bare = (table.content ?? []).some((row) => row.content?.some((c) =>
    !c.attrs?.backgroundColor && !normalizeTableRaw('cell', c.attrs?.docxRaw)?.some((e) => e.n === 'shd' || e.n === 'gridGap')));
  const flow = `flow|${place(table.attrs, ['align', 'marginLeft'])}`;
  return { tblInd: flow, tblpPr: !frame ? flow : place(frame, ['wrap', 'wrapOffset', 'wrapFromPage', 'wrapOffsetY', ...(frame.wrapFromBody ? ['wrapFromBody'] : [])]), tblOverlap: frame ? 'frame' : '',
    tblStyleRowBandSize: plain(table.attrs?.tableStyle), tblStyleColBandSize: plain(table.attrs?.tableStyle),
    tblW: plain(table.attrs?.autofit), jc: plain(table.attrs?.align), shd: `${plain(table.attrs?.tableStyle)}|${bare}` };
}
export function rowRawKeys(row: JsonNode, table: Attrs): Record<string, string> {
  const geometry = place(table, ['align', 'marginLeft', 'marginRight', 'autofit']);
  // A hidden row shows here, so one whose text was edited is not hidden again.
  let hash = 0, length = 0;
  const read = (n: JsonNode): void => {
    for (const ch of n.text ?? '') { hash = (Math.imul(hash, 31) + ch.codePointAt(0)!) | 0; length++; }
    n.content?.forEach(read);
  };
  read(row);
  return { jc: geometry, tblW: geometry, tblInd: geometry, tblLayout: geometry, tblCellMar: plain(table?.cellPadding), shd: plain(table?.tableStyle), hidden: `${length}:${hash}` };
}

const deep = (els: TableRawEl[], f: (e: TableRawEl) => TableRawEl | null): TableRawEl[] => els.flatMap((e) => {
  const c = e.c && deep(e.c, f);
  return c && !c.length ? [] : f(c ? { ...e, c } : e) ?? [];
});
/** The properties with the present state noted on each keyed one. */
export const keyTableRaw = (els: TableRawEl[], keys: Record<string, string>): TableRawEl[] =>
  deep(els, (e) => (e.n in keys ? { ...e, k: keys[e.n] } : e));
/** The properties of a node no edit has overtaken since they were read. */
export const currentTableRaw = (at: TableRawPlace, v: unknown, keys: Record<string, string>): TableRawEl[] =>
  deep(normalizeTableRaw(at, v) ?? [], (e) => (e.n in keys && e.k !== keys[e.n] ? null : e));

/** A frame with other attributes that say the place it already has: its table's kept w:tblpPr stays current. */
export function movedFrameRaw<T extends { content?: unknown[]; attrs?: Record<string, unknown> }>(box: T, attrs: Record<string, unknown>): T {
  const only = box.content?.length === 1 ? box.content[0] as JsonNode : null, table = only?.type === 'table' ? only : null;
  const raw = table && normalizeTableRaw('table', table.attrs?.docxRaw);
  if (!raw) return { ...box, attrs };
  const [from, to] = [box.attrs, attrs].map((a) => tableRawKeys(table, a).tblpPr);
  const docxRaw = raw.map((e) => (e.n === 'tblpPr' && e.k === from ? { ...e, k: to } : e));
  return { ...box, attrs, content: [{ ...table, attrs: { ...table.attrs, docxRaw } }] };
}

/** What a row or column inserted beside another takes over: it shows, and has all its cells. */
export function inheritedTableRaw(at: TableRawPlace, v: unknown): TableRawEl[] | null {
  const kept = (normalizeTableRaw(at, v) ?? []).filter((e) => e.n !== 'hidden' && e.n !== 'gridGap');
  return kept.length ? kept : null;
}
