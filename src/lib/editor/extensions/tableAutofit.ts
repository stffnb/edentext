// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import type { CommandProps } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { TableMap } from '@tiptap/pm/tables';
import { isInTable, selectedRect, onCellsAll } from './tableSelection';
import { onWholeTable, tableElements } from './tableParts';
import { PX_PER_CM } from '../../storage/pageMargins';
import { columnPercents, columnWeightsFromRow } from './tableView';
import { setColumnWeights } from './tableColumnResize';
import { pageTableWidth } from './webColumn';
import { drawnAt, placeTable, sideMargins, type TableAlign } from './tableDistribute';
import { changedRanges } from '../changedRanges';

// Word's AutoFit menu as a lasting table property (`w:tblLayout`): a table set to fit its
// contents or the window lays its columns out again from the content after every edit of
// it; Fixed Column Width keeps the widths it has. null = fixed, the editor's own layout.

export type TableAutofitMode = 'content' | 'window';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tableAutofit: {
      autofitWindow: () => ReturnType;
      autofitContent: () => ReturnType;
      fixedColumnWidth: () => ReturnType;
    };
  }
}

export const autofitKey = new PluginKey<Set<number>>('tableAutofit');
const round3 = (v: number) => Math.round(v * 1000) / 1000;

export function autofitOf(table: PMNode | null | undefined): TableAutofitMode | null {
  const v = table?.attrs.autofit;
  return v === 'content' || v === 'window' ? v : null;
}

type Fit = { percents: number[]; marginLeft: number; marginRight: number };

/** The browser's automatic table layout of the table at `pos` (its node position): every
 *  column as its content asks, the table as wide as that (content) or its column (window),
 *  never past the column. Read off the live view, then put back as it was. `want` is the
 *  table as it is to be, where a chain has placed it anew. */
export function measureAutofit(view: EditorView, pos: number, mode: TableAutofitMode, want?: PMNode): Fit | null {
  const table = want ?? view.state.doc.nodeAt(pos);
  const parts = table?.type.name === 'table' ? tableElements(view, table, pos) : [];
  if (!table || !parts.length) return null;
  const [dom] = parts;
  const map = TableMap.get(table);
  const ml = Number(table.attrs.marginLeft) || 0;
  const web = !!dom.closest('.paper[data-view="web"]');
  const columnPx = (web ? pageTableWidth(dom) : parseFloat(getComputedStyle(dom).width) || 0) + sideMargins(drawnAt(view, pos)?.node ?? table) * PX_PER_CM;
  if (!(columnPx > 0)) return null;
  const styled = parts.flatMap((el) => [el.parentElement!, el, ...el.querySelectorAll<HTMLElement>(':scope > colgroup > col')]);
  const kept = styled.map((el) => el.getAttribute('style'));
  const indent = mode === 'window' ? 0 : Math.max(0, ml);
  for (const el of parts) {
    el.parentElement!.style.marginLeft = `calc(var(--sec-inset-left, 0px) + ${indent}cm)`;
    el.parentElement!.style.marginRight = 'var(--sec-inset-right, 0px)';
    if (web) {
      // Laid out in the page's column, a phone's rules for its narrow one out of the way.
      el.parentElement!.style.width = `${columnPx - indent}px`;
      el.parentElement!.style.setProperty('--web-text', '100000');
      el.style.minWidth = '0';
    }
    // Not auto: Firefox lays a table in columns out as a block, which auto makes full width.
    el.style.width = mode === 'window' ? '100%' : 'fit-content';
    el.style.tableLayout = 'auto';
    el.classList.add('autofit-measure');
    el.querySelectorAll<HTMLElement>(':scope > colgroup > col').forEach((c) => { c.style.width = ''; });
  }
  const scale = dom.getBoundingClientRect().width / (dom.offsetWidth || 1) || 1;
  const widths = new Array<number>(map.width).fill(0);
  for (const at of new Set(map.map)) {
    const cell = table.nodeAt(at), el = view.nodeDOM(pos + 1 + at);
    if (cell?.attrs.colspan === 1 && el instanceof HTMLElement) {
      const c = map.colCount(at);
      // A cell set not to wrap gets a little room: the rounded share must not break its line.
      widths[c] = Math.max(widths[c], el.getBoundingClientRect().width / scale + (cell.attrs.noWrap ? 3 : 0));
    }
  }
  const tablePx = Math.max(...parts.map((el) => parseFloat(getComputedStyle(el).width) || 0));
  for (const el of parts) el.classList.remove('autofit-measure');
  styled.forEach((el, i) => { const style = kept[i]; style == null ? el.removeAttribute('style') : el.setAttribute('style', style); });
  if (!(tablePx > 0)) return null;
  // A column only spanned cells reach keeps its share of what the measured ones leave.
  const fallback = columnPercents(columnWeightsFromRow(table.firstChild));
  const sum = widths.reduce((a, b) => a + b, 0);
  const rest = fallback.reduce((a, p, i) => a + (widths[i] ? 0 : p), 0);
  const measuredShare = 100 - rest;
  const percents = sum > 0
    ? widths.map((w, i) => (w ? (w / sum) * measuredShare : fallback[i]))
    : fallback;
  if (mode === 'window') return { percents, marginLeft: 0, marginRight: 0 };
  const column = columnPx / PX_PER_CM;
  const width = Math.min(column - indent, tablePx / PX_PER_CM);
  const align = (table.attrs.align as TableAlign | null) ?? 'left';
  return { percents, ...placeTable(column - width, align, indent) };
}

