<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { t } from '../i18n/i18n.svelte';
  import { listDocuments, type BrowserDocument } from '../storage/docScope';
  import { openAccept } from '../import/fileType';
  import { featureOn } from '../features';

  // Insert ▸ Text from File: a file, or one of the documents this browser keeps, goes in
  // at the caret, as a copy or linked to its source (`utils/insertDocument.ts`).
  let { open = $bindable(false), onFile, onDocument }: {
    open?: boolean;
    onFile: (file: File, link: boolean) => void;
    onDocument: (doc: BrowserDocument, link: boolean) => void;
  } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let fileEl = $state<HTMLInputElement | null>(null);
  let docs = $state<BrowserDocument[]>([]);
  let link = $state(false);

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) {
      void listDocuments().then((d) => (docs = d.filter((x) => !x.mine && x.label)));
      el.showModal();
    } else if (!open && el.open) el.close();
  });

  function pickFile() {
    const file = fileEl?.files?.[0];
    if (fileEl) fileEl.value = '';
    if (!file) return;
    open = false;
    onFile(file, link);
  }

  function pickDocument(doc: BrowserDocument) {
    open = false;
    onDocument(doc, link);
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={t().insertFile.title}
>
  <div class="body">
    <h2>{t().insertFile.title}</h2>
    <button class="primary" data-cmd="insertFilePick" onclick={() => fileEl?.click()}>{t().insertFile.pickFile}</button>
    <input bind:this={fileEl} type="file" hidden accept={openAccept()} onchange={pickFile} />
    {#if docs.length}
      <div class="caption">{t().insertFile.fromDocuments}</div>
      <ul>
        {#each docs as doc (doc.id)}
          <li><button class="doc" onclick={() => pickDocument(doc)}><bdi>{doc.label}</bdi></button></li>
        {/each}
      </ul>
    {/if}
    <!-- Linking makes a master document (`features.ts`); hidden, the text goes in as a copy. -->
    {#if featureOn('masterDocs')}
      <label class="check" title={t().insertFile.linkHint}>
        <input type="checkbox" bind:checked={link} />
        {t().insertFile.link}
      </label>
      <div class="hint">{t().insertFile.linkHint}</div>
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
    width: 340px;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }
  h2 { font-size: 1rem; margin-bottom: 4px; }
  .caption, .hint { color: var(--color-text-muted); }
  .hint { font-size: 0.78rem; margin-top: -4px; }
  ul { list-style: none; margin: 0; padding: 0; max-height: 220px; overflow: auto; display: flex; flex-direction: column; gap: 4px; }
  .check { display: flex; align-items: center; gap: 6px; margin-top: 4px; }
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
  .doc { width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; text-align: center; }
  .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
</style>
