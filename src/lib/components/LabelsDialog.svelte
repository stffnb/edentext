<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts" module>
  // The ribbon's and the island's Labels… command.
  export const openLabelsDialog = () => window.dispatchEvent(new Event('odf-labels-dialog'));
</script>

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import type { TemplateData } from '../templates/types';
  import { fieldToken } from '../utils/fieldCondition';
  import { labelDocument, labelsTooFull, sheetFits, LABEL_SHEETS, MAX_LABEL_LINES, MAX_LABEL_MARGIN, type LabelSheet } from '../utils/labels';
  import { mailMerge } from '../storage/mailMerge.svelte';
  import { pickMergeSource } from './mailMerge';
  import { formatDecimal } from '../i18n/number';
  import { cmToUnit, lengthUnit, unitStep, unitSymbol, unitToCm, type LengthUnit } from '../i18n/lengthUnit.svelte';
  import { ltrIsland } from '../i18n/shortcut';
  import { t } from '../i18n/i18n.svelte';

  // Mail Merge ▸ Labels…: a sheet format and one text, repeated or filled per record, make a
  // new document (docs/architecture/mail-merge.md, Labels). What was entered stays for the
  // next opening, so a wrong measure is corrected and the sheet made again.
  let { editor, onApply }: { editor: Editor | null; onApply: (data: TemplateData) => void } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let textEl = $state<HTMLTextAreaElement | null>(null);
  let sheet = $state<LabelSheet>({ ...(LABEL_SHEETS.find((s) => s.page === (lengthUnit() === 'in' ? 'letter' : 'A4')) ?? LABEL_SHEETS[0]) });
  let text = $state('');
  let perRecord = $state(true);
  let first = $state(1);

  $effect(() => {
    const open = () => dialogEl && !dialogEl.open && dialogEl.showModal();
    window.addEventListener('odf-labels-dialog', open);
    return () => window.removeEventListener('odf-labels-dialog', open);
  });

  const m = $derived(t().mailMerge);
  const source = $derived(mailMerge.source);
  const merging = $derived(perRecord && !!source?.records.length);
  const preset = $derived(LABEL_SHEETS.findIndex((s) => (Object.keys(s) as (keyof LabelSheet)[]).every((k) => s[k] === sheet[k])));
  const fits = $derived(sheetFits(sheet));
  const perSheet = $derived(sheet.cols * sheet.rows);
  const start = $derived(Math.min(perSheet, first));
  const placed = $derived(!merging || source!.fields.some((f) => text.toLowerCase().includes(fieldToken(f).toLowerCase())));
  const ready = $derived(fits && !!text.trim() && placed);
  const full = $derived(ready && labelsTooFull(sheet, text, merging ? source : null));
  const labels = $derived(merging ? source!.records.length : perSheet - start + 1);

  // Sheets are sold in millimetres, on Letter in inches; the fields take the reader's unit,
  // a label's centimetres as millimetres.
  const size = (mm: number, u: LengthUnit) => formatDecimal(Math.round(cmToUnit(mm / 10, u) * 100) / 100, 2);
  function sheetName(s: LabelSheet): string {
    const u = s.page === 'letter' ? 'in' : 'mm';
    return ltrIsland(`${s.cols} × ${s.rows}, ${size(s.width, u)} × ${size(s.height, u)} ${unitSymbol(u)}`);
  }
  const unit = $derived(lengthUnit() === 'cm' ? 'mm' : lengthUnit());
  const MEASURES = ['width', 'height', 'top', 'left', 'gapX', 'gapY'] as const;
  const shown = (mm: number) => Math.round(cmToUnit(mm / 10, unit) * 1000) / 1000;
  function measure(key: (typeof MEASURES)[number], input: HTMLInputElement) {
    const v = input.valueAsNumber;
    if (Number.isFinite(v)) sheet[key] = Math.max(0, Math.round(unitToCm(v, unit) * 1e5) / 1e4);
  }
  function count(input: HTMLInputElement, max: number): number {
    return Math.min(max, Math.max(1, Math.round(input.valueAsNumber) || 1));
  }

  function insertColumn(name: string) {
    if (!textEl) return;
    textEl.setRangeText(fieldToken(name), textEl.selectionStart, textEl.selectionEnd, 'end');
    text = textEl.value;
    textEl.focus();
  }

  function apply() {
    if (!ready) return;
    dialogEl?.close();
    onApply(labelDocument($state.snapshot(sheet), text, merging ? source : null, start));
  }
</script>

