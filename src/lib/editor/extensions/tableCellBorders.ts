// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import type { CommandProps } from '@tiptap/core';
import type { EditorState } from '@tiptap/pm/state';
import { TableMap } from '@tiptap/pm/tables';
import { selectedRect, isInTable, onCellsAll } from './tableSelection';
import { wholeState } from './tableParts';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';
import { blockDecorations, type BlockDeco } from '../blockDecorations';
import { inlineEdit } from '../changedRanges';
import { columnPercents, columnWeightsFromRow } from './tableView';

// Per-side border attrs (`borderTop/Right/Bottom/Left`) on table cells: `null` = the
// table default (0.5pt solid black), `'none'` = no border, else the canonical
// `'<W>pt <line> #RRGGBB'`, W the total width as in fo:border and CSS. Round-trips to
// ODF fo:border-* and DOCX w:tcBorders.

export const DEFAULT_BORDER_WIDTH_PT = 0.5;
export const DEFAULT_BORDER_COLOR = '#000000';

export type BorderPreset =
  | 'all' | 'outer' | 'inner' | 'innerH' | 'innerV'
  | 'top' | 'bottom' | 'left' | 'right';
// The line styles both formats and CSS share; LibreOffice draws its others alike.
export const BORDER_LINES = ['solid', 'double', 'dotted', 'dashed'] as const;
export type BorderLine = (typeof BORDER_LINES)[number];
// null = no border ('none'). line absent = solid.
export type BorderSpec = { widthPt: number; color: string; line?: BorderLine } | null;

// An ODF/CSS border style keyword's line: dash variants are dashed, the 3D kinds solid.
export function borderLineOf(style: string | null | undefined): BorderLine {
  return style === 'double' || style === 'dotted' ? style : style?.includes('dash') ? 'dashed' : 'solid';
}

// The canonical value of one drawn side.
export function borderValue(widthPt: number, color: string, line: BorderLine = 'solid'): string {
  return `${Math.round(widthPt * 100) / 100}pt ${line} ${color.toUpperCase()}`;
}

export const BORDER_SIDES = ['borderTop', 'borderRight', 'borderBottom', 'borderLeft'] as const;
// A cell's diagonal lines, from its top left to its bottom right (`diagonalDown`, ODF
// `style:diagonal-tl-br`, DOCX `w:tl2br`) and from its bottom left to its top right.
// The same values as a side; null = no line.
export const DIAGONALS = ['diagonalDown', 'diagonalUp'] as const;
export type Diagonal = (typeof DIAGONALS)[number];

// The cell's background drawing its diagonals: an SVG stretched over the cell, whose
// stroke keeps its width (`non-scaling-stroke`) however the cell is shaped.
// `black` recolours a plain black line: the allBlack theme's light copy (autoDiagonal).
export function diagonalBackground(down: string | null | undefined, up: string | null | undefined, black?: string): string | null {
  const line = (value: string | null | undefined, y1: number, y2: number) => {
    const parsed = parseBorderAttr(value);
    if (!parsed || parsed === 'none') return '';
    const b = black && parsed.color === DEFAULT_BORDER_COLOR ? { ...parsed, color: black } : parsed;
    const dash = b.line === 'dashed' ? ` stroke-dasharray='${3 * paintedPx(b)} ${2 * paintedPx(b)}'` : b.line === 'dotted' ? ` stroke-dasharray='${paintedPx(b)}'` : '';
    return `<line x1='0' y1='${y1}' x2='100' y2='${y2}' stroke='${b.color}' stroke-width='${paintedPx(b)}'${dash} vector-effect='non-scaling-stroke'/>`;
  };
  const lines = line(down, 0, 100) + line(up, 100, 0);
  if (!lines) return null;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100' preserveAspectRatio='none'>${lines}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export type BorderSide = (typeof BORDER_SIDES)[number];

// The allBlack theme's page text colour (global.css), which a plain black line takes there.
// An SVG background reaches no custom property, so a black diagonal comes in a light copy
// too, as `--diag-auto`, which only that theme draws (editor.css). A decoration: never saved.
export const AUTO_LINE_ON_DARK = '#E6EDF3';
export function autoDiagonal(down: string | null | undefined, up: string | null | undefined): string | null {
  const black = (v: string | null | undefined) => { const b = parseBorderAttr(v); return !!b && b !== 'none' && b.color === DEFAULT_BORDER_COLOR; };
  return black(down) || black(up) ? diagonalBackground(down, up, AUTO_LINE_ON_DARK) : null;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tableCellBorders: {
      setTableBorders: (preset: BorderPreset, spec: BorderSpec) => ReturnType;
      /** Sets (spec) or clears (null) one diagonal line in every selected cell. */
      setCellDiagonal: (diagonal: Diagonal, spec: BorderSpec) => ReturnType;
    };
  }
}

