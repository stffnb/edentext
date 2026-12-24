// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Which areas of a DOCX table style cover a cell, and what they and the table draw there:
// one rule for the import and for the save, which leaves out what the style says itself.

import { borderValue, type BorderLine } from '../editor/extensions/tableCellBorders';
import { normalizeColor } from '../utils/color';
import { W, wVal } from './docxStyles';

const twipToCm = (t: number) => (t / 1440) * 2.54;
const round2 = (n: number) => Math.round(n * 100) / 100;
/** The first child of that name. */
export function fc(el: Element | null | undefined, localName: string): Element | null {
  for (let c = el?.firstElementChild ?? null; c; c = c.nextElementSibling) if (c.namespaceURI === W && c.localName === localName) return c;
  return null;
}
const fcAll = (el: Element, localName: string) => Array.from(el.children).filter((c) => c.namespaceURI === W && c.localName === localName);
function intAttr(el: Element | null, ns: string, name: string): number | null {
  const n = parseInt(el?.getAttributeNS(ns, name) ?? '', 10);
  return Number.isFinite(n) ? n : null;
}

// '#RRGGBB' from a Word color (6-hex without #, or named). null for auto/empty.
export function hexColor(v: string | null | undefined): string | undefined {
  if (!v || v === 'auto') return undefined;
  return /^[0-9a-fA-F]{6}$/.test(v) ? normalizeColor(`#${v}`) : normalizeColor(v);
}

/** A w:shd's plain fill, undefined for none. */
export const shadingFill = (shd: Element | null): string | undefined => hexColor(shd?.getAttributeNS(W, 'fill'));

// A drawn border side's line and total width. w:sz is one stroke in eighths of a point;
// LibreOffice draws the multi-line kinds as a double line this wide in all (probed).
export function docxBorderLine(el: Element): { line: BorderLine; widthPt: number } {
  const val = el.getAttributeNS(W, 'val') ?? '';
  const sz = intAttr(el, W, 'sz');
  const s = sz != null ? sz / 8 : 0.5;
  const w = (pt: number) => Math.round(pt * 100) / 100;
  if (val === 'double' || val === 'triple') return { line: 'double', widthPt: w(3 * s) };
  if (/SmallGap$/.test(val)) return { line: 'double', widthPt: w(s + 1.5) };
  if (/MediumGap$/.test(val)) return { line: 'double', widthPt: w(2 * s) };
  if (/LargeGap$/.test(val)) return { line: 'double', widthPt: w(s + 2.25) };
  if (val === 'dotted') return { line: 'dotted', widthPt: w(s) };
  if (/dash/i.test(val)) return { line: 'dashed', widthPt: w(s) };
  return { line: 'solid', widthPt: w(s) };
}

// A w:tcBorders/w:tblBorders side element → border attr value: null = the editor
// default (0.5pt black), 'none', or '<W>pt <line> #RRGGBB'.
// undefined when the element is absent (side not declared at this level).
export function docxBorderAttr(el: Element | null): string | null | undefined {
  if (!el) return undefined;
  const val = el.getAttributeNS(W, 'val');
  if (!val || val === 'none' || val === 'nil') return 'none';
  const { line, widthPt: w } = docxBorderLine(el);
  const c = (hexColor(el.getAttributeNS(W, 'color')) ?? '#000000').toUpperCase();
  if (Math.abs(w - 0.5) < 0.11 && c === '#000000' && line === 'solid') return null;
  return borderValue(w, c, line);
}

// A conditional table-style area (w:tblStylePr) and the grid box it covers. A band's box
// is the whole banded region, not the single band: that is what makes its insideH the
// line *between* two band rows, which is how Word and LibreOffice draw one.
export type GridBox = { row: number; col: number; rowEnd: number; colEnd: number };
export type CondArea = { el: Element; box: GridBox };
export type LookFlags = { firstRow: boolean; lastRow: boolean; firstCol: boolean; lastCol: boolean; hBand: boolean; vBand: boolean };

// w:tblLook: Word 2010+ writes the named attributes, older files only the w:val bitmask.
// No element at all means no conditional area applies.
export function docxLookFlags(tblPr: Element | null): LookFlags {
  const el = fc(tblPr, 'tblLook');
  const bits = parseInt(el?.getAttributeNS(W, 'val') ?? '', 16);
  const on = (name: string, bit: number) => {
    const v = el?.getAttributeNS(W, name);
    if (v != null) return v === '1' || v === 'true';
    return Number.isFinite(bits) && (bits & bit) !== 0;
  };
  if (!el) return { firstRow: false, lastRow: false, firstCol: false, lastCol: false, hBand: false, vBand: false };
  return {
    firstRow: on('firstRow', 0x020), lastRow: on('lastRow', 0x040),
    firstCol: on('firstColumn', 0x080), lastCol: on('lastColumn', 0x100),
    hBand: !on('noHBand', 0x200), vBand: !on('noVBand', 0x400),
  };
}

