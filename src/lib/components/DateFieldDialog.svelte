<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { HeldNode } from '../editor/held';
  import { dateFormatsFor, timeFormatsFor, findFormat, renderFormat, localeTag, editedDateField } from '../utils/dateTime';
  import { t, locale } from '../i18n/i18n.svelte';

  // Edit Field on a date or time: its format (a date one or a time one) and whether it
  // keeps its moment or always shows the current one. Opened by a double-click on the field.
  let { open = $bindable(false), held }: { open?: boolean; held: HeldNode | null } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let format = $state('');
  let auto = $state(false);
  let value = '';
  const now = new Date();

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  $effect(() => {
    if (!open || !held) return;
    const node = held.pos === null ? null : held.editor.state.doc.nodeAt(held.pos);
    if (node?.type.name !== 'dateTimeField') { open = false; return; }
    format = String(node.attrs.format);
    auto = !node.attrs.fixed;
    value = String(node.attrs.value ?? '');
  });

  const shownAt = $derived(value && !auto ? new Date(value) : now);
  const sample = (key: string) => {
    const fmt = findFormat(key);
    return fmt ? renderFormat(fmt, isNaN(shownAt.getTime()) ? now : shownAt, localeTag(locale())) : key;
  };

  function apply() {
    const at = held?.take() ?? null;
    if (!held || at === null) return;
    const { editor } = held;
    const node = editor.state.doc.nodeAt(at);
    // Nothing changed: OK acts as Cancel, so the document and its history stay alone.
    const attrs = node?.type.name === 'dateTimeField' ? editedDateField(node.attrs, format, auto, new Date()) : null;
    if (attrs) editor.chain().focus().command(({ tr }) => { tr.setNodeMarkup(at, undefined, attrs); return true; }).run();
    else editor.commands.focus();
    open = false;
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={t().ribbon.dateTime}
>
  <div class="body">
    <h2>{t().ribbon.dateTime}</h2>
    <select size="12" bind:value={format} ondblclick={apply}>
      <optgroup label={t().dateTime.dateHeading}>
        {#each dateFormatsFor(locale()) as f (f.key)}<option value={f.key}>{sample(f.key)}</option>{/each}
      </optgroup>
      <optgroup label={t().dateTime.timeHeading}>
        {#each timeFormatsFor(locale()) as f (f.key)}<option value={f.key}>{sample(f.key)}</option>{/each}
      </optgroup>
    </select>
    <label class="check" title={t().dateTime.updateHint}>
      <input type="checkbox" bind:checked={auto} />
      {t().dateTime.updateAutomatically}
    </label>
    <div class="actions">
      <span class="spacer"></span>
      <button onclick={() => (open = false)}>{t().common.cancel}</button>
      <button class="primary" disabled={!findFormat(format)} onclick={apply}>{t().common.ok}</button>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 340px;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }
  h2 { font-size: 1rem; margin-bottom: 4px; }
  select {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    font: inherit;
  }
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