<dialog bind:this={dialogEl} class="labels-dialog" aria-label={m.labels} onclick={(e) => e.target === dialogEl && dialogEl?.close()}>
  <div class="body">
    <h2>{m.labels}</h2>
    <label class="row">
      <span>{m.labelSheet}</span>
      <select value={String(preset)} onchange={(e) => { const s = LABEL_SHEETS[Number(e.currentTarget.value)]; if (s) sheet = { ...s }; }}>
        {#each ['A4', 'letter'] as const as page}
          <optgroup label={t().toolbarExpanded.pageFormats[page]}>
            {#each LABEL_SHEETS as s, i}{#if s.page === page}<option value={String(i)}>{sheetName(s)}</option>{/if}{/each}
          </optgroup>
        {/each}
        <option value="-1" disabled={preset >= 0}>{m.labelCustom}</option>
      </select>
    </label>
    <div class="grid">
      <label><span>{t().toolbarExpanded.pageFormat}</span>
        <select value={sheet.page} onchange={(e) => (sheet.page = e.currentTarget.value as LabelSheet['page'])}>
          {#each ['A4', 'letter'] as const as page}<option value={page}>{t().toolbarExpanded.pageFormats[page]}</option>{/each}
        </select></label>
      <label><span>{m.labelFirst}</span>
        <input type="number" min="1" max={perSheet} step="1" value={start} title={m.labelFirstHint} onchange={(e) => { first = count(e.currentTarget, perSheet); e.currentTarget.value = String(first); }} /></label>
      <label><span>{t().table.columns}</span>
        <input type="number" min="1" max={MAX_LABEL_LINES} step="1" value={sheet.cols} onchange={(e) => { sheet.cols = count(e.currentTarget, MAX_LABEL_LINES); e.currentTarget.value = String(sheet.cols); }} /></label>
      <label><span>{t().table.rowsField}</span>
        <input type="number" min="1" max={MAX_LABEL_LINES} step="1" value={sheet.rows} onchange={(e) => { sheet.rows = count(e.currentTarget, MAX_LABEL_LINES); e.currentTarget.value = String(sheet.rows); }} /></label>
      {#each MEASURES as key}
        <label><span>{m.labelMeasures[key]} ({unitSymbol(unit)})</span>
          <input type="number" min="0" max={key === 'width' || key === 'height' ? undefined : shown(MAX_LABEL_MARGIN)} step={unitStep(unit)} value={shown(sheet[key])}
            oninput={(e) => measure(key, e.currentTarget)} onblur={(e) => (e.currentTarget.value = String(shown(sheet[key])))} /></label>
      {/each}
    </div>
    {#if source?.records.length}
      <div class="modes" role="radiogroup" aria-label={m.labels}>
        <label><input type="radio" name="labels-mode" checked={perRecord} onchange={() => (perRecord = true)} /> {m.labelPerRecord}</label>
        <label><input type="radio" name="labels-mode" checked={!perRecord} onchange={() => (perRecord = false)} /> {m.labelSame}</label>
      </div>
    {/if}
    <textarea bind:this={textEl} bind:value={text} rows="5" dir="auto" aria-label={m.labelText} placeholder={m.labelText}></textarea>
    {#if merging}
      <div class="columns">
        {#each source!.fields as name}<button type="button" onclick={() => insertColumn(name)}><bdi>{name}</bdi></button>{/each}
      </div>
    {/if}
    {#if !fits}
      <p class="error" role="alert">{m.labelsTooLarge}</p>
    {:else if merging && !placed}
      <p class="note">{m.labelPlaceField}</p>
    {:else}
      <p class="note">{m.labelCount}: {labels} · {m.labelSheets}: {Math.ceil((labels + start - 1) / perSheet)}</p>
      {#if full}<p class="error" role="alert">{m.labelsTooFull}</p>{/if}
    {/if}
    <div class="actions">
      <button type="button" title={source ? `${source.name} · ${m.records}: ${source.records.length}` : m.sourceHint} onclick={() => pickMergeSource(editor)}>{m.source}…</button>
      <span class="spacer"></span>
      <button type="button" onclick={() => dialogEl?.close()}>{t().common.cancel}</button>
      <button type="button" class="primary" disabled={!ready} onclick={apply}>{t().common.ok}</button>
    </div>
  </div>
</dialog>

<style>
  .body { display: flex; flex-direction: column; gap: 10px; width: 500px; padding: 18px 20px 16px; font-family: var(--font-sans); font-size: 0.85rem; }
  h2 { font-size: 1rem; }
  .row { display: flex; align-items: center; gap: 8px; }
  .row > span { color: var(--color-text-muted); }
  .row select { flex: 1; min-width: 0; }
  .grid { display: grid; grid-template-columns: 1fr 84px 1fr 84px; gap: 8px 10px; align-items: center; }
  .grid label { display: contents; }
  .grid span { color: var(--color-text-muted); }
  select, input[type='number'], textarea {
    box-sizing: border-box; min-width: 0; height: 26px; border: 1px solid var(--color-border); border-radius: var(--radius);
    background: var(--color-surface); color: var(--color-text); padding: 0 6px; font: inherit;
  }
  .grid select, .grid input { width: 100%; }
  input[type='number'] { padding-inline-end: 1px; }
  input::-webkit-inner-spin-button { opacity: 1; margin-inline-start: 4px; height: 20px; }
  textarea { height: auto; padding: 6px; resize: vertical; line-height: 1.35; }
  .modes { display: flex; flex-wrap: wrap; gap: 4px 16px; }
  .modes label { display: flex; align-items: center; gap: 6px; }
  .note { color: var(--color-text-muted); margin: 0; }
  .error { color: var(--color-danger); margin: 0; }
  .columns { display: flex; flex-wrap: wrap; gap: 4px 6px; max-height: 96px; overflow-y: auto; }
  .actions { display: flex; align-items: center; gap: 8px; padding-top: 4px; }
  .spacer { flex: 1; }
  button {
    border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text);
    padding: 5px 14px; font: inherit; cursor: pointer;
  }
  .columns button { padding: 2px 8px; }
  button:hover:not(:disabled) { background: var(--color-btn-hover); }
  button:disabled { opacity: 0.5; cursor: default; }
  .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }
  .primary:hover:not(:disabled) { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
  @media (max-width: 600px) { .grid { grid-template-columns: 1fr 96px; } }
</style>
