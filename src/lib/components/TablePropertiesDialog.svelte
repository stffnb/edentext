<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { untrack } from 'svelte';
  import type { Editor, ChainedCommands } from '@tiptap/core';
  import { t } from '../i18n/i18n.svelte';
  import { formatLength, parseLength, unitSymbol } from '../i18n/lengthUnit.svelte';
  import { isInTable, selectedRect } from '../editor/extensions/tableSelection';
  import { tableGeometry, type TableAlign } from '../editor/extensions/tableDistribute';
  import { autofitOf } from '../editor/extensions/tableAutofit';
  import { floatingFrameOf } from '../editor/extensions/tableFloat';
  import { floatFrom, frameOffsets, wrapGap } from '../editor/extensions/image';
  import { frameFrom, type FrameFrom } from './frameCommands';
  import { shareAbove } from '../utils/frameAlign';
  import { PX_PER_CM } from '../storage/pageMargins';
  import { columnWidthOf, rowHeightOf, type TablePropertiesTab } from '../editor/extensions/tableProperties';
  import { cellSideIndex } from '../editor/extensions/tableView';
  import type { CellPadding } from '../editor/extensions/tableCellPadding';
  import { TEXT_FLOWS, cellAttr, cellPadding, repeatsHeader, rowMayBreak } from './tableCells';
  import { currentCellFormat } from '../editor/extensions/tableFormula';
  import { CELL_FORMATS, type CellFormat } from '../utils/cellFormat';
  import ColorPicker from './ColorPicker.svelte';
  import TableBorderPicker from './TableBorderPicker.svelte';

  // Word's Table Properties / LibreOffice's Table Properties: what the table, its selected
  // rows, columns and cells carry, in one place and applied live, as the paragraph dialog
  // is. Every field writes through the same command its ribbon control runs.
  let { open = $bindable(false), tab = $bindable<TablePropertiesTab>('table'), editor, tick }: {
    open?: boolean; tab?: TablePropertiesTab; editor: Editor | null; tick: number;
  } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) { untrack(() => refresh++); el.showModal(); }
    else if (!open && el.open) el.close();
  });

  const TABS: TablePropertiesTab[] = ['table', 'row', 'column', 'cell', 'borders'];
  const tabLabel = (k: TablePropertiesTab) => t().tableProps[`${k}Tab`];

  let st = $derived(tick >= 0 && editor && isInTable(editor.state) ? editor.state : null);
  // Nothing to show once the selection leaves the table (an undo, a collaborator's edit).
  $effect(() => { if (open && editor && !st) open = false; });

  let table = $derived(st ? selectedRect(st).table : null);
  let geometry = $derived(st ? tableGeometry(st, editor!.view) : null);
  let fills = $derived(!geometry || geometry.column - geometry.width < 0.05);
  let row = $derived(st ? rowHeightOf(st) : null);
  let rule = $derived(!row?.cm ? 'auto' : row.exact ? 'exact' : 'atLeast');
  let colWidth = $derived(st ? columnWidthOf(st, editor!.view) : null);
  let vAlign = $derived(st ? cellAttr(st, 'verticalAlign') ?? 'top' : 'top');
  let flow = $derived(st ? cellAttr(st, 'textFlow') : null);
  let shade = $derived(st ? cellAttr(st, 'backgroundColor') : null);
  let padding = $derived(st ? cellPadding(st) : null);
  let frame = $derived(st ? floatingFrameOf(st) : null);
  let gap = $derived(frame ? wrapGap(frame.node.attrs.wrapDist) : null);
  let canFloat = $derived(!!editor && tick >= 0 && editor.can().setTableWrap(true));
  let numFormat = $derived(st ? currentCellFormat(st) ?? 'general' : 'general');

  // The fields are drawn again on opening and after a value the table refused (clamped to what
  // it holds already), so none keeps showing a typed value that was not applied.
  let refresh = $state(0);
  function run(cmd: (c: ChainedCommands) => ChainedCommands) {
    if (!editor) return;
    const before = editor.state.doc;
    cmd(editor.chain().focus()).run();
    if (editor.state.doc === before) refresh++;
  }
  const num = (v: number | null | undefined) => formatLength(v);
  // A typed length in cm, or null for an empty or unreadable field.
  const cmOf = (e: Event) => {
    const v = parseLength((e.currentTarget as HTMLInputElement).value);
    return Number.isFinite(v) ? v : null;
  };
  // Left and right as the reader sees them; a right-to-left table's cells run mirrored.
  const sideIndex = (i: number) => (editor ? cellSideIndex(editor.view, i) : i);

  // A table centred on the page or at its bottom has no distance of its own but where it shows.
  const topOf = (f: NonNullable<typeof frame>): number =>
    f.node.attrs.wrapOffsetY ?? ((shareAbove(f.node.attrs) != null && editor && frameOffsets(editor.view, f.pos)?.y) || 0);

  // A new reference keeps the table where it stands, as the Position menu does.
  function measureFrom(from: FrameFrom) {
    if (!editor || !frame) return;
    const attrs = floatFrom(editor.view, frame.pos, from) ?? { wrapFromPage: from === 'page', wrapFromBody: from === 'margin' };
    run((c) => c.setTextBoxAttrs(attrs));
  }
  function setRule(next: string) {
    if (next === 'auto') run((c) => c.setRowHeight(null));
    else run((c) => c.setRowHeight(row?.cm ?? 0.5, next === 'exact'));
  }
  function setPadding(i: number, cm: number | null) {
    if (!padding || cm == null) return;
    const p = [...padding] as CellPadding;
    p[sideIndex(i)] = Math.max(0, cm);
    run((c) => c.setCellAttribute('cellPadding', p));
  }
