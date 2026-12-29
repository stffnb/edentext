// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Node as PMNode } from '@tiptap/pm/model';
import { headerRowCount } from '../../utils/headerRows';
import { CELL_PAD_VARS, DEFAULT_CELL_PADDING, parseCellPadding } from './tableCellPadding';
import { setSideMargins } from './webColumn';
import { PX_PER_CM } from '../../storage/pageMargins';
import type { EditorView, ViewMutationRecord } from '@tiptap/pm/view';
import { Selection, TextSelection } from '@tiptap/pm/state';
import { CellSelection, nextCell } from '@tiptap/pm/tables';

// Custom table node view: <colgroup> uses percentage widths and the table stays at
// width:100%, so it's always full text width (matching the export) and responsive
// to margin/orientation. `colwidth` cell attrs are proportional weights (null=equal).

// Expand the first row's cells into a per-column weight array, honouring colspan.
// A cell with colspan k contributes k entries (its colwidth slice, or nulls).
export function columnWeightsFromRow(row: PMNode | null | undefined): (number | null)[] {
  const weights: (number | null)[] = [];
  if (!row) return weights;
  for (let i = 0; i < row.childCount; i++) {
    const cell = row.child(i);
    const colspan = (cell.attrs.colspan as number) ?? 1;
    const colwidth = cell.attrs.colwidth as number[] | null;
    for (let j = 0; j < colspan; j++) {
      const w = colwidth && colwidth[j] ? colwidth[j] : null;
      weights.push(w);
    }
  }
  return weights;
}

// Convert column weights into percentages that sum to 100. All-null → equal
// columns; otherwise null entries take the average present weight so they render
// as "normal" columns until the user resizes them (after which all are explicit).
export function columnPercents(weights: (number | null)[]): number[] {
  const n = weights.length;
  if (n === 0) return [];
  const present = weights.filter((w): w is number => w != null && w > 0);
  if (present.length === 0) return weights.map(() => 100 / n);
  const avg = present.reduce((a, b) => a + b, 0) / present.length;
  const filled = weights.map((w) => (w != null && w > 0 ? w : avg));
  const total = filled.reduce((a, b) => a + b, 0);
  return filled.map((w) => (w / total) * 100);
}

// Whether the table at the selection draws its columns right to left (its own `dir`,
// else the page's): what a control naming a physical side has to mirror by.
export function selectionTableRtl(view: EditorView, pos = view.state.selection.from): boolean {
  const at = view.domAtPos(pos).node;
  const table = (at instanceof Element ? at : at.parentElement)?.closest('table');
  return !!table && getComputedStyle(table).direction === 'rtl';
}

// A cell's margins are stored top, right, bottom, left, the sides being the grid's: the
// index a field naming a drawn side reads and writes.
export function cellSideIndex(view: EditorView, i: number): number {
  return i % 2 === 1 && selectionTableRtl(view) ? 4 - i : i;
}

// The table's own margins (cm) go on the wrapper; the table stays 100% of it, so a
// dragged outer edge (tableColumnResize.ts) narrows the table without touching layout.
function applyMargins(node: PMNode, wrapper: HTMLElement): void {
  const ml = (node.attrs.marginLeft as number) || 0;
  const mr = (node.attrs.marginRight as number) || 0;
  const mt = (node.attrs.marginTop as number) || 0;
  const mb = (node.attrs.marginBottom as number) || 0;
  // Always written: .tableWrapper's own `margin: 0` would otherwise beat the section
  // inset editor.css puts on a top-level block.
  setSideMargins(wrapper, ml * PX_PER_CM, mr * PX_PER_CM, [`calc(var(--sec-inset-left, 0px) + ${ml}cm)`, `calc(var(--sec-inset-right, 0px) + ${mr}cm)`]);
  wrapper.style.marginBottom = mb ? `${mb}cm` : '';
  // Space above rides --space-before so editor.css can add it to the block above
  // instead of collapsing against it (storage/spacingModel.ts).
  if (mt) wrapper.style.setProperty('--space-before', `${mt}cm`);
  else wrapper.style.removeProperty('--space-before');
}

