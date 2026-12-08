<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import RibbonGroup from '../RibbonGroup.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import { anchored, clickOutside, isMenuOpen, toggleMenu, closeMenu } from '../menu.svelte';
  import { t } from '../../../i18n/i18n.svelte';
  import { askText } from '../../PromptDialog.svelte';
  import { mailMerge, setMergeSource, setMergePreview, goToRecord } from '../../../storage/mailMerge.svelte';
  import { readMergeSource, mergeDocument } from '../../../utils/mailMerge';
  import { loadDocName } from '../../../storage/documentName';
  import { keepMergedCopy } from '../../../collab/leave';
  import { openDocument } from '../../../storage/docScope';

  // References ▸ Mail Merge (docs/architecture/mail-merge.md): the data source, its fields,
  // the preview stepping through the records and the merge into a new document.
  let { editor }: { editor: Editor | null } = $props();

  let fileInput: HTMLInputElement | undefined = $state();
  let busy = $state(false);
  const source = $derived(mailMerge.source);
  const count = $derived(source?.records.length ?? 0);
  const m = $derived(t().mailMerge);

  async function pickFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const next = readMergeSource(file.name, new Uint8Array(await file.arrayBuffer()));
      if (!next.fields.length) return alert(m.sourceEmpty);
      setMergeSource(next, editor);
    } catch (err) {
      console.error('[mail merge] Could not read', file.name, err);
      alert(m.sourceFailed);
    }
  }

  function insertField(name: string) {
    closeMenu();
    editor?.chain().focus().insertMergeField(name).run();
  }

  async function insertOther() {
    closeMenu();
    const name = await askText(m.fieldPrompt);
    if (name?.trim()) insertField(name);
  }

  async function mergeToDocument() {
    closeMenu();
    if (!editor || !source || busy) return;
    busy = true;
    const merged = mergeDocument(editor.getJSON(), source);
    const name = `${loadDocName() || t().app.untitled} (${m.merged})`;
    const id = await keepMergedCopy(editor, merged, name);
    busy = false;
    if (id == null) alert(m.mergeFailed);
    else openDocument(id);
  }
</script>

<RibbonGroup label={m.group}>
  <div class="rb-menu-wrap" use:clickOutside={'mailMergeSource'}>
    <RibbonButton variant="big" icon="dataSource" cmd="mailMergeSource" label={m.source} caret
      title={source ? `${source.name} · ${m.records}: ${count}` : m.sourceHint}
      disabled={!editor} active={isMenuOpen('mailMergeSource')}
      onclick={() => (source ? toggleMenu('mailMergeSource') : fileInput?.click())} />
    {#if isMenuOpen('mailMergeSource')}
      <div class="ribbon-menu" use:anchored role="menu">
        <div class="rb-menu-label">{source?.name} · {m.records}: {count}</div>
        <button role="menuitem" data-cmd="mailMergeOpen" onclick={() => { closeMenu(); fileInput?.click(); }}>{m.source}…</button>
        <button role="menuitem" data-cmd="mailMergeClear" onclick={() => { closeMenu(); setMergeSource(null, editor); }}>{m.clearSource}</button>
      </div>
    {/if}
  </div>
  <input bind:this={fileInput} type="file" hidden accept=".csv,.tsv,.txt,.xlsx,.ods,text/csv" onchange={pickFile} />

  <div class="rb-menu-wrap" use:clickOutside={'mailMergeField'}>
    <RibbonButton variant="big" icon="mergeField" cmd="mailMergeField" label={m.field} title={m.fieldHint} caret
      disabled={!editor} active={isMenuOpen('mailMergeField')} onclick={() => toggleMenu('mailMergeField')} />
    {#if isMenuOpen('mailMergeField')}
      <div class="ribbon-menu fields" use:anchored role="menu">
        {#each source?.fields ?? [] as field}
          <button role="menuitem" onclick={() => insertField(field)}>{field}</button>
        {:else}
          <div class="rb-menu-label">{m.noFields}</div>
        {/each}
        <button role="menuitem" data-cmd="mailMergeOther" onclick={insertOther}>{m.otherField}</button>
      </div>
    {/if}
  </div>

  <RibbonButton variant="big" icon="previewRecord" cmd="mailMergePreview" label={m.preview}
    title={count ? m.previewHint : m.needsSource} disabled={!editor || !count}
    pressed={mailMerge.preview} active={mailMerge.preview}
    onclick={() => setMergePreview(!mailMerge.preview, editor)} />

  <div class="records">
    <div class="steps">
      <RibbonButton icon="recordFirst" cmd="mailMergeFirst" title={m.first} disabled={!mailMerge.preview || mailMerge.index === 0} onclick={() => goToRecord(0, editor)} />
      <RibbonButton icon="chevronLeft" cmd="mailMergePrevious" title={m.previous} disabled={!mailMerge.preview || mailMerge.index === 0} onclick={() => goToRecord(mailMerge.index - 1, editor)} />
      <RibbonButton icon="chevronRight" cmd="mailMergeNext" title={m.next} disabled={!mailMerge.preview || mailMerge.index >= count - 1} onclick={() => goToRecord(mailMerge.index + 1, editor)} />
      <RibbonButton icon="recordLast" cmd="mailMergeLast" title={m.last} disabled={!mailMerge.preview || mailMerge.index >= count - 1} onclick={() => goToRecord(count - 1, editor)} />
    </div>
    <label class="field" data-cmd="mailMergeRecord">
      <span>{m.record}</span>
      <input type="number" min="1" max={Math.max(1, count)} step="1" value={mailMerge.index + 1} disabled={!mailMerge.preview}
        onchange={(e) => goToRecord(Number((e.currentTarget as HTMLInputElement).value) - 1, editor)} />
      <span class="of">/ {count}</span>
    </label>
  </div>

  <div class="rb-menu-wrap" use:clickOutside={'mailMergeFinish'}>
    <RibbonButton variant="big" icon="finishMerge" cmd="mailMergeFinish" label={m.finish} caret
      title={count ? m.toDocumentHint : m.needsSource} disabled={!editor || !count || busy}
      active={isMenuOpen('mailMergeFinish')} onclick={() => toggleMenu('mailMergeFinish')} />
    {#if isMenuOpen('mailMergeFinish')}
      <div class="ribbon-menu" use:anchored role="menu">
        <button role="menuitem" data-cmd="mailMergeToDocument" title={m.toDocumentHint} onclick={mergeToDocument}>{m.toDocument}</button>
      </div>
    {/if}
  </div>
</RibbonGroup>

<style>
  .rb-menu-wrap { position: relative; }
  .fields { max-height: 60vh; overflow-y: auto; }
  .records { display: flex; flex-direction: column; justify-content: center; gap: 4px; }
  .steps { display: flex; gap: 2px; }
  .field { display: flex; align-items: center; gap: 6px; font: 12px var(--w-font); color: var(--w-text-dim); white-space: nowrap; }
  .field input {
    width: 54px; height: 22px; padding: 0 1px 0 4px; border: 1px solid var(--w-border-strong); border-radius: 3px;
    background: var(--w-surface); color: var(--w-text); font: inherit; text-align: right;
  }
  .field input::-webkit-inner-spin-button { opacity: 1; margin-left: 4px; height: 18px; }
  .field input:focus { outline: none; border-color: var(--w-accent); }
  .field input:disabled { opacity: 0.5; }
</style>
