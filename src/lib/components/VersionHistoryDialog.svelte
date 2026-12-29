<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { listSnapshots, readSnapshot } from '../storage/snapshots';
  import { keepVersionNow } from '../storage/autosave';
  import { openDocument } from '../storage/docScope';
  import { readableDocument } from '../import/newerContent';
  import { keepVersionCopy } from '../collab/leave';
  import { REBUILDING } from '../editor/extensions/trackChanges';
  import { recordLock } from '../storage/trackChanges.svelte';
  import { restrictionMode } from '../storage/editRestriction.svelte';
  import { formatMoment } from '../storage/dateFormat.svelte';
  import { t } from '../i18n/i18n.svelte';

  // The earlier versions the autosave keeps of this tab's document (`storage/snapshots.ts`):
  // one opens as a new document of this browser, or takes the place of the text here.
  let { open = $bindable(false), editor, shared = false }: {
    open?: boolean;
    editor: Editor | null;
    /** In a shared session the text is everyone's, so no version replaces it. */
    shared?: boolean;
  } = $props();

  type Version = { at: number; words: number | null };
  type Json = { text?: string; content?: Json[] };

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let versions = $state<Version[]>([]);
  let busy = $state(false);

  const restoreHint = $derived(shared ? t().browserDocs.versionNotShared : recordLock() || restrictionMode() ? t().browserDocs.versionNotLocked : undefined);

  function words(node: Json): number {
    const own = node.text?.split(/\s+/).filter(Boolean).length ?? 0;
    return (node.content ?? []).reduce((n, child) => n + words(child), own);
  }

  async function load() {
    versions = (await listSnapshots()).map((at) => ({ at, words: null }));
    for (const v of versions) {
      const doc = await readSnapshot(v.at);
      v.words = doc ? words(doc as Json) : null;
    }
  }

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) { void load(); el.showModal(); }
    else if (!open && el.open) el.close();
  });

  async function openAsNew(at: number) {
    busy = true;
    const doc = await readSnapshot(at);
    const id = doc && await keepVersionCopy(doc);
    busy = false;
    if (id == null) alert(t().browserDocs.versionFailed);
    else openDocument(id);
  }

  // One step the history takes back, and no recorded change: the version brings its own. The
  // text it replaces becomes a version too, as the history ends with the tab.
  async function restore(at: number) {
    if (!editor || !confirm(t().browserDocs.versionConfirmRestore(formatMoment(at)))) return;
    busy = true;
    const stored = await readSnapshot(at);
    const doc = stored && await readableDocument(stored, editor.schema, true);
    if (doc) await keepVersionNow(editor.state.doc);
    busy = false;
    if (!doc) return alert(t().browserDocs.versionFailed);
    open = false;
    editor.chain().command(({ tr }) => { tr.setMeta(REBUILDING, true); return true; }).setContent(doc).focus('start').run();
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={t().browserDocs.versionsTitle}
>
  <div class="body">
    <h2>{t().browserDocs.versionsTitle}</h2>
    <p class="intro">{t().browserDocs.versionsIntro}</p>

    {#if !versions.length}
      <p class="intro">{t().browserDocs.versionsEmpty}</p>
    {/if}
    <ul>
      {#each versions as v (v.at)}
        <li data-version={v.at}>
          <div class="info">
            <span class="label">{formatMoment(v.at)}</span>
            <span class="meta">{v.words == null ? '' : t().status.words(v.words)}</span>
          </div>
          <button data-cmd="versionOpen" disabled={busy} onclick={() => openAsNew(v.at)}>{t().browserDocs.versionOpenNew}</button>
          <button data-cmd="versionRestore" disabled={busy || !editor || !!restoreHint} title={restoreHint} onclick={() => restore(v.at)}>{t().browserDocs.versionRestore}</button>
        </li>
      {/each}
    </ul>

    <div class="actions">
      <button onclick={() => (open = false)}>{t().common.close}</button>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: min(560px, calc(100vw / var(--zoomed, 1) - 32px));
    max-height: calc(80vh / var(--zoomed, 1));
    overflow-y: auto;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  h2 { font-size: 1rem; }
  .intro { color: var(--color-text-muted); }

  ul { list-style: none; display: flex; flex-direction: column; }
  li {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 0;
    border-top: 1px solid var(--color-border);
  }
  .info { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .meta { color: var(--color-text-muted); font-size: 0.78rem; }

  .actions { display: flex; justify-content: flex-end; padding-top: 4px; }

  button {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 4px 12px;
    font: inherit;
    cursor: pointer;
  }
  button:hover:not(:disabled) { background: var(--color-btn-hover); }
  button:disabled { opacity: 0.45; cursor: default; }
</style>
