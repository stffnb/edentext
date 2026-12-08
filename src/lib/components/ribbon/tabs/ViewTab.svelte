<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { fieldCodesShown } from '../../../editor/extensions/fieldCodes';
  import RibbonGroup from '../RibbonGroup.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import { anchored, clickOutside, isMenuOpen, toggleMenu, closeMenu } from '../menu.svelte';
  import { MIN_ZOOM, MAX_ZOOM, type ZoomFit } from '../../../utils/zoom';
  import { MAX_PAGE_COLUMNS, VIEW_MODES, type ViewMode } from '../../../storage/theme';
  import { viewModeIcon, viewModeLabel, viewModeTitle } from '../viewModes';
  import { t } from '../../../i18n/i18n.svelte';
  import { shortcutHint } from '../../../editor/shortcuts';
  import { collabView } from '../../../collab/appSession.svelte';
  import { chatOpen, chatUnread, setChatOpen } from '../../../collab/chat.svelte';
  import { LENGTH_UNITS, lengthUnit, setLengthUnit, type LengthUnit } from '../../../i18n/lengthUnit.svelte';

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
    zoomFit = 'none',
    onZoomFit,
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
    zoomFit?: ZoomFit;
    onZoomFit?: (fit: ZoomFit) => void;
    onDebugDump?: () => void;
    navigatorOpen?: boolean;
    onToggleNavigator?: () => void;
    editor?: Editor | null;
    tick?: number;
  } = $props();

  const COLUMN_CHOICES = Array.from({ length: MAX_PAGE_COLUMNS }, (_, i) => i + 1);

  // The panes are one layout, in one direction: turning either on ends the other.
  function setColumns(n: number) {
    pageColumns = n;
    if (n > 1) splitView = false;
  }

  function toggleSplit() {
    splitView = !splitView;
    if (splitView) pageColumns = 1;
  }
</script>

