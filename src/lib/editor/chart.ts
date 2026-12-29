// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Insert ▸ Chart and Edit Chart…: a picture drawn from the chart's table, which rides the
// node (`chart`, utils/chartData.ts) so the dialog can reopen on it and each export writes
// a real chart. The dialog is ChartDialog.svelte, mounted by EventDialogs.svelte.
import type { Editor } from '@tiptap/core';
import { fitPicture } from '../components/pictureFit';
import { chartDataSvgUrl } from '../import/chart';
import { asChartData, type ChartData } from '../utils/chartData';

export const OPEN_CHART_DIALOG_EVENT = 'edentext-open-chart-dialog';
// A new chart's frame: 12 × 7.5 cm, about what both word processors start one at.
const NEW_W = 454, NEW_H = 283;

/** Opens the chart dialog: on the chart at `pos`, or for a new one. */
export function openChartDialog(pos: number | null = null): void {
  window.dispatchEvent(new CustomEvent(OPEN_CHART_DIALOG_EVENT, { detail: pos == null ? null : { pos } }));
}

/** The chart table of the picture at `pos`, or null where there is none. */
export function chartAt(editor: Editor, pos: number): ChartData | null {
  const node = editor.state.doc.nodeAt(pos);
  return node?.type.name === 'image' ? asChartData(node.attrs.chart) : null;
}

/** Puts a chart at the selection, or redraws the one at `pos` from its new table. An edited
 *  chart drops the parts it was imported with: the export builds it afresh from the table. */
export function applyChart(editor: Editor, table: ChartData, pos: number | null): boolean {
  // A pie shows and saves its first series only, so the node holds no more than the file.
  const data = table.kind === 'pie' ? { ...table, series: table.series.slice(0, 1) } : table;
  if (pos != null) {
    const node = editor.state.doc.nodeAt(pos);
    if (node?.type.name !== 'image') return false;
    const w = (node.attrs.width as number | null) ?? NEW_W, h = (node.attrs.height as number | null) ?? NEW_H;
    return editor.chain().focus().command(({ tr }) => {
      // alt text that was the old title (as a new chart gets it) follows the new one
      const old = asChartData(node.attrs.chart)?.title ?? '';
      const alt = !node.attrs.alt || node.attrs.alt === old ? data.title : node.attrs.alt;
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, alt, chart: data, object: null, src: chartDataSvgUrl(data, w, h) }, node.marks);
      return true;
    }).run();
  }
  // Within its column, page or cell, as a picture is.
  const { width, height } = fitPicture(editor, NEW_W, NEW_H);
  return editor.chain().focus().insertContent({
    type: 'image',
    attrs: { src: chartDataSvgUrl(data, width, height), width, height, alt: data.title, chart: data },
  }).run();
}
