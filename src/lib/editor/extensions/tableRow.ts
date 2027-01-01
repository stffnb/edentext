// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { TableRow } from '@tiptap/extension-table';
import { mergeAttributes } from '@tiptap/core';
import { DOMSerializer, type Node as PMNode } from '@tiptap/pm/model';
import { parseCellPadding } from './tableCellPadding';
import { DEFAULT_BORDER_WIDTH_PT, parseBorderAttr } from './tableCellBorders';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';

// TableRow with a `rowHeight` attr (CSS px @96dpi, two decimals), rendered as a <tr>
// min-height and exported as style:min-row-height (export/odt.ts). null auto-sizes
// to content. The drag interaction lives in tableRowResize.ts; this file owns the attr.
// LibreOffice adds the cells' top and bottom margins to that minimum (probed: 0.594cm
// with 0.049cm margins draws a 0.692cm row), whichever format the height came from.
// A `fixedHeight` row (w:hRule="exact", ODF style:row-height) adds the bottom margin only.

// LibreOffice gives every cell of a row the row's largest top and bottom margin (probed
// in both formats: one cell's 0.35cm top margin lowers its neighbours' text as well).
function rowPads(row: PMNode): [string, string][] {
  const own: number[][] = [];
  let inherits = false;
  row.forEach((cell) => {
    const p = parseCellPadding(cell.attrs.cellPadding);
    if (p) own.push(p);
    else inherits = true;
  });
  if (!own.length) return [];
  const side = (i: number, v: string): [string, string] =>
    [`--row-pad-${v}`, `max(${[...own.map((p) => `${p[i]}cm`), ...(inherits ? [`var(--cell-pad-${v}, 0px)`] : [])].join(',')})`];
  return [side(0, 't'), side(2, 'b')];
}

// A minimum row also adds its top border, an exact one none (probed: 0.5pt adds 0.18mm, 3pt
// 1.06mm a row) — LibreOffice's MinRowHeightInclBorder, which every Word import sets. The
// bottom border counts for the last row only (editor.css, `--row-border-last`).
function rowBorders(row: PMNode): [string, string][] {
  if (!row.attrs.rowHeight || row.attrs.fixedHeight) return [];
  const t = rowTopBorderPt(row), b = rowBorderPt(row, 'borderBottom');
  return [...(t ? [['--row-border-t', `${t}pt`] as [string, string]] : []), ...(b ? [['--row-border-b', `${b}pt`] as [string, string]] : [])];
}
// All of a row's look that its cells decide.
const cellsLook = (row: PMNode) => [...rowPads(row), ...rowBorders(row)];
// What such a row's `height` comes to (px), every part of its calc() below.
export const minRowPx = (row: PMNode, table: PMNode, last: boolean): number =>
  Number(row.attrs.rowHeight) + rowExtraPx(row, table, last);
// What a row with a height is drawn higher by than that height: a table's own cell margins
// count where its cells name none.
export function rowExtraPx(row: PMNode, table: PMNode, last: boolean, fixed = row.attrs.fixedHeight === true): number {
  const inherited = parseCellPadding(table.attrs.cellPadding);
  let top = 0, bottom = 0;
  row.forEach((cell) => {
    const p = parseCellPadding(cell.attrs.cellPadding) ?? inherited;
    top = Math.max(top, p?.[0] ?? 0);
    bottom = Math.max(bottom, p?.[2] ?? 0);
  });
  if (fixed) return (bottom * 96) / 2.54;
  const line = rowTopBorderPt(row);
  return ((top + bottom) * 96) / 2.54 + ((last ? (line + rowBorderPt(row, 'borderBottom')) / 2 : line) * 96) / 72;
}
export const rowTopBorderPt = (row: PMNode): number => rowBorderPt(row, 'borderTop');
function rowBorderPt(row: PMNode, side: 'borderTop' | 'borderBottom'): number {
  let pt = 0;
  row.forEach((cell) => {
    const b = parseBorderAttr(cell.attrs[side] as string | null);
    pt = Math.max(pt, b === 'none' ? 0 : b ? b.widthPt : DEFAULT_BORDER_WIDTH_PT);
  });
  return pt;
}

