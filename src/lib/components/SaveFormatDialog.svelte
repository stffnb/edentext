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
    /** The document's own format, chosen when the dialog opens. */
    current?: 'odt' | 'docx' | 'docm';
    templates?: boolean;
    askName?: boolean;
    name?: string;
    placeholder?: string;
    /** The document has VBA macros, which only a .docm or .dotm keeps. */
    macros?: boolean;
    onPick: (kind: Kind, name?: string) => void;
  } = $props();

  const label = (k: Kind): string => {
    const a = t().app;
    return { odt: a.fmtOdt, docx: a.fmtDocx, docm: a.fmtDocm, ott: a.fmtOtt, dotx: a.fmtDotx, dotm: a.fmtDotm }[k];
  };

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let inputEl = $state<HTMLInputElement | null>(null);
  let listEl = $state<HTMLElement | null>(null);
  let value = $state('');
  let chosen = $state<Kind>('odt');
  let title = $derived(saveAs ? t().ribbon.saveAs : askName ? t().dialogs.saveDocument : t().dialogs.chooseFormat);
  let docKinds = $derived<Kind[]>(macros ? ['odt', 'docx', 'docm'] : ['odt', 'docx']);
  let templateKinds = $derived<Kind[]>(!saveAs || !templates ? [] : macros ? ['ott', 'dotx', 'dotm'] : ['ott', 'dotx']);
  let own = $derived<Kind>(docKinds.includes(current) ? current : 'docx');

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) {
      value = name;
      chosen = own;
      el.showModal();
      queueMicrotask(() => (askName ? inputEl?.select() : listEl?.querySelector<HTMLInputElement>('input:checked')?.focus()));
    } else if (!open && el.open) el.close();
  });

  function save() {
    open = false;
    onPick(chosen, askName ? value.trim() : undefined);
  }
</script>

{#snippet choice(k: Kind)}
  <label class="format" data-format={k} ondblclick={save}>
    <input type="radio" name="save-format" value={k} bind:group={chosen} />
    <span class="name">{label(k)}</span>
    <span class="ext">.{k}</span>
  </label>
{/snippet}

<dialog
  class="save-format"
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={title}
>
  <form class="body" onsubmit={(e) => { e.preventDefault(); save(); }}>
    <h2>{title}</h2>
    {#if askName}
      <label class="field">
        <span class="caption">{t().app.fileName}</span>
        <input class="name-input" bind:this={inputEl} bind:value {placeholder} />
      </label>
    {/if}
    <fieldset class="field">
      <legend class="caption">{t().app.fileType}</legend>
      <div class="list" bind:this={listEl} role="radiogroup" aria-label={t().app.fileType}>
        {#if templateKinds.length}<div class="group">{t().app.formatDocument}</div>{/if}
        {#each docKinds as k (k)}{@render choice(k)}{/each}
        {#if templateKinds.length}
          <div class="group">{t().app.template}</div>
          {#each templateKinds as k (k)}{@render choice(k)}{/each}
        {/if}
      </div>
    </fieldset>
    <div class="actions">
      <button type="button" onclick={() => (open = false)}>{t().common.cancel}</button>
      <button type="submit" class="primary" data-save>{t().app.save}</button>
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
