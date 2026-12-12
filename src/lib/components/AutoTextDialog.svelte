<script lang="ts">
  import type { Editor, JSONContent } from '@tiptap/core';
  import type { AutoTextEntry } from '../storage/autoText';
  import { autoTextEntries, putAutoText, removeAutoText } from '../storage/autoText.svelte';
  import { t } from '../i18n/i18n.svelte';
  import { withNoteBodies } from '../editor/extensions/notes';

  // LibreOffice's Tools ▸ AutoText / Word's Quick Parts: the library, plus "new from
  // selection". Inserting one puts it where the caret is.
  let { open = $bindable(false), editor }: { open?: boolean; editor: Editor | null } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let name = $state('');
  let shortcut = $state('');

  // Re-read on each open: the dialog stays mounted, and a modal freezes the selection
  // it was opened on.
  const hasSelection = $derived(open && !!editor && !editor.state.selection.empty);

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  function add() {
    if (!editor || editor.state.selection.empty || !name.trim()) return;
    // The nodes themselves, not HTML: a text box holds blocks, and in an HTML string
    // any block tag inside a <p> closes it, so the frame would not survive the trip.
    // A note anchor takes its note's text along, as a copy does.
    const slice = withNoteBodies(editor.state.selection.content(), editor.state.doc);
    const content = (slice.content.toJSON() ?? []) as JSONContent[];
    putAutoText({ name: name.trim(), shortcut: shortcut.trim(), content });
    name = '';
    shortcut = '';
  }

  function insert(content: AutoTextEntry['content']) {
    editor?.chain().focus().insertContent(content).run();
    open = false;
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={`${t().autoText.menu} – ${t().autoText.title}`}
>
  <div class="body">
    <h2>{t().autoText.menu} – {t().autoText.title}</h2>

    {#if autoTextEntries().length}
      <ul>
        {#each autoTextEntries() as entry (entry.name)}
          <li>
            <button class="entry" onclick={() => insert(entry.content)} title={t().autoText.insertEntry}>
              <span class="entry-name">{entry.name}</span>
              {#if entry.shortcut}<span class="entry-key">{entry.shortcut}</span>{/if}
            </button>
            <button class="small" onclick={() => removeAutoText(entry.name)} title={t().common.remove}>×</button>
          </li>
        {/each}
      </ul>
      <p class="hint">{t().autoText.f3Hint}</p>
    {:else}
      <p class="hint">{t().autoText.empty}</p>
    {/if}

    <h3>{t().autoText.newEntry}</h3>
    <div class="new-row">
      <input bind:value={name} placeholder={t().autoText.name} disabled={!hasSelection} />
      <input class="key" bind:value={shortcut} placeholder={t().autoText.shortcut} disabled={!hasSelection} />
      <!-- Adds to the library; the entries above are what inserts into the document. -->
      <button class="small" onclick={add} disabled={!hasSelection || !name.trim()}>{t().common.add}</button>
    </div>
    {#if !hasSelection}<p class="hint">{t().autoText.needsSelection}</p>{/if}

    <div class="actions">
      <span class="spacer"></span>
      <button class="primary" onclick={() => (open = false)}>{t().common.close}</button>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 420px;
    max-height: calc(80vh / var(--zoomed, 1));
    overflow-y: auto;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  h2 { font-size: 1rem; }
  h3 { font-size: 0.85rem; padding-top: 8px; border-top: 1px solid var(--color-border); }
  .hint { color: var(--color-text-muted); }

  ul { display: flex; flex-direction: column; gap: 4px; list-style: none; }
  li { display: flex; align-items: center; gap: 6px; }

  .entry {
    display: flex;
    flex: 1;
    align-items: baseline;
    gap: 8px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text);
    padding: 4px 8px;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .entry:hover { background: var(--color-btn-hover); }
  .entry-name { flex: 1; }
  .entry-key { color: var(--color-text-muted); font-family: var(--font-mono, monospace); }

  .new-row { display: flex; gap: 6px; }
  input {
    flex: 1;
    min-width: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 4px 6px;
    font: inherit;
  }
  input:disabled { opacity: 0.5; }
  .key { flex: 0 0 6rem; }

  .actions { display: flex; align-items: center; gap: 8px; padding-top: 6px; }
  .spacer { flex: 1; }

  button.small, .actions button {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 4px 10px;
    font: inherit;
    cursor: pointer;
  }
  button:hover:not(:disabled) { background: var(--color-btn-hover); }
  button:disabled { opacity: 0.5; cursor: default; }
  .actions .primary {
    border-color: var(--color-primary);
    background: var(--color-primary);
    color: #fff;
  }
  /* Outranks the generic button hover, which would leave white text on a light fill. */
  .actions .primary:hover:not(:disabled) { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