// An exact row clips what does not fit, from the top (probed: content taller than the row
// keeps the row's height and its first line where a top-aligned cell has it). A CSS cell
// grows instead, so each overflowing cell's excess is measured and taken off its ::after.
const exactKey = new PluginKey<DecorationSet>('exactRowClip');

// Whether a drawn row has a height besides its cells': one of its own, or a span's growth.
export const heightSet = (tr: HTMLElement): boolean => !!tr.style.height || tr.dataset.grown !== undefined;
// What the page gaps a row set higher than a page crosses add to it (pageBreaks.ts).
export const rowGap = (tr: HTMLElement): number => parseFloat(tr.style.getPropertyValue('--row-gap')) || 0;

const FIXED_ROWS = 'tr[data-fixed-height]';
const styledHeight = (tr: HTMLElement) => parseFloat(/([\d.]+)px/.exec(tr.style.height)?.[1] ?? '');
function cellStyle(view: EditorView, cell: HTMLElement, style: string): Decoration {
  const $pos = view.state.doc.resolve(view.posAtDOM(cell, 0));
  let d = $pos.depth;
  while (d > 1 && !$pos.node(d).type.spec.tableRole?.toString().includes('cell')) d--;
  return Decoration.node($pos.before(d), $pos.after(d), { style });
}
function measureExact(view: EditorView, rows: Iterable<HTMLElement>): Decoration[] {
  const decos: Decoration[] = [];
  // The zoom, from the editor's own box: a cell's whole-pixel offsetHeight skews it.
  const scale = view.dom.offsetWidth / (view.dom.getBoundingClientRect().width || 1) || 1;
  for (const tr of rows) {
    const h = styledHeight(tr) + rowGap(tr);
    if (!Number.isFinite(h)) continue;
    for (const td of Array.from(tr.children) as HTMLTableCellElement[]) {
      const first = td.firstElementChild as HTMLElement | null;
      const last = Array.from(td.children).findLast((el) => !el.matches('[data-rest-head]')) as HTMLElement | undefined;
      if (!first || !last) continue;
      const cs = getComputedStyle(td);
      const top = first.getBoundingClientRect().top - (parseFloat(getComputedStyle(first).marginTop) || 0) / scale;
      const bottom = last.getBoundingClientRect().bottom + (parseFloat(getComputedStyle(last).marginBottom) || 0) / scale;
      // A cell spanning rows has the rows under its first as well.
      let under = 0;
      for (let k = 1, next = tr.nextElementSibling as HTMLElement | null; k < td.rowSpan && next; k++, next = next.nextElementSibling as HTMLElement | null) {
        under += next.matches(FIXED_ROWS) && pmRow(next) ? styledHeight(next) + (parseFloat(cs.paddingBottom) || 0) : next.getBoundingClientRect().height * scale;
      }
      const avail = under + h + (parseFloat(cs.paddingBottom) || 0) - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
      // The row's height holds the cell's borders too (probed: 0.5pt lines, 255tw rows
      // 4.5mm apart), and the ::after's own pull (less the excess it already takes) counts.
      const applied = parseFloat(td.style.getPropertyValue('--exact-over')) || 0;
      const pull = (parseFloat(getComputedStyle(td, '::after').marginTop) || 0) + applied;
      const measured = Math.round(((bottom - top) * scale - avail + td.offsetHeight - td.clientHeight + pull) * 10) / 10;
      // The border comes in whole pixels and flips by one as the excess is applied, so a
      // measurement within a pixel of the applied excess keeps it: no endless re-measuring.
      const over = applied && Math.abs(measured - applied) <= 1.05 ? applied : measured;
      if (over <= 0.5) continue;
      decos.push(cellStyle(view, td, `--exact-over: ${over}px`));
    }
  }
  return decos;
}

