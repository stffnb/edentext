<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { untrack } from 'svelte';
  import { holdSelection } from '../editor/held';
  import type { Editor } from '@tiptap/core';
  import { shownRange } from '../editor/extensions/trackChanges';
  import { t } from '../i18n/i18n.svelte';

  // LibreOffice's Format ▸ Asian Phonetic Guide / Word's Phonetic Guide: the base text
  // and the reading printed over it. Alignment and position follow both defaults
  // (centred, above), which is what the exports write.
  let { open = $bindable(false), editor }: { open?: boolean; editor: Editor | null } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let base = $state('');
  let reading = $state('');

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  // The selected text is the base, as it is in both dialogs.
  let kept: (() => boolean) | null = null;
  $effect(() => {
    if (!open || !editor) return;
    kept = untrack(() => holdSelection(editor, 'text'));
    const { from, to } = editor.state.selection;
    base = to > from ? shownRange(editor.state.doc, from, to, ' ') : '';
    reading = '';
  });

  function insert() {
    if (!base.trim() || !kept?.()) return;
    editor?.chain().focus().insertRuby({ base, text: reading }).run();
    open = false;
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={t().ruby.title}
>
  <div class="body">
    <h2>{t().ruby.title}</h2>

    <label class="row">
      <span>{t().ruby.base}</span>
      <input bind:value={base} />
    </label>
    <label class="row">
      <span>{t().ruby.reading}</span>
      <input bind:value={reading} onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); insert(); } }} />
    </label>

    {#if base.trim()}
      <p class="preview"><ruby>{base}<rt>{reading}</rt></ruby></p>
    {/if}

    <div class="actions">
      <span class="spacer"></span>
      <button onclick={() => (open = false)}>{t().common.cancel}</button>
      <button class="primary" disabled={!base.trim()} onclick={insert}>{t().common.insert}</button>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 320px;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  h2 { font-size: 1rem; }

  .row { display: flex; align-items: center; gap: 8px; }
  .row span { flex: 0 0 5.5rem; }

  input {
    flex: 1;
    min-width: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 4px 6px;
    font: inherit;
  }

  .preview {
    padding: 6px 0;
    font-family: var(--font-serif, serif);
    font-size: 1.2rem;
    text-align: center;
  }
  .preview rt { font-size: 0.5em; }

  .actions { display: flex; align-items: center; gap: 8px; padding-top: 4px; }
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
  .actions button:hover:not(:disabled) { background: var(--color-btn-hover); }
  .actions button:disabled { opacity: 0.5; cursor: default; }
  .actions .primary {
    border-color: var(--color-primary);
    background: var(--color-primary);
    color: #fff;
  }
  /* Outranks the generic button hover, which would leave white text on a light fill. */
  .actions .primary:hover:not(:disabled) { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
