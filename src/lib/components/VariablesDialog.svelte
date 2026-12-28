<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { cleanVariables, VARIABLE_DESCRIPTION_MAX } from '../storage/docProperties';
  import type { UserVariable } from '../editor/extensions/userFields';
  import { t } from '../i18n/i18n.svelte';

  // The document's user variables (LibreOffice's user fields, Word's document variables):
  // name, value and what it is for, applied on OK; Insert applies and puts a field showing that one at
  // the caret. Mounted by App.svelte, which owns the document's properties.
  let { open = $bindable(false), variables, onApply, onInsert }: {
    open?: boolean;
    variables: UserVariable[];
    onApply: (next: UserVariable[]) => void;
    onInsert: (name: string) => void;
  } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let rows = $state<UserVariable[]>([]);

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) {
      rows = variables.map((v) => ({ ...v }));
      if (!rows.length) rows = [{ name: '', value: '' }];
      el.showModal();
    } else if (!open && el.open) el.close();
  });

  const names = $derived(rows.map((r) => r.name.trim()).filter(Boolean));
  const duplicate = $derived(new Set(names).size !== names.length);

  function apply() {
    if (duplicate) return;
    onApply(cleanVariables(rows));
    open = false;
  }

  function insert(i: number) {
    const name = rows[i].name.trim();
    if (!name || duplicate) return;
    onApply(cleanVariables(rows));
    open = false;
    onInsert(name);
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={t().userFields.variablesTitle}
>
  <div class="body">
    <h2>{t().userFields.variablesTitle}</h2>
    <p class="hint">{t().userFields.variablesHint}</p>
    <div class="grid">
      <span class="head">{t().userFields.name}</span>
      <span class="head">{t().userFields.value}</span>
      <span class="head">{t().userFields.description}</span>
      <span></span><span></span>
      {#each rows as v, i}
        <input aria-label={t().userFields.name} value={v.name} oninput={(e) => (rows[i].name = e.currentTarget.value)} />
        <input aria-label={t().userFields.value} value={v.value} oninput={(e) => (rows[i].value = e.currentTarget.value)} />
        <input aria-label={t().userFields.description} maxlength={VARIABLE_DESCRIPTION_MAX} title={v.description} value={v.description ?? ''} oninput={(e) => (rows[i].description = e.currentTarget.value)} />
        <button class="small" title={t().userFields.insertTitle} disabled={!v.name.trim() || duplicate} onclick={() => insert(i)}>{t().userFields.insert}</button>
        <button class="small remove" title={t().userFields.remove} aria-label={t().userFields.remove} onclick={() => (rows = rows.filter((_, j) => j !== i))}>×</button>
      {/each}
    </div>
    <div><button class="small add" onclick={() => (rows = [...rows, { name: '', value: '' }])}>{t().userFields.add}</button></div>
    {#if duplicate}<p class="error" role="alert">{t().userFields.duplicate}</p>{/if}
    <div class="actions">
      <span class="spacer"></span>
      <button onclick={() => (open = false)}>{t().common.cancel}</button>
      <button class="primary" disabled={duplicate} onclick={apply}>{t().common.ok}</button>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: min(680px, 90vw);
    max-height: calc(80vh / var(--zoomed, 1));
    overflow-y: auto;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }
  h2 { font-size: 1rem; }
  .hint { color: var(--color-text-muted); margin: 0; }
  .error { color: var(--color-danger); margin: 0; }
  .grid { display: grid; grid-template-columns: 3fr 3fr 5fr auto 26px; gap: 6px; align-items: center; }
  .grid .head { color: var(--color-text-muted); }
  input {
    min-width: 0;
    height: 26px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }
  button {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    font: inherit;
    cursor: pointer;
  }
  button:hover:not(:disabled) { background: var(--color-btn-hover); }
  button:disabled { opacity: 0.5; cursor: default; }
  .small { height: 26px; padding: 0 8px; }
  .remove { padding: 0; }
  .add { padding: 4px 10px; height: auto; }
  .actions { display: flex; align-items: center; gap: 8px; padding-top: 4px; }
  .actions button { padding: 5px 14px; }
  .spacer { flex: 1; }
  .actions .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }
  .actions .primary:hover:not(:disabled) { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