// A cell spanning rows whose text needs more than those rows grows the last of them, as
// LibreOffice, Word and WebKit do; Chromium and Firefox share the excess out over the rows.
// Through a property of its own (editor.css): taking `height` away again took the row's own too.
// From the cells' contents, never the rows' drawn heights, so the growth cannot feed itself.
// A turned cell's lines run as long as its rows are high (`--row-text`, probed in LibreOffice):
// all it spans, each as its height or its other cells' content has it.
const TURNED = '[data-text-flow]';
const spansOrTurns = (table: Element) => Array.from(table.querySelectorAll<HTMLTableCellElement>(':scope > tbody > tr > :is(td, th)')).some((c) => c.rowSpan > 1 || c.matches(TURNED));
const pmRow = (tr: Element) => !tr.matches('[data-page-break-spacer], [data-col-spacer], [data-col-header]');
function measureSpans(view: EditorView, tables: Iterable<Element>): Decoration[] {
  const decos: Decoration[] = [];
  const z = view.dom.getBoundingClientRect().width / (view.dom.offsetWidth || 1) || 1;
  // A cell's padding and its half of the collapsed borders; with its content, what it needs.
  const chrome = (cell: HTMLElement) => {
    const cs = getComputedStyle(cell);
    return (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) + ((parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0)) / 2;
  };
  // Its ::before and ::after pull the content in where no padding could take a line's excess (editor.css).
  const pull = (cell: HTMLElement) => (parseFloat(getComputedStyle(cell, '::after').marginTop) || 0) - (parseFloat(cell.style.getPropertyValue('--edge-over-t')) || 0);
  const need = (cell: HTMLElement) => {
    const kids = Array.from(cell.children).filter((k) => getComputedStyle(k).position !== 'absolute');
    if (!kids.length) return chrome(cell);
    const top = kids[0].getBoundingClientRect().top / z - (parseFloat(getComputedStyle(kids[0]).marginTop) || 0);
    const end = kids[kids.length - 1];
    return end.getBoundingClientRect().bottom / z + (parseFloat(getComputedStyle(end).marginBottom) || 0) - top + chrome(cell) + pull(cell);
  };
  const lineAt = (row: Element | null, side: 'borderBottomWidth' | 'borderTopWidth') => (row?.firstElementChild ? parseFloat(getComputedStyle(row.firstElementChild)[side]) || 0 : 0);
  const spacerPx = (tr: HTMLTableRowElement) => {
    const h = parseFloat(tr.cells[0]?.style.height ?? '');
    if (!h) return tr.getBoundingClientRect().height / z;
    const [above, below] = [tr.previousElementSibling, tr.nextElementSibling];
    return h + (lineAt(above, 'borderBottomWidth') + lineAt(below, 'borderTopWidth')) / 2;
  };
  // Firefox's flex rows in a columns section grow theirs by the cells' min-height (columnsFlow.ts).
  const grid = document.documentElement.hasAttribute('data-col-table-grid');
  for (const table of tables) {
    const sized = grid && !!table.closest('.columns-node');
    const trs = Array.from(table.querySelectorAll<HTMLTableRowElement>(':scope > tbody > tr'));
    const rows = trs.map((tr) => {
      if (!pmRow(tr)) return null;
      const $pos = view.state.doc.resolve(view.posAtDOM(tr, 0));
      for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type.name === 'tableRow') return { pos: $pos.before(d), node: $pos.node(d), table: $pos.node(d - 1) };
      return null;
    });
    const natural = trs.map((tr, k) => {
      // A spacer row's drawn height may hold a share of what the last row still lacks.
      if (!rows[k]) return spacerPx(tr);
      const { node, table } = rows[k]!, min = Number(node.attrs.rowHeight) ? minRowPx(node, table, !tr.nextElementSibling) + rowGap(tr) : 0;
      if (min && node.attrs.fixedHeight) return min;
      return Math.max(...Array.from(tr.cells).filter((c) => c.rowSpan <= 1 && (!min || !c.matches(TURNED))).map(need), min);
    });
    const grow = new Map<number, number>();
    const turned: { cell: HTMLTableCellElement; r: number; last: number }[] = [];
    trs.forEach((tr, r) => {
      for (const cell of Array.from(tr.cells)) {
        let last = Math.min(r + cell.rowSpan, trs.length) - 1;
        // In rows without a height its text makes the room it needs.
        if (cell.matches(TURNED) && rows.slice(r, last + 1).some((row) => row?.node.attrs.rowHeight)) {
          if (rows[r]) turned.push({ cell, r, last });
          continue;
        }
        if (last <= r || sized) continue;
        let excess = need(cell);
        for (let k = r; k <= last; k++) excess -= natural[k];
        while (last > r && !rows[last]) last--;
        if (excess > 0.5 && rows[last] && !rows[last]!.node.attrs.fixedHeight) grow.set(last, Math.max(grow.get(last) ?? 0, Math.ceil((natural[last] + excess) * 100) / 100));
      }
    });
    for (const { cell, r, last } of turned) {
      let length = -chrome(cell);
      for (let k = r; k <= last; k++) {
        const a = rows[k]?.node.attrs;
        if (a) length += (grow.get(k) ?? natural[k]) - rowGap(trs[k]);
      }
      decos.push(cellStyle(view, cell, `--row-text: ${Math.max(0, Math.round(length * 100) / 100)}px`));
    }
    for (const [k, px] of grow) decos.push(Decoration.node(rows[k]!.pos, rows[k]!.pos + rows[k]!.node.nodeSize, { style: `--row-grown: ${px}px`, 'data-grown': '' }));
  }
  return decos;
}
const measureIn = (view: EditorView, root: Element) => [
  ...measureExact(view, root.querySelectorAll<HTMLElement>(FIXED_ROWS)),
  ...measureSpans(view, Array.from(root.querySelectorAll('table')).filter(spansOrTurns)),
];