<RibbonGroup label={t().view.views} reads>
  {#each VIEW_MODES as mode (mode)}
    <RibbonButton variant="big" icon={viewModeIcon(mode)} cmd={`view-${mode}`} label={viewModeLabel(mode)} title={viewModeTitle(mode)} active={viewMode === mode} onclick={() => (viewMode = mode)} />
  {/each}
  <div class="rb-menu-wrap" use:clickOutside={'focusMenu'}>
    <RibbonButton variant="big" icon="focusMode" cmd="focusMode" label={t().view.focus} title={t().view.focusTitle} active={focusMode}
      onclick={() => (focusMode = !focusMode)}
      caret caretPrimary caretCmd="focusMenu" caretTitle={t().view.focusDim} caretActive={isMenuOpen('focusMenu')} onCaret={() => toggleMenu('focusMenu')} />
    {#if isMenuOpen('focusMenu')}
      <div class="ribbon-menu" use:anchored role="menu">
        <button role="menuitemcheckbox" aria-checked={focusDim} data-cmd="focusDim" title={t().view.focusDimTitle}
          onclick={() => { closeMenu(); focusDim = !focusDim; }}>
          <span class="menu-check">{focusDim ? '✓' : ''}</span>{t().view.focusDim}
        </button>
      </div>
    {/if}
  </div>
</RibbonGroup>

<div class="ribbon-sep"></div>

<RibbonGroup label={t().ribbon.groups.show} reads>
  <RibbonButton variant="big" icon="toc" cmd="navigator" label={t().navigator.title} title={`${t().navigator.title} (${shortcutHint('navigator')})`} active={navigatorOpen} onclick={() => onToggleNavigator?.()} />
  {#if collabView() && collabView()!.status !== 'closed'}
    <RibbonButton variant="big" icon="chat" cmd="chat" label={t().collab.chat.title} title={chatUnread() ? `${t().collab.chat.title} · ${t().collab.chat.unread(chatUnread())}` : t().collab.chat.title} active={chatOpen()} onclick={() => setChatOpen(!chatOpen())} />
  {/if}
  <div class="rb-col">
    <RibbonButton variant="small" icon="ruler" cmd="ruler" label={t().ruler.show} active={showRuler} onclick={() => (showRuler = !showRuler)} />
    <RibbonButton variant="small" icon="pilcrow" label={t().toolbarExpanded.formattingMarks} title={`${t().toolbarExpanded.formattingMarks} (${shortcutHint('formattingMarks')})`} active={showFormattingMarks} onclick={() => (showFormattingMarks = !showFormattingMarks)} />
    <RibbonButton variant="small" icon="shading" cmd="fieldShadings" label={t().view.fieldShadings} title={t().view.fieldShadingsTitle} active={showFieldShading} onclick={() => (showFieldShading = !showFieldShading)} />
    <RibbonButton variant="small" icon="updateFields" cmd="fieldCodes" label={t().view.fieldCodes} title={`${t().view.fieldCodesTitle} (${shortcutHint('fieldCodes')})`} disabled={!editor} active={tick >= 0 && !!editor && fieldCodesShown(editor.state)} onclick={() => editor?.chain().focus().toggleFieldCodes().run()} />
  </div>
  <label class="unit-field" data-cmd="lengthUnit" title={t().ruler.unitHint}>
    <span>{t().ruler.unit}</span>
    <select value={lengthUnit()} onchange={(e) => setLengthUnit(e.currentTarget.value as LengthUnit)}>
      {#each LENGTH_UNITS as u (u)}<option value={u}>{t().ruler.unitNames[u]}</option>{/each}
    </select>
  </label>
  <RibbonButton variant="big" icon="splitView" cmd="splitView" label={t().view.split} title={`${t().view.splitTitle} (${shortcutHint('splitView')})`} active={splitView} onclick={toggleSplit} />
  <div class="rb-menu-wrap" use:clickOutside={'pageColumns'}>
    <RibbonButton
      variant="big"
      icon="pagesAcross"
      cmd="pagesAcross"
      label={t().view.pagesAcross}
      title={t().view.pagesAcrossTitle}
      caret
      active={pageColumns > 1}
      onclick={() => toggleMenu('pageColumns')}
    />
    {#if isMenuOpen('pageColumns')}
      <div class="ribbon-menu" use:anchored role="menu">
        {#each COLUMN_CHOICES as n}
          <button class:selected={pageColumns === n} onclick={() => { closeMenu(); setColumns(n); }}>
            {t().view.pagesCount(n)}
          </button>
        {/each}
      </div>
    {/if}
  </div>
</RibbonGroup>

<div class="ribbon-sep"></div>

<RibbonGroup label={t().status.zoom} reads>
  <div class="rb-col">
    <RibbonButton variant="small" icon="zoomIn" cmd="zoomIn" label={t().status.zoomIn} title={`${t().status.zoomIn} (${shortcutHint('zoomIn')})`} disabled={zoom >= MAX_ZOOM} onclick={() => onZoom?.(zoom + 10)} />
    <RibbonButton variant="small" icon="zoomOut" cmd="zoomOut" label={t().status.zoomOut} title={`${t().status.zoomOut} (${shortcutHint('zoomOut')})`} disabled={zoom <= MIN_ZOOM} onclick={() => onZoom?.(zoom - 10)} />
    <RibbonButton variant="small" icon="zoomReset" cmd="zoomReset" label={`${zoom}%`} title={`${t().status.resetZoom} (${shortcutHint('zoomReset')})`} onclick={() => onZoom?.(100)} />
  </div>
  <RibbonButton variant="big" icon="zoomWholePage" cmd="zoomWholePage" label={t().keys.wholePage} active={zoomFit === 'wholePage'} onclick={() => onZoomFit?.('wholePage')} />
  <RibbonButton variant="big" icon="zoomPageWidth" cmd="zoomPageWidth" label={t().keys.pageWidth} active={zoomFit === 'pageWidth'} onclick={() => onZoomFit?.('pageWidth')} />
</RibbonGroup>

{#if onDebugDump}
  <div class="ribbon-sep"></div>
  <RibbonGroup label={t().ribbon.groups.debug} reads>
    <RibbonButton variant="big" icon="export" label={t().ribbon.debugDump} onclick={onDebugDump} />
  </RibbonGroup>
{/if}

<style>
  .rb-col {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    height: 100%;
  }

  .rb-menu-wrap { position: relative; }
  .unit-field { display: flex; flex-direction: column; justify-content: center; gap: 3px; font: 12px var(--w-font); color: var(--w-text-dim); white-space: nowrap; }
  .unit-field select { height: 24px; border: 1px solid var(--w-border-strong); border-radius: 3px; background: var(--w-surface); color: var(--w-text); font: inherit; }
  .unit-field select:focus { outline: none; border-color: var(--w-accent); }
</style>