// The areas covering one cell, lowest precedence first ([MS-OI29500] 17.7.6: column bands
// over row bands, corners over all). Banding counts from the first body
// row/column, so the row under a header row is the first band (as in Word and LibreOffice).
// A cell merged over rows belongs to its first one.
export function condAreasFor(
  conds: Map<string, Element>, flags: LookFlags, band: { row: number; col: number },
  cell: GridBox, rows: number, cols: number,
): CondArea[] {
  const out: CondArea[] = [];
  const push = (type: string, box: GridBox) => {
    const el = conds.get(type);
    if (el) out.push({ el, box });
  };
  const r0 = flags.firstRow ? 1 : 0, r1 = flags.lastRow ? rows - 2 : rows - 1;
  const c0 = flags.firstCol ? 1 : 0, c1 = flags.lastCol ? cols - 2 : cols - 1;
  if (flags.hBand && cell.row >= r0 && cell.row <= r1) {
    const even = Math.floor((cell.row - r0) / band.row) % 2 === 0;
    push(even ? 'band1Horz' : 'band2Horz', { row: r0, rowEnd: r1 + 1, col: 0, colEnd: cols });
  }
  if (flags.vBand && cell.col >= c0 && cell.col <= c1) {
    const even = Math.floor((cell.col - c0) / band.col) % 2 === 0;
    push(even ? 'band1Vert' : 'band2Vert', { row: 0, rowEnd: rows, col: c0, colEnd: c1 + 1 });
  }
  if (flags.lastCol && cell.colEnd === cols) push('lastCol', { row: 0, rowEnd: rows, col: cols - 1, colEnd: cols });
  if (flags.firstCol && cell.col === 0) push('firstCol', { row: 0, rowEnd: rows, col: 0, colEnd: 1 });
  if (flags.lastRow && cell.row === rows - 1) push('lastRow', { row: rows - 1, rowEnd: rows, col: 0, colEnd: cols });
  if (flags.firstRow && cell.row === 0) push('firstRow', { row: 0, rowEnd: 1, col: 0, colEnd: cols });
  // A corner counts only where both its row and its column do.
  const at = (type: string) => push(type, cell);
  if (flags.lastRow && flags.lastCol && cell.row === rows - 1 && cell.colEnd === cols) at('seCell');
  if (flags.lastRow && flags.firstCol && cell.row === rows - 1 && cell.col === 0) at('swCell');
  if (flags.firstRow && flags.lastCol && cell.row === 0 && cell.colEnd === cols) at('neCell');
  if (flags.firstRow && flags.firstCol && cell.row === 0 && cell.col === 0) at('nwCell');
  return out;
}

/** The areas a cell's lower edge has: those of the last row it reaches, whose line runs on under it. */
export const footAreas = (areas: CondArea[], cell: GridBox, at: (cell: GridBox) => CondArea[]): CondArea[] =>
  (cell.rowEnd - cell.row > 1 ? at({ ...cell, row: cell.rowEnd - 1 }) : areas);

// How many rows a vertically merged cell covers. Its box has to say so before the covered
// rows are read, or a merge reaching the table's last row reads as an inside line there —
// which a style whose band declares insideH nil then drops.
export function vMergeRows(trs: Element[], from: number, col: number): number {
  let n = 1;
  for (let ri = from + 1; ri < trs.length; ri++) {
    let c = 0;
    let covered = false;
    for (const tc of fcAll(trs[ri], 'tc')) {
      if (c >= col) {
        const el = fc(fc(tc, 'tcPr'), 'vMerge');
        covered = c === col && !!el && (wVal(el) ?? 'continue') !== 'restart';
        break;
      }
      c += intAttr(fc(fc(tc, 'tcPr'), 'gridSpan'), W, 'val') ?? 1;
    }
    if (!covered) break;
    n++;
  }
  return n;
}

// Which side of an area a cell's edge is: its own outer side where the cell sits on the
// area's edge, the area's inside line otherwise.
export function areaSide(area: GridBox, cell: GridBox, side: 'top' | 'bottom' | 'left' | 'right'): string {
  if (side === 'top') return cell.row <= area.row ? 'top' : 'insideH';
  if (side === 'bottom') return cell.rowEnd >= area.rowEnd ? 'bottom' : 'insideH';
  if (side === 'left') return cell.col <= area.col ? 'left' : 'insideV';
  return cell.colEnd >= area.colEnd ? 'right' : 'insideV';
}

// A cell's shading from the table style, layered over its areas.
export function condFill(areas: CondArea[], fill?: string): string | undefined {
  for (const a of areas) {
    const shd = fc(fc(a.el, 'tcPr'), 'shd');
    if (shd) fill = shadingFill(shd);
  }
  return fill;
}

/** Where a cell's text stands by its w:vAlign: its own, else its table style's, which Word
 *  puts before its areas', else the last area's. The editor's name, undefined for the top. */