// The node view never calls the node's renderHTML, so the table-style hook the generated
// CSS keys on has to be set here too (the static path emits it in tableStyle.ts).
function applyTableStyleAttr(node: PMNode, table: HTMLElement): void {
  const name = node.attrs.tableStyle as string | null;
  if (name) table.dataset.tableStyle = name;
  else delete table.dataset.tableStyle;
  const look = node.attrs.tableLook as string | null;
  if (look != null) table.dataset.tableLook = look;
  else delete table.dataset.tableLook;
  const label = node.attrs.altTitle || node.attrs.altText;
  if (label) table.setAttribute('aria-label', String(label));
  else table.removeAttribute('aria-label');
  // pageBreaks.ts reads this to keep the table whole (ODF style:may-break-between-rows).
  if (node.attrs.keepRows === true) table.dataset.keepRows = 'true';
  else delete table.dataset.keepRows;
  if (node.attrs.keepNext === true) table.dataset.keepNext = 'true';
  else delete table.dataset.keepNext;
  // A continuation (joinPrev) repeats its first part's rows instead, as copies (columnsFlow.ts).
  const header = node.attrs.joinPrev ? 0 : headerRowCount(node.attrs.repeatHeader, node.childCount);
  if (header) table.dataset.repeatHeader = String(header);
  else delete table.dataset.repeatHeader;
  // A section can open with a table, so it carries the two flags a paragraph does.
  if (node.attrs.breakBefore === 'page') table.dataset.pageBreakBefore = 'page';
  else delete table.dataset.pageBreakBefore;
  if (node.attrs.sectionBreak === true) table.dataset.sectionBreak = 'true';
  else delete table.dataset.sectionBreak;
  // The columns' own direction where it is not the page's; editor.css mirrors by it.
  const dir = node.attrs.dir as string | null;
  if (dir === 'rtl' || dir === 'ltr') table.setAttribute('dir', dir);
  else table.removeAttribute('dir');
}

// Also bypassed by the node view: the cell margins editor.css reads off the table.
function applyCellPadding(node: PMNode, table: HTMLElement): void {
  const p = parseCellPadding(node.attrs.cellPadding);
  CELL_PAD_VARS.forEach((v, i) => {
    if (p) table.style.setProperty(v, `${p[i]}cm`);
    else table.style.removeProperty(v);
  });
}

// Fixed layout gives a table no min-content: without a floor, a float leaving no room
// squeezes the wrapper to zero width, a letter per line, instead of it starting below.
// Each column keeps its padding and an em of text; editor.css caps it at the column.
function applyFloor(node: PMNode, wrapper: HTMLElement): void {
  const p = parseCellPadding(node.attrs.cellPadding) ?? DEFAULT_CELL_PADDING;
  const cols = columnWeightsFromRow(node.firstChild).length || 1;
  wrapper.style.setProperty('--table-floor', `calc(${(cols * (p[1] + p[3])).toFixed(3)}cm + ${cols}em)`);
}

// Columns that already stand at their widths are left alone: every <col> put in restyles
// the table for its `:has()` rules, and a view updates for a changed decoration too.
// `drawn` is the width as the browser spells it, which a resize drag's poke changes.
const builtCols = new WeakMap<HTMLElement, { asked: string[]; drawn: string[] }>();
function buildColgroup(node: PMNode, colgroup: HTMLElement): void {
  const asked = columnPercents(columnWeightsFromRow(node.firstChild)).map((p) => `${p}%`);
  const built = builtCols.get(colgroup);
  const cols = colgroup.children;
  if (built && cols.length === asked.length && asked.every((w, i) => built.asked[i] === w && (cols[i] as HTMLElement).style.width === built.drawn[i])) return;
  while (colgroup.firstChild) colgroup.removeChild(colgroup.firstChild);
  const drawn = asked.map((w) => {
    const col = document.createElement('col');
    col.style.width = w;
    colgroup.appendChild(col);
    return col.style.width;
  });
  builtCols.set(colgroup, { asked, drawn });
  // The same columns per column, for a table whose rows are drawn as flex rows in columns
  // (editor.css).
  const table = colgroup.parentElement;
  drawn.forEach((w, i) => table?.style.setProperty(`--col-${i + 1}`, w || 'auto'));
}

