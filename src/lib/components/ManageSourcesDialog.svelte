<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { untrack } from 'svelte';
  import { BIB_COMMON_TYPES, BIB_FIELDS, bibRowText, bibSources, bibliographyEntries, type BibSource } from '../editor/extensions/bibliographyEntry';
  import { t } from '../i18n/i18n.svelte';

  // Word's Manage Sources: every source the document holds, to add, edit and delete. A
  // source lives on its citations (ODF has nowhere else for it), so a new one is cited at
  // the caret, an edit changes every citation of it, and deleting it deletes them.
  let { open = $bindable(false), editor }: { open?: boolean; editor: Editor | null } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let sources = $state<(BibSource & { count: number })[]>([]);
  // The source being edited by its short name; null is a new one.
  let picked = $state<string | null>(null);
  let identifier = $state('');
  let type = $state('book');
  let fields = $state<Record<string, string>>({});
  let confirming = $state(false);

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  function reload() {
    const all = editor ? bibliographyEntries(editor.state.doc) : [];
    sources = bibSources(all).map((s) => ({ ...s, count: all.filter((e) => e.identifier === s.identifier).length }));
  }

  $effect(() => {
    if (!open) return;
    untrack(() => {
      reload();
      pick(sources[0]?.identifier ?? null);
    });
  });

  function pick(id: string | null) {
    picked = id;
    confirming = false;
    const s = sources.find((x) => x.identifier === id);
    identifier = s?.identifier ?? '';
    type = s?.type ?? 'book';
    fields = { ...(s?.fields ?? {}) };
  }

  const current = $derived(sources.find((s) => s.identifier === picked) ?? null);
  // A new short name the document already cites would merge two sources.
  const clash = $derived(identifier.trim() !== (picked ?? '') && sources.some((s) => s.identifier === identifier.trim()));

  function save() {
    if (!editor || !identifier.trim() || clash) return;
    const source = { identifier: identifier.trim(), type, fields: { ...fields } };
    if (picked === null) editor.chain().focus().insertBibliographyEntry(source).run();
    else editor.chain().updateBibSource(picked, source).run();
    reload();
    pick(source.identifier);
  }

  function remove() {
    if (!editor || picked === null) return;
    if (!confirming) { confirming = true; return; }
    editor.chain().deleteBibSource(picked).run();
    reload();
    pick(sources[0]?.identifier ?? null);
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={t().bibliography.manage}
>
  <div class="body">
    <h2>{t().bibliography.manage}</h2>
    <div class="cols">
      <div class="list" role="listbox" aria-label={t().bibliography.source}>
        {#each sources as s (s.identifier)}
          <button role="option" aria-selected={picked === s.identifier} class:selected={picked === s.identifier} onclick={() => pick(s.identifier)}>
            <span class="row-text">{bibRowText(s)}</span>
            <span class="count">{t().bibliography.citedTimes(s.count)}</span>
          </button>
        {:else}
          <p class="empty">{t().bibliography.noSources}</p>
        {/each}
        <button class="new" class:selected={picked === null} onclick={() => pick(null)}>+ {t().bibliography.newSource}</button>
      </div>
      <div class="form">
        <label class="row"><span>{t().bibliography.identifier}</span><input bind:value={identifier} /></label>
        <label class="row">
          <span>{t().bibliography.type}</span>
          <select bind:value={type}>
            {#each BIB_COMMON_TYPES as k}<option value={k}>{t().bibliography.types[k]}</option>{/each}
          </select>
        </label>
        {#each BIB_FIELDS as f}
          <label class="row">
            <span>{t().bibliography.fields[f]}</span>
            <input value={fields[f] ?? ''} oninput={(e) => (fields = { ...fields, [f]: e.currentTarget.value })} />
          </label>
        {/each}
        {#if clash}<p class="hint warn">{t().bibliography.nameTaken}</p>
        {:else if picked === null}<p class="hint">{t().bibliography.newCitedHere}</p>
        {:else}<p class="hint">{t().bibliography.sharedHint}</p>{/if}
        <div class="form-actions">
          {#if current}
            <button class:danger={confirming} onclick={remove}>
              {confirming ? t().bibliography.deleteConfirm(current.count) : t().bibliography.deleteSource}
            </button>
          {/if}
          <span class="spacer"></span>
          <button class="primary" disabled={!identifier.trim() || clash} onclick={save}>
            {picked === null ? t().bibliography.addSource : t().bibliography.saveSource}
          </button>
        </div>
      </div>
    </div>
    <div class="actions">
      <span class="spacer"></span>
      <button onclick={() => (open = false)}>{t().bibliography.close}</button>
    </div>
  </div>
</dialog>

<style>
  .body { display: flex; flex-direction: column; gap: 8px; width: 720px; max-width: 92vw; padding: 18px 20px 16px; font-family: var(--font-sans); font-size: 0.85rem; }
  h2 { font-size: 1rem; margin-bottom: 4px; }
  .cols { display: flex; gap: 14px; }
  .list { flex: 1; min-width: 0; max-height: 340px; overflow: auto; border: 1px solid var(--color-border); border-radius: var(--radius); display: flex; flex-direction: column; }
  .list button { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; text-align: start; border: 0; border-bottom: 1px solid var(--color-border); background: none; color: var(--color-text); padding: 6px 8px; font: inherit; cursor: pointer; }
  .list button:hover { background: var(--color-btn-hover); }
  .list button.selected { background: color-mix(in srgb, var(--color-primary) 15%, transparent); }
  .row-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
  .count, .empty { color: var(--color-text-muted); font-size: 0.78rem; }
  .empty { padding: 8px; }
  .list .new { color: var(--color-primary); border-bottom: 0; }
  .form { width: 330px; display: flex; flex-direction: column; gap: 6px; }
  .row { display: flex; align-items: center; gap: 8px; }
  .row > span { flex: 1; color: var(--color-text-muted); }
  input, select { height: 26px; width: 200px; border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); padding: 0 6px; font: inherit; }
  .hint { color: var(--color-text-muted); font-size: 0.8rem; }
  .warn { color: var(--color-danger, #b3261e); }
  .form-actions, .actions { display: flex; align-items: center; gap: 8px; margin-top: 4px; }
  .spacer { flex: 1; }
  .form-actions button, .actions button { border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); padding: 5px 14px; font: inherit; cursor: pointer; }
  .form-actions button:hover, .actions button:hover { background: var(--color-btn-hover); }
  button:disabled { opacity: 0.5; cursor: default; }
  .form-actions .danger { border-color: var(--color-danger, #b3261e); color: var(--color-danger, #b3261e); }
  .form-actions .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }
  .form-actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
