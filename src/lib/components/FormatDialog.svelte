<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts" module>
  export type FormatItem = { id: string; label: string; ext: string; cmd?: string };
  export type FormatGroup = { heading?: string; items: FormatItem[] };
</script>

<script lang="ts">
  import { t } from '../i18n/i18n.svelte';

  // The frame Save As and Export share: a title, the file name when asked, a list of
  // formats with their extensions and one button. `onopen` sets `name` and `chosen` before
  // the dialog shows; a double click on a format or Enter submits.
  let { open = $bindable(false), cls, title, askName = false, name = $bindable(''), placeholder = '', groups, chosen = $bindable(''), submit, go, onopen, onpick }: {
    open?: boolean;
    cls: string;
    title: string;
    askName?: boolean;
    name?: string;
    placeholder?: string;
    groups: FormatGroup[];
    chosen?: string;
    /** The button's word and its test hook (`data-<go>`). */
    submit: string;
    go: string;
    onopen?: () => void;
    onpick: () => void;
  } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let inputEl = $state<HTMLInputElement | null>(null);
  let listEl = $state<HTMLElement | null>(null);

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) {
      onopen?.();
      el.showModal();
      queueMicrotask(() => (askName ? inputEl?.select() : listEl?.querySelector<HTMLInputElement>('input:checked')?.focus()));
    } else if (!open && el.open) el.close();
  });

  function pick() {
    open = false;
    onpick();
  }
</script>

<dialog
  class="format-dialog {cls}"
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={title}
>
  <form class="body" onsubmit={(e) => { e.preventDefault(); pick(); }}>
    <h2>{title}</h2>
    {#if askName}
      <label class="field">
        <span class="caption">{t().app.fileName}</span>
        <input class="name-input" bind:this={inputEl} bind:value={name} {placeholder} />
      </label>
    {/if}
    <fieldset class="field">
      <legend class="caption">{t().app.fileType}</legend>
      <div class="list" bind:this={listEl} role="radiogroup" aria-label={t().app.fileType}>
        {#each groups as g, i (i)}
          {#if g.heading}<div class="group">{g.heading}</div>{/if}
          {#each g.items as k (k.id)}
            <label class="format" data-format={k.id} data-cmd={k.cmd} ondblclick={pick}>
              <input type="radio" name="{cls}-kind" value={k.id} bind:group={chosen} />
              <span class="name">{k.label}</span>
              <span class="ext">.{k.ext}</span>
            </label>
          {/each}
        {/each}
      </div>
    </fieldset>
    <div class="actions">
      <button type="button" onclick={() => (open = false)}>{t().common.cancel}</button>
      <button type="submit" class="primary" {...{ [`data-${go}`]: '' }}>{submit}</button>
    </div>
  </form>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 14px;
    width: 340px;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  h2 { font-size: 1rem; }

  .field { display: flex; flex-direction: column; gap: 6px; border: 0; margin: 0; padding: 0; min-width: 0; }
  .caption { font-weight: 600; padding: 0; margin-bottom: 6px; }
  label.field .caption { margin-bottom: 0; }

  .name-input {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 6px 8px;
    font: inherit;
  }
  .name-input:focus { outline: 2px solid var(--color-primary); outline-offset: -1px; }

  .list {
    display: flex;
    flex-direction: column;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    padding: 4px 0;
  }
  .group {
    font-size: 0.75rem;
    color: var(--color-text-muted);
    padding: 6px 10px 2px;
  }
  .group:not(:first-child) { border-top: 1px solid var(--color-border); margin-top: 4px; padding-top: 8px; }

  .format {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 10px;
    cursor: pointer;
  }
  .format:hover { background: var(--color-btn-hover); }
  .format:has(input:checked) { background: color-mix(in srgb, var(--color-primary) 12%, transparent); }
  .format input { margin: 0; accent-color: var(--color-primary); }
  .format .name { flex: 1; }
  .format .ext { color: var(--color-text-muted); font-variant-numeric: tabular-nums; }

  .actions { display: flex; justify-content: flex-end; gap: 8px; }
  .actions button {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 6px 14px;
    font: inherit;
    cursor: pointer;
  }
  .actions button:hover { background: var(--color-btn-hover); }
  .actions .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }
  .actions .primary:hover { filter: brightness(1.08); background: var(--color-primary); }
</style>
