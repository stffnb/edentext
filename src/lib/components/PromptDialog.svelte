<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts" module>
  // window.prompt() as a modal: Electron does not implement prompt(), so every text the
  // app asks for goes through askText(). Resolves to null on cancel, as prompt() does.
  import { samePath, type FolderPath } from '../storage/folders';

  type Choice = { folders: readonly FolderPath[]; root: string; at: number };
  let request = $state<{ label: string; value: string | null; hint: string; there?: () => boolean; choice?: Choice; done: (text: string | null) => void } | null>(null);

  /** `there` (held.ts): whether what the text is for still is; else OK leaves the dialog open. */
  export function askText(label: string, value = '', hint = '', there?: () => boolean): Promise<string | null> {
    request?.done(null);
    return new Promise((done) => (request = { label, value, hint, there, done }));
  }

  /** Asks which folder something goes into, `root` naming the place outside all of them, and
   *  with a `value` for its name too. */
  export function askFolder(label: string, folders: readonly FolderPath[], current: FolderPath, root: string, value: string | null = null): Promise<{ name: string; folder: FolderPath } | null> {
    request?.done(null);
    const choice: Choice = $state({ folders, root, at: folders.findIndex((f) => samePath(f, current)) });
    return new Promise((done) => (request = {
      label, value, hint: '', choice, done: (name) => done(name === null ? null : { name, folder: folders[choice.at] ?? [] }),
    }));
  }
</script>

<script lang="ts">
  import { t } from '../i18n/i18n.svelte';
  import { folderLabel } from '../storage/folders';

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let inputEl = $state<HTMLInputElement | null>(null);
  let selectEl = $state<HTMLSelectElement | null>(null);
  let shown: typeof request = null;

  function show(el: HTMLDialogElement) {
    shown = request;
    if (!el.open) el.showModal();
    queueMicrotask(() => (inputEl ? inputEl.select() : selectEl?.focus()));
  }

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (request && !el.open) show(el);
    else if (!request && el.open) el.close();
  });

  // A close event arrives a task late: an Escape just before the next askText() must not
  // cancel that newer request, so a dialog shown again ignores it and a newer one reopens.
  function onClose() {
    if (dialogEl?.open) return;
    if (request && request !== shown) show(dialogEl!);
    else finish(null);
  }

  const accept = () => { if (request!.there?.() ?? true) finish(request!.value ?? ''); };
  const onkeydown = (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); accept(); } };

  function finish(text: string | null) {
    const r = request;
    request = null;
    r?.done(text);
  }
</script>

<!-- Chromium can deliver a close late, after the next request opened the dialog again;
     only a close that leaves it shut declines. -->
<dialog
  bind:this={dialogEl}
  onclose={onClose}
  onclick={(e) => e.target === dialogEl && finish(null)}
  aria-label={request?.label}
>
  {#if request}
    <div class="body">
      <label>
        <span>{request.label}</span>
        {#if request.value !== null}
          <input dir="auto" bind:this={inputEl} bind:value={request.value} {onkeydown} />
        {:else if request.choice}{@render folders(request.choice, 10)}{/if}
      </label>
      {#if request.value !== null && request.choice?.folders.length}
        <label><span>{t().autoText.category}</span>{@render folders(request.choice, 0)}</label>
      {/if}
      {#if request.hint}<p>{request.hint}</p>{/if}
      <div class="actions">
        <button onclick={() => finish(null)}>{t().common.cancel}</button>
        <button class="primary" onclick={accept}>{t().common.ok}</button>
      </div>
    </div>
  {/if}
</dialog>

{#snippet folders(choice: Choice, size: number)}
  <select bind:this={selectEl} bind:value={choice.at} size={size ? Math.max(4, Math.min(size, choice.folders.length + 1)) : undefined} {onkeydown}
    ondblclick={(e) => size && (e.target as Element).closest('option') && accept()}>
    <option value={-1}>{choice.root}</option>
    {#each choice.folders as path, i}<option value={i} title={folderLabel(path)}>{'\u2003'.repeat(path.length)}{path.at(-1)}</option>{/each}
  </select>
{/snippet}

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 360px;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  label { display: flex; flex-direction: column; gap: 6px; }

  p { margin: 0; color: var(--color-text-muted); }

  input, select {
    min-width: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 4px 6px;
    font: inherit;
  }

  .actions { display: flex; justify-content: flex-end; gap: 8px; padding-top: 4px; }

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
  /* Outranks the generic button hover, which would leave white text on a light fill. */
  .actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
