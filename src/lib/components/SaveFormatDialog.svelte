<script lang="ts">
  import { t } from '../i18n/i18n.svelte';

  type Kind = 'odt' | 'docx' | 'docm' | 'ott' | 'dotx' | 'dotm';

  // The format is settled here, before the bytes are built: a download cannot read one
  // back. Without a save picker the browser never reports the name either, so `askName`
  // asks for it here. Save As (`saveAs`) offers the templates too; the first Save of an
  // untitled document only the document formats.
  let { open = $bindable(false), saveAs = false, current = 'odt', templates = false, askName = false, name = '', placeholder = '', macros = false, onPick }: {
    open?: boolean;
    saveAs?: boolean;
    /** The document's own format, offered first and taken by Enter. */
    current?: 'odt' | 'docx' | 'docm';
    templates?: boolean;
    askName?: boolean;
    name?: string;
    placeholder?: string;
    /** The document has VBA macros, which only a .docm or .dotm keeps. */
    macros?: boolean;
    onPick: (kind: Kind, name?: string) => void;
  } = $props();

  const LABELS: Record<Kind, string> = {
    odt: 'OpenDocument Text (.odt)',
    docx: 'Word Document (.docx)',
    docm: 'Word Macro-Enabled Document (.docm)',
    ott: 'OpenDocument Template (.ott)',
    dotx: 'Word Template (.dotx)',
    dotm: 'Word Macro-Enabled Template (.dotm)',
  };

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let inputEl = $state<HTMLInputElement | null>(null);
  let currentEl = $state<HTMLButtonElement | null>(null);
  let value = $state('');
  let title = $derived(saveAs ? t().ribbon.saveAs : askName ? t().dialogs.saveDocument : t().dialogs.chooseFormat);
  let docKinds = $derived<Kind[]>(macros ? ['odt', 'docx', 'docm'] : ['odt', 'docx']);
  let templateKinds = $derived<Kind[]>(!saveAs || !templates ? [] : macros ? ['ott', 'dotx', 'dotm'] : ['ott', 'dotx']);
  let own = $derived<Kind>(docKinds.includes(current) ? current : 'docx');

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) {
      value = name;
      el.showModal();
      queueMicrotask(() => (askName ? inputEl?.select() : currentEl?.focus()));
    } else if (!open && el.open) el.close();
  });

  function pick(k: Kind) {
    open = false;
    onPick(k, askName ? value.trim() : undefined);
  }
</script>

{#snippet choice(k: Kind)}
  {#if k === own}
    <button bind:this={currentEl} class="format current" data-format={k} aria-current="true" onclick={() => pick(k)}>{LABELS[k]}</button>
  {:else}
    <button class="format" data-format={k} onclick={() => pick(k)}>{LABELS[k]}</button>
  {/if}
{/snippet}

<dialog
  class="save-format"
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={title}
>
  <div class="body">
    <h2>{title}</h2>
    {#if askName}
      <label>
        {t().app.documentName}
        <input bind:this={inputEl} bind:value {placeholder} onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); pick(own); } }} />
      </label>
    {/if}
    {#each docKinds as k (k)}{@render choice(k)}{/each}
    {#if templateKinds.length}
      <h3>{t().app.template}</h3>
      {#each templateKinds as k (k)}{@render choice(k)}{/each}
    {/if}
    <div class="actions">
      <button onclick={() => (open = false)}>{t().common.cancel}</button>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 300px;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  h2 { font-size: 1rem; margin-bottom: 4px; }
  h3 { font-size: 0.8rem; font-weight: 600; color: var(--color-text-muted); margin-top: 6px; }

  label { display: flex; flex-direction: column; gap: 6px; margin-bottom: 4px; }

  input {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 4px 6px;
    font: inherit;
  }

  button {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 7px 14px;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  button:hover { background: var(--color-btn-hover); }
  .format.current { border-color: var(--color-primary); box-shadow: inset 0 0 0 1px var(--color-primary); }

  .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
  .actions button { text-align: center; }
</style>
