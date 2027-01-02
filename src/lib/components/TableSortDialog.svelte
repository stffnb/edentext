<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import type { Editor } from '@tiptap/core';
  import { holdColumns, holdSelection } from '../editor/held';
  import { t } from '../i18n/i18n.svelte';
  import { colName } from '../utils/tableFormula';
  import type { SortKey, SortType, TableSortOptions } from '../editor/extensions/tableSort';
  // LibreOffice's Table ▸ Sort / Word's Layout ▸ Sort: the three keys both offer, the
  // later ones off at column "none". The parent holds the cell selection it runs against.
  // `paragraphs` asks for one key without a column, for a sort of paragraphs.
  let {
    editor,
    paragraphs = false,
    columns = 1,
    column = 0,
    headers = [],
    headerRow = false,
    onApply,
    onClose,
  }: {
    editor: Editor | null;
    paragraphs?: boolean;
    columns?: number;
    /** The cursor's column, which is what the dialog offers first. */
    column?: number;
    /** The first row's texts, which name the columns while it is a header. */
    headers?: string[];
    headerRow?: boolean;
    onApply: (options: TableSortOptions) => void;
    onClose: () => void;
  } = $props();

  // Seeded from the cell the dialog opened on; from there the fields are the user's.
  const seed = untrack(() => Math.min(Math.max(0, column), Math.max(0, columns - 1)));
  let keys = $state<SortKey[]>(untrack(() => (paragraphs ? [seed] : [seed, -1, -1])).map((c) => ({ column: c, descending: false, type: 'auto' })));
  let header = $state(untrack(() => headerRow));
  // A name two columns share says which by the letter too.
  const names = $derived(Array.from({ length: columns }, (_, c) => {
    const name = header ? headers[c] : '';
    return !name ? colName(c) : headers.indexOf(name) === headers.lastIndexOf(name) ? name : `${name} (${colName(c)})`;
  }));
  let root = $state<HTMLElement | null>(null);

  $effect(() => {
    queueMicrotask(() => root?.querySelector('select')?.focus());
  });

  const types: { v: SortType; label: string }[] = $derived([
    { v: 'auto', label: t().table.sortTypeAuto },
    { v: 'number', label: t().table.sortTypeNumber },
    { v: 'text', label: t().table.sortTypeText },
  ]);

  const kept = untrack(() => (paragraphs && editor ? holdSelection(editor, 'text') : null));
  const held = untrack(() => holdColumns(paragraphs ? null : editor));
  onDestroy(held.closed);
  function apply() {
    const picked = keys.filter((k) => k.column >= 0), now = held.now(picked.map((k) => k.column));
    if (now && (!kept || kept())) onApply({ keys: picked.map((k, i) => ({ ...k, column: now[i] })), headerRow: header });
  }

  function onKeydown(e: KeyboardEvent) {
    // On a button Enter is its own click: Cancel cancels.
    if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); apply(); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  }
</script>

<div
  class="sort-dialog ui-zoom"
  bind:this={root}
  role="dialog"
  tabindex="-1"
  aria-label={paragraphs ? t().sort.title : t().table.sortDialogLabel}
  onkeydown={onKeydown}
>
  <div class="sort-keys" class:paragraphs>
    {#each keys as key, i}
      <span class="sort-label">{paragraphs ? t().table.sortType : i === 0 ? t().table.sortBy : t().table.sortThenBy}</span>
      {#if !paragraphs}
        <select bind:value={key.column} aria-label={i === 0 ? t().table.sortBy : t().table.sortThenBy}>
          {#if i > 0}<option value={-1}>{t().table.sortNone}</option>{/if}
          {#each names as name, c}
            <option value={c}>{name}</option>
          {/each}
        </select>
      {/if}
      <select bind:value={key.type} aria-label={t().table.sortType} disabled={key.column < 0}>
        {#each types as ty}<option value={ty.v}>{ty.label}</option>{/each}
      </select>
      <select bind:value={key.descending} aria-label={t().table.sortDirection} disabled={key.column < 0}>
        <option value={false}>{t().table.sortAscending}</option>
        <option value={true}>{t().table.sortDescending}</option>
      </select>
    {/each}
  </div>
  <label class="sort-radio">
    <input type="checkbox" bind:checked={header} />
    <span>{paragraphs ? t().sort.header : t().table.sortHeaderRow}</span>
  </label>
  <div class="sort-actions">
    <span class="sort-spacer"></span>
    <button class="sort-cancel" onclick={onClose}>{t().common.cancel}</button>
    <button class="sort-apply" onclick={apply}>{t().common.ok}</button>
  </div>
</div>

<style>
  .sort-dialog {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    max-width: calc(100vw / var(--zoomed, 1) - 16px);
    padding: 0.6rem;
    background: var(--color-toolbar-bg, #fff);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18);
  }

  .sort-keys {
    display: grid;
    grid-template-columns: auto repeat(3, minmax(0, auto));
    align-items: center;
    gap: 0.35rem 0.4rem;
    font-size: 0.75rem;
    color: var(--color-text);
  }

  .sort-keys.paragraphs { grid-template-columns: auto 1fr 1fr; }

  select {
    width: 100%;
    min-width: 4.5rem;
    max-width: 12rem;
    padding: 0.3rem 0.4rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    font-size: 0.85rem;
  }

  select:disabled { opacity: 0.5; }

  .sort-radio {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.75rem;
    color: var(--color-text);
  }

  .sort-actions {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .sort-spacer { flex: 1; }

  .sort-actions button {
    height: 1.8rem;
    padding: 0 0.7rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text);
    font-size: 0.8rem;
    cursor: pointer;
  }

  .sort-actions button:hover { background: var(--color-hover, rgba(0, 0, 0, 0.06)); }
  .sort-apply { border-color: var(--color-accent, #1a56db) !important; color: var(--color-accent, #1a56db); }
</style>