// Writes a fit where it differs from what the table has; false where nothing changed.
function applyFit(tr: Transaction, pos: number, fit: Fit, attrs: Record<string, unknown> = {}): boolean {
  const table = tr.doc.nodeAt(pos);
  if (!table) return false;
  const now = columnPercents(columnWeightsFromRow(table.firstChild));
  const moved = fit.percents.some((p, i) => Math.abs(p - (now[i] ?? 0)) > 0.3);
  const placed = Math.abs((Number(table.attrs.marginLeft) || 0) - fit.marginLeft) > 0.02
    || Math.abs((Number(table.attrs.marginRight) || 0) - fit.marginRight) > 0.02;
  const own = Object.entries(attrs).some(([k, v]) => table.attrs[k] !== v);
  if (!moved && !placed && !own) return false;
  if (moved) setColumnWeights(tr, table, pos + 1, fit.percents, true);
  tr.setNodeMarkup(pos, undefined, { ...tr.doc.nodeAt(pos)!.attrs, marginLeft: round3(fit.marginLeft), marginRight: round3(fit.marginRight), ...attrs });
  return true;
}

function setMode(mode: TableAutofitMode) {
  return ({ state, tr, dispatch, view }: CommandProps) => {
    if (!isInTable(state)) return false;
    const pos = selectedRect(state).tableStart - 1;
    const fit = view ? measureAutofit(view, pos, mode, selectedRect(state).table) : null;
    if (dispatch) {
      const attrs = { autofit: mode, ...(mode === 'window' ? { align: null } : {}) };
      if (!fit || !applyFit(tr, pos, fit, attrs)) tr.setNodeMarkup(pos, undefined, { ...tr.doc.nodeAt(pos)!.attrs, ...attrs });
    }
    return true;
  };
}

// The autofit tables around each changed range, as node positions.
function autofitTablesIn(state: EditorState, tr: Transaction): number[] {
  const out: number[] = [];
  for (const { from, to } of changedRanges(tr)) {
    for (const at of [from, to]) {
      if (at > state.doc.content.size) continue;
      const $at = state.doc.resolve(at);
      for (let d = $at.depth; d > 0; d--) {
        if ($at.node(d).type.name === 'table' && autofitOf($at.node(d))) out.push($at.before(d));
      }
    }
  }
  return out;
}

export const TableAutofit = Extension.create({
  name: 'tableAutofit',

  addGlobalAttributes() {
    return [{
      types: ['table'],
      attributes: {
        autofit: {
          default: null,
          parseHTML: (el: HTMLElement) => {
            const v = el.getAttribute('data-autofit');
            return v === 'content' || v === 'window' ? v : null;
          },
          renderHTML: (attrs: Record<string, unknown>) => (attrs.autofit ? { 'data-autofit': attrs.autofit } : {}),
        },
      },
    }];
  },

  addCommands() {
    return onCellsAll({
      autofitWindow: () => setMode('window'),
      autofitContent: () => setMode('content'),
      // The widths stay what they are now; only edits stop moving them.
      fixedColumnWidth:
        () =>
        ({ state, tr, dispatch }: CommandProps) => {
          if (!isInTable(state)) return false;
          const pos = selectedRect(state).tableStart - 1;
          if (dispatch) tr.setNodeMarkup(pos, undefined, { ...tr.doc.nodeAt(pos)!.attrs, autofit: null });
          return true;
        },
    });
  },

  // A table's edits are collected (mapped through later ones) and fitted once typing
  // pauses, off the undo stack: the fit follows the text, as a word processor's does.
  addProseMirrorPlugins() {
    let timer: ReturnType<typeof setTimeout> | null = null;
    return [new Plugin<Set<number>>({
      key: autofitKey,
      state: {
        init: () => new Set(),
        apply(tr, set, _old, state) {
          if (tr.getMeta(autofitKey)) return new Set();
          if (!tr.docChanged) return set;
          const next = new Set<number>();
          for (const p of set) {
            const r = tr.mapping.mapResult(p, 1);
            if (!r.deleted) next.add(r.pos);
          }
          if (tr.getMeta('addToHistory') !== false) for (const p of autofitTablesIn(state, tr)) next.add(p);
          return next;
        },
      },
      view: () => ({
        update(view) {
          if (!autofitKey.getState(view.state)?.size) return;
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => {
            timer = null;
            const dirty = autofitKey.getState(view.state);
            if (!dirty?.size || view.isDestroyed) return;
            const tr = view.state.tr.setMeta(autofitKey, true).setMeta('addToHistory', false);
            // Innermost first: a nested table's width is part of its cell's content.
            for (const pos of [...dirty].sort((a, b) => b - a)) {
              const mode = autofitOf(tr.doc.nodeAt(pos));
              if (mode) onWholeTable(tr, pos, (whole) => {
                const fit = measureAutofit(whole.on(view), whole.pos, mode);
                if (fit) applyFit(whole.tr, whole.pos, fit);
              });
            }
            view.dispatch(tr);
          }, 400);
        },
        destroy() { if (timer) clearTimeout(timer); timer = null; },
      }),
    })];
  },
});
