<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import type { Editor } from '@tiptap/core';
  import { holdCell } from '../editor/held';
  import { t } from '../i18n/i18n.svelte';
  import { FORMULA_FUNCTIONS } from '../utils/tableFormula';
  import { CELL_FORMATS, type CellFormat } from '../utils/cellFormat';
  // Word's Table ▸ Formula: the guessed formula, editable, plus the function list to
  // paste from and the number format its result is printed in (Word's own dialog has
  // both). The parent mounts it and holds the cell the formula is set on.
  let {
    editor,
    cell = null,
    initial = '=SUM(ABOVE)',
    initialFormat = null,
    guessFormat = () => null,
    onApply,
    onClose,
  }: {
    editor: Editor | null;
    /** The cell's name (A1), which is how a formula refers to it. */
    cell?: string | null;
    initial?: string;
    /** The cell's own format; null = none chosen yet, so the formula's cells propose one. */
    initialFormat?: CellFormat | null;
    guessFormat?: (formula: string) => CellFormat | null;
    onApply: (formula: string, format: CellFormat | null) => void;
    onClose: () => void;
  } = $props();

  // Seeded from the cell the dialog opened on; from there the field is the user's.
  let text = $state(untrack(() => initial));
  let chosen = $state<CellFormat | null>(untrack(() => initialFormat));
  const format = $derived<CellFormat>(chosen ?? guessFormat(text) ?? 'general');
  let field = $state<HTMLInputElement | null>(null);

  $effect(() => {
    queueMicrotask(() => field?.focus());
    queueMicrotask(() => field?.select());
  });

  // A formula the cell no longer has is an empty field, which clears it.
  const held = untrack(() => holdCell(editor));
  onDestroy(held.closed);

  function apply() {
    if (held.there()) onApply(text.trim().replace(/^=/, ''), format === 'general' ? null : format);
  }

  function paste(fn: string) {
    text = text.trim() ? `${text}${fn}()` : `=${fn}()`;
    field?.focus();
  }

  function onKeydown(e: KeyboardEvent) {
    // On a button Enter is its own click: Cancel cancels.
    if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); apply(); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  }
</script>

<div class="formula-dialog ui-zoom" role="dialog" tabindex="-1" aria-label={t().table.formulaDialogLabel}>
  <label class="formula-row">
    <span>{cell ? t().table.formulaCell(cell) : t().table.formulaField}</span>
    <input bind:this={field} bind:value={text} type="text" dir="ltr" spellcheck="false" onkeydown={onKeydown} />
  </label>
  <label class="formula-row">
    <span>{t().table.numberFormat}</span>
    <select bind:value={() => format, (f) => { chosen = f; }}>
      {#each CELL_FORMATS as f}<option value={f}>{t().table.numberFormats[f]}</option>{/each}
    </select>
  </label>
  <div class="formula-funcs">
    {#each FORMULA_FUNCTIONS as fn}
      <button class="formula-fn" onclick={() => paste(fn)}>{fn}</button>
    {/each}
  </div>
  <div class="formula-actions">
    <span class="formula-spacer"></span>
    <button class="formula-cancel" onclick={onClose}>{t().common.cancel}</button>
    <button class="formula-apply" onclick={apply}>{t().common.ok}</button>
  </div>
</div>

<style>
  .formula-dialog {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    width: 17rem;
    padding: 0.6rem;
    background: var(--color-toolbar-bg, #fff);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18);
  }

  .formula-row {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 0.75rem;
    color: var(--color-text);
  }

  select {
    padding: 0.3rem 0.4rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    font-size: 0.85rem;
  }

  input {
    box-sizing: border-box;
    width: 100%;
    padding: 0.35rem 0.45rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    font-family: var(--font-mono, monospace);
    font-size: 0.85rem;
  }

  .formula-funcs {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
  }

  .formula-fn {
    padding: 0.15rem 0.35rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text);
    font-size: 0.7rem;
    cursor: pointer;
  }

  .formula-fn:hover { background: var(--color-hover, rgba(0, 0, 0, 0.06)); }

  .formula-actions {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .formula-spacer { flex: 1; }

  .formula-actions button {
    height: 1.8rem;
    padding: 0 0.7rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text);
    font-size: 0.8rem;
    cursor: pointer;
  }

  .formula-actions button:hover { background: var(--color-hover, rgba(0, 0, 0, 0.06)); }
  .formula-apply { border-color: var(--color-accent, #1a56db) !important; color: var(--color-accent, #1a56db); }
</style>
