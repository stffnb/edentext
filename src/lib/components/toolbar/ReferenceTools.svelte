<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import IslandButton from './IslandButton.svelte';
  import IslandMenu from './IslandMenu.svelte';
  import CaptionDialog from '../CaptionDialog.svelte';
  import BibliographyDialog from '../BibliographyDialog.svelte';
  import ManageSourcesDialog from '../ManageSourcesDialog.svelte';
  import IndexUpdateDialog from '../IndexUpdateDialog.svelte';
  import { closeMenu } from '../ribbon/menu.svelte';
  import { editField } from '../../editor/extensions/fieldEdit';
  import { findBibliography, findToc, hasIndex, markIndexEntry, setIndexAttrs } from '../referenceState';
  import type { IndexKind } from '../../editor/extensions/tableOfContents';
  import type { HfZone } from '../../storage/headerFooter';
  import { HEADING_LEVELS } from '../../styles/headings';
  import { CITATION_STYLES } from '../../utils/citationStyle';
  import { t } from '../../i18n/i18n.svelte';
  import { featureOn } from '../../features';
  import { shortcutHint } from '../../editor/shortcuts';
  import { mailMerge, setMergeSource, setMergePreview, goToRecord } from '../../storage/mailMerge.svelte';
  import { openLabelsDialog } from '../LabelsDialog.svelte';
  import { embedded } from '../../embed/mode';
  import { askMergeField, mergeToNewDocument, pickMergeSource } from '../mailMerge';
  import { focusInPlace } from '../../editor/extensions/overlay';

  // The References category, as the ribbon's References tab.
  let { editor, tick, hfActive = null, onNoteOptions, onHeadingNumbering }: {
    editor: Editor | null;
    tick: number;
    hfActive?: HfZone | null;
    onNoteOptions?: () => void;
    onHeadingNumbering?: () => void;
  } = $props();

  const INDEX_KINDS: IndexKind[] = ['toc', 'figures', 'tables', 'alphabetical', 'bibliography'];
  let toc = $derived(tick >= 0 && editor ? findToc(editor.state.doc, editor.state.selection) : null);
  let canNote = $derived(tick >= 0 && !!editor?.can().insertNote('footnote'));
  let anyIndex = $derived(tick >= 0 && !!editor && hasIndex(editor.state.doc));
  let bibliography = $derived(tick >= 0 && editor ? findBibliography(editor.state.doc, editor.state.selection) : null);

  let captionOpen = $state(false);
  let citationOpen = $state(false);
  let sourcesOpen = $state(false);
  let updateOpen = $state(false);
  const mergeCount = $derived(mailMerge.source?.records.length ?? 0);
</script>

