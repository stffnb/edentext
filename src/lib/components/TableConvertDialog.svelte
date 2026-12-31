<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { untrack } from 'svelte';
  import { holdColumns, holdSelection } from '../editor/held';
  import type { Editor } from '@tiptap/core';
  import { TABLE_SEPARATORS, type TableSeparator } from '../editor/extensions/tableConvert';
  import { t } from '../i18n/i18n.svelte';

  // Word's Convert Text to Table and Convert Table to Text: where the text is separated
  // and, for paragraphs, how many cells a row takes.
  let { mode = $bindable(null), editor }: { mode?: 'toTable' | 'toText' | null; editor: Editor | null } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let separator = $state<TableSeparator>('tab');
  let columns = $state(2);

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (mode && !el.open) el.showModal();
    else if (!mode && el.open) el.close();
  });

  let kept: (() => boolean) | null = null;
  $effect(() => {
    if (mode === 'toTable') kept = untrack(() => editor && holdSelection(editor, 'text'));
    if (mode !== 'toText') return;
    // The whole table turns into text, whichever cell the caret is in by then.
    const table = untrack(() => holdColumns(editor));
    kept = () => !!table.now([]);
    return table.closed;
  });

  const LABEL = { tab: 'sepTabs', semicolon: 'sepSemicolons', comma: 'sepCommas', paragraph: 'sepParagraphs' } as const;

  function apply() {
    if (!kept?.()) return;
    const chain = editor?.chain().focus();
    if (mode === 'toTable') chain?.textToTable(separator, Math.max(1, Math.min(63, Math.round(columns) || 1))).run();
    else if (mode === 'toText') chain?.tableToText(separator).run();
    mode = null;
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (mode = null)}
  onclick={(e) => e.target === dialogEl && (mode = null)}
  aria-label={mode === 'toText' ? t().table.tableToText : t().table.textToTable}
>
  <div class="body">
    <h2>{mode === 'toText' ? t().table.tableToText : t().table.textToTable}</h2>
    <fieldset>
      <legend>{mode === 'toText' ? t().table.separateWith : t().table.separateAt}</legend>
      {#each TABLE_SEPARATORS as s}
        <label class="choice"><input type="radio" name="table-sep" value={s} bind:group={separator} />{t().table[LABEL[s]]}</label>
      {/each}
    </fieldset>
    {#if mode === 'toTable' && separator === 'paragraph'}
      <label class="row">
        <span>{t().table.numberOfColumns}</span>
        <input type="number" min="1" max="63" bind:value={columns} />
      </label>
    {/if}
    <div class="actions">
      <span class="spacer"></span>
      <button onclick={() => (mode = null)}>{t().common.cancel}</button>
      <button class="primary" onclick={apply}>{t().common.ok}</button>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 320px;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  h2 { font-size: 1rem; margin-bottom: 4px; }

  fieldset {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px 12px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    padding: 6px 10px 8px;
  }
  legend { color: var(--color-text-muted); padding: 0 4px; }
  .choice { display: flex; align-items: center; gap: 6px; }

  .row { display: flex; align-items: center; gap: 8px; }
  .row > span { flex: 1; color: var(--color-text-muted); }
  .row input {
    height: 26px;
    width: 70px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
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
  .actions .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }
  .actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
