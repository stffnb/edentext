<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import type { HeldNode } from '../editor/held';
  import { locale, t } from '../i18n/i18n.svelte';
  import { numberLocale } from '../utils/tableFormula';
  import ColorPicker from './ColorPicker.svelte';
  import { applyChart, chartAt } from '../editor/chart';
  import { chartDataSvgUrl } from '../import/chart';
  import { axisAfterEdit, CHART_KINDS, chartNumber, DEFAULT_ACCENTS, MAX_ROWS, MAX_SERIES, sampleChart, type ChartData, type ChartKind } from '../utils/chartData';

  // Insert ▸ Chart and Edit Chart…: type, title, legend and a small table of categories
  // (rows) by series (columns), with a live preview. `held` is the chart being edited.
  let { open = $bindable(false), editor, held }: { open?: boolean; editor: Editor | null; held: HeldNode | null } = $props();

  type Row = { category: string; values: string[]; colors: (string | null)[] };
  type Col = { name: string; color: string };

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let kind = $state<ChartKind>('column');
  let stacked = $state(false);
  let title = $state('');
  let legend = $state(true);
  let opened = $state.raw<ChartData | null>(null); // as it was: its axis is kept through an edit
  let cols = $state<Col[]>([]);
  let rows = $state<Row[]>([]);

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  // Filled once per opening, from the chart `held` or the sample table.
  $effect(() => {
    if (!open) return;
    const found = held?.pos != null ? chartAt(held.editor, held.pos) : null;
    if (held && !found) { open = false; return; }
    const d = found ?? sampleChart({ category: t().chart.category, series: t().chart.series });
    kind = d.kind;
    stacked = d.stacked;
    title = d.title;
    legend = d.legend;
    opened = d;
    cols = d.series.map((s) => ({ name: s.name, color: s.color }));
    rows = d.categories.map((category, i) => ({ category, values: d.series.map((s) => (s.values[i] == null ? '' : String(s.values[i]))), colors: d.series.map((s) => s.points?.[i] ?? null) }));
  });

  // Either mark reads as decimal (chartNumber); anything not a number is a gap.
  let decimal = $derived(numberLocale(locale()).decimal);
  const num = (s: string): number | null => chartNumber(s, decimal);

  let table = $derived<ChartData>({
    kind, stacked: stacked && kind !== 'pie', title: title.trim(), legend,
    categories: rows.map((r) => r.category),
    series: cols.map((c, i) => ({ name: c.name, color: c.color, values: rows.map((r) => num(r.values[i] ?? '')),
      ...(rows.some((r) => r.colors[i]) ? { points: rows.map((r) => r.colors[i] ?? null) } : {}) })),
  });
  let data = $derived.by<ChartData>(() => {
    const axis = opened ? axisAfterEdit(opened, table) : undefined;
    return axis ? { ...table, axis } : table;
  });
  let preview = $derived(open && cols.length ? chartDataSvgUrl(data, 360, 210) : '');

  function addRow() {
    rows.push({ category: `${t().chart.category} ${rows.length + 1}`, values: cols.map(() => ''), colors: cols.map(() => null) });
  }
  function addCol() {
    cols.push({ name: `${t().chart.series} ${cols.length + 1}`, color: DEFAULT_ACCENTS[cols.length % DEFAULT_ACCENTS.length] });
    for (const r of rows) { r.values.push(''); r.colors.push(null); }
  }
  function removeCol(i: number) {
    cols.splice(i, 1);
    for (const r of rows) { r.values.splice(i, 1); r.colors.splice(i, 1); }
  }

  function apply() {
    if (!editor || !cols.length || !rows.length) return;
    const pos = held ? held.take() : null;
    if (held && pos === null) return;
    applyChart(held?.editor ?? editor, $state.snapshot(data) as ChartData, pos);
    open = false;
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={!held ? t().chart.insertTitle : t().chart.editTitle}
>
  <div class="body">
    <h2>{!held ? t().chart.insertTitle : t().chart.editTitle}</h2>

    <div class="top">
      <div class="fields">
        <label class="row">
          <span>{t().chart.type}</span>
          <select bind:value={kind} data-chart-kind>
            {#each CHART_KINDS as k (k)}<option value={k}>{t().chart.kinds[k]}</option>{/each}
          </select>
        </label>
        <label class="row">
          <span>{t().chart.title}</span>
          <input bind:value={title} data-chart-title />
        </label>
        <div class="row checks">
          <span></span>
          <label><input type="checkbox" bind:checked={legend} /> {t().chart.legend}</label>
          <label><input type="checkbox" bind:checked={stacked} disabled={kind === 'pie'} /> {t().chart.stacked}</label>
        </div>
        {#if kind === 'pie' && cols.length > 1}<p class="hint">{t().chart.pieHint}</p>{/if}
      </div>
      {#if preview}<img class="preview" src={preview} alt={t().chart.preview} />{/if}
    </div>

    <div class="grid-wrap">
      <table class="grid">
        <thead>
          <tr>
            <th></th>
            {#each cols as c, i (i)}
              <th>
                <div class="head">
                  <input bind:value={c.name} aria-label={`${t().chart.series} ${i + 1}`} />
                  <ColorPicker editor={null} currentColor={c.color} defaultColor={c.color} title={t().chart.color} chevronTitle={t().chart.color}
                    onApply={(color) => { c.color = color; if (kind !== 'pie') for (const r of rows) r.colors[i] = null; }} onClear={() => {}} />
                  <button class="x" title={t().chart.removeSeries} aria-label={t().chart.removeSeries} disabled={cols.length < 2} onclick={() => removeCol(i)}>×</button>
                </div>
              </th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each rows as r, ri (ri)}
            <tr>
              <td><input class="cat" bind:value={r.category} aria-label={`${t().chart.category} ${ri + 1}`} /></td>
              {#each cols as _c, ci (ci)}
                <td><input class="val" inputmode="decimal" bind:value={r.values[ci]} aria-label={`${cols[ci].name}, ${r.category}`} /></td>
              {/each}
              <td><button class="x" title={t().chart.removeRow} aria-label={t().chart.removeRow} disabled={rows.length < 2} onclick={() => rows.splice(ri, 1)}>×</button></td>
            </tr>
          {/each}
        </tbody>
      </table>
      <button class="add" onclick={addRow} disabled={rows.length >= MAX_ROWS}>+ {t().chart.addRow}</button>
      <button class="add" onclick={addCol} title={t().chart.addSeries} disabled={cols.length >= MAX_SERIES}>+ {t().chart.series}</button>
    </div>

    <div class="actions">
      <span class="spacer"></span>
      <button onclick={() => (open = false)}>{t().common.cancel}</button>
      <button class="primary" data-chart-apply onclick={apply}>{!held ? t().common.insert : t().common.ok}</button>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: min(760px, 92vw);
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }
  h2 { font-size: 1rem; }

  .top { display: flex; gap: 14px; align-items: flex-start; }
  @media (max-width: 600px) { .top { flex-direction: column; align-items: stretch; } .preview { align-self: center; max-width: 100%; } }
  .fields { flex: 1; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
  .row { display: flex; align-items: center; gap: 8px; }
  .row > span { flex: 0 0 4.5rem; }
  .checks { gap: 14px; }
  .checks label { display: flex; align-items: center; gap: 4px; }
  .hint { color: var(--color-text-muted, #666); font-size: 0.8rem; margin: 0; }
  .preview { width: 270px; height: auto; border: 1px solid var(--color-border); border-radius: var(--radius); background: #fff; }

  input, select {
    min-width: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 3px 6px;
    font: inherit;
  }
  .row input, .row select { flex: 1; }

  .grid-wrap { max-height: 40vh; overflow: auto; border: 1px solid var(--color-border); border-radius: var(--radius); padding: 6px; }
  .grid { border-collapse: collapse; }
  .grid th, .grid td { padding: 2px; font-weight: normal; vertical-align: middle; }
  .head { display: flex; align-items: center; gap: 2px; }
  .head input { width: 5.5rem; }
  input.cat { width: 8rem; }
  input.val { width: 5.5rem; text-align: end; }

  button {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    font: inherit;
    cursor: pointer;
  }
  button:hover:not(:disabled) { background: var(--color-btn-hover); }
  button:disabled { opacity: 0.4; cursor: default; }
  .x { width: 1.5rem; height: 1.5rem; padding: 0; line-height: 1; }
  .add { padding: 2px 8px; white-space: nowrap; margin-top: 4px; }

  .actions { display: flex; align-items: center; gap: 8px; padding-top: 4px; }
  .spacer { flex: 1; }
  .actions button { padding: 5px 14px; }
  .actions .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }
  .actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