</script>

{#snippet shadeIcon()}<span class="shade-glyph"></span>{/snippet}

<dialog class="live" bind:this={dialogEl} onclose={() => !dialogEl?.open && (open = false)} onclick={(e) => e.target === dialogEl && (open = false)} aria-label={t().tableProps.title}>
  <div class="body">
    <h2>{t().tableProps.title}</h2>

    <div class="tabs" role="tablist">
      {#each TABS as k}
        <button role="tab" data-tab={k} class:active={tab === k} aria-selected={tab === k} onclick={() => (tab = k)}>{tabLabel(k)}</button>
      {/each}
    </div>

    <div class="panes">
      {#key refresh}
      <div class="grid" class:off={tab !== 'table'}>
        <label class="row"><span>{t().tableProps.width}</span>
          <input type="text" inputmode="decimal" disabled={!geometry?.width} value={num(geometry?.width)}
            onchange={(e) => { const v = cmOf(e); if (v != null && v > 0) run((c) => frame ? c.setTextBoxAttrs({ width: Math.round(v * PX_PER_CM * 100) / 100 }) : c.setTableWidth(v)); }} /><em>{unitSymbol()}</em>
        </label>
        <label class="row"><span>{t().tableProps.alignment}</span>
          <select value={geometry?.align ?? 'left'} disabled={fills} title={fills ? t().tableProps.fillsWidth : undefined}
            onchange={(e) => { const a = e.currentTarget.value as TableAlign; run((c) => c.setTableAlign(a)); }}>
            <option value="left">{t().tableProps.left}</option>
            <option value="center">{t().tableProps.center}</option>
            <option value="right">{t().tableProps.right}</option>
          </select>
        </label>
        <label class="row newline"><span>{t().tableProps.indent}</span>
          <input type="text" inputmode="decimal" disabled={!geometry?.width} value={num(geometry?.indent)}
            onchange={(e) => { const v = cmOf(e); if (v != null) run((c) => c.setTableIndent(v)); }} /><em>{unitSymbol()}</em>
        </label>
        <label class="row"><span>{t().paragraphDialog.textDirection}</span>
          <select value={table?.attrs.dir ?? ''} onchange={(e) => { const d = e.currentTarget.value || null; run((c) => c.setTableAttributes({ dir: d })); }}>
            <option value="">{t().paragraphDialog.dirPage}</option>
            <option value="ltr">{t().paragraphDialog.dirLtr}</option>
            <option value="rtl">{t().paragraphDialog.dirRtl}</option>
          </select>
        </label>
        <label class="row newline"><span>{t().tableProps.columnLayout}</span>
          <select value={autofitOf(table) ?? 'fixed'} onchange={(e) => { const v = e.currentTarget.value; run((c) => v === 'content' ? c.autofitContent() : v === 'window' ? c.autofitWindow() : c.fixedColumnWidth()); }}>
            <option value="fixed">{t().ribbon.fixedColumnWidth}</option>
            <option value="content">{t().ribbon.autofitContent}</option>
            <option value="window">{t().ribbon.autofitWindow}</option>
          </select>
        </label>
        <label class="row" title={t().tableProps.odtOnly}><span>{t().tableProps.spaceAbove}</span>
          <input type="text" inputmode="decimal" value={num(Number(table?.attrs.marginTop) || 0)}
            onchange={(e) => { const v = cmOf(e); if (v != null) run((c) => c.setTableAttributes({ marginTop: v > 0 ? v : null })); }} /><em>{unitSymbol()}</em>
        </label>
        <label class="row newline" title={t().tableProps.odtOnly}><span>{t().tableProps.spaceBelow}</span>
          <input type="text" inputmode="decimal" value={num(Number(table?.attrs.marginBottom) || 0)}
            onchange={(e) => { const v = cmOf(e); if (v != null) run((c) => c.setTableAttributes({ marginBottom: v > 0 ? v : null })); }} /><em>{unitSymbol()}</em>
        </label>
        <div class="checks">
          <label class="check" title={t().tableProps.odtOnly}><input type="checkbox" checked={table?.attrs.keepRows !== true}
            onchange={(e) => { const on = e.currentTarget.checked; run((c) => c.setTableAttributes({ keepRows: on ? null : true })); }} /><span>{t().tableProps.allowSplit}</span></label>
          <label class="check"><input type="checkbox" checked={table?.attrs.keepNext === true}
            onchange={(e) => { const on = e.currentTarget.checked; run((c) => c.setTableAttributes({ keepNext: on || null })); }} /><span>{t().tableProps.keepNext}</span></label>
        </div>
        <div class="sub newline">{t().ribbon.altText}</div>
        <label class="row wide"><span>{t().tableProps.altTitle}</span>
          <input type="text" value={table?.attrs.altTitle ?? ''} dir="auto"
            onchange={(e) => { const v = e.currentTarget.value.trim(); run((c) => c.setTableAttributes({ altTitle: v || null })); }} />
        </label>
        <label class="row wide"><span>{t().tableProps.altDescription}</span>
          <input type="text" value={table?.attrs.altText ?? ''} dir="auto"
            onchange={(e) => { const v = e.currentTarget.value.trim(); run((c) => c.setTableAttributes({ altText: v || null })); }} />
        </label>
        <div class="sub newline">{t().tableProps.wrapping}</div>
        <label class="row newline"><span>{t().tableProps.wrapping}</span>
          <select value={frame ? 'around' : 'none'} disabled={!frame && !canFloat} title={!frame && !canFloat ? t().tableProps.wrapBodyOnly : undefined}
            onchange={(e) => { const on = e.currentTarget.value === 'around'; run((c) => c.setTableWrap(on)); }}>
            <option value="none">{t().tableProps.wrapNone}</option>
            <option value="around">{t().tableProps.wrapAround}</option>
          </select>
        </label>
        {#if frame}
          <label class="row"><span>{t().tableProps.horizontal}</span>
            <select value={frame.node.attrs.wrapOffset != null ? 'offset' : frame.node.attrs.wrap === 'right' ? 'right' : 'left'}
              onchange={(e) => { const v = e.currentTarget.value; run((c) => c.setTextBoxAttrs(v === 'offset' ? { wrapOffset: 0, wrap: 'left' } : { wrapOffset: null, wrap: v as 'left' | 'right' })); }}>
              <option value="left">{t().tableProps.left}</option>
              <option value="right">{t().tableProps.right}</option>
              <option value="offset">{t().tableProps.fromMargin}</option>
            </select>
          </label>
          <label class="row newline"><span>{t().tableProps.fromMargin}</span>
            <input type="text" inputmode="decimal" value={num(frame.node.attrs.wrapOffset ?? 0)}
              onchange={(e) => { const v = cmOf(e); if (v != null) run((c) => c.setTextBoxAttrs({ wrapOffset: v, wrap: 'left' })); }} /><em>{unitSymbol()}</em>
          </label>
          <label class="row"><span>{t().tableProps.vertical}</span>
            <input type="text" inputmode="decimal" value={num(topOf(frame))}
              onchange={(e) => { const v = cmOf(e); if (v != null) run((c) => c.setTextBoxAttrs({ wrapOffsetY: v || (frame.node.attrs.wrapFromPage || frame.node.attrs.wrapFromBody ? 0 : null) })); }} /><em>{unitSymbol()}</em>
          </label>
          <label class="row newline"><span>{t().tableProps.measuredFrom}</span>
            <select value={frameFrom(frame.node.attrs)}
              onchange={(e) => measureFrom(e.currentTarget.value as FrameFrom)}>
              <option value="paragraph">{t().tableProps.fromParagraph}</option>
              <option value="margin">{t().image.fromMargin}</option>
              <option value="page">{t().tableProps.fromPage}</option>
            </select>
          </label>
          <label class="row"><span>{t().tableProps.distanceSides}</span>
            <input type="text" inputmode="decimal" value={num(gap?.left ?? 0)}
              onchange={(e) => { const v = cmOf(e); if (v != null && gap) run((c) => c.setTextBoxAttrs({ wrapDist: { ...gap, left: Math.max(0, v), right: Math.max(0, v) } })); }} /><em>{unitSymbol()}</em>
          </label>
          <label class="row newline"><span>{t().tableProps.distanceAbove}</span>
            <input type="text" inputmode="decimal" value={num(gap?.top ?? 0)}
              onchange={(e) => { const v = cmOf(e); if (v != null && gap) run((c) => c.setTextBoxAttrs({ wrapDist: { ...gap, top: Math.max(0, v), bottom: Math.max(0, v) } })); }} /><em>{unitSymbol()}</em>
          </label>
        {/if}
      </div>

      <div class="grid" class:off={tab !== 'row'}>
        <label class="row"><span>{t().tableProps.heightRule}</span>
          <select value={rule} onchange={(e) => setRule(e.currentTarget.value)}>
            <option value="auto">{t().tableProps.auto}</option>
            <option value="atLeast">{t().tableProps.atLeast}</option>
            <option value="exact">{t().tableProps.exactly}</option>
          </select>
        </label>
        <label class="row"><span>{t().tableProps.rowHeight}</span>
          <input type="text" inputmode="decimal" disabled={rule === 'auto'} value={num(row?.cm)}
            onchange={(e) => { const v = cmOf(e); if (v != null && v > 0) run((c) => c.setRowHeight(v, rule === 'exact')); }} /><em>{unitSymbol()}</em>
        </label>
        <div class="checks">
          <label class="check"><input type="checkbox" checked={!!st && rowMayBreak(st)}
            onchange={(e) => { const on = e.currentTarget.checked; run((c) => c.setRowAttributes({ cantSplit: !on })); }} /><span>{t().tableProps.rowMayBreak}</span></label>
          <label class="check"><input type="checkbox" checked={!!st && repeatsHeader(st)}
            onchange={(e) => { const on = e.currentTarget.checked; run((c) => c.setTableAttributes({ repeatHeader: on || null })); }} /><span>{t().tableProps.repeatHeader}</span></label>
        </div>
      </div>

      <div class="grid" class:off={tab !== 'column'}>
        <label class="row"><span>{t().tableProps.columnWidth}</span>
          <input type="text" inputmode="decimal" disabled={colWidth == null} value={num(colWidth)}
            onchange={(e) => { const v = cmOf(e); if (v != null && v > 0) run((c) => c.setColumnWidth(v)); }} /><em>{unitSymbol()}</em>
        </label>
      </div>

      <div class="grid" class:off={tab !== 'cell'}>
        <label class="row"><span>{t().tableProps.verticalAlign}</span>
          <select value={vAlign} onchange={(e) => { const v = e.currentTarget.value; run((c) => c.setCellAttribute('verticalAlign', v === 'top' ? null : v)); }}>
            {#if vAlign === ''}<option value="">—</option>{/if}
            <option value="top">{t().tableProps.top}</option>
            <option value="middle">{t().tableProps.middle}</option>
            <option value="bottom">{t().tableProps.bottom}</option>
          </select>
        </label>
        <label class="row"><span>{t().table.textFlow}</span>
          <select value={flow ?? 'none'} onchange={(e) => { const v = e.currentTarget.value; run((c) => c.setCellAttribute('textFlow', v === 'none' ? null : v)); }}>
            {#if flow === ''}<option value="">—</option>{/if}
            {#each TEXT_FLOWS as f (f.icon)}<option value={f.key ?? 'none'}>{f.label()}</option>{/each}
          </select>
        </label>
        <label class="row newline" title={t().tableProps.odtOnly}><span>{t().table.numberFormat}</span>
          <select value={numFormat} onchange={(e) => { const v = e.currentTarget.value as CellFormat; run((c) => c.setCellNumberFormat(v)); }}>
            {#each CELL_FORMATS as f}<option value={f}>{t().table.numberFormats[f]}</option>{/each}
          </select>
        </label>
        <div class="sub newline">{t().tableProps.cellMargins}</div>
        {#each (['top', 'bottom', 'left', 'right'] as const) as edge}
          {@const i = ['top', 'right', 'bottom', 'left'].indexOf(edge)}
          <label class="row" class:newline={edge === 'top' || edge === 'left'}><span>{t().toolbarExpanded.margins[edge]}</span>
            <input type="text" inputmode="decimal" disabled={!padding} value={padding ? num(padding[sideIndex(i)]) : ''}
              onchange={(e) => setPadding(i, cmOf(e))} /><em>{unitSymbol()}</em>
          </label>
        {/each}
        <div class="row newline"><span>{t().tableProps.shading}</span>
          <ColorPicker editor={null} currentColor={shade || null} defaultColor={shade || '#D9D9D9'} title={t().table.cellShading} chevronTitle={t().table.chooseCellColor}
            clearLabel={t().table.noFill} onApply={(c) => run((ch) => ch.setCellAttribute('backgroundColor', c))}
            onClear={() => run((ch) => ch.setCellAttribute('backgroundColor', null))} icon={shadeIcon} />
        </div>
      </div>
      {/key}

      <div class="borders" class:off={tab !== 'borders'}>
        <TableBorderPicker {editor} {tick} inline />
      </div>
    </div>

    <div class="actions">
      <span class="spacer"></span>
      <button class="primary" onclick={() => (open = false)}>{t().common.close}</button>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    width: max-content;
    min-width: 560px;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  h2 { font-size: 1rem; }

  .tabs { display: flex; gap: 2px; border-bottom: 1px solid var(--color-border); }
  .tabs button {
    border: none;
    background: none;
    padding: 6px 12px;
    border-bottom: 2px solid transparent;
    color: var(--color-text-muted);
    font: inherit;
    cursor: pointer;
  }
  .tabs button.active { color: var(--color-text); border-bottom-color: var(--color-primary); }

  /* Every pane shares one cell, so switching tabs never resizes the dialog. */
  .panes { display: grid; }
  .panes > * { grid-area: 1 / 1; }
  .off { visibility: hidden; }

  /* One grid of two equal columns: every field ends on the same edge (ParagraphDialog). */
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 20px; align-content: start; }
  .newline { grid-column: 1; }
  .sub { grid-column: 1 / -1; margin-top: 4px; font-weight: 600; color: var(--color-text); }

  .row { display: flex; align-items: center; gap: 8px; }
  .row > span { flex: 1; white-space: nowrap; color: var(--color-text-muted); }
  .row em { width: 2em; font-style: normal; color: var(--color-text-muted); }

  @media (max-width: 600px) {
    .grid { grid-template-columns: 1fr; }
    .row > span { white-space: normal; }
  }

  .row input, .row select {
    width: 96px;
    height: 26px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }
  .row select { width: calc(96px + 2em + 8px); }
  .row input { text-align: right; }
  .row.wide { grid-column: 1 / -1; }
  .row.wide input { flex: 3; text-align: start; }
  .row :disabled { opacity: 0.5; }

  .checks { display: flex; flex-direction: column; gap: 6px; grid-column: 1 / -1; margin-top: 4px; }
  .check { display: flex; align-items: center; gap: 8px; cursor: pointer; }

  .shade-glyph {
    width: 16px;
    height: 16px;
    border: 1px solid currentColor;
    border-radius: 2px;
    background: repeating-linear-gradient(45deg, currentColor 0 1px, transparent 1px 3px);
  }

  .actions { display: flex; align-items: center; gap: 8px; margin-top: 4px; }
  .spacer { flex: 1; }

  .actions button {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 5px 14px;
    font: inherit;
    cursor: pointer;
  }
  .actions button:hover { background: var(--color-btn-hover); }
  .actions .primary { background: var(--color-primary); border-color: var(--color-primary); color: #fff; }
  .actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