// The set with the rows of these top-level blocks measured again and every other row's
// excess kept; null where a block's element is gone and the whole document has to be read.
function remeasured(view: EditorView, cur: DecorationSet, blocks: Iterable<Element>): DecorationSet | null {
  const { doc } = view.state;
  let next = cur;
  for (const el of blocks) {
    if (!el.isConnected) return null;
    const $pos = doc.resolve(view.posAtDOM(el, 0));
    const start = $pos.depth ? $pos.before(1) : $pos.pos;
    const end = start + (doc.nodeAt(start)?.nodeSize ?? 0);
    const old = next.find(start, end).filter((d) => d.from >= start && d.to <= end);
    const decos = measureIn(view, el);
    if (!decos.length && !old.length) continue;
    next = next.remove(old).add(doc, decos);
  }
  return next;
}

// An edit reaching over more top-level blocks than this reads every row instead.
const MAX_EDITED_BLOCKS = 20;
const sameDecos = (a: DecorationSet, b: DecorationSet) => {
  const key = (s: DecorationSet) => s.find().map((d) => `${d.from}:${(d as unknown as { type: { attrs: { style: string } } }).type.attrs.style}`).join('|');
  return key(a) === key(b);
};

// Measures the rows at once instead of in the next frame: a pass over a cut spanning cell
// (pageBreaks.ts) grows them with the breaks it has placed, or the next one reads them too short.
const growers = new WeakMap<EditorView, () => void>();
export const growRows = (view: EditorView): void => growers.get(view)?.();

