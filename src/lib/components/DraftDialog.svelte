<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import { t } from '../i18n/i18n.svelte';

  // The frame of a dialog whose changes wait in a draft: OK and Apply hand it over, OK
  // closing; Cancel, Escape and a click beside drop it. Enter in a typed field is OK.
  let { open = $bindable(false), title, changed, edited = false, waiting = false, width = 'max-content', minWidth = '560px', onapply, onreset, children, extra }: {
    open?: boolean;
    title: string;
    /** Whether the draft would change anything. */
    changed: boolean;
    /** Whether the draft holds anything: it may no longer change what others changed or deleted. */
    edited?: boolean;
    /** Something on its way into the draft: neither OK nor Apply until it is there. */
    waiting?: boolean;
    width?: string;
    minWidth?: string;
    /** Writes the draft; `focus` hands the keys back to the text. False: nothing to write it to. */
    onapply: (focus: boolean) => boolean | void;
    /** Empties the draft: on opening and once it is written. */
    onreset: () => void;
    children: Snippet;
    /** A button at the footer's start, given OK to run first. */
    extra?: Snippet<[() => void]>;
  } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let okEl = $state<HTMLButtonElement | null>(null);

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  // A typed value counts as a change before its field commits it.
  let typing = $state(false);
  $effect(() => {
    if (open) untrack(reset);
  });
  function reset() {
    typing = false;
    onreset();
  }

  // The field being typed in commits on leaving it, which a click on a button does not do everywhere.
  function commitField() {
    const el = document.activeElement;
    if (el instanceof HTMLInputElement && dialogEl?.contains(el)) el.blur();
  }
  function apply(focus = false): boolean {
    commitField();
    if ((changed || edited) && onapply(focus) === false) return false;
    reset();
    return true;
  }
  function ok() {
    if (!waiting && apply(true)) open = false;
  }
  // Enter in a field is OK, unless it ends an input method's composition.
  function onKeydown(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || !isTyped(e.target)) return;
    e.preventDefault();
    ok();
  }
  // A colour typed in a picker's palette is taken there, not by the dialog.
  const isTyped = (el: EventTarget | null) => el instanceof HTMLInputElement && el.type !== 'checkbox' && el.type !== 'file' && !el.closest('.color-picker');
  // Only a press that began beside the dialog closes it, not a text selection dragged out.
  let pressed: EventTarget | null = null;
</script>

<dialog class="live" bind:this={dialogEl} onclose={() => !dialogEl?.open && (open = false)} onkeydown={onKeydown}
  onpointerdown={(e) => (pressed = e.target)} onclick={(e) => e.target === dialogEl && pressed === dialogEl && (open = false)}
  oninput={(e) => (typing = isTyped(e.target))} onchange={() => (typing = false)} onfocusout={() => (typing = false)} aria-label={title}>
  <div class="body" style:width style:min-width={minWidth}>
    <h2>{title}</h2>
    {@render children()}
    <div class="actions">
      {@render extra?.(ok)}
      <div class="closing">
        <button onclick={() => (open = false)}>{t().common.cancel}</button>
        <button disabled={waiting || (!changed && !typing)} onclick={() => { apply(); okEl?.focus(); }}>{t().common.apply}</button>
        <button class="primary" disabled={waiting} bind:this={okEl} onclick={ok}>{t().common.ok}</button>
      </div>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  h2 { font-size: 1rem; }

  /* The three stay together where a button before them leaves too little room. */
  .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 4px; }
  .closing { display: flex; gap: 8px; margin-inline-start: auto; }

  .actions :global(button) {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 5px 14px;
    font: inherit;
    white-space: nowrap;
    cursor: pointer;
  }

  .actions :global(button:disabled) { opacity: 0.5; cursor: default; }
  .actions :global(button:not(:disabled):hover) { background: var(--color-btn-hover); }

  .actions .primary {
    background: var(--color-primary);
    border-color: var(--color-primary);
    color: #fff;
  }
  /* Outranks the generic button hover, which would leave white text on a light fill. */
  .actions .primary:not(:disabled):hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
