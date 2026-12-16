<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts" module>
  // Asked before New, a template or another file replaces a document with unsaved changes:
  // save it first, let it go, or stay. Escape and a click beside the dialog stay.
  export type UnsavedChoice = 'save' | 'discard' | 'cancel';
  // `kept`: the browser keeps a copy of a document let go, under Recent documents; `lost`:
  // nothing is stored; `full`: the copy did not fit, asked again after Don't save.
  export type UnsavedCopy = 'kept' | 'lost' | 'full';
  let request = $state<{ name: string; copy: UnsavedCopy; done: (choice: UnsavedChoice) => void } | null>(null);

  export function askUnsaved(name: string, copy: UnsavedCopy): Promise<UnsavedChoice> {
    request?.done('cancel');
    return new Promise((done) => (request = { name, copy, done }));
  }
</script>

<script lang="ts">
  import { t } from '../i18n/i18n.svelte';

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let saveEl = $state<HTMLButtonElement | null>(null);
  let shown: typeof request = null;

  function show(el: HTMLDialogElement) {
    shown = request;
    if (!el.open) el.showModal();
    queueMicrotask(() => saveEl?.focus());
  }

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (request && !el.open) show(el);
    else if (!request && el.open) el.close();
  });

  // A close event arrives a task late, so a dialog shown again for a newer request ignores it.
  function onClose() {
    if (dialogEl?.open) return;
    if (request && request !== shown) show(dialogEl!);
    else finish('cancel');
  }

  function finish(choice: UnsavedChoice) {
    const r = request;
    request = null;
    r?.done(choice);
  }
</script>

<dialog
  bind:this={dialogEl}
  class="unsaved-dialog"
  onclose={onClose}
  onclick={(e) => e.target === dialogEl && finish('cancel')}
  aria-labelledby="unsaved-question"
>
  {#if request}
    <div class="body">
      <h2 id="unsaved-question">{t().dialogs.unsavedQuestion(request.name)}</h2>
      <p>{request.copy === 'kept' ? t().dialogs.unsavedKept(`${t().ribbon.tabs.file} ▸ ${t().browserDocs.title}`)
        : request.copy === 'full' ? t().dialogs.unsavedNoRoom : t().dialogs.unsavedLost}</p>
      <div class="actions">
        <button class="primary" data-choice="save" bind:this={saveEl} onclick={() => finish('save')}>{t().dialogs.save}</button>
        <button data-choice="discard" onclick={() => finish('discard')}>{request.copy === 'full' ? t().dialogs.discardAnyway : t().dialogs.dontSave}</button>
        <span class="spacer"></span>
        <button data-choice="cancel" onclick={() => finish('cancel')}>{t().common.cancel}</button>
      </div>
    </div>
  {/if}
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 400px;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  h2 { font-size: 1rem; margin: 0; overflow-wrap: anywhere; }

  p { margin: 0; color: var(--color-text-muted); }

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
  .actions button:hover { background: var(--color-btn-hover); }
  .actions .primary {
    border-color: var(--color-primary);
    background: var(--color-primary);
    color: #fff;
  }
  /* Outranks the generic button hover, which would leave white text on a light fill. */
  .actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
