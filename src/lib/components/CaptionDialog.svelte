<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { untrack } from 'svelte';
  import { holdSelection } from '../editor/held';
  import type { Editor } from '@tiptap/core';
  import { SEQ_CATEGORIES, docSeqCategories, type SeqCategory } from '../editor/extensions/caption';
  import { formatOrdinal } from '../utils/orderedListTypes';
  import type { NoteNumFormat } from '../storage/noteSettings';
  import { MAX_HEADING_LEVEL } from '../styles/headings';
  import { t } from '../i18n/i18n.svelte';

  // LibreOffice's Insert ▸ Caption: a category label, the running number, a separator
  // and the text. Position follows its defaults — a table is captioned above, a
  // picture below — and stays the user's choice.
  let { open = $bindable(false), editor }: { open?: boolean; editor: Editor | null } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let category = $state<SeqCategory>('figure');
  let text = $state('');
  let separator = $state(': ');
  let above = $state(false);
  // The label is the category's name in the UI language until the user overrides it —
  // LibreOffice's own categories are localized and travel as plain caption text.
  let label = $state<string | null>(null);
  // A built-in category is named in the UI language; a user's own by its name.
  const nameOf = (c: string) => (t().caption.categories as Record<string, string>)[c] ?? c;
  const shownLabel = $derived(label ?? nameOf(category));
  // Word's "New Label…", LibreOffice's free category: the typed name is the counter.
  const NEW = '\u0000new';
  let newName = $state('');
  let format = $state<NoteNumFormat>('1');
  let chapterLevel = $state(0);
  let chapterSep = $state('.');
  let categories = $state<string[]>([...SEQ_CATEGORIES]);
  const FORMATS: NoteNumFormat[] = ['1', 'a', 'A', 'i', 'I'];
  const counter = $derived(category === NEW ? newName.trim() : category);

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  // Opening on a table proposes the table category, captioned above, as both word
  // processors do.
  let kept: (() => boolean) | null = null;
  $effect(() => {
    if (!open || !editor) return;
    kept = untrack(() => holdSelection(editor));
    const inTable = editor.isActive('table');
    category = inTable ? 'table' : 'figure';
    above = inTable;
    label = null;
    text = '';
    newName = '';
    const own = docSeqCategories(editor.state.doc).filter((c) => !SEQ_CATEGORIES.includes(c));
    categories = [...SEQ_CATEGORIES, ...own];
  });

  function insert() {
    if (!counter || !kept?.()) return;
    const shown = category === NEW ? (label ?? counter) : shownLabel;
    open = false;
    editor?.chain().focus().insertCaption({ category: counter, label: shown, separator, text, above, format, chapterLevel, chapterSep }).run();
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={t().caption.title}
>
  <div class="body">
    <h2>{t().caption.title}</h2>

    <label class="row">
      <span>{t().caption.category}</span>
      <select value={category} onchange={(e) => { category = e.currentTarget.value as SeqCategory; label = null; }}>
        {#each categories as c}<option value={c}>{nameOf(c)}</option>{/each}
        <option value={NEW}>{t().caption.newCategory}</option>
      </select>
    </label>

    {#if category === NEW}
      <label class="row">
        <span>{t().caption.categoryName}</span>
        <input bind:value={newName} />
      </label>
    {/if}

    <label class="row">
      <span>{t().caption.label}</span>
      <input value={category === NEW ? (label ?? newName) : shownLabel} oninput={(e) => (label = e.currentTarget.value)} />
    </label>

    <label class="row">
      <span>{t().caption.numbering}</span>
      <select bind:value={format}>
        {#each FORMATS as f (f)}<option value={f}>{formatOrdinal(1, f)}, {formatOrdinal(2, f)}, {formatOrdinal(3, f)}</option>{/each}
      </select>
    </label>

    <label class="row">
      <span>{t().caption.chapter}</span>
      <select value={String(chapterLevel)} onchange={(e) => (chapterLevel = Number(e.currentTarget.value))}>
        <option value="0">{t().caption.noChapter}</option>
        {#each Array.from({ length: MAX_HEADING_LEVEL }, (_, i) => i + 1) as l (l)}<option value={String(l)}>{t().caption.chapterLevel(l)}</option>{/each}
      </select>
    </label>

    {#if chapterLevel}
      <label class="row">
        <span>{t().caption.chapterSep}</span>
        <input class="short" bind:value={chapterSep} />
      </label>
    {/if}

    <label class="row">
      <span>{t().caption.separator}</span>
      <input class="short" value={separator} oninput={(e) => (separator = e.currentTarget.value)} />
    </label>

    <label class="row">
      <span>{t().caption.text}</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        bind:value={text}
        autofocus
        onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); insert(); } }}
      />
    </label>

    <label class="row">
      <span>{t().caption.position}</span>
      <select value={above ? 'above' : 'below'} onchange={(e) => (above = e.currentTarget.value === 'above')}>
        <option value="below">{t().caption.below}</option>
        <option value="above">{t().caption.above}</option>
      </select>
    </label>

    <p class="preview">{category === NEW ? (label ?? newName) : shownLabel} {chapterLevel ? `1${chapterSep}` : ''}{formatOrdinal(1, format)}{separator}{text}</p>

    <div class="actions">
      <span class="spacer"></span>
      <button onclick={() => (open = false)}>{t().common.cancel}</button>
      <button class="primary" onclick={insert} disabled={!counter}>{t().common.ok}</button>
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
    width: 200px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }
  input.short { width: 70px; }

  .preview {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    padding: 6px 8px;
    color: var(--color-text-muted);
    font-style: italic;
  }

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
  .actions .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }
  /* Outranks the generic button hover, which would leave white text on a light fill. */
  .actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
