<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import SetupScopeChoice from '../SetupScopeChoice.svelte';
  import type { Editor } from '@tiptap/core';
  import IslandButton from './IslandButton.svelte';
  import IslandMenu from './IslandMenu.svelte';
  import { openTableConvert } from '../../editor/extensions/tableConvert';
  import TablePicker from '../TablePicker.svelte';
  import ShapePicker from '../ShapePicker.svelte';
  import WordArtPicker from '../WordArtPicker.svelte';
  import { startShapeDraw } from '../shapeDraw';
  import type { ShapeKind } from '../../utils/shapes';
  import SpecialCharPicker from '../SpecialCharPicker.svelte';
  import DateTimePicker from '../DateTimePicker.svelte';
  import RubyDialog from '../RubyDialog.svelte';
  import { closeMenu } from '../ribbon/menu.svelte';
  import { OPEN_LINK_DIALOG_EVENT } from '../../editor/extensions/link';
  import { OPEN_PARAGRAPH_DIALOG_EVENT } from '../../editor/extensions/paragraphStyle';
  import { OPEN_BOOKMARK_DIALOG_EVENT } from '../../editor/extensions/bookmark';
  import { OPEN_CROSS_REF_DIALOG_EVENT, hasRefTargets } from '../../editor/extensions/crossReference';
  import { openChartDialog } from '../../editor/chart';
  import { EDIT_FORMULA_EVENT } from '../../editor/extensions/formula';
  import { DOC_INFO_KINDS, openDocProperties } from '../../editor/extensions/docInfoField';
  import { docInfoLabel, insertDocInfo, insertPlaceholder } from './docInfoLabel';
  import { openUserFieldDialog } from '../../editor/extensions/userFields';
  import { CONTROL_KINDS, insertFormControl, openControlProperties, selectedControl } from '../../editor/extensions/contentControl';
  import { pageDimsCm, type PageFormat } from '../../storage/pageFormat';
  import { cmToPx, type PageMargins } from '../../storage/pageMargins';
  import type { Orientation } from '../../storage/pageOrientation';
  import { clampHfDistance, DEFAULT_HF_DISTANCES, type HfDistances, type HfZone } from '../../storage/headerFooter';
  import { lengthAttrs, readLength, withUnit } from '../../i18n/lengthUnit.svelte';
  import { featureOn } from '../../features';
  import { t } from '../../i18n/i18n.svelte';
  import { withShortcut } from '../../i18n/shortcut';
  import { shortcutHint } from '../../editor/shortcuts';
  import { PAGE_NUMBER_ALIGNS, insertPageField, pageNumberPreset, type PageNumberAlign } from './pageNumber';
  import { readPicture } from '../../utils/pictureData';
  import { insertPictureFromUrl } from '../pictureFile';
  import CoverPageGallery from './CoverPageGallery.svelte';

  // The Insert category, as the ribbon's Insert tab.
  let {
    editor, tick, hfActive = null, pageMargins, pageOrientation, pageFormat,
    hfDistances = $bindable(DEFAULT_HF_DISTANCES),
    differentFirstPage = $bindable(false),
    differentOddEven = $bindable(false),
    onEditZone, onManageTableStyles, onAutoText, onInsertFile, onTabsDialog,
  }: {
    editor: Editor | null;
    tick: number;
    hfActive?: HfZone | null;
    pageMargins: PageMargins;
    pageOrientation: Orientation;
    pageFormat: PageFormat;
    hfDistances?: HfDistances;
    differentFirstPage?: boolean;
    differentOddEven?: boolean;
    onEditZone?: (zone: HfZone) => void;
    onManageTableStyles?: () => void;
    onAutoText?: () => void;
    onInsertFile?: () => void;
    onTabsDialog?: () => void;
  } = $props();

  let rubyOpen = $state(false);
  let controlAt = $derived(tick >= 0 ? selectedControl(editor)?.pos ?? null : null);
  let hasDropCap = $derived(tick >= 0 && !!editor?.state.selection.$from.parent.attrs.dropCap);
  let isLink = $derived(tick >= 0 && !!editor?.isActive('link'));
  let canBox = $derived(tick >= 0 && !!editor?.can().insertTextBox());
  let canBreak = $derived(tick >= 0 && !!editor?.can().insertPageBreak());
  let canBlank = $derived(tick >= 0 && !!editor?.can().insertBlankPage());
  let hasRefs = $derived(tick >= 0 && !!editor && hasRefTargets(editor.state.doc));

  // The page text box in px, so an inserted image never starts wider or taller than
  // one page (the same content-width math the export does).
  function contentBoxPx(): { maxW: number; maxH: number } {
    const { w, h } = pageDimsCm(pageFormat, pageOrientation);
    return {
      maxW: Math.round(cmToPx(w - pageMargins.left - pageMargins.right)),
      maxH: Math.round(cmToPx(h - pageMargins.top - pageMargins.bottom)),
    };
  }

  let imageInput = $state<HTMLInputElement | null>(null);

  function onImageFile(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // so the same file can be picked again
    if (!file || !editor) return; // editor = activeEditor (body or the active zone)
    void readPicture(file).then((pic) => {
      if (pic) editor!.chain().focus().setImage({ src: pic.src, alt: file.name, ...fitToPage(pic.width, pic.height) }).run();
    });
  }

  function fitToPage(w: number, h: number): { width: number; height: number } {
    const { maxW, maxH } = contentBoxPx();
    if (w > maxW) { h = (h * maxW) / w; w = maxW; }
    if (h > maxH) { w = (w * maxH) / h; h = maxH; }
    return { width: Math.round(w), height: Math.round(h) };
  }

  // The dialogs live in EventDialogs.svelte, which hears Ctrl+K and the context menu too.
  const open = (name: string) => () => window.dispatchEvent(new CustomEvent(name));

  // Insert ▸ Page Number: a preset into the header or footer, or a field at the cursor.
  let pageOfTotal = $state(false);
  function pagePreset(zone: HfZone, align: PageNumberAlign) {
    closeMenu();
    pageNumberPreset(editor, hfActive, onEditZone, zone, align, pageOfTotal);
  }
  let lastShape = $state<ShapeKind>('ellipse');
