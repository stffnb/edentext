<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts" module>
  import { t } from '../i18n/i18n.svelte';

  // Asked before New, a template or another file replaces a document with unsaved changes:
  // save it first, let it go, or stay. Escape and a click beside the dialog stay.
  export type UnsavedChoice = 'save' | 'discard' | 'cancel';
  // `kept`: the browser keeps a copy of a document let go, under Recent documents; `lost`:
  // nothing is stored; `full`: the copy did not fit, asked again after Don't save.
  export type UnsavedCopy = 'kept' | 'lost' | 'full';
  type Request = { question: string; note: string; actions: [id: string, label: string][]; done: (choice: string) => void };
  let request = $state<Request | null>(null);

  function ask<Id extends string>(question: string, note: string, actions: [Id, string][]): Promise<Id | 'cancel'> {
    request?.done('cancel');
    return new Promise((done) => (request = { question, note, actions, done: done as (choice: string) => void }));
  }

  export function askUnsaved(name: string, copy: UnsavedCopy): Promise<UnsavedChoice> {
    const { dialogs, ribbon, browserDocs } = t();
    const note = copy === 'kept' ? dialogs.unsavedKept(`${ribbon.tabs.file} ▸ ${browserDocs.title}`) : copy === 'full' ? dialogs.unsavedNoRoom : dialogs.unsavedLost;
    return ask(dialogs.unsavedQuestion(name), note, [['save', dialogs.save], ['discard', copy === 'full' ? dialogs.discardAnyway : dialogs.dontSave]]);
  }

  /** What another app shared as text or pictures: into the open document, or a new one. */
  export function askShared(name: string): Promise<'insert' | 'new' | 'cancel'> {
    return ask(t().dialogs.shareQuestion(name), '', [['insert', t().common.insert], ['new', t().app.newDocument]]);
  }
</script>

<script lang="ts">
  let dialogEl = $state<HTMLDialogElement | null>(null);
  let actionsEl = $state<HTMLElement | null>(null);
  let shown: typeof request = null;

  function show(el: HTMLDialogElement) {
    shown = request;
    if (!el.open) el.showModal();
    queueMicrotask(() => actionsEl?.querySelector('button')?.focus());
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

  function finish(choice: string) {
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
      <h2 id="unsaved-question">{request.question}</h2>
      {#if request.note}<p>{request.note}</p>{/if}
      <div class="actions" bind:this={actionsEl}>
        {#each request.actions as [id, label], i (id)}
          <button class:primary={!i} data-choice={id} onclick={() => finish(id)}>{label}</button>
        {/each}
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