export function cellVAlign(own: Element | null, areas: CondArea[], style: Element | null): 'middle' | 'bottom' | undefined {
  const el = [own, style, ...areas.map((a) => fc(fc(a.el, 'tcPr'), 'vAlign')).reverse()].find(Boolean);
  const v = el ? wVal(el) : null;
  return v === 'center' ? 'middle' : v === 'bottom' ? 'bottom' : undefined;
}

export type CellSide = 'top' | 'bottom' | 'left' | 'right';
// The leading and trailing sides are w:left/w:right, or w:start/w:end as the
// strict schema and LibreOffice name them.
export const sideEl = (el: Element | null, name: string): Element | null =>
  fc(el, name) ?? (name === 'left' ? fc(el, 'start') : name === 'right' ? fc(el, 'end') : null);
// A band's own edges (top/bottom of a row band, left/right of a column band) close
// each band row or column; inside the banded region it declares none for, its
// insideH/insideV stands (probed in LibreOffice).
const bandAxis = (el: Element): 'h' | 'v' | null => /^band\dHorz$/.test(el.getAttributeNS(W, 'type') ?? '') ? 'h'
  : /^band\dVert$/.test(el.getAttributeNS(W, 'type') ?? '') ? 'v' : null;

/** One side of a cell: the table's borders, each area over them, then the cell's own. An edge
 *  of the box a layer covers takes that layer's outer side, anything inside it its
 *  insideH/insideV. `value` as docxBorderAttr has it, `from` the element that says it. */
export function cellBorderSide(tableEls: (Element | null)[], table: GridBox, areas: CondArea[], own: Element | null, box: GridBox, side: CellSide): { value: string | null | undefined; from: Element | null } {
  const layers: { els: (Element | null)[]; box: GridBox; band?: 'h' | 'v' | null }[] = [
    { els: tableEls, box: table },
    ...areas.map((a) => ({ els: [fc(fc(a.el, 'tcPr'), 'tcBorders')], box: a.box, band: bandAxis(a.el) })),
    { els: [own], box },
  ];
  let value: string | null | undefined, from: Element | null = null;
  for (const layer of layers) {
    const name = areaSide(layer.box, box, side);
    const edge = layer.band === (side === 'top' || side === 'bottom' ? 'h' : 'v') && name !== side;
    for (const el of layer.els) {
      const edgeEl = edge ? sideEl(el, side) : null, said = docxBorderAttr(edgeEl);
      const got = said ?? docxBorderAttr(sideEl(el, name));
      if (got !== undefined) { value = got; from = said != null ? edgeEl : sideEl(el, name); break; }
    }
  }
  return { value, from };
}

// A w:tblCellMar / w:tcMar's four sides in cm, taking the first element that declares
// each. w:type="nil" is an explicit zero; a side nobody declares comes back null.
// Hundredth-cm: a twip is 0.0018cm, so an authored round2 value reads back exactly.
export function cellMarginsCm(els: (Element | null)[]): (number | null)[] {
  return [['top'], ['right', 'end'], ['bottom'], ['left', 'start']].map((names) => {
    for (const el of els) {
      for (const name of names) {
        const s = el && fc(el, name);
        if (!s) continue;
        if (s.getAttributeNS(W, 'type') === 'nil') return 0;
        const w = intAttr(s, W, 'w');
        if (w != null) return round2(twipToCm(w));
      }
    }
    return null;
  });
}

/** The areas a cell takes its margins from: Word gives a first column's to its whole rows. */
export function marginAreas(areas: CondArea[], cell: GridBox, at: (cell: GridBox) => CondArea[]): CondArea[] {
  const is = (a: CondArea, re: RegExp) => re.test(a.el.getAttributeNS(W, 'type') ?? '');
  const first = cell.col > 0 && at({ ...cell, col: 0, colEnd: 1 }).find((a) => is(a, /^firstCol$/));
  if (!first) return areas;
  const over = areas.findIndex((a) => is(a, /Row$|Cell$/));
  return over < 0 ? [...areas, first] : [...areas.slice(0, over), first, ...areas.slice(over)];
}

/** Whether a table style gives a row an on/off property (w:cantSplit, w:tblHeader): its last
 *  area over whole rows that says so, else the style itself. */
export function styleRowFlag(name: string, areas: CondArea[], style: Element | null): boolean {
  const el = [...areas.filter((a) => /Row$|Horz$/.test(a.el.getAttributeNS(W, 'type') ?? '')).map((a) => fc(fc(a.el, 'trPr'), name)).reverse(), style].find(Boolean);
  return !!el && !/^(?:0|false|off)$/.test(wVal(el) ?? '');
}

/** The margins a cell has over its table's (even those the table states itself), by side:
 *  its own, else the last area's that has one, else its style's w:tcMar. */
export const cellOwnMargins = (own: Element | null, areas: CondArea[], style: Element | null): (number | null)[] =>
  cellMarginsCm([own, ...areas.map((a) => fc(fc(a.el, 'tcPr'), 'tcMar')).reverse(), style]);
