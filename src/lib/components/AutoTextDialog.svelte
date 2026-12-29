<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { tick, untrack } from 'svelte';
  import { autoTextPreview, folderOf, groupEntries, inFolderOf, searchEntries } from '../storage/autoText';
  import { addAutoText, autoTextEntries, autoTextFolders, autoTextLimited, autoTextLoaded, removeAutoText, updateAutoText, type AutoTextOutcome } from '../storage/autoText.svelte';
  import { moveFolder } from '../storage/autoTextCategories';
  import { folderKey, folderLabel, folderNamed, type FolderPath } from '../storage/folders';
  import { AUTOTEXT_FILE_MAX } from '../storage/autoTextLimits';
  import { autoTextFile, readAutoTextFile } from '../storage/autoTextFile';
  import { autoTextFromSelection, insertAutoTextEntry } from '../editor/autoTextContent';
  import { editsHeld } from '../collab/reading.svelte';
  import { t } from '../i18n/i18n.svelte';
  import Icon from './ribbon/Icon.svelte';
  import AutoTextFields from './AutoTextFields.svelte';
  import { askAutoText, refusedText } from './AutoTextSaveDialog.svelte';
  import { askFolderRename } from './libraryFolders';

  // The AutoText library: found by any word, by folder on the left, the picked entry on the
  // right. Inserts into the open editor; a file is read against `bodyEditor`, which knows notes.
  let { open = $bindable(false), editor, bodyEditor }: { open?: boolean; editor: Editor | null; bodyEditor: Editor | null } = $props();

  const uid = $props.id();
  let dialogEl = $state<HTMLDialogElement | null>(null);
  let searchEl = $state<HTMLInputElement | null>(null);
  let listEl = $state<HTMLElement | null>(null);
  let fileEl = $state<HTMLInputElement | null>(null);
  let query = $state('');
  let picked = $state<string | null>(null);
  // The form, and what it was filled with.
  let form = $state({ name: '', shortcut: '', category: '' });
  let base = $state.raw({ name: '', shortcut: '', category: '' });
  let ok = $state(false);
  let confirming = $state<'delete' | 'replace' | null>(null);
  let confirmingCategory = $state<string | null>(null);
  let notice = $state<{ text: string; warn?: boolean } | null>(null);

  // Read on each open: a modal freezes the selection it was opened on.
  const hasSelection = $derived(open && !!editor && !editor.state.selection.empty);
  const editable = $derived(open && !!editor?.isEditable && !editsHeld());
  const shown = $derived(open ? searchEntries(autoTextEntries(), query) : []);
  const groups = $derived(groupEntries(shown, open && !query.trim() ? autoTextFolders() : []));
  // As listed: the order the arrow keys walk.
  const rows = $derived(groups.flatMap((g) => g.entries));
  const current = $derived(autoTextEntries().find((e) => e.id === picked) ?? null);
  const dirty = $derived(form.name !== base.name || form.shortcut !== base.shortcut || form.category !== base.category);

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) {
      untrack(() => { query = ''; notice = null; load(null); });
      el.showModal();
      searchEl?.focus();
    } else if (!open && el.open) el.close();
  });

  // Something is always picked while the list holds anything, and an entry changed in another
  // tab shows as it is now, unless its form holds changes not saved yet.
  $effect(() => {
    if (!open) return;
    const entry = current, first = rows[0]?.id ?? null, listed = rows.some((e) => e.id === entry?.id);
    untrack(() => {
      if (entry && dirty) return;
      const next = entry && (listed || !first) ? entry.id : first;
      if (next !== picked || !same(entry)) load(next);
    });
  });
  const same = (e: typeof current) => !e || (e.name === base.name && e.shortcut === base.shortcut && folderLabel(folderOf(e)) === base.category);

  function load(id: string | null) {
    const e = autoTextEntries().find((x) => x.id === id);
    picked = e?.id ?? null;
    base = { name: e?.name ?? '', shortcut: e?.shortcut ?? '', category: e ? folderLabel(folderOf(e)) : '' };
    form = { ...base };
    confirming = confirmingCategory = null;
  }

  /** Shows whether a change was taken, and what refused it. */
  async function stored(change: Promise<AutoTextOutcome>): Promise<boolean> {
    const done = await change;
    notice = done === 'stored' ? null : { text: refusedText(done), warn: true };
    return done === 'stored';
  }

  // Saves the form; false where it cannot be saved, with the reason in sight.
  async function commit(): Promise<boolean> {
    if (!current || !dirty) return true;
    if (!form.name.trim()) form.name = base.name;
    await tick();
    if (!dirty) return true;
    if (!ok) return false;
    const id = current.id;
    const name = form.name.trim(), shortcut = form.shortcut.trim();
    // Only what was changed here: another tab may have changed the rest meanwhile.
    const patch = {
      ...(name !== base.name && { name }),
      ...(shortcut !== base.shortcut && { shortcut }),
      ...(form.category !== base.category && inFolderOf(folderNamed(form.category, autoTextFolders()))),
    };
    if (!await stored(updateAutoText([id], patch))) return false;
    load(id);
    reveal(id);
    return true;
  }

  // Leaving an entry keeps what was changed in it.
  async function pick(id: string) {
    if (id === picked) return true;
    if (!await commit()) return false;
    load(id);
    notice = null;
    return true;
  }

  const rowOf = (id: string) => listEl?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
  function reveal(id: string) {
    void tick().then(() => rowOf(id)?.scrollIntoView({ block: 'nearest' }));
  }

  async function goTo(i: number) {
    const e = rows[Math.max(0, Math.min(rows.length - 1, i))];
    if (!e || !await pick(e.id)) return;
    await tick();
    rowOf(e.id)?.focus();
  }

  function rowKey(e: KeyboardEvent) {
    const i = rows.findIndex((r) => r.id === picked);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rows.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); void goTo(to); }
    else if (e.key === 'Enter') { e.preventDefault(); void insert(); }
    else if (e.key === 'Delete') { e.preventDefault(); void remove(); }
  }

  function searchKey(e: KeyboardEvent) {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); void goTo(Math.max(0, rows.findIndex((r) => r.id === picked))); }
    else if (e.key === 'Enter' && rows.some((r) => r.id === picked)) { e.preventDefault(); void insert(); }
  }

  async function insert() {
    if (!editable || !current || !await commit() || !current) return;
    if (insertAutoTextEntry(editor, current)) open = false;
    else notice = { text: t().autoText.cannotInsert, warn: true };
  }

  async function replace() {
    if (!current) return;
    if (confirming !== 'replace') { confirming = 'replace'; return; }
    const id = current.id;
    confirming = null;
    const capture = await autoTextFromSelection(editor).catch(() => null);
    if (!capture || capture.missing) { notice = { text: capture ? t().autoText.pictureMissing : t().autoText.nothingToSave, warn: true }; return; }
    if (await stored(updateAutoText([id], { content: capture.content }))) notice = { text: t().autoText.replaced };
  }

  async function remove() {
    if (!current) return;
    if (confirming !== 'delete') { confirming = 'delete'; return; }
    const i = rows.findIndex((e) => e.id === current.id);
    const next = rows[i + 1] ?? rows[i - 1];
    const inList = !!listEl?.contains(document.activeElement);
    if (!await stored(removeAutoText([current.id]))) return;
    load(next?.id ?? null);
    await tick();
    if (inList && next) rowOf(next.id)?.focus();
    else if (!dialogEl?.contains(document.activeElement)) searchEl?.focus();
  }

  async function addNew() {
    const capture = autoTextFromSelection(editor);
    if (!await commit()) return;
    const name = await askAutoText(capture);
    const entry = name && autoTextEntries().find((e) => e.name === name);
    if (!entry) return;
    query = '';
    load(entry.id);
    reveal(entry.id);
  }

  async function moveAll(from: FolderPath, to: FolderPath | null) {
    if (await stored(moveFolder(from, to)) && picked) reveal(picked);
    await tick();
    if (!dialogEl?.contains(document.activeElement)) searchEl?.focus();
  }
  async function renameCategory(folder: FolderPath) {
    if (!await commit()) return;
    confirmingCategory = null;
    const to = await askFolderRename(autoTextFolders(), folder);
    if (to) await moveAll(folder, to);
  }
  async function deleteCategory(folder: FolderPath) {
    if (confirmingCategory !== folderKey(folder)) { confirming = null; confirmingCategory = folderKey(folder); return; }
    if (!await commit()) return;
    confirmingCategory = null;
    await moveAll(folder, null);
  }

  async function importFile(file: File | undefined) {
    if (fileEl) fileEl.value = '';
    if (!file || !bodyEditor || !await commit()) return;
    const refused = (text: string) => { notice = { text: `${text} ${t().autoText.importNothing}`, warn: true }; };
    if (file.size > AUTOTEXT_FILE_MAX) return refused(refusedText('total'));
    await autoTextLoaded();
    const read = await file.text().then((text) => readAutoTextFile(text, autoTextEntries(), bodyEditor.schema, autoTextFolders())).catch(() => null);
    if (!read) { notice = { text: t().autoText.importFailed(file.name), warn: true }; return; }
    const done = read.add.length || read.folders.length ? await addAutoText(read.add, read.folders) : 'stored';
    if (done !== 'stored') return refused(refusedText(done));
    const m = t().autoText;
    notice = {
      text: [
        m.importAdded(read.add.length),
        read.skipped && m.importSkipped(read.skipped),
        read.noShortcut && m.importNoShortcut(read.noShortcut),
        read.unreadable && m.importUnreadable(read.unreadable),
        read.raised && t().folders.raised(read.raised),
      ].filter(Boolean).join(' · '),
    };
    query = '';
    const first = read.add.length && autoTextEntries().find((e) => e.name === read.add[0].name);
    if (first) { load(first.id); reveal(first.id); }
  }

  async function exportFile() {
    if (!await commit()) return;
    const url = URL.createObjectURL(new Blob([autoTextFile(autoTextEntries(), autoTextFolders())], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'autotext.json';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  async function close() {
    if (await commit()) open = false;
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && void close()}
  aria-label={`${t().autoText.menu} – ${t().autoText.title}`}
>
  <div class="body">
    <h2>{t().autoText.menu} – {t().autoText.title}</h2>
    <input class="search" type="search" bind:this={searchEl} bind:value={query} onkeydown={searchKey} dir="auto"
      placeholder={t().autoText.search} aria-label={t().autoText.search} />
    <div class="cols">
      <div class="side">
        <div class="list" role="group" aria-label={t().autoText.title} bind:this={listEl}>
          {#each groups as group (folderKey(group.folder))}
            {@const label = folderLabel(group.folder)}
            {@const asking = confirmingCategory === folderKey(group.folder)}
            <div role="group" aria-label={label || t().autoText.noCategory}>
              {#if label || groups.length > 1}
                <div class="cat">
                  <span class="cat-name" title={label || undefined}><bdi>{label || t().autoText.noCategory}</bdi></span>
                  {#if !asking}<span class="muted">{group.entries.length}</span>{/if}
                  {#if label}
                    {#if !asking}
                      <button class="icon" data-category="rename" title={t().autoText.renameCategory} aria-label={`${t().autoText.renameCategory}: ${label}`}
                        onclick={() => renameCategory(group.folder)}><Icon name="pencil" size={14} /></button>
                    {/if}
                    <button class="icon" class:danger={asking} data-category="delete" title={t().autoText.deleteCategory}
                      aria-label={asking ? undefined : `${t().autoText.deleteCategory}: ${label}`}
                      onclick={() => deleteCategory(group.folder)}>
                      {#if asking}{t().autoText.deleteCategoryConfirm}{:else}<Icon name="trash" size={14} />{/if}
                    </button>
                  {/if}
                </div>
              {/if}
              {#each group.entries as entry (entry.id)}
                <button class="row" class:selected={picked === entry.id} data-id={entry.id} aria-current={picked === entry.id} tabindex={picked === entry.id ? 0 : -1}
                  title={entry.name} onclick={() => pick(entry.id)} ondblclick={insert} onkeydown={rowKey}>
                  <span class="row-text"><bdi>{entry.name}</bdi></span>
                  {#if entry.shortcut}<bdi class="muted key">{entry.shortcut}</bdi>{/if}
                </button>
              {/each}
            </div>
          {/each}
          {#if !rows.length}
            <p class="empty">{query.trim() ? t().autoText.noMatch : t().autoText.empty}</p>
          {/if}
        </div>
        <button class="new" data-autotext="new" disabled={!hasSelection} title={hasSelection ? undefined : t().autoText.needsSelection} onclick={addNew}>+ {t().autoText.newEntry}</button>
      </div>
      {#if current}
        <div class="form">
          <form id="{uid}-form" onsubmit={(e) => { e.preventDefault(); void commit(); }}>
            <AutoTextFields bind:name={form.name} bind:shortcut={form.shortcut} bind:category={form.category} bind:ok own={picked} />
          </form>
          <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
          <p class="preview doc-quote" dir="auto" tabindex="0">{autoTextPreview(current, 2000)}</p>
          <div class="form-actions">
            <button class:danger={confirming === 'delete'} data-autotext="delete" onclick={remove}>
              {confirming === 'delete' ? t().autoText.deleteConfirm : t().autoText.deleteEntry}
            </button>
            <button class:danger={confirming === 'replace'} data-autotext="replace" disabled={!hasSelection} title={hasSelection ? undefined : t().autoText.needsSelection} onclick={replace}>
              {confirming === 'replace' ? t().autoText.replaceConfirm : t().autoText.replaceContent}
            </button>
          </div>
          <p class="hint">{t().autoText.f3Hint}</p>
          <div class="form-actions end">
            <button type="submit" form="{uid}-form" data-autotext="save" disabled={!dirty || !ok}>{t().autoText.save}</button>
            <button class="primary" data-autotext="insert" disabled={!editable} title={t().autoText.insertEntry} onclick={insert}>{t().common.insert}</button>
          </div>
        </div>
      {/if}
    </div>
    {#if autoTextLimited()}<p class="notice warn">{t().autoText.limited}</p>{/if}
    <p class="notice" class:warn={notice?.warn} role="status">{notice?.text ?? ''}</p>
    <div class="actions">
      <input bind:this={fileEl} type="file" hidden accept=".json,application/json" onchange={(e) => importFile(e.currentTarget.files?.[0])} />
      <button data-autotext="import" disabled={!bodyEditor} onclick={() => fileEl?.click()}>{t().autoText.importFile}</button>
      <button data-autotext="export" disabled={!autoTextEntries().length && !autoTextFolders().length} onclick={exportFile}>{t().autoText.exportFile}</button>
      <span class="spacer"></span>
      <button onclick={close}>{t().common.close}</button>
    </div>
  </div>
</dialog>

<style>
  .body { display: flex; flex-direction: column; gap: 8px; width: 760px; max-width: 92vw; padding: 18px 20px 16px; font-family: var(--font-sans); font-size: 0.85rem; }
  h2 { font-size: 1rem; margin-bottom: 4px; }
  p { margin: 0; }
  .search { height: 28px; border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); padding: 0 6px; font: inherit; }
  .cols { display: flex; gap: 14px; }
  .side { flex: 1; min-width: 0; height: 360px; display: flex; flex-direction: column; border: 1px solid var(--color-border); border-radius: var(--radius); }
  .list { flex: 1; min-height: 0; overflow-y: auto; }
  .cat { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 4px; min-height: 28px; padding-inline: 8px 4px; border-bottom: 1px solid var(--color-border); background: var(--color-surface); font-weight: 600; }
  .cat-name, .row-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .muted, .empty { color: var(--color-text-muted); font-size: 0.78rem; font-weight: 400; }
  .empty { padding: 8px; }
  .icon { display: inline-flex; border: 1px solid transparent; border-radius: var(--radius); background: none; color: var(--color-text-muted); padding: 3px 5px; font: inherit; font-weight: 400; cursor: pointer; }
  .icon:hover { background: var(--color-btn-hover); color: var(--color-text); }
  .row { display: flex; align-items: baseline; gap: 8px; width: 100%; height: 28px; border: 0; background: none; color: var(--color-text); padding: 5px 8px; font: inherit; text-align: start; cursor: pointer; content-visibility: auto; contain-intrinsic-size: auto 28px; }
  .row:hover { background: var(--color-btn-hover); }
  .row.selected { background: color-mix(in srgb, var(--color-primary) 15%, transparent); }
  .row:focus-visible, .icon:focus-visible { outline-offset: -2px; }
  .key { flex: none; max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .new { border: 0; border-top: 1px solid var(--color-border); background: none; color: var(--w-accent); padding: 6px 8px; font: inherit; text-align: start; cursor: pointer; }
  .new:hover:not(:disabled) { background: var(--color-btn-hover); }
  .form { width: 350px; display: flex; flex-direction: column; gap: 8px; min-height: 0; max-height: 360px; }
  .preview { flex: 1; min-height: 60px; overflow-y: auto; border: 1px solid var(--color-border); border-radius: var(--radius); padding: 6px 8px; color: var(--color-text-muted); overflow-wrap: anywhere; }
  .hint, .notice { color: var(--color-text-muted); font-size: 0.8rem; }
  .notice:empty { display: none; }
  .warn { color: var(--color-danger); }
  .form-actions, .actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .form-actions.end { justify-content: flex-end; }
  .actions { margin-top: 4px; }
  .spacer { flex: 1; }
  .form-actions button, .actions button { border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); padding: 5px 14px; font: inherit; cursor: pointer; }
  .form-actions button:hover:not(:disabled), .actions button:hover:not(:disabled) { background: var(--color-btn-hover); }
  button:disabled { opacity: 0.5; cursor: default; }
  .form-actions .danger, .icon.danger { border-color: var(--color-danger); color: var(--color-danger); }
  .form-actions .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }
  .form-actions .primary:hover:not(:disabled) { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
  @media (max-width: 720px) {
    .cols { flex-direction: column; }
    .side { flex: none; height: 200px; }
    .form { width: auto; max-height: none; }
  }
</style>