<div class="toolbar-group">
  <IslandMenu id="indexKind" icon="toc" cmd="toc" title={hfActive ? t().toolbarExpanded.tocNotInHf : t().toolbarExpanded.insertToc} disabled={!editor || !!hfActive}>
    {#each INDEX_KINDS as k}
      <button data-cmd={`toc-${k}`} onclick={() => { closeMenu(); editor?.chain().focus().setTableOfContents(k).run(); }}>{t().ribbon.indexes[k]}</button>
    {/each}
  </IslandMenu>
  <!-- The menu stays open on a change, as the Layout menus' checkboxes do. -->
  <IslandMenu id="tocLevels" icon="tocLevels" cmd="tocOptions" title={toc ? `${t().ribbon.indexes.toc} – ${t().ribbon.tocOptions}` : t().ribbon.tocOptionsNeedsToc} disabled={!toc}>
    <div class="im-label">{t().ribbon.tocMaxLevel}</div>
    <div class="levels">
      {#each HEADING_LEVELS as l}
        <button class="lvl" class:selected={toc?.maxLevel === l} onclick={() => { closeMenu(); if (editor && toc) setIndexAttrs(editor, toc.pos, { maxLevel: l }); }}>{l}</button>
      {/each}
    </div>
    <label class="im-row">
      <input type="checkbox" checked={toc?.pageNumbers} onchange={(e) => editor && toc && setIndexAttrs(editor, toc.pos, { pageNumbers: e.currentTarget.checked })} />
      {t().ribbon.tocPageNumbers}
    </label>
    <button data-cmd="indexOptions" onclick={() => { closeMenu(); if (toc) editField(toc.pos, 'tableOfContents'); }}>{t().indexDialog.more}</button>
  </IslandMenu>
  <IslandButton icon="update" cmd="tocUpdate" title={anyIndex ? t().ribbon.tocUpdateTitle : t().ribbon.tocUpdateNeedsIndex} disabled={!anyIndex} onclick={() => (updateOpen = true)} />
  <IslandButton icon="updateFields" cmd="updateFields" title={`${t().ribbon.updateFieldsTitle} (${shortcutHint('updateFields')})`} disabled={!editor} onclick={() => { if (editor) { editor.commands.updateFields(); focusInPlace(editor.view); } }} />
  <IslandButton icon="headingNumbering" cmd="headingNumbering" title={t().ribbon.headingNumbering} disabled={!onHeadingNumbering} onclick={() => onHeadingNumbering?.()} />
</div>

<div class="toolbar-separator"></div>

<div class="toolbar-group">
  <IslandButton icon="footnote" cmd="footnote" title={hfActive ? t().toolbarExpanded.noteNotInHf : `${t().toolbarExpanded.insertFootnote} (${shortcutHint('footnote')})`} disabled={!editor || !!hfActive || !canNote} onclick={() => editor?.chain().focus().insertNote('footnote').run()} />
  <IslandButton icon="endnote" cmd="endnote" title={hfActive ? t().toolbarExpanded.noteNotInHf : `${t().toolbarExpanded.insertEndnote} (${shortcutHint('endnote')})`} disabled={!editor || !!hfActive || !canNote} onclick={() => editor?.chain().focus().insertNote('endnote').run()} />
  <IslandButton icon="settings" cmd="noteOptions" title={t().notesDialog.title} disabled={!onNoteOptions} onclick={() => onNoteOptions?.()} />
</div>

<div class="toolbar-separator"></div>

<div class="toolbar-group">
  <IslandButton icon="citation" cmd="citation" title={hfActive ? t().toolbarExpanded.citationNotInHf : t().bibliography.title} disabled={!editor || !!hfActive} onclick={() => (citationOpen = true)} />
  <IslandButton icon="sources" cmd="manageSources" title={t().bibliography.manage} disabled={!editor || !!hfActive} onclick={() => (sourcesOpen = true)} />
  <IslandMenu id="citeStyle" label={t().bibliography.style} cmd="citationStyle" title={bibliography ? t().bibliography.style : t().bibliography.styleNeedsIndex} disabled={!editor || !bibliography}>
    {#each CITATION_STYLES as cs}
      <button class:selected={bibliography?.style === cs} onclick={() => { closeMenu(); if (editor && bibliography) setIndexAttrs(editor, bibliography.pos, { citationStyle: cs }); }}>
        {t().bibliography.styles[cs]}
      </button>
    {/each}
  </IslandMenu>
</div>

<div class="toolbar-separator"></div>

<div class="toolbar-group">
  <IslandButton icon="caption" cmd="caption" title={hfActive ? t().toolbarExpanded.captionNotInHf : t().caption.title} disabled={!editor || !!hfActive} onclick={() => (captionOpen = true)} />
  <IslandButton icon="bookmark" cmd="indexEntry" title={t().ribbon.indexEntry} disabled={!editor || !!hfActive} onclick={() => editor && markIndexEntry(editor)} />
</div>

{#if featureOn('mailMerge')}
<div class="toolbar-separator"></div>

<!-- Mail merge, as the ribbon's group (MailMergeGroup.svelte); the record number field stays there. -->
<div class="toolbar-group">
  <IslandMenu id="mailMergeSource" icon="dataSource" cmd="mailMergeSource" disabled={!editor}
    title={mailMerge.source ? `${mailMerge.source.name} · ${t().mailMerge.records}: ${mergeCount}` : t().mailMerge.sourceHint}>
    <button data-cmd="mailMergeOpen" onclick={() => { closeMenu(); pickMergeSource(editor); }}>{t().mailMerge.source}…</button>
    <button disabled={!mailMerge.source} onclick={() => { closeMenu(); setMergeSource(null, editor); }}>{t().mailMerge.clearSource}</button>
  </IslandMenu>
  <IslandMenu id="mailMergeField" icon="mergeField" cmd="mailMergeField" title={t().mailMerge.fieldHint} disabled={!editor}>
    {#each mailMerge.source?.fields ?? [] as field}
      <button onclick={() => { closeMenu(); editor?.chain().focus().insertMergeField(field).run(); }}>{field}</button>
    {/each}
    <button onclick={() => { closeMenu(); void askMergeField(editor); }}>{t().mailMerge.otherField}</button>
  </IslandMenu>
  <IslandButton icon="previewRecord" cmd="mailMergePreview" title={mergeCount ? t().mailMerge.previewHint : t().mailMerge.needsSource} disabled={!editor || !mergeCount}
    active={mailMerge.preview} onclick={() => setMergePreview(!mailMerge.preview, editor)} />
  <IslandButton icon="chevronLeft" cmd="mailMergePrevious" title={t().mailMerge.previous} disabled={!mailMerge.preview || mailMerge.index === 0} onclick={() => goToRecord(mailMerge.index - 1, editor)} />
  <IslandButton icon="chevronRight" cmd="mailMergeNext" title={t().mailMerge.next} disabled={!mailMerge.preview || mailMerge.index >= mergeCount - 1} onclick={() => goToRecord(mailMerge.index + 1, editor)} />
  <IslandMenu id="mailMergeFinish" icon="finishMerge" cmd="mailMergeFinish" title={mergeCount ? t().mailMerge.finish : t().mailMerge.needsSource} disabled={!editor || !mergeCount}>
    <button data-cmd="mailMergeToDocument" title={t().mailMerge.toDocumentHint} onclick={() => { closeMenu(); void mergeToNewDocument(editor); }}>{t().mailMerge.toDocument}</button>
  </IslandMenu>
  {#if !embedded}<IslandButton icon="labels" cmd="mailMergeLabels" title={t().mailMerge.labelsHint} disabled={!editor} onclick={openLabelsDialog} />{/if}
</div>
{/if}

<CaptionDialog bind:open={captionOpen} {editor} />
<BibliographyDialog bind:open={citationOpen} {editor} />
<ManageSourcesDialog bind:open={sourcesOpen} {editor} />
<IndexUpdateDialog bind:open={updateOpen} onPick={(mode) => editor?.chain().focus().updateIndexes(mode).run()} />

<style>
  /* The levels as one strip of keys: as rows they would be the whole menu. */
  .levels { display: flex; gap: 2px; padding: 2px 6px 4px; }
  .levels .lvl { width: 24px; height: 24px; padding: 0; justify-content: center; }
</style>
