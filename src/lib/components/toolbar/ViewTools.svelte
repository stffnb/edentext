<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { fieldCodesShown } from '../../editor/extensions/fieldCodes';
  import IslandButton from './IslandButton.svelte';
  import { LENGTH_UNITS, lengthUnit, setLengthUnit } from '../../i18n/lengthUnit.svelte';
  import IslandMenu from './IslandMenu.svelte';
  import { closeMenu } from '../ribbon/menu.svelte';
  import { MIN_ZOOM, MAX_ZOOM } from '../../utils/zoom';
  import { MAX_PAGE_COLUMNS, VIEW_MODES, type ViewMode } from '../../storage/theme';
  import { viewModeIcon, viewModeTitle } from '../ribbon/viewModes';
  import { t } from '../../i18n/i18n.svelte';
  import { shortcutHint } from '../../editor/shortcuts';
  import { collabView } from '../../collab/appSession.svelte';
  import { chatOpen, chatUnread, setChatOpen } from '../../collab/chat.svelte';
  import { focusInPlace } from '../../editor/extensions/overlay';

  // The View category, as the ribbon's View tab.
  let {
    showRuler = $bindable(true),
    splitView = $bindable(false),
    pageColumns = $bindable(1),
    viewMode = $bindable('print'),
    focusMode = $bindable(false),
    focusDim = $bindable(false),
    showFormattingMarks = $bindable(false),
    showFieldShading = $bindable(true),
    zoom = 100,
    onZoom,
    onDebugDump,
    navigatorOpen = false,
    onToggleNavigator,
    editor = null,
    tick = 0,
  }: {
    showRuler?: boolean;
    splitView?: boolean;
    pageColumns?: number;
    viewMode?: ViewMode;
    focusMode?: boolean;
    focusDim?: boolean;
    showFormattingMarks?: boolean;
    showFieldShading?: boolean;
    zoom?: number;
    onZoom?: (value: number) => void;
    onDebugDump?: () => void;
    navigatorOpen?: boolean;
    onToggleNavigator?: () => void;
    editor?: Editor | null;
    tick?: number;
  } = $props();

  const COLUMN_CHOICES = Array.from({ length: MAX_PAGE_COLUMNS }, (_, i) => i + 1);

  // The panes are one layout, in one direction: turning either on ends the other.
  // The page grid needs pages, so asking for it brings print layout back.
  function setColumns(n: number) {
    pageColumns = n;
    if (n > 1) splitView = false;
    if (n > 1 && viewMode !== 'print') viewMode = 'print';
  }

  function toggleSplit() {
    splitView = !splitView;
    if (splitView) pageColumns = 1;
  }
</script>

<div class="toolbar-group" role="group" aria-label={t().view.views}>
  {#each VIEW_MODES as mode (mode)}
    <IslandButton icon={viewModeIcon(mode)} cmd={`view-${mode}`} title={viewModeTitle(mode)} active={viewMode === mode} onclick={() => (viewMode = mode)} />
  {/each}
  <IslandButton icon="focusMode" cmd="focusMode" title={t().view.focusTitle} active={focusMode} onclick={() => (focusMode = !focusMode)} />
  <IslandButton icon="focusDim" cmd="focusDim" title={t().view.focusDimTitle} active={focusDim} onclick={() => (focusDim = !focusDim)} />
</div>

<div class="toolbar-separator"></div>

<div class="toolbar-group">
  <IslandButton icon="toc" cmd="navigator" title={`${t().navigator.title} (${shortcutHint('navigator')})`} active={navigatorOpen} onclick={() => onToggleNavigator?.()} />
  {#if collabView() && collabView()!.status !== 'closed'}
    <IslandButton icon="chat" cmd="chat" title={chatUnread() ? `${t().collab.chat.title} · ${t().collab.chat.unread(chatUnread())}` : t().collab.chat.title} active={chatOpen()} onclick={() => setChatOpen(!chatOpen())} />
  {/if}
  <IslandButton icon="ruler" cmd="ruler" title={t().ruler.show} active={showRuler} onclick={() => (showRuler = !showRuler)} />
  <IslandMenu id="lengthUnit" icon="ruler" cmd="lengthUnit" title={`${t().ruler.unit}: ${t().ruler.unitNames[lengthUnit()]}`}>
    {#each LENGTH_UNITS as u (u)}
      <button class:selected={lengthUnit() === u} onclick={() => { closeMenu(); setLengthUnit(u); }}>{t().ruler.unitNames[u]}</button>
    {/each}
  </IslandMenu>
  <IslandButton icon="pilcrow" title={`${t().toolbarExpanded.formattingMarks} (${shortcutHint('formattingMarks')})`} active={showFormattingMarks} onclick={() => (showFormattingMarks = !showFormattingMarks)} />
  <IslandButton icon="shading" cmd="fieldShadings" title={t().view.fieldShadingsTitle} active={showFieldShading} onclick={() => (showFieldShading = !showFieldShading)} />
  <IslandButton icon="updateFields" cmd="fieldCodes" title={`${t().view.fieldCodesTitle} (${shortcutHint('fieldCodes')})`} disabled={!editor} active={tick >= 0 && !!editor && fieldCodesShown(editor.state)} onclick={() => { if (editor) { editor.commands.toggleFieldCodes(); focusInPlace(editor.view); } }} />
</div>

<div class="toolbar-separator"></div>

<div class="toolbar-group">
  <IslandButton icon="splitView" cmd="splitView" title={`${t().view.splitTitle} (${shortcutHint('splitView')})`} active={splitView} onclick={toggleSplit} />
  <IslandMenu id="pageColumns" icon="pagesAcross" cmd="pagesAcross" title={t().view.pagesAcrossTitle} active={pageColumns > 1 && viewMode === 'print'}>
    {#each COLUMN_CHOICES as n}
      <button class:selected={(viewMode === 'print' ? pageColumns : 1) === n} onclick={() => { closeMenu(); setColumns(n); }}>{t().view.pagesCount(n)}</button>
    {/each}
  </IslandMenu>
</div>

<div class="toolbar-separator"></div>

<div class="toolbar-group">
  <IslandButton icon="zoomOut" cmd="zoomOut" title={`${t().status.zoomOut} (${shortcutHint('zoomOut')})`} disabled={zoom <= MIN_ZOOM} onclick={() => onZoom?.(zoom - 10)} />
  <IslandButton label={`${zoom}%`} cmd="zoomReset" title={`${t().status.resetZoom} (${shortcutHint('zoomReset')})`} onclick={() => onZoom?.(100)} />
  <IslandButton icon="zoomIn" cmd="zoomIn" title={`${t().status.zoomIn} (${shortcutHint('zoomIn')})`} disabled={zoom >= MAX_ZOOM} onclick={() => onZoom?.(zoom + 10)} />
</div>

{#if onDebugDump}
  <div class="toolbar-separator"></div>
  <div class="toolbar-group">
    <IslandButton label="Debug" title={t().ribbon.debugDump} onclick={onDebugDump} />
  </div>
{/if}
