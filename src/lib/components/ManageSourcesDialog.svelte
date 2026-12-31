<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { tellGone } from '../collab/gone.svelte';
  import type { Editor } from '@tiptap/core';
  import { untrack } from 'svelte';
  import { BIB_COMMON_TYPES, BIB_FIELDS, bibRowText, bibSources, bibliographyEntries, type BibSource } from '../editor/extensions/bibliographyEntry';
  import { t } from '../i18n/i18n.svelte';
  import { importToLibrary, librarySources, putLibrarySource, removeLibrarySource } from '../storage/sourceLibrary.svelte';
  import { searchSources } from '../storage/sourceLibrary';
  import { featureOn } from '../features';
  import { parseSourcePaste, parseSources } from '../utils/bibImport';
  import { toBibtex } from '../utils/bibtex';

  // Word's Manage Sources: the sources the document cites, and the library kept beside
  // the documents. A document source lives on its citations (ODF has nowhere else for it),
  // so a new one is cited at the caret, an edit changes every citation of it, and deleting
  // it deletes them. A library source waits uncited until it is cited from here.
  let { open = $bindable(false), editor }: { open?: boolean; editor: Editor | null } = $props();

  type View = 'document' | 'library';
  // The library and its imports are a hidden feature (`features.ts`): then only the document's.
  const libraryOn = featureOn('sourceLibrary');
  let dialogEl = $state<HTMLDialogElement | null>(null);
  let fileEl = $state<HTMLInputElement | null>(null);
  let view = $state<View>('document');
  let query = $state('');
  let sources = $state<(BibSource & { count: number })[]>([]);
  // The source being edited by its short name; null is a new one.
  let picked = $state<string | null>(null);
  let identifier = $state('');
  let type = $state('book');
  let fields = $state<Record<string, string>>({});
  let confirming = $state(false);
  let notice = $state('');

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
      notice = '';
      query = '';
      view = !libraryOn || sources.length || !librarySources().length ? 'document' : 'library';
      pick(listed()[0]?.identifier ?? null);
    });
  });

  const library = $derived(librarySources());
  const shown = $derived(view === 'document' ? searchSources(sources, query) : searchSources(library, query));
  const listed = (): BibSource[] => (view === 'document' ? sources : librarySources());

  function pick(id: string | null) {
    picked = id;
    confirming = false;
    const s = listed().find((x) => x.identifier === id);
    identifier = s?.identifier ?? '';
    type = s?.type ?? 'book';
    fields = { ...(s?.fields ?? {}) };
  }

  function switchTo(next: View) {
    if (view === next) return;
    view = next;
    pick(searchSources(listed(), query)[0]?.identifier ?? null);
  }

  const current = $derived(view === 'document' ? sources.find((s) => s.identifier === picked) ?? null : null);
  // A new short name the list already holds would merge two sources.
  const clash = $derived(identifier.trim() !== (picked ?? '') && listed().some((s) => s.identifier === identifier.trim()));
  const inLibrary = $derived(view === 'document' && picked !== null && library.some((s) => s.identifier === picked));
  const citedHere = $derived(view === 'library' && sources.some((s) => s.identifier === identifier.trim()));
  const record = (): BibSource => ({ identifier: identifier.trim(), type, fields: Object.fromEntries(Object.entries(fields).filter(([, v]) => v.trim())) });

  function save() {
    if (!identifier.trim() || clash) return;
    const source = record();
    if (view === 'library') putLibrarySource(source, picked);
    else if (!editor) return;
    // Deleted by others meanwhile, the source would be written nowhere.
    else if (picked !== null && !bibliographyEntries(editor.state.doc).some((e) => e.identifier === picked)) { tellGone(); return; }
    else if (picked === null) editor.chain().focus().insertBibliographyEntry(source).run();
    else editor.chain().updateBibSource(picked, source).run();
    reload();
    pick(source.identifier);
  }

  // Cites the library source at the caret. A short name the document already cites keeps
  // the document's record, so every citation of it still agrees.
  function cite() {
    if (!editor || !identifier.trim() || clash) return;
    const source = record();
    if (picked !== null) putLibrarySource(source, picked);
    const there = sources.find((s) => s.identifier === source.identifier);
    editor.chain().focus().insertBibliographyEntry(there ?? source).run();
    reload();
    pick(source.identifier);
    notice = t().bibliography.citedNow(source.identifier);
  }

  function copyToLibrary() {
    const s = sources.find((x) => x.identifier === picked);
    if (!s) return;
    putLibrarySource({ identifier: s.identifier, type: s.type, fields: { ...s.fields } });
    notice = t().bibliography.copiedToLibrary;
  }

  function remove() {
    if (picked === null) return;
    if (!confirming) { confirming = true; return; }
    if (view === 'library') removeLibrarySource(picked);
    else if (editor) editor.chain().deleteBibSource(picked).run();
    reload();
    pick(searchSources(listed(), query)[0]?.identifier ?? null);
  }

  async function importFiles(files: FileList | null) {
    if (!files?.length) return;
    let added = 0;
    const failed: string[] = [];
    for (const file of Array.from(files)) {
      const list = parseSources(await file.text(), file.name);
      if (!list?.length) failed.push(file.name);
      else added += importToLibrary(list);
    }
    if (fileEl) fileEl.value = '';
    view = 'library';
    query = '';
    pick(librarySources()[librarySources().length - 1]?.identifier ?? null);
    notice = failed.length ? t().bibliography.importFailed(failed.join(', ')) : t().bibliography.imported(added);
  }

  function exportLibrary() {
    const url = URL.createObjectURL(new Blob([toBibtex(librarySources())], { type: 'application/x-bibtex' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sources.bib';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  // A BibTeX, RIS or CSL-JSON entry or a DOI pasted into any field fills the form.
  function onpaste(e: ClipboardEvent) {
    const parsed = libraryOn && parseSourcePaste(e.clipboardData?.getData('text/plain') ?? '');
    if (!parsed) return;
    e.preventDefault();
    fields = { ...fields, ...parsed.fields };
    // A whole entry brings its name and type; a DOI alone only its address.
    if (parsed.identifier) {
      type = parsed.type;
      identifier = parsed.identifier;
      fields = { ...parsed.fields };
    }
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
    <div class="top">
      {#if libraryOn}
      <div class="tabs" role="tablist">
        <button role="tab" class:active={view === 'document'} aria-selected={view === 'document'} onclick={() => switchTo('document')}>{t().bibliography.inDocument} ({sources.length})</button>
        <button role="tab" class:active={view === 'library'} aria-selected={view === 'library'} onclick={() => switchTo('library')}>{t().bibliography.library} ({library.length})</button>
      </div>
      {/if}
      <input class="search" type="search" bind:value={query} placeholder={t().bibliography.search} aria-label={t().bibliography.search} />
    </div>
    <div class="cols">
      <div class="list" role="listbox" aria-label={t().bibliography.source}>
        {#each shown as s (s.identifier)}
          <button role="option" aria-selected={picked === s.identifier} class:selected={picked === s.identifier} onclick={() => pick(s.identifier)}>
            <span class="row-text">{bibRowText(s)}</span>
            {#if 'count' in s}<span class="count">{t().bibliography.citedTimes(s.count as number)}</span>{/if}
          </button>
        {:else}
          <p class="empty">{query.trim() ? t().bibliography.noMatch : view === 'document' ? t().bibliography.noSources : t().bibliography.libraryEmpty}</p>
        {/each}
        <button class="new" class:selected={picked === null} onclick={() => pick(null)}>+ {t().bibliography.newSource}</button>
      </div>
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="form" {onpaste}>
        <label class="row"><span>{t().bibliography.identifier}</span><input bind:value={identifier} /></label>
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
            <input value={fields[f] ?? ''} oninput={(e) => (fields = { ...fields, [f]: e.currentTarget.value })} />
          </label>
        {/each}
        {#if clash}<p class="hint warn">{t().bibliography.nameTaken}</p>
        {:else if picked === null}<p class="hint">{view === 'document' ? t().bibliography.newCitedHere : t().bibliography.pasteHint}</p>
        {:else if view === 'library'}<p class="hint">{citedHere ? t().bibliography.citedAlready : t().bibliography.libraryHint}</p>
        {:else}<p class="hint">{t().bibliography.sharedHint}</p>{/if}
        <div class="form-actions">
          {#if picked !== null}
            <button class:danger={confirming} onclick={remove}>
              {#if view === 'library'}{confirming ? t().bibliography.deleteFromLibraryConfirm : t().bibliography.deleteFromLibrary}
              {:else}{confirming ? t().bibliography.deleteConfirm(current?.count ?? 0) : t().bibliography.deleteSource}{/if}
            </button>
          {/if}
          {#if libraryOn && view === 'document' && picked !== null}
            <button disabled={inLibrary} onclick={copyToLibrary}>{inLibrary ? t().bibliography.inLibrary : t().bibliography.addToLibrary}</button>
          {/if}
          <span class="spacer"></span>
          {#if view === 'library'}
            <button disabled={!identifier.trim() || clash} onclick={save}>{picked === null ? t().bibliography.addToLibrary : t().bibliography.saveSource}</button>
            <button class="primary" disabled={!editor || !identifier.trim() || clash} onclick={cite}>{t().bibliography.cite}</button>
          {:else}
            <button class="primary" disabled={!identifier.trim() || clash} onclick={save}>
              {picked === null ? t().bibliography.addSource : t().bibliography.saveSource}
            </button>
          {/if}
        </div>
      </div>
    </div>
    {#if notice}<p class="notice" role="status">{notice}</p>{/if}
    <div class="actions">
      {#if libraryOn}
      <input bind:this={fileEl} type="file" hidden multiple accept=".bib,.bibtex,.ris,.json,application/x-bibtex,application/x-research-info-systems,application/json"
        onchange={(e) => importFiles(e.currentTarget.files)} />
      <button data-cmd="importSources" title={t().bibliography.importHint} onclick={() => fileEl?.click()}>{t().bibliography.importFile}</button>
      <button disabled={!library.length} onclick={exportLibrary}>{t().bibliography.exportLibrary}</button>
      {/if}
      <span class="spacer"></span>
      <button onclick={() => (open = false)}>{t().bibliography.close}</button>
    </div>
  </div>
</dialog>

<style>
  .body { display: flex; flex-direction: column; gap: 8px; width: 760px; max-width: 92vw; padding: 18px 20px 16px; font-family: var(--font-sans); font-size: 0.85rem; }
  h2 { font-size: 1rem; margin-bottom: 4px; }
  .top { display: flex; align-items: flex-end; gap: 12px; border-bottom: 1px solid var(--color-border); }
  .tabs { display: flex; gap: 2px; flex: 1; }
  .tabs button { border: none; background: none; padding: 6px 12px; border-bottom: 2px solid transparent; color: var(--color-text-muted); font: inherit; cursor: pointer; }
  .tabs button.active { color: var(--color-text); border-bottom-color: var(--color-primary); }
  .search { margin-bottom: 4px; width: 220px; }
  .cols { display: flex; gap: 14px; }
  .list { flex: 1; min-width: 0; height: 340px; overflow: auto; border: 1px solid var(--color-border); border-radius: var(--radius); display: flex; flex-direction: column; }
  .list button { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; text-align: start; border: 0; border-bottom: 1px solid var(--color-border); background: none; color: var(--color-text); padding: 6px 8px; font: inherit; cursor: pointer; }
  .list button:hover { background: var(--color-btn-hover); }
  .list button.selected { background: color-mix(in srgb, var(--color-primary) 15%, transparent); }
  .row-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
  .count, .empty { color: var(--color-text-muted); font-size: 0.78rem; }
  .empty { padding: 8px; }
  .list .new { color: var(--w-accent); border-bottom: 0; }
  .form { width: 340px; display: flex; flex-direction: column; gap: 6px; }
  .row { display: flex; align-items: center; gap: 8px; }
  .row > span { flex: 1; color: var(--color-text-muted); }
  input, select { height: 26px; width: 200px; border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); padding: 0 6px; font: inherit; }
  .hint, .notice { color: var(--color-text-muted); font-size: 0.8rem; }
  .warn { color: var(--color-danger); }
  .form-actions, .actions { display: flex; align-items: center; gap: 8px; margin-top: 4px; flex-wrap: wrap; }
  .spacer { flex: 1; }
  .form-actions button, .actions button { border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); padding: 5px 14px; font: inherit; cursor: pointer; }
  .form-actions button:hover, .actions button:hover { background: var(--color-btn-hover); }
  button:disabled { opacity: 0.5; cursor: default; }
  .form-actions .danger { border-color: var(--color-danger); color: var(--color-danger); }
  .form-actions .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }
  .form-actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