export class TableView {
  node: PMNode;
  cellMinWidth: number;
  dom: HTMLElement;
  table: HTMLTableElement;
  colgroup: HTMLElement;
  contentDOM: HTMLElement;

  constructor(node: PMNode, cellMinWidth: number) {
    this.node = node;
    this.cellMinWidth = cellMinWidth;
    this.dom = document.createElement('div');
    this.dom.className = 'tableWrapper';
    applyMargins(node, this.dom);
    applyFloor(node, this.dom);
    this.table = this.dom.appendChild(document.createElement('table'));
    // Percentage columns are authoritative only under fixed layout; the actual
    // table-layout/border-collapse come from editor.css. width:100% keeps the
    // table the full text width regardless of the stored weights.
    this.table.style.width = '100%';
    applyTableStyleAttr(node, this.table);
    applyCellPadding(node, this.table);
    this.colgroup = this.table.appendChild(document.createElement('colgroup'));
    buildColgroup(node, this.colgroup);
    this.contentDOM = this.table.appendChild(document.createElement('tbody'));
  }

  update(node: PMNode): boolean {
    if (node.type !== this.node.type) return false;
    this.node = node;
    applyMargins(node, this.dom);
    applyFloor(node, this.dom);
    applyTableStyleAttr(node, this.table);
    applyCellPadding(node, this.table);
    buildColgroup(node, this.colgroup);
    return true;
  }

  // The chrome's own changes pass: attributes (the resize plugin's <col> pokes) and the
  // colgroup's rebuilt cols. Anything else there, such as a letter the browser typed into
  // the wrapper, goes to ProseMirror, which redraws the table without it.
  ignoreMutation(mutation: ViewMutationRecord): boolean {
    const target = mutation.target as Node;
    if (mutation.type === 'selection' || !this.dom.contains(target) || this.contentDOM.contains(target)) return false;
    return mutation.type === 'attributes' || (mutation.type === 'childList' && target === this.colgroup);
  }
}

// The cell the caret leaves on the side the reader sees: it stands at that end of its
// line, in the cell's last block where that side is where the text runs to, else its first.
function cellLeftAt(view: EditorView, side: 'left' | 'right'): number | null {
  const sel = view.state.selection;
  if (!(sel instanceof TextSelection) || !view.endOfTextblock(side)) return null;
  const { $head } = sel;
  const at = view.domAtPos($head.pos).node;
  const block = at instanceof Element ? at : at.parentElement;
  const forward = (side === 'left') === (!!block && getComputedStyle(block).direction === 'rtl');
  for (let d = $head.depth - 1; d >= 0; d--) {
    const parent = $head.node(d);
    if ((forward ? $head.indexAfter(d) : $head.index(d)) !== (forward ? parent.childCount : 0)) return null;
    const role = parent.type.spec.tableRole;
    if (role === 'cell' || role === 'header_cell') return $head.before(d);
  }
  return null;
}

// Left and right arrow at a cell's edge: the caret (or, extending, the cell selection) goes
// to the cell drawn on that side, whichever way the table's columns and the text run.
export function tableArrow(view: EditorView, side: 'left' | 'right', extend: boolean): boolean {
  const { state } = view;
  const sel = state.selection;
  const cells = sel instanceof CellSelection ? sel : null;
  const cellPos = cells ? cells.$headCell.pos : cellLeftAt(view, side);
  if (cellPos == null) return false;
  const step = (side === 'left') === selectionTableRtl(view, cellPos + 1) ? 1 : -1;
  const $cell = state.doc.resolve(cellPos);
  if (extend) {
    const $head = nextCell($cell, 'horiz', step);
    // No cell on that side: selected cells stay, and a mirrored table's caret does not
    // fall through to a handler extending the other way.
    if (!$head) return !!cells || step !== (side === 'left' ? -1 : 1);
    view.dispatch(state.tr.setSelection(new CellSelection(cells ? cells.$anchorCell : $cell, $head)).scrollIntoView());
    return true;
  }
  const out = cells ? $cell : state.doc.resolve(step > 0 ? cellPos + $cell.nodeAfter!.nodeSize : cellPos);
  view.dispatch(state.tr.setSelection(Selection.near(out, step)).scrollIntoView());
  return true;
}
