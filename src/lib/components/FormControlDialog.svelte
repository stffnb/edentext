<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { HeldNode } from '../editor/held';
  import { formatControlDate, type ContentControlAttrs, type ControlItem } from '../editor/extensions/contentControl';
  import { autoTextFromNode } from '../editor/autoTextContent';
  import { t } from '../i18n/i18n.svelte';
  import { askAutoText } from './AutoTextSaveDialog.svelte';

  // A form control's properties: its title and tag, the placeholder it shows while
  // empty, a list's items (one per line), a date's picture and a checkbox's symbols.
  let { open = $bindable(false), held }: { open?: boolean; held: HeldNode | null } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let kind = $state<ContentControlAttrs['kind']>('text');
  let alias = $state('');
  let tag = $state('');
  let placeholder = $state('');
  let itemsText = $state('');
  let dateFormat = $state('');
  let checkedChar = $state('');
  let uncheckedChar = $state('');
  let items: ControlItem[] = [];

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  $effect(() => {
    if (!open || !held) return;
    const node = held.pos === null ? null : held.editor.state.doc.nodeAt(held.pos);
    if (node?.type.name !== 'contentControl') { open = false; return; }
    const a = node.attrs as ContentControlAttrs;
    kind = a.kind;
    alias = a.alias;
    tag = a.tag;
    placeholder = a.placeholder;
    items = a.items ?? [];
    itemsText = items.map((i) => i.display).join('\n');
    dateFormat = a.dateFormat;
    checkedChar = a.checkedChar;
    uncheckedChar = a.uncheckedChar;
  });

  // What the dialog's fields say.
  function edited(): Partial<ContentControlAttrs> {
    const attrs: Partial<ContentControlAttrs> = { alias: alias.trim(), tag: tag.trim() };
    if (kind !== 'checkbox') attrs.placeholder = placeholder;
    if (kind === 'dropdown' || kind === 'combobox') {
      // A line that names an item already there keeps that item's value.
      attrs.items = itemsText.split('\n').map((l) => l.trim()).filter(Boolean)
        .map((display) => items.find((i) => i.display === display) ?? { display, value: display });
    }
    if (kind === 'date') attrs.dateFormat = dateFormat.trim();
    if (kind === 'checkbox') {
      attrs.checkedChar = [...checkedChar.trim()][0] ?? '☒';
      attrs.uncheckedChar = [...uncheckedChar.trim()][0] ?? '☐';
    }
    return attrs;
  }

  function apply() {
    const pos = held?.take() ?? null;
    if (!held || pos === null) return;
    held.editor.chain().focus().updateContentControl(edited(), pos).run();
    open = false;
  }

  // Keeps the control as the dialog shows it, for use again from Quick Parts.
  function saveAutoText() {
    const pos = held?.take() ?? null;
    const node = held && pos !== null ? held.editor.state.doc.nodeAt(pos) : null;
    if (!held || node?.type.name !== 'contentControl') return;
    const attrs = edited();
    if (kind === 'date') attrs.text = formatControlDate(node.attrs.date, attrs.dateFormat ?? '', node.attrs.dateLang);
    void askAutoText(autoTextFromNode(held.editor, node, attrs), alias);
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={t().formControl.dialogTitle}
>
  <div class="body">
    <h2>{t().formControl.dialogTitle} · {t().formControl.kinds[kind]}</h2>

    <label class="row">
      <span>{t().formControl.alias}</span>
      <input bind:value={alias} />
    </label>
    <label class="row">
      <span>{t().formControl.tag}</span>
      <input bind:value={tag} />
    </label>
    {#if kind !== 'checkbox'}
      <label class="row">
        <span>{t().formControl.placeholder}</span>
        <input bind:value={placeholder} />
      </label>
    {/if}
    {#if kind === 'dropdown' || kind === 'combobox'}
      <label class="row top">
        <span>{t().formControl.items}</span>
        <textarea rows="5" bind:value={itemsText} placeholder={t().formControl.itemsHint}></textarea>
      </label>
    {/if}
    {#if kind === 'date'}
      <label class="row">
        <span>{t().formControl.dateFormat}</span>
        <input bind:value={dateFormat} placeholder="dd.MM.yyyy" />
      </label>
    {/if}
    {#if kind === 'checkbox'}
      <label class="row">
        <span>{t().formControl.checkedChar}</span>
        <input class="char" bind:value={checkedChar} maxlength="2" />
      </label>
      <label class="row">
        <span>{t().formControl.uncheckedChar}</span>
        <input class="char" bind:value={uncheckedChar} maxlength="2" />
      </label>
    {/if}

    <div class="actions">
      <button data-form="autoText" onclick={saveAutoText}>{t().autoText.saveAs}…</button>
      <div class="end">
        <button onclick={() => (open = false)}>{t().common.cancel}</button>
        <button class="primary" onclick={apply}>{t().common.ok}</button>
      </div>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 400px;
    max-width: 92vw;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  h2 { font-size: 1rem; }

  .row { display: flex; align-items: center; gap: 8px; }
  .row.top { align-items: flex-start; }
  .row span { flex: 0 0 7.5rem; }

  input, textarea {
    flex: 1;
    min-width: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 4px 6px;
    font: inherit;
  }
  textarea { resize: vertical; }
  input.char { flex: 0 0 3rem; text-align: center; }

  .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 4px; }
  .end { display: flex; gap: 8px; margin-inline-start: auto; }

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
  .actions .primary {
    border-color: var(--color-primary);
    background: var(--color-primary);
    color: #fff;
  }
  .actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