// Canonical attr value for a spec; the editor default collapses to null.
export function borderAttrValue(spec: BorderSpec): string | null {
  if (!spec) return 'none';
  const w = Math.round(spec.widthPt * 100) / 100;
  const color = spec.color.toUpperCase();
  const line = spec.line ?? 'solid';
  if (w === DEFAULT_BORDER_WIDTH_PT && color === DEFAULT_BORDER_COLOR && line === 'solid') return null;
  return borderValue(w, color, line);
}

// null = table default, 'none' = no border, else width/color/line of a custom border.
export function parseBorderAttr(
  value: string | null | undefined,
): { widthPt: number; color: string; line: BorderLine } | 'none' | null {
  if (value == null) return null;
  if (value === 'none') return 'none';
  const m = /^([\d.]+)pt (solid|double|dotted|dashed) (#[0-9A-Fa-f]{6})$/.exec(value);
  if (!m) return null;
  return { widthPt: parseFloat(m[1]), color: m[3].toUpperCase(), line: m[2] as BorderLine };
}

// Whole pixels a side paints: at least 1, and 3 for a double line, which a browser
// draws as one solid stroke below that.
function paintedPx(b: { widthPt: number; line: BorderLine }): number {
  return Math.max(b.line === 'double' ? 3 : 1, Math.round((b.widthPt * 96) / 72));
}

// CSS value for a side. The default 0.5pt renders as 1px (editor.css); custom widths
// scale the same way (pt → px, min 1px so thin lines stay crisp).
export function cssBorder(value: string): string | null {
  const b = parseBorderAttr(value);
  if (b === null) return null;
  if (b === 'none') return 'none';
  return `${paintedPx(b)}px ${b.line} ${b.color}`;
}

export type RuleSide = 'borderTop' | 'borderRight' | 'borderBottom' | 'borderLeft';
export const RULE_SIDES: readonly RuleSide[] = ['borderTop', 'borderRight', 'borderBottom', 'borderLeft'];

/** A block's gaps to its rules in pt, top, right, bottom, left: one figure for all, or the
 *  four as text (`'1 4 1 4'`) where they differ. */
export function borderPads(value: unknown): number[] {
  const parts = String(value ?? '').trim().split(/\s+/).map(Number);
  const pads = parts.length === 4 ? parts : Array<number>(4).fill(parts[0]);
  return pads.map((p) => (p > 0 && Number.isFinite(p) ? p : 0));
}
export const padOn = (value: unknown, side: RuleSide): number => borderPads(value)[RULE_SIDES.indexOf(side)];

/** The gaps of the ruled sides as one value; a side without a rule has none of its own. */
export function packPads(pads: Partial<Record<RuleSide, number>>): number | string | null {
  const own = Object.values(pads), widest = Math.max(0, ...own);
  if (!widest) return null;
  return own.every((p) => p === widest) ? widest : RULE_SIDES.map((s) => pads[s] ?? widest).join(' ');
}

/** The px a rule is painted with, none for no rule. */
export function paintedRulePx(value: string | null | undefined): number {
  const b = parseBorderAttr(value);
  return b && b !== 'none' ? paintedPx(b) : 0;
}

// What the painted border costs the row beyond the width the file declares: Chromium
// floors every border to a whole pixel, LibreOffice reserves the declared width (a
// 0.05pt hairline is next to nothing). editor.css takes it off the cell's padding.
export function borderOvershootPx(value: string): number {
  const b = parseBorderAttr(value);
  if (b === null || b === 'none') return 0;
  const declared = (b.widthPt * 96) / 72;
  return Math.round((paintedPx(b) - declared) * 1000) / 1000;
}

// The gap between a paragraph's rule and its text, less what the painted rule takes beyond
// its declared width, so a ruled block is as tall as the file lays it out.
export function rulePad(padPt: number, rule: string | null | undefined): string {
  const over = rule ? borderOvershootPx(rule) : 0;
  return over > 0 ? `max(0px, calc(${padPt}pt - ${over}px))` : `${padPt}pt`;
}

// A row edge as LibreOffice spaces it, in either format: every cell of a row sits below the
// widest line along its top edge and above the widest along its bottom (probed: one cell's
// 3pt top lowers its neighbours' text 0.88mm). A collapsed CSS cell takes half its own line.
const paintedOf = (v: string | null | undefined) => {
  const b = parseBorderAttr(v);
  return b === 'none' ? 0 : b ? paintedPx(b) : 1;
};
const overOf = (v: string | null | undefined) => (v == null ? 1 - 2 / 3 : borderOvershootPx(v));
const declaredOf = (v: string | null | undefined) => {
  const b = parseBorderAttr(v);
  return b === 'none' ? 0 : b ? b.widthPt : DEFAULT_BORDER_WIDTH_PT;
};
// What the painted lines take off the sides of each cell's text, in px. A fixed-layout table
// keeps its outer lines whole inside its width and shares the rest among the columns, while a
// word processor lays the grid over the whole width and lets no line take room from the text.
// Only where editor.css's half pixel per drawn side misses that by a quarter pixel or more.
function sideTrims(table: PMNode, map: TableMap): (offset: number, rect: { left: number; top: number; right: number; bottom: number }) => string {
  const cellAt = (row: number, col: number) => (col < 0 || col >= map.width ? null : table.nodeAt(map.map[row * map.width + col]));
  const line = (row: number, at: number) => {
    const before = cellAt(row, at - 1), after = cellAt(row, at);
    return Math.max(before ? paintedOf(before.attrs.borderRight) : 0, after ? paintedOf(after.attrs.borderLeft) : 0);
  };
  const widest = (at: number, from: number, to: number) => {
    let px = 0;
    for (let row = from; row < to; row++) px = Math.max(px, line(row, at));
    return px / 2;
  };
  const outerL = widest(0, 0, map.height), outerR = widest(map.width, 0, map.height);
  const starts = [0];
  for (const p of columnPercents(columnWeightsFromRow(table.firstChild))) starts.push(starts[starts.length - 1] + p / 100);
  return (offset, rect) => {
    const { borderLeft, borderRight } = table.nodeAt(offset)!.attrs;
    const left = widest(rect.left, rect.top, rect.bottom) + outerL - (starts[rect.left] ?? 0) * (outerL + outerR);
    const right = widest(rect.right, rect.top, rect.bottom) + outerR - (1 - (starts[rect.right] ?? 1)) * (outerL + outerR);
    const assumed = (borderLeft === 'none' ? 0 : 0.5) + (borderRight === 'none' ? 0 : 0.5);
    if (Math.abs(left + right - assumed) < 0.25) return '';
    return `--cell-trim-l: ${Math.round(left * 100) / 100}px; --cell-trim-r: ${Math.round(right * 100) / 100}px; --cell-line-r: ${paintedOf(borderRight)}px`;
  };
}
function rowEdges(block: PMNode): BlockDeco[] {
  const decos: BlockDeco[] = [];
  const edges = (table: PMNode, pos: number) => {
    if (table.type.spec.tableRole !== 'table') return true;
    const map = TableMap.get(table);
    const cellAt = (row: number, col: number) => (row < 0 || row >= map.height ? null : map.map[row * map.width + col]);
    // The collapsed line per grid line and column: the wider of the two facing sides.
    const seg = (line: number, col: number): { px: number; attr: string | null } | null => {
      const above = cellAt(line - 1, col), below = cellAt(line, col);
      if (above != null && above === below) return null;
      const a = above != null ? table.nodeAt(above)?.attrs.borderBottom ?? null : undefined;
      const b = below != null ? table.nodeAt(below)?.attrs.borderTop ?? null : undefined;
      const pa = a === undefined ? -1 : paintedOf(a), pb = b === undefined ? -1 : paintedOf(b);
      // Of two lines painted alike, the wider declared one is the line the row reserves.
      const wider = pa === pb && a !== undefined && b !== undefined && declaredOf(a) > declaredOf(b);
      return pa > pb || wider ? { px: pa, attr: a ?? null } : { px: pb, attr: b ?? null };
    };
    const widest = Array.from({ length: map.height + 1 }, (_, line) => {
      let best: { px: number; attr: string | null } | null = null;
      for (let col = 0; col < map.width; col++) {
        const s = seg(line, col);
        if (s && (!best || s.px > best.px)) best = s;
      }
      return best;
    });
    const seen = new Set<number>();
    const trims = sideTrims(table, map);
    map.map.forEach((offset) => {
      if (seen.has(offset)) return;
      seen.add(offset);
      const cell = table.nodeAt(offset)!;
      const rect = map.findCell(offset);
      const trim = trims(offset, rect);
      if (trim) decos.push({ from: pos + 1 + offset, to: pos + 1 + offset + cell.nodeSize, attrs: { style: trim } });
      const diag = autoDiagonal(cell.attrs.diagonalDown, cell.attrs.diagonalUp);
      if (diag) decos.push({ from: pos + 1 + offset, to: pos + 1 + offset + cell.nodeSize, attrs: { style: `--diag-auto: ${diag}` } });
      const row = table.child(rect.top);
      if (row.attrs.fixedHeight) return;
      const own = (line: number) => Array.from({ length: rect.right - rect.left }, (_, k) => seg(line, rect.left + k))
        .reduce<{ px: number; attr: string | null } | null>((w, s) => (s && (!w || s.px > w.px) ? s : w), null);
      const topMax = widest[rect.top], bottomMax = widest[rect.bottom];
      const t = topMax ? (topMax.px - (own(rect.top)?.px ?? 0)) / 2 : 0;
      // The line under the cell may be the next row's top: its excess is this cell's to take.
      const ownB = own(rect.bottom);
      const overB = overOf(ownB ? ownB.attr : cell.attrs.borderBottom);
      const pxB = Math.max(0, ownB?.px ?? 0);
      const b = bottomMax && bottomMax.px > pxB ? (bottomMax.px - pxB) / 2 + overB - overOf(bottomMax.attr) : 0;
      const r3 = (n: number) => Math.round(Math.max(0, n) * 1000) / 1000;
      const lineOver = r3(overB) !== r3(overOf(cell.attrs.borderBottom)) ? `; --border-over: ${r3(overB)}px` : '';
      // The table's top line reserves its declared width, not the painted pixels.
      const over = rect.top === 0 && topMax ? Math.round(overOf(topMax.attr) * 1000) / 1000 : 0;
      if (t <= 0 && b <= 0 && !over && !lineOver) return;
      decos.push({ from: pos + 1 + offset, to: pos + 1 + offset + cell.nodeSize,
        attrs: { style: `--edge-pad-t: ${r3(t)}px; --edge-pad-b: ${r3(b)}px${over ? `; --edge-over-t: ${over}px` : ''}${lineOver}` } });
    });
    return true;
  };
  edges(block, 0);
  block.descendants((node, pos) => edges(node, pos + 1));
  return decos;
}
const rowEdgesOf = new WeakMap<PMNode, BlockDeco[]>();
const rowEdgeDecorations = (doc: PMNode): DecorationSet => DecorationSet.create(doc, blockDecorations(doc, rowEdgesOf, rowEdges));
/** The styles those decorations give each cell, a table's inside a cell after it, for the print page. */
export function cellEdgeStyles(doc: PMNode): string[] {
  const styles = new Map<number, string[]>(), out: string[] = [];
  doc.forEach((block, pos) => {
    for (const { from, attrs } of rowEdges(block)) styles.set(pos + from, [...(styles.get(pos + from) ?? []), attrs.style]);
  });
  doc.descendants((node, pos) => { if (/^table(Cell|Header)$/.test(node.type.name)) out.push((styles.get(pos) ?? []).join('; ')); });
  return out;
}
const rowEdgeKey = new PluginKey<DecorationSet>('tableRowEdges');

const SIDE_META: Record<BorderSide, { data: string; css: string }> = {
  borderTop: { data: 'data-border-top', css: 'border-top' },
  borderRight: { data: 'data-border-right', css: 'border-right' },
  borderBottom: { data: 'data-border-bottom', css: 'border-bottom' },
  borderLeft: { data: 'data-border-left', css: 'border-left' },
};

// Walks every boundary a preset targets in the selected rect, reporting both facing
// (cellPos, side) pairs — writing both is what keeps collapsed borders from disagreeing.
// A pos is null at the table edge; boundaries inside a merged cell are skipped.
function forEachBoundary(
  rect: ReturnType<typeof selectedRect>,
  preset: BorderPreset,
  cb: (aPos: number | null, aSide: BorderSide, bPos: number | null, bSide: BorderSide) => void,
): void {
  const { map } = rect;
  const wants = {
    topEdge: preset === 'all' || preset === 'outer' || preset === 'top',
    bottomEdge: preset === 'all' || preset === 'outer' || preset === 'bottom',
    leftEdge: preset === 'all' || preset === 'outer' || preset === 'left',
    rightEdge: preset === 'all' || preset === 'outer' || preset === 'right',
    innerH: preset === 'all' || preset === 'inner' || preset === 'innerH',
    innerV: preset === 'all' || preset === 'inner' || preset === 'innerV',
  };

  // Horizontal boundaries: grid line y separates row y-1 (above) from row y (below).
  for (let y = rect.top; y <= rect.bottom; y++) {
    const isTop = y === rect.top;
    const isBottom = y === rect.bottom;
    if (isTop && !wants.topEdge) continue;
    if (isBottom && !wants.bottomEdge) continue;
    if (!isTop && !isBottom && !wants.innerH) continue;
    for (let x = rect.left; x < rect.right; x++) {
      const below = y < map.height ? map.map[y * map.width + x] : null;
      const above = y > 0 ? map.map[(y - 1) * map.width + x] : null;
      if (above === below) continue; // grid line runs inside a merged cell
      cb(above, 'borderBottom', below, 'borderTop');
    }
  }
  // Vertical boundaries: grid line x separates column x-1 (left) from column x (right).
  for (let x = rect.left; x <= rect.right; x++) {
    const isLeft = x === rect.left;
    const isRight = x === rect.right;
    if (isLeft && !wants.leftEdge) continue;
    if (isRight && !wants.rightEdge) continue;
    if (!isLeft && !isRight && !wants.innerV) continue;
    for (let y = rect.top; y < rect.bottom; y++) {
      const right = x < map.width ? map.map[y * map.width + x] : null;
      const left = x > 0 ? map.map[y * map.width + (x - 1)] : null;
      if (left === right) continue;
      cb(left, 'borderRight', right, 'borderLeft');
    }
  }
}

export function setTableBorders(preset: BorderPreset, spec: BorderSpec) {
  return ({ state, tr, dispatch }: CommandProps): boolean => {
    if (!isInTable(state)) return false;
    if (!dispatch) return true;

    const rect = selectedRect(state);
    const value = borderAttrValue(spec);

    // pos (relative to tableStart) → attr changes, deduped across grid slots of a span.
    const changes = new Map<number, Record<string, string | null>>();
    const set = (pos: number | null, side: BorderSide) => {
      if (pos == null) return;
      const c = changes.get(pos) ?? {};
      c[side] = value;
      changes.set(pos, c);
    };
    forEachBoundary(rect, preset, (aPos, aSide, bPos, bSide) => {
      set(aPos, aSide);
      set(bPos, bSide);
    });

    // setNodeMarkup doesn't shift positions, so all cell positions stay valid.
    for (const [pos, attrs] of changes) {
      const cell = tr.doc.nodeAt(rect.tableStart + pos);
      if (!cell) continue;
      tr.setNodeMarkup(rect.tableStart + pos, undefined, { ...cell.attrs, ...attrs });
    }
    dispatch(tr);
    return true;
  };
}

export function setCellDiagonal(diagonal: Diagonal, spec: BorderSpec) {
  return ({ state, tr, dispatch }: CommandProps): boolean => {
    if (!isInTable(state)) return false;
    if (!dispatch) return true;
    const rect = selectedRect(state);
    const value = spec ? borderValue(spec.widthPt, spec.color, spec.line) : null;
    for (const pos of new Set(rect.map.cellsInRect(rect))) {
      const cell = tr.doc.nodeAt(rect.tableStart + pos);
      if (cell && cell.attrs[diagonal] !== value) tr.setNodeAttribute(rect.tableStart + pos, diagonal, value);
    }
    dispatch(tr);
    return true;
  };
}

/** The diagonal lines of the selection's first cell; null outside a table. */
export function cellDiagonals(state: EditorState): Record<Diagonal, string | null> | null {
  if (!isInTable(state)) return null;
  const rect = selectedRect(state);
  const cell = state.doc.nodeAt(rect.tableStart + rect.map.cellsInRect(rect)[0]);
  return { diagonalDown: cell?.attrs.diagonalDown ?? null, diagonalUp: cell?.attrs.diagonalUp ?? null };
}

export const BORDER_PRESETS: BorderPreset[] = [
  'all', 'outer', 'inner', 'innerH', 'innerV', 'top', 'bottom', 'left', 'right',
];

// What a boundary renders: the collapse winner of its two facing cell sides
// (a border beats 'none', wider beats narrower; attr null = the table default).
type EffectiveBorder = { widthPt: number; color: string; line: BorderLine } | 'none';

// Active states for the picker: a preset is active when every boundary it targets renders
// exactly the pen border (width + color), so the default thin pen lights up a fresh table
// and a thicker pen turns it off. 'none' = borderless region; null outside a table.
export function activeBorderPresets(
  current: EditorState,
  spec: Exclude<BorderSpec, null>,
): Record<BorderPreset | 'none', boolean> | null {
  const state = wholeState(current);
  if (!isInTable(state)) return null;
  const rect = selectedRect(state);

  const sideEff = (pos: number | null, side: BorderSide): EffectiveBorder | null => {
    if (pos == null) return null;
    const b = parseBorderAttr(state.doc.nodeAt(rect.tableStart + pos)?.attrs[side] as string | null);
    return b ?? { widthPt: DEFAULT_BORDER_WIDTH_PT, color: DEFAULT_BORDER_COLOR, line: 'solid' };
  };
  const boundaryEff = (aPos: number | null, aSide: BorderSide, bPos: number | null, bSide: BorderSide): EffectiveBorder => {
    let best: EffectiveBorder = 'none';
    for (const v of [sideEff(aPos, aSide), sideEff(bPos, bSide)]) {
      if (v == null || v === 'none') continue;
      if (best === 'none' || v.widthPt > best.widthPt) best = v;
    }
    return best;
  };
  const matchesPen = (v: EffectiveBorder) =>
    v !== 'none' && Math.abs(v.widthPt - spec.widthPt) < 0.01 && v.color === spec.color.toUpperCase()
    && v.line === (spec.line ?? 'solid');

  const out = {} as Record<BorderPreset | 'none', boolean>;
  for (const preset of BORDER_PRESETS) {
    let n = 0;
    let active = true;
    forEachBoundary(rect, preset, (aPos, aSide, bPos, bSide) => {
      n++;
      if (!matchesPen(boundaryEff(aPos, aSide, bPos, bSide))) active = false;
    });
    out[preset] = n > 0 && active;
  }
  let n = 0;
  let allNone = true;
  forEachBoundary(rect, 'all', (aPos, aSide, bPos, bSide) => {
    n++;
    if (boundaryEff(aPos, aSide, bPos, bSide) !== 'none') allNone = false;
  });
  out.none = n > 0 && allNone;
  return out;
}

export const TableCellBorders = Extension.create({
  name: 'tableCellBorders',

  addGlobalAttributes() {
    return [
      {
        types: ['tableCell', 'tableHeader'],
        attributes: Object.fromEntries(
          BORDER_SIDES.map((side) => [
            side,
            {
              default: null,
              parseHTML: (element: HTMLElement) => element.getAttribute(SIDE_META[side].data),
              renderHTML: (attributes: Record<string, unknown>) => {
                const v = attributes[side] as string | null;
                if (!v) return {};
                const css = cssBorder(v);
                if (!css) return {};
                // Only the bottom one: with border-collapse a boundary draws a single
                // line, so compensating both sides of it would take the excess twice.
                // Always set, since the CSS fallback is the default line's excess.
                // The side borders ride a custom property too: a right-to-left table draws
                // a cell's left on the right (editor.css).
                const style = `${SIDE_META[side].css}: ${css}` +
                  (side === 'borderBottom' ? `; --border-over: ${borderOvershootPx(v)}px`
                    : side === 'borderLeft' ? `; --cell-b-l: ${css}`
                    : side === 'borderRight' ? `; --cell-b-r: ${css}` : '');
                return { [SIDE_META[side].data]: v, style };
              },
            },
          ]),
        ),
      },
      {
        types: ['tableCell', 'tableHeader'],
        attributes: Object.fromEntries(DIAGONALS.map((d) => [d, {
          default: null,
          parseHTML: (element: HTMLElement) => element.getAttribute(`data-${d === 'diagonalDown' ? 'diagonal-down' : 'diagonal-up'}`),
          // Both lines are one background, so the first attr draws them and the second only names itself.
          renderHTML: (attributes: Record<string, unknown>) => {
            const v = attributes[d] as string | null;
            const out: Record<string, string> = v ? { [`data-${d === 'diagonalDown' ? 'diagonal-down' : 'diagonal-up'}`]: v } : {};
            const bg = d === 'diagonalDown' ? diagonalBackground(attributes.diagonalDown as string | null, attributes.diagonalUp as string | null) : null;
            if (bg) out.style = `background-image: ${bg}; background-size: 100% 100%; background-repeat: no-repeat`;
            return out;
          },
        }])),
      },
    ];
  },

  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key: rowEdgeKey,
      state: {
        init: (_c, state) => rowEdgeDecorations(state.doc),
        // The edges follow the cells' borders and the grid, which typing leaves alone.
        apply: (tr, old) => (!tr.docChanged ? old : inlineEdit(tr) ? old.map(tr.mapping, tr.doc) : rowEdgeDecorations(tr.doc)),
      },
      props: { decorations: (state) => rowEdgeKey.getState(state) },
    })];
  },

  addCommands() {
    return onCellsAll({
      setTableBorders: (preset: BorderPreset, spec: BorderSpec) => setTableBorders(preset, spec),
      setCellDiagonal: (diagonal: Diagonal, spec: BorderSpec) => setCellDiagonal(diagonal, spec),
    });
  },
});
