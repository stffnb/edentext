<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { t } from '../i18n/i18n.svelte';
  import type { RestrictKind } from '../storage/editRestriction.svelte';

  // Review ▸ Restrict Editing: pick what the document lets a reader change and start
  // the protection, with or without a password; while one is on, stop it.
  let { open = $bindable(false), active, needsPassword = false, wrong = false, onStart, onStop }: {
    open?: boolean;
    // The protection in force, if any.
    active: RestrictKind | null;
    needsPassword?: boolean;
    wrong?: boolean;
    onStart: (kind: RestrictKind, password: string | null) => void;
    onStop: (password: string) => void;
  } = $props();

  const KINDS: RestrictKind[] = ['forms', 'comments', 'tracked', 'readOnly'];

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let kind = $state<RestrictKind>('forms');
  let password = $state('');
  let repeat = $state('');

  const label = (k: RestrictKind) => t().restrict[k];
  const mismatch = $derived(!active && password !== repeat);
  const canApply = $derived(active ? !needsPassword || password !== '' : !mismatch);

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  $effect(() => {
    if (!open) return;
    password = '';
    repeat = '';
  });

  function apply() {
    if (!canApply) return;
    open = false;
    if (active) onStop(password);
    else onStart(kind, password || null);
  }

  // A close event is queued: a wrong password can have reopened the dialog before it lands.
  function closed() {
    if (!dialogEl?.open) open = false;
  }
</script>

<dialog bind:this={dialogEl} onclose={closed} onclick={(e) => e.target === dialogEl && (open = false)} aria-label={t().restrict.title}>
  <form class="body" onsubmit={(e) => { e.preventDefault(); apply(); }}>
    <h2>{t().restrict.title}</h2>
    {#if active}
      <p>{t().restrict.activeNote(label(active))}</p>
      {#if wrong}<p class="wrong">{t().password.wrong}</p>{/if}
      {#if needsPassword}
        <label class="row">
          <span>{t().password.password}</span>
          <!-- svelte-ignore a11y_autofocus -->
          <input type="password" bind:value={password} autocomplete="off" spellcheck="false" autofocus />
        </label>
      {/if}
    {:else}
      <fieldset class="kinds">
        <legend>{t().restrict.allowOnly}</legend>
        {#each KINDS as k}
          <label><input type="radio" name="restrict-kind" value={k} bind:group={kind} /> {label(k)}</label>
        {/each}
      </fieldset>
      <label class="row">
        <span>{t().restrict.passwordOptional}</span>
        <input type="password" bind:value={password} autocomplete="off" spellcheck="false" />
      </label>
      <label class="row">
        <span>{t().password.repeat}</span>
        <input type="password" bind:value={repeat} autocomplete="off" spellcheck="false" />
      </label>
      {#if mismatch && repeat !== ''}<p class="wrong">{t().password.mismatch}</p>{/if}
      <p class="note">{t().restrict.note}</p>
    {/if}
    <div class="actions">
      <span class="spacer"></span>
      <button type="button" onclick={() => (open = false)}>{t().common.cancel}</button>
      <button type="submit" class="primary" disabled={!canApply}>{active ? t().restrict.stop : t().restrict.start}</button>
    </div>
  </form>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 380px;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  h2 { font-size: 1rem; margin-bottom: 4px; }

  .kinds { display: flex; flex-direction: column; gap: 4px; border: none; padding: 0; margin: 0 0 4px; }
  .kinds legend { color: var(--color-text-muted); margin-bottom: 4px; }
  .kinds label { display: flex; align-items: center; gap: 6px; cursor: pointer; }

  .row { display: flex; align-items: center; gap: 8px; }
  .row span { flex: 1; color: var(--color-text-muted); }

  input[type='password'] {
    height: 26px;
    width: 200px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }

  .note { color: var(--color-text-muted); line-height: 1.35; }
  .wrong { color: var(--color-danger); }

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
