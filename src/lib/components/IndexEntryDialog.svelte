<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import type { HeldNode } from '../editor/held';
  import { shownRange } from '../editor/extensions/trackChanges';
  import { cleanIndexEntry } from '../editor/extensions/indexEntry';
  import { t } from '../i18n/i18n.svelte';

  // Marks a place for the alphabetical index (References ▸ Index Entry), or edits the
  // entry `held` (a double-click on it, Edit Field…): the term, the keys it files
  // under, a cross-reference printed for the page, and on a new one "mark all".
  let { open = $bindable(false), editor, held }: { open?: boolean; editor: Editor | null; held: HeldNode | null } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let term = $state('');
  let key1 = $state('');
  let key2 = $state('');
  let seeAlso = $state('');
  let markAll = $state(false);
  // The selected text a new entry was opened on, which "mark all" looks for.
  let selected = $state('');
  let editing = $state(false);

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  $effect(() => {
    if (!open || !editor) return;
    const node = held?.pos == null ? null : held.editor.state.doc.nodeAt(held.pos);
    editing = node?.type.name === 'indexEntry';
    if (editing) {
      ({ term, key1, key2, seeAlso } = cleanIndexEntry(node!.attrs));
      selected = '';
    } else {
      const { from, to } = editor.state.selection;
      selected = shownRange(editor.state.doc, from, to, ' ').trim();
      term = selected;
      key1 = key2 = seeAlso = '';
    }
    markAll = false;
  });

  function apply() {
    if (!editor || !term.trim()) return;
    const attrs = { term, key1, key2, seeAlso };
    if (editing) {
      const pos = held?.take() ?? null;
      if (!held || pos === null) return;
      held.editor.chain().focus().updateIndexEntry(pos, attrs).run();
    } else if (markAll && selected) editor.chain().focus().markAllIndexEntries(selected, attrs).run();
    else editor.chain().focus().setTextSelection(editor.state.selection.to).insertIndexEntry(term, key1, key2, seeAlso).run();
    open = false;
  }

  function remove() {
    const pos = held?.pos ?? null;
    if (held && pos !== null) held.editor.chain().focus().updateIndexEntry(pos, null).run();
    open = false;
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={t().indexEntryDialog.title}
>
  <form class="body" onsubmit={(e) => { e.preventDefault(); apply(); }}>
    <h2>{t().indexEntryDialog.title}</h2>
    <label class="row">
      <span>{t().indexEntryDialog.term}</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input bind:value={term} autofocus data-field="term" />
    </label>
    <label class="row" title={t().indexEntryDialog.keyHint}>
      <span>{t().indexEntryDialog.key1}</span>
      <input bind:value={key1} data-field="key1" />
    </label>
    <label class="row" title={t().indexEntryDialog.keyHint}>
      <span>{t().indexEntryDialog.key2}</span>
      <input bind:value={key2} disabled={!key1.trim() && !key2.trim()} data-field="key2" />
    </label>
    <label class="row" title={t().indexEntryDialog.seeAlsoTip}>
      <span>{t().indexEntryDialog.seeAlso}</span>
      <input bind:value={seeAlso} placeholder={t().indexEntryDialog.seeAlsoHint} data-field="seeAlso" />
    </label>
    {#if !editing}
      <label class="check"><input type="checkbox" bind:checked={markAll} disabled={!selected} data-field="markAll" />{t().indexEntryDialog.markAll}</label>
    {/if}
    <div class="actions">
      {#if editing}<button type="button" onclick={remove}>{t().indexEntryDialog.remove}</button>{/if}
      <span class="spacer"></span>
      <button type="button" onclick={() => (open = false)}>{t().common.cancel}</button>
      <button type="submit" class="primary" disabled={!term.trim()}>{editing ? t().common.ok : t().indexEntryDialog.mark}</button>
    </div>
  </form>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 360px;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }
  h2 { font-size: 1rem; margin-bottom: 4px; }
  .row { display: grid; grid-template-columns: 120px 1fr; align-items: center; gap: 8px; }
  input:not([type]) {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 4px 6px;
    font: inherit;
    min-width: 0;
  }
  input:disabled { opacity: 0.5; }
  .check { display: flex; align-items: center; gap: 6px; }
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
  .actions button:disabled { opacity: 0.5; cursor: default; }
  .actions .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }
  .actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