export const ResizableTableRow = TableRow.extend({
  addProseMirrorPlugins() {
    return [
      ...(this.parent?.() ?? []),
      new Plugin<DecorationSet>({
        key: exactKey,
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, old) => tr.getMeta(exactKey) ?? old.map(tr.mapping, tr.doc),
        },
        props: { decorations: (state) => exactKey.getState(state) },
        view: (view) => {
          let frame = 0;
          // A row that grows without a doc change (its columns settle, a cell rewraps) is
          // measured again; one at its own height reports nothing.
          const resized = typeof ResizeObserver === 'function' ? new ResizeObserver(() => schedule()) : null;
          const watched = new WeakSet<Element>();
          // What the next frame measures: every row, or those in the top-level blocks an
          // edit changed. A row's excess is its own cell's, and a row resized reads all.
          let whole = false;
          const edited = new Set<Element>();
          const schedule = (blocks?: Element[]) => {
            if (blocks && blocks.length <= MAX_EDITED_BLOCKS) blocks.forEach((el) => edited.add(el));
            else whole = true;
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(measure);
          };
          const measure = () => {
            cancelAnimationFrame(frame);
            const all = whole, blocks = [...edited];
            whole = false;
            edited.clear();
            const rows = view.dom.querySelectorAll<HTMLElement>(`${FIXED_ROWS}, tr[data-grown], td[rowspan], th[rowspan], ${TURNED}`);
            rows.forEach((tr) => { if (!watched.has(tr)) { watched.add(tr); resized?.observe(tr); } });
            const cur = exactKey.getState(view.state) ?? DecorationSet.empty;
            if (!rows.length && cur === DecorationSet.empty) return;
            const next = (all ? null : remeasured(view, cur, blocks)) ?? DecorationSet.create(view.state.doc, measureIn(view, view.dom));
            // Measured with the current excess applied: the children keep their place.
            if (next === cur || sameDecos(cur, next)) return;
            view.dispatch(view.state.tr.setMeta(exactKey, next).setMeta('addToHistory', false));
          };
          growers.set(view, () => { whole = true; measure(); });
          // The top-level blocks between the first and the last difference of two documents.
          const editedBlocks = (prev: PMNode, doc: PMNode): Element[] | undefined => {
            const from = prev.content.findDiffStart(doc.content), to = prev.content.findDiffEnd(doc.content)?.b;
            if (from == null || to == null) return [];
            const out: Element[] = [];
            let lost = false;
            doc.nodesBetween(Math.max(0, from - 1), Math.min(doc.content.size, Math.max(from, to) + 1), (_node, pos) => {
              const el = view.nodeDOM(pos);
              if (el instanceof Element) out.push(el);
              else lost = true;
              return false;
            });
            return lost ? undefined : out;
          };
          schedule();
          void document.fonts?.ready.then(() => schedule());
          return { update: (_v, prev) => { if (!prev.doc.eq(view.state.doc)) schedule(editedBlocks(prev.doc, view.state.doc)); }, destroy: () => { growers.delete(view); cancelAnimationFrame(frame); resized?.disconnect(); } };
        },
      }),
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const style = cellsLook(node).map(([name, value]) => `${name}:${value}`).join(';');
    return ['tr', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, style ? { style } : {}), 0];
  },

  // ProseMirror draws a row anew only when its own attributes change; what its cells decide is
  // written again here. Style by style, as a decoration's share the element.
  addNodeView() {
    return ({ node }) => {
      const { dom, contentDOM } = DOMSerializer.renderSpec(document, node.type.spec.toDOM!(node));
      const { style } = dom as HTMLElement;
      let shown = node;
      return {
        dom, contentDOM,
        update: (next) => {
          if (!next.sameMarkup(shown)) return false;
          if (next.content !== shown.content) {
            const look = cellsLook(shown), now = cellsLook(next);
            if (String(now) !== String(look)) {
              for (const [name] of look) style.removeProperty(name);
              for (const [name, value] of now) style.setProperty(name, value);
            }
          }
          shown = next;
          return true;
        },
      };
    };
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      rowHeight: {
        default: null as number | null,
        // Round-trip a pasted/imported <tr style="height: …px">. Non-px units are
        // ignored (null) — the editor only ever writes px.
        parseHTML: (element) => {
          const h = (element as HTMLElement).style?.height;
          if (!h) return null;
          const m = /^(?:calc\()?([\d.]+)px\b/.exec(h.trim());
          return m ? Math.round(parseFloat(m[1]) * 100) / 100 : null;
        },
        renderHTML: (attributes) => {
          const h = Number(attributes.rowHeight);
          if (!h) return {};
          const top = 'var(--row-pad-t, var(--cell-pad-t, 0px))';
          const pad = attributes.fixedHeight ? '' : ` + ${top} + var(--row-border-t, 0px) + var(--row-border-last, 0px)`;
          // --row-text is the content box's height: the line length of a turned cell's text.
          const text = attributes.fixedHeight ? `calc(${h}px - ${top})` : `${h}px`;
          return { style: `height: calc(${h}px${pad} + var(--row-gap, 0px) + var(--row-pad-b, var(--cell-pad-b, 0px))); --row-text: ${text}` };
        },
      },
      // The height is exact, not a minimum; only meaningful with a rowHeight.
      fixedHeight: {
        default: false,
        parseHTML: (element) => (element as HTMLElement).dataset?.fixedHeight === 'true',
        renderHTML: (attributes) => (attributes.fixedHeight ? { 'data-fixed-height': 'true' } : {}),
      },
      // The row may not break across pages (Word's w:cantSplit, ODF's row
      // fo:keep-together): one taller than a page starts on a fresh one (pageBreaks.ts).
      cantSplit: {
        default: false,
        parseHTML: (element) => (element as HTMLElement).dataset?.cantSplit === 'true',
        renderHTML: (attributes) => (attributes.cantSplit ? { 'data-cant-split': 'true' } : {}),
      },
    };
  },
});
