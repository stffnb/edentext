<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import RibbonGroup from '../RibbonGroup.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import { anchored, clickOutside, isMenuOpen, toggleMenu, closeMenu } from '../menu.svelte';
  import { t } from '../../../i18n/i18n.svelte';
  import { mailMerge, setMergeSource, setMergePreview, goToRecord } from '../../../storage/mailMerge.svelte';
  import { openLabelsDialog } from '../../LabelsDialog.svelte';
  import { embedded } from '../../../embed/mode';
  import { askMergeField, mergeToNewDocument, pickMergeSource } from '../../mailMerge';

  // References ▸ Mail Merge (docs/architecture/mail-merge.md): the data source, its fields,
  // the preview stepping through the records and the merge into a new document.
  let { editor }: { editor: Editor | null } = $props();

  const source = $derived(mailMerge.source);
  const count = $derived(source?.records.length ?? 0);
  const m = $derived(t().mailMerge);

  function insertField(name: string) {
    closeMenu();
    editor?.chain().focus().insertMergeField(name).run();
  }
</script>

<RibbonGroup label={m.group}>
  <div class="rb-menu-wrap" use:clickOutside={'mailMergeSource'}>
    <RibbonButton variant="big" icon="dataSource" cmd="mailMergeSource" label={m.source} caret
      title={source ? `${source.name} · ${m.records}: ${count}` : m.sourceHint}
      disabled={!editor} active={isMenuOpen('mailMergeSource')}
      onclick={() => (source ? toggleMenu('mailMergeSource') : pickMergeSource(editor))} />
    {#if isMenuOpen('mailMergeSource')}
      <div class="ribbon-menu" use:anchored role="menu">
        <div class="rb-menu-label">{source?.name} · {m.records}: {count}</div>
        <button role="menuitem" data-cmd="mailMergeOpen" onclick={() => { closeMenu(); pickMergeSource(editor); }}>{m.source}…</button>
        <button role="menuitem" data-cmd="mailMergeClear" onclick={() => { closeMenu(); setMergeSource(null, editor); }}>{m.clearSource}</button>
      </div>
    {/if}
  </div>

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
        <button role="menuitem" data-cmd="mailMergeOther" onclick={() => { closeMenu(); void askMergeField(editor); }}>{m.otherField}</button>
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
        onchange={(e) => { const box = e.currentTarget; goToRecord(Number(box.value) - 1, editor); box.value = String(mailMerge.index + 1); }} />
      <span class="of">/ {count}</span>
    </label>
  </div>

  <div class="rb-menu-wrap" use:clickOutside={'mailMergeFinish'}>
    <RibbonButton variant="big" icon="finishMerge" cmd="mailMergeFinish" label={m.finish} caret
      title={count ? m.toDocumentHint : m.needsSource} disabled={!editor || !count}
      active={isMenuOpen('mailMergeFinish')} onclick={() => toggleMenu('mailMergeFinish')} />
    {#if isMenuOpen('mailMergeFinish')}
      <div class="ribbon-menu" use:anchored role="menu">
        <button role="menuitem" data-cmd="mailMergeToDocument" title={m.toDocumentHint} onclick={() => { closeMenu(); void mergeToNewDocument(editor); }}>{m.toDocument}</button>
      </div>
    {/if}
  </div>

  {#if !embedded}
    <RibbonButton variant="big" icon="labels" cmd="mailMergeLabels" label={`${m.labels}…`} title={m.labelsHint} disabled={!editor} onclick={openLabelsDialog} />
  {/if}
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