</script>

<div class="toolbar-group">
  {#if featureOn('coverPage')}
  <IslandMenu id="coverPage" icon="coverPage" cmd="coverPage" title={hfActive ? t().toolbarExpanded.breaksNotInHf : t().coverPage.hint} disabled={!editor || !!hfActive}>
    <CoverPageGallery {editor} {tick} geometry={{ ...pageDimsCm(pageFormat, pageOrientation), margins: pageMargins }} />
  </IslandMenu>
  {/if}
  <IslandButton icon="pageBreak" cmd="pageBreak" title={hfActive ? t().toolbarExpanded.breaksNotInHf : canBreak ? `${t().ribbon.pageBreak} (${shortcutHint('pageBreak')})` : t().toolbarExpanded.pageBreakNotHere} disabled={!editor || !!hfActive || !canBreak} onclick={() => editor?.chain().focus().insertPageBreak().run()} />
  <IslandButton icon="blankPage" cmd="blankPage" title={hfActive ? t().toolbarExpanded.breaksNotInHf : canBlank ? t().ribbon.blankPageHint : t().toolbarExpanded.pageBreakNotHere} disabled={!editor || !!hfActive || !canBlank} onclick={() => editor?.chain().focus().insertBlankPage().run()} />
  <span class="cmd" data-cmd="table"><TablePicker
    {editor}
    onOpen={closeMenu}
    onInsert={(rows, cols, range) => editor?.chain().focus().setTextSelection(range).insertTable({ rows, cols, withHeaderRow: false }).run()}
    convertCmd="textToTable"
    drawCmd="drawTable"
    eraserCmd="tableEraser"
    onConvertText={() => openTableConvert('toTable')}
    onManageStyles={onManageTableStyles}
  /></span>
  <IslandMenu id="picture" icon="image" cmd="picture" caretCmd="pictureMenu" title={t().toolbarExpanded.insertImage} caretTitle={t().image.insertFrom}
    disabled={!editor} onclick={() => imageInput?.click()}>
    <button data-cmd="pictureFromFile" onclick={() => { closeMenu(); imageInput?.click(); }}>{t().image.fromFile}</button>
    <button data-cmd="pictureFromUrl" onclick={() => { closeMenu(); insertPictureFromUrl(editor, fitToPage); }}>{t().image.fromWeb}</button>
  </IslandMenu>
  <IslandButton icon="textBox" cmd="textBox" title={t().toolbarExpanded.insertTextBox} disabled={!editor || !canBox} onclick={() => editor?.chain().focus().insertTextBox().run()} />
  {#if featureOn('charts')}
    <IslandButton icon="chart" cmd="chart" title={t().chart.tooltip} disabled={!editor} onclick={() => { closeMenu(); openChartDialog(); }} />
  {/if}
  {#if featureOn('shapes')}
    <span class="cmd" data-cmd="shapes" title={t().ribbon.shapes}><ShapePicker compact value={lastShape} onPick={(k) => { lastShape = k; closeMenu(); if (editor && canBox) startShapeDraw(editor, k); }} /></span>
  {/if}
  {#if featureOn('wordArt')}
    <span class="cmd" data-cmd="wordArt" title={t().ribbon.wordArtTip}><WordArtPicker compact {editor} {tick} canInsert={canBox} onDone={closeMenu} /></span>
  {/if}
</div>

<div class="toolbar-separator"></div>

<div class="toolbar-group">
  <IslandButton icon="link" cmd="link" title={`${isLink ? t().link.dialogLabel : t().toolbarExpanded.insertLink} (${shortcutHint('link')})`} active={isLink} disabled={!editor} onclick={open(OPEN_LINK_DIALOG_EVENT)} />
  <IslandButton icon="bookmark" cmd="bookmark" title={hfActive ? t().toolbarExpanded.bookmarkNotInHf : t().toolbarExpanded.insertBookmark} disabled={!editor || !!hfActive} onclick={open(OPEN_BOOKMARK_DIALOG_EVENT)} />
  <IslandButton icon="crossRef" cmd="crossRef" title={hasRefs ? t().toolbarExpanded.insertCrossRef : t().crossRef.none} disabled={!editor || !hasRefs} onclick={open(OPEN_CROSS_REF_DIALOG_EVENT)} />
</div>

<div class="toolbar-separator"></div>

<div class="toolbar-group">
  <IslandButton icon="header" cmd="header" title={t().toolbarExpanded.editHeader} active={hfActive === 'header'} disabled={!editor} onclick={() => onEditZone?.('header')} />
  <IslandButton icon="footer" cmd="footer" title={t().toolbarExpanded.editFooter} active={hfActive === 'footer'} disabled={!editor} onclick={() => onEditZone?.('footer')} />
  <IslandMenu id="pageField" icon="pageNumber" cmd="pageNumber" title={t().ribbon.pageNumber} disabled={!editor}>
    {#each ['header', 'footer'] as const as zone}
      <div class="im-label">{zone === 'header' ? t().hf.pageTop : t().hf.pageBottom}</div>
      <div class="page-aligns">
        {#each PAGE_NUMBER_ALIGNS as align}
          <button data-cmd={`pageNumber-${zone}-${align}`} onclick={() => pagePreset(zone, align)}>
            {align === 'left' ? t().hf.pageLeft : align === 'center' ? t().hf.pageCenter : t().hf.pageRight}
          </button>
        {/each}
      </div>
    {/each}
    <label class="im-row">
      <input type="checkbox" bind:checked={pageOfTotal} />
      {t().hf.pageOfTotal}
    </label>
    <div class="im-label">{t().hf.pageAtCursor}</div>
    <button data-cmd="pageNumber-field" title={t().hf.pageNumberTitle} onclick={() => { closeMenu(); insertPageField(editor, 'pageNumber'); }}>{t().hf.pageNumber}</button>
    <button data-cmd="pageCount-field" title={t().hf.pageCountTitle} onclick={() => { closeMenu(); insertPageField(editor, 'pageCount'); }}>{t().hf.pageCount}</button>
  </IslandMenu>
  <IslandMenu id="hfOptions" icon="settings" cmd="hfOptions" title={t().toolbarExpanded.headerFooter} minWidth={220}>
    <SetupScopeChoice />
    <label class="im-row" data-cmd="differentFirstPage" title={t().toolbarExpanded.differentFirstPageHint}>
      <input type="checkbox" bind:checked={differentFirstPage} />
      {t().toolbarExpanded.differentFirstPage}
    </label>
    <label class="im-row" data-cmd="differentOddEven" title={t().toolbarExpanded.differentOddEvenHint}>
      <input type="checkbox" bind:checked={differentOddEven} />
      {t().toolbarExpanded.differentOddEven}
    </label>
    <div class="im-label">{withUnit(t().toolbarExpanded.position)}</div>
    <div class="im-grid">
      {#each ['header', 'footer'] as const as axis}
        <label class="im-field">
          <span>{t().toolbarExpanded.hfDist[axis]}</span>
          <input
            type="number"
            {...lengthAttrs(hfDistances[axis], 0, 10)}
            onchange={(e) => (hfDistances = { ...hfDistances, [axis]: clampHfDistance(readLength(e.currentTarget)) })}
          />
        </label>
      {/each}
    </div>
    <hr />
    <button data-cmd="hfTabs" onclick={() => { closeMenu(); onTabsDialog?.(); }}>{t().paragraphDialog.tabsButton}</button>
  </IslandMenu>
</div>

<div class="toolbar-separator"></div>

<div class="toolbar-group">
  <IslandButton icon="quickParts" cmd="autoText" title={`${t().autoText.menuTitle} (${withShortcut('F3')})`} disabled={!editor || !onAutoText} onclick={() => onAutoText?.()} />
  <IslandButton icon="doc" cmd="insertTextFromFile" title={t().insertFile.menu} disabled={!editor || !onInsertFile} onclick={() => onInsertFile?.()} />
  <IslandMenu id="dropCap" icon="dropCap" cmd="dropCap" title={t().ribbon.dropCap.title} disabled={!editor}>
    <button data-cmd="dropCap-none" class:selected={!hasDropCap} onclick={() => { closeMenu(); editor?.chain().focus().setDropCap(null).run(); }}>{t().ribbon.dropCap.none}</button>
    <button data-cmd="dropCap-dropped" class:selected={hasDropCap} onclick={() => { closeMenu(); editor?.chain().focus().setDropCap({}).run(); }}>{t().ribbon.dropCap.dropped}</button>
    <button data-cmd="dropCap-options" onclick={() => { closeMenu(); window.dispatchEvent(new CustomEvent(OPEN_PARAGRAPH_DIALOG_EVENT, { detail: 'dropCaps' })); }}>{t().ribbon.dropCap.options}</button>
  </IslandMenu>
  <IslandMenu id="formControl" icon="formControl" cmd="formControl" title={t().formControl.title} disabled={!editor}>
    {#each CONTROL_KINDS as kind (kind)}
      <button onclick={() => { closeMenu(); insertFormControl(editor, kind); }}>{t().formControl.kinds[kind]}</button>
    {/each}
    <button disabled={controlAt === null} onclick={() => { closeMenu(); if (controlAt !== null) openControlProperties(controlAt); }}>{t().formControl.properties}</button>
  </IslandMenu>
  <IslandMenu id="docInfoField" icon="docInfoField" cmd="docInfoField" title={t().fields.hint} disabled={!editor}>
    {#each DOC_INFO_KINDS as kind (kind)}
      <button data-cmd={`docInfo-${kind}`} onclick={() => { closeMenu(); insertDocInfo(editor, kind); }}>{docInfoLabel(kind)}</button>
    {/each}
    <hr />
    <button data-cmd="placeholderField" onclick={() => { closeMenu(); void insertPlaceholder(editor); }}>{t().fields.placeholder}</button>
    {#if featureOn('variables')}
    <hr />
    <button data-cmd="userVariables" onclick={() => { closeMenu(); openUserFieldDialog('variables'); }}>{t().userFields.variables}</button>
    <button data-cmd="conditionalText" onclick={() => { closeMenu(); openUserFieldDialog('conditional'); }}>{t().userFields.conditional}</button>
    <button data-cmd="hiddenParagraph" onclick={() => { closeMenu(); openUserFieldDialog('hidden'); }}>{t().userFields.hiddenParagraph}</button>
    {/if}
    <hr />
    <button data-cmd="fieldDocProperties" onclick={() => { closeMenu(); openDocProperties(); }}>{t().fields.docProperties}</button>
  </IslandMenu>
  <IslandButton icon="ruby" cmd="ruby" title={t().ruby.title} disabled={!editor} onclick={() => (rubyOpen = true)} />
  <span class="cmd" data-cmd="dateTime"><DateTimePicker
    {editor}
    onOpen={closeMenu}
    onInsert={(opts, range) => editor?.chain().focus().setTextSelection(range).insertDateTimeField(opts).run()}
  /></span>
  <span class="cmd" data-cmd="symbol"><SpecialCharPicker
    {editor}
    onOpen={closeMenu}
    onInsert={(char, range) => editor?.chain().focus().setTextSelection(range).insertContent(char).run()}
  /></span>
  <IslandButton content={equationIcon} cmd="equation" title={t().formula.insert} disabled={!editor} onclick={open(EDIT_FORMULA_EVENT)} />
</div>

<!-- No .file-input class: App's document input carries it, and a bare class selector
     must keep finding that one. -->
<input bind:this={imageInput} type="file" accept="image/*" style="display: none" onchange={onImageFile} />

<RubyDialog bind:open={rubyOpen} {editor} />

{#snippet equationIcon()}
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M4 3h7M4 3l4 5-4 5M4 13h7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>
{/snippet}

<style>
  /* Left, centre and right side by side, as they sit on the page. */
  .page-aligns { display: flex; gap: 2px; padding: 0 6px 4px; }
  .page-aligns button { flex: 1; justify-content: center; }
</style>
