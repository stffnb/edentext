<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { holdSelection, type HeldNode } from '../editor/held';
  import type { Editor } from '@tiptap/core';
  import { BIB_COMMON_TYPES, BIB_FIELDS, bibRowText, bibSources, bibliographyEntries, type BibSource } from '../editor/extensions/bibliographyEntry';
  import { untrack } from 'svelte';
  import { t } from '../i18n/i18n.svelte';
  import { librarySources } from '../storage/sourceLibrary.svelte';
  import { featureOn } from '../features';

  // LibreOffice's Insert ▸ Bibliography Entry: a short name identifying the source, its
  // type and its fields. The record rides the citation itself: the sources offered are the
  // ones the document cites, then the library's (`sourceLibrary.svelte.ts`), and a source
  // changed here changes in every citation of it. With `editPos` the citation there is edited.
  let { open = $bindable(false), editor, held = null }: { open?: boolean; editor: Editor | null; held?: HeldNode | null } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let identifier = $state('');
  let type = $state<string>('book');
  let fields = $state<Record<string, string>>({});
  let sources = $state<BibSource[]>([]);
  // The source picked from the list, by its short name; '' is a new one.
  let picked = $state('');
  let edited = $state<string | null>(null);
  let kept: (() => boolean) | null = null;

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  $effect(() => {
    if (!open) return;
    const ed = editor, at = held?.pos ?? null;
    untrack(() => {
      kept = ed && holdSelection(ed, 'own');
      sources = ed ? bibSources(bibliographyEntries(ed.state.doc)) : [];
      const node = at !== null ? ed?.state.doc.nodeAt(at) : null;
      edited = node?.type.name === 'bibliographyEntry' ? String(node.attrs.identifier ?? '').trim() : null;
      pick(edited ?? '');
    });
  });

  function pick(id: string) {
    picked = id;
    const source = sources.find((s) => s.identifier === id) ?? fromLibrary.find((s) => s.identifier === id);
    identifier = source?.identifier ?? '';
    type = source?.type ?? 'book';
    fields = { ...(source?.fields ?? {}) };
  }

  // The library's sources the document does not cite yet.
  const fromLibrary = $derived(!featureOn('sourceLibrary') ? [] : librarySources().filter((l) => !sources.some((s) => s.identifier === l.identifier)));
  const preview = $derived(bibRowText({ identifier: identifier || '…', type, fields }));
  // A short name the document already cites: the new citation cites that source.
  const known = $derived(sources.some((s) => s.identifier === identifier.trim()));

  function insert() {
    if (!editor || !identifier.trim()) return;
    const source = { identifier: identifier.trim(), type, fields: { ...fields } };
    const at = edited !== null ? held?.take() ?? null : null;
    if (edited !== null ? at === null : !kept?.()) return;
    // Its identifier by now: others can have given the source another.
    if (at !== null) edited = String(editor.state.doc.nodeAt(at)?.attrs.identifier ?? '').trim();
    const chain = editor.chain().focus();
    if (edited !== null) chain.updateBibSource(edited, source);
    else {
      if (known) chain.updateBibSource(source.identifier, source);
      chain.insertBibliographyEntry(source);
    }
    chain.run();
    open = false;
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={edited !== null ? t().bibliography.editTitle : t().bibliography.title}
>
  <div class="body">
    <h2>{edited !== null ? t().bibliography.editTitle : t().bibliography.title}</h2>

    {#if edited === null && (sources.length || fromLibrary.length)}
      <label class="row">
        <span>{t().bibliography.source}</span>
        <select value={picked} onchange={(e) => pick(e.currentTarget.value)}>
          <option value="">{t().bibliography.newSource}</option>
          {#if sources.length}
            <optgroup label={t().bibliography.inDocument}>
              {#each sources as s (s.identifier)}<option value={s.identifier}>{s.identifier}</option>{/each}
            </optgroup>
          {/if}
          {#if fromLibrary.length}
            <optgroup label={t().bibliography.library}>
              {#each fromLibrary as s (s.identifier)}<option value={s.identifier}>{s.identifier}</option>{/each}
            </optgroup>
          {/if}
        </select>
      </label>
    {/if}

    <label class="row">
      <span>{t().bibliography.identifier}</span>
      <input bind:value={identifier} onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); insert(); } }} />
    </label>

    <label class="row">
      <span>{t().bibliography.type}</span>
      <select bind:value={type}>
        {#if !(BIB_COMMON_TYPES as readonly string[]).includes(type)}<option value={type}>{type}</option>{/if}
        {#each BIB_COMMON_TYPES as k}<option value={k}>{t().bibliography.types[k]}</option>{/each}
      </select>
    </label>

    {#each BIB_FIELDS as f}
      <label class="row">
        <span>{t().bibliography.fields[f]}</span>
        <input
          value={fields[f] ?? ''}
          oninput={(e) => (fields = { ...fields, [f]: e.currentTarget.value })}
          onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); insert(); } }}
        />
      </label>
    {/each}

    <p class="preview">{preview}</p>
    {#if edited !== null || known}<p class="hint">{t().bibliography.sharedHint}</p>{/if}

    <div class="actions">
      <span class="spacer"></span>
      <button onclick={() => (open = false)}>{t().common.cancel}</button>
      <button class="primary" disabled={!identifier.trim()} onclick={insert}>{t().common.ok}</button>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 400px;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  h2 { font-size: 1rem; margin-bottom: 4px; }

  .row { display: flex; align-items: center; gap: 8px; }
  .row > span { flex: 1; color: var(--color-text-muted); }

  input, select {
    height: 26px;
    width: 220px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }

  .preview {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    padding: 6px 8px;
    color: var(--color-text-muted);
    font-style: italic;
  }

  .hint { color: var(--color-text-muted); font-size: 0.8rem; }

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
  /* Outranks the generic button hover, which would leave white text on a light fill. */
  .actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
