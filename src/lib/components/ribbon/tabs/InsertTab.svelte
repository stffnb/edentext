<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import SetupScopeChoice from '../../SetupScopeChoice.svelte';
  import type { Editor } from '@tiptap/core';
  import RibbonGroup from '../RibbonGroup.svelte';
  import Icon from '../Icon.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import RibbonSubmenu from '../RibbonSubmenu.svelte';
  import { autoTextEntries } from '../../../storage/autoText.svelte';
  import { setTextLibraryOpen, textLibraryOpen } from '../../../storage/textLibrary.svelte';
  import { paneTemplates } from '../../../storage/ownTemplates.svelte';
  import { autoTextPreview, groupEntries } from '../../../storage/autoText';
  import { folderKey, folderLabel } from '../../../storage/folders';
  import { autoTextFromSelection, insertAutoTextEntry } from '../../../editor/autoTextContent';
  import { askAutoText } from '../../AutoTextSaveDialog.svelte';
  import { openTableConvert } from '../../../editor/extensions/tableConvert';
  import TablePicker from '../../TablePicker.svelte';
  import ShapePicker from '../../ShapePicker.svelte';
  import WordArtPicker from '../../WordArtPicker.svelte';
  import { startShapeDraw } from '../../shapeDraw';
  import type { ShapeKind } from '../../../utils/shapes';
  import SpecialCharPicker from '../../SpecialCharPicker.svelte';
  import DateTimePicker from '../../DateTimePicker.svelte';
  import RubyDialog from '../../RubyDialog.svelte';
  import { captionClicks, anchored, clickOutside, isMenuOpen, toggleMenu, closeMenu } from '../menu.svelte';
  import { OPEN_LINK_DIALOG_EVENT } from '../../../editor/extensions/link';
  import { OPEN_PARAGRAPH_DIALOG_EVENT } from '../../../editor/extensions/paragraphStyle';
  import { OPEN_BOOKMARK_DIALOG_EVENT, bookmarkNames } from '../../../editor/extensions/bookmark';
  import { OPEN_CROSS_REF_DIALOG_EVENT, hasRefTargets } from '../../../editor/extensions/crossReference';
  import { styleSheet } from '../../../styles/sheet.svelte';
  import { openChartDialog } from '../../../editor/chart';
  import { EDIT_FORMULA_EVENT } from '../../../editor/extensions/formula';
  import { DOC_INFO_KINDS, openDocProperties } from '../../../editor/extensions/docInfoField';
  import { docInfoLabel, insertDocInfo, insertPlaceholder } from '../../toolbar/docInfoLabel';
  import { openUserFieldDialog } from '../../../editor/extensions/userFields';
  import { editorModule } from '../../../modules';
  import { modulePaneOpen, setModulePaneOpen } from '../../../modules/pane.svelte';
  import { CONTROL_KINDS, controlFixed, insertFormControl, openControlProperties, selectedControl } from '../../../editor/extensions/contentControl';
  import { pageDimsCm, type PageFormat } from '../../../storage/pageFormat';
  import { type PageMargins } from '../../../storage/pageMargins';
  import type { Orientation } from '../../../storage/pageOrientation';
  import { clampHfDistance, DEFAULT_HF_DISTANCES, type HfDistances, type HfZone } from '../../../storage/headerFooter';
  import type { StyleFamily } from '../../../styles/styleSheet';
  import { lengthAttrs, readLength, withUnit } from '../../../i18n/lengthUnit.svelte';
  import { t } from '../../../i18n/i18n.svelte';
  import { shortcutHint } from '../../../editor/shortcuts';
  import { PAGE_NUMBER_ALIGNS, insertPageField, pageNumberPreset, type PageNumberAlign } from '../../toolbar/pageNumber';
  import { readPicture } from '../../../utils/pictureData';
  import { insertPictureFromUrl } from '../../pictureFile';
  import { fitPicture } from '../../pictureFit';
  import type { CoverGeometry } from '../../../templates/coverPages';
  import CoverPageGallery from '../../toolbar/CoverPageGallery.svelte';
  import { featureOn } from '../../../features';

  let {
    editor, tick, hfActive = null, pageMargins, pageOrientation, pageFormat,
    hfDistances = $bindable(DEFAULT_HF_DISTANCES),
    differentFirstPage = $bindable(false),
    differentOddEven = $bindable(false),
    onEditZone, onManageTableStyles, onAutoText, onInsertFile,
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
    onManageTableStyles?: (family: StyleFamily) => void;
    onAutoText?: () => void;
    onInsertFile?: () => void;
  } = $props();

  let rubyOpen = $state(false);
  let hasDropCap = $derived(tick >= 0 && !!editor?.state.selection.$from.parent.attrs.dropCap);
  let controlAt = $derived.by(() => { const c = tick >= 0 ? selectedControl(editor) : null; return c && !controlFixed(c.node) ? c.pos : null; });

  let isLink = $derived(tick >= 0 && !!editor?.isActive('link'));
  let lastShape = $state<ShapeKind>('ellipse');
  let canBox = $derived(tick >= 0 && !!editor?.can().insertTextBox());
  let canBreak = $derived(tick >= 0 && !!editor?.can().insertPageBreak());
  let canBlank = $derived(tick >= 0 && !!editor?.can().insertBlankPage());
  let bmNames = $derived(tick >= 0 && editor ? bookmarkNames(editor.state.doc) : []);
  let hasRefs = $derived(tick >= 0 && !!editor && hasRefTargets(editor.state.doc));

  // The page a cover is built and previewed for: this document's size and margins.
  let coverGeometry = $derived.by((): CoverGeometry => {
    const { w, h } = pageDimsCm(pageFormat, pageOrientation);
    return { w, h, margins: pageMargins };
  });

  let tableOpen = $state(false);
  let charOpen = $state(false);
  let dateOpen = $state(false);

  let hasSelection = $derived(tick >= 0 && !!editor && !editor.state.selection.empty);

  // Insert ▸ Quick Parts ▸ AutoText: the entries by category, as many as a menu can hold;
  // the rest is in the manager.
  const MENU_ENTRIES = 100;
  const autoTextGroups = $derived.by(() => {
    let left = MENU_ENTRIES;
    return groupEntries(autoTextEntries()).map((g) => {
      const entries = g.entries.slice(0, left);
      left -= entries.length;
      return { key: folderKey(g.folder), label: folderLabel(g.folder), entries };
    }).filter((g) => g.entries.length);
  });

  function saveSelection() {
    const taken = autoTextFromSelection(editor);
    closeMenu();
    void askAutoText(taken);
  }

  let imageInput = $state<HTMLInputElement | null>(null);

  function onImageFile(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // so the same file can be picked again
    if (!file || !editor) return;
    void readPicture(file).then((pic) => {
      if (pic) editor!.chain().focus().setImage({ src: pic.src, alt: file.name, ...fitPicture(editor!, pic.width, pic.height) }).run();
    });
  }

  // The dialogs live in EventDialogs.svelte — only the open tab is mounted, so one in here
  // would miss Ctrl+K, the context menu and the double-click on a formula. Same events.
  const open = (name: string) => () => window.dispatchEvent(new CustomEvent(name));

  // Insert ▸ Page Number: a preset into the header or footer, or a field at the cursor.
  let pageOfTotal = $state(false);
  function pagePreset(zone: HfZone, align: PageNumberAlign) {
    closeMenu();
    pageNumberPreset(editor, hfActive, onEditZone, zone, align, pageOfTotal);
  }
</script>

<RibbonGroup label={t().ribbon.groups.pages}>
  {#if featureOn('coverPage')}
  <div class="rb-menu-wrap" use:clickOutside={'coverPage'}>
    <RibbonButton variant="big" icon="coverPage" cmd="coverPage" label={t().coverPage.title} title={hfActive ? t().toolbarExpanded.breaksNotInHf : t().coverPage.hint} caret disabled={!editor || !!hfActive} active={isMenuOpen('coverPage')} onclick={() => toggleMenu('coverPage')} />
    {#if isMenuOpen('coverPage')}
      <div class="ribbon-menu" use:anchored role="menu">
        <CoverPageGallery {editor} {tick} geometry={coverGeometry} />
      </div>
    {/if}
  </div>
  {/if}
  <RibbonButton
    variant="big"
    icon="pageBreak"
    cmd="pageBreak"
    label={t().ribbon.pageBreak}
    title={hfActive ? t().toolbarExpanded.breaksNotInHf : canBreak ? `${t().ribbon.pageBreak} (${shortcutHint('pageBreak')})` : t().toolbarExpanded.pageBreakNotHere}
    disabled={!editor || !!hfActive || !canBreak}
    onclick={() => editor?.chain().focus().insertPageBreak().run()}
  />
  <RibbonButton
    variant="big"
    icon="blankPage"
    cmd="blankPage"
    label={t().ribbon.blankPage}
    title={hfActive ? t().toolbarExpanded.breaksNotInHf : canBlank ? t().ribbon.blankPageHint : t().toolbarExpanded.pageBreakNotHere}
    disabled={!editor || !!hfActive || !canBlank}
    onclick={() => editor?.chain().focus().insertBlankPage().run()}
  />
</RibbonGroup>

<div class="ribbon-sep"></div>

<RibbonGroup label={t().ribbon.groups.tables}>
  <div class="rb-captioned" data-cmd="table" use:captionClicks>
    <TablePicker
      {editor}
      bind:open={tableOpen}
      onInsert={(rows, cols, range) => editor?.chain().focus().setTextSelection(range).insertTable({ rows, cols, withHeaderRow: false }).run()}
      convertCmd="textToTable"
      drawCmd="drawTable"
      eraserCmd="tableEraser"
      onConvertText={() => openTableConvert('toTable')}
      onManageStyles={() => onManageTableStyles?.('table')}
    />
    <span class="rb-caption">{t().ribbon.table}</span>
  </div>
</RibbonGroup>

<div class="ribbon-sep"></div>

<RibbonGroup label={t().ribbon.groups.illustrations}>
  <div class="rb-menu-wrap" use:clickOutside={'picture'}>
    <RibbonButton variant="big" icon="image" cmd="picture" caretCmd="pictureMenu" label={t().ribbon.picture} title={t().toolbarExpanded.insertImage}
      caretTitle={t().image.insertFrom} disabled={!editor} caret caretActive={isMenuOpen('picture')} onclick={() => imageInput?.click()} onCaret={() => toggleMenu('picture')} />
    {#if isMenuOpen('picture')}
      <div class="ribbon-menu" use:anchored role="menu">
        <button data-cmd="pictureFromFile" onclick={() => { closeMenu(); imageInput?.click(); }}>{t().image.fromFile}</button>
        <button data-cmd="pictureFromUrl" onclick={() => { closeMenu(); insertPictureFromUrl(editor); }}>{t().image.fromWeb}</button>
      </div>
    {/if}
  </div>
  <RibbonButton
    variant="big"
    icon="textBox"
    cmd="textBox"
    label={t().ribbon.textBox}
    title={t().toolbarExpanded.insertTextBox}
    disabled={!editor || !canBox}
    onclick={() => editor?.chain().focus().insertTextBox().run()}
  />
  {#if featureOn('charts')}
    <RibbonButton variant="big" icon="chart" cmd="chart" label={t().chart.button} title={t().chart.tooltip} disabled={!editor} onclick={() => openChartDialog()} />
  {/if}
  {#if featureOn('shapes')}
    <!-- A pick waits for a drag over the page, which sets the shape's place and size. -->
    <div class="rb-captioned" data-cmd="shapes" use:captionClicks>
      <ShapePicker value={lastShape} onPick={(k) => { lastShape = k; if (editor && canBox) startShapeDraw(editor, k); }} />
      <span class="rb-caption">{t().ribbon.shapes}</span>
    </div>
  {/if}
  {#if featureOn('wordArt')}
    <div class="rb-captioned" data-cmd="wordArt" use:captionClicks>
      <WordArtPicker {editor} {tick} canInsert={canBox} />
      <span class="rb-caption">{t().ribbon.wordArt}</span>
    </div>
  {/if}
</RibbonGroup>

<div class="ribbon-sep"></div>

<RibbonGroup label={t().ribbon.groups.links}>
  <div class="rb-col link-anchor">
    <RibbonButton variant="small" icon="link" cmd="link" label={t().ribbon.link} title={`${isLink ? t().link.dialogLabel : t().ribbon.link} (${shortcutHint('link')})`} disabled={!editor} onclick={open(OPEN_LINK_DIALOG_EVENT)} />
    <RibbonButton variant="small" icon="bookmark" cmd="bookmark" label={t().ribbon.bookmark} title={hfActive ? t().toolbarExpanded.bookmarkNotInHf : t().toolbarExpanded.insertBookmark} disabled={!editor || !!hfActive} onclick={open(OPEN_BOOKMARK_DIALOG_EVENT)} />
    <RibbonButton variant="small" icon="crossRef" cmd="crossRef" label={t().ribbon.crossRef} title={hasRefs ? t().toolbarExpanded.insertCrossRef : t().crossRef.none} disabled={!editor || !hasRefs} onclick={open(OPEN_CROSS_REF_DIALOG_EVENT)} />
  </div>
</RibbonGroup>

<div class="ribbon-sep"></div>

<RibbonGroup label={t().ribbon.groups.headerFooter}>
  <RibbonButton variant="big" icon="header" cmd="header" label={t().ribbon.header} title={t().toolbarExpanded.editHeader} disabled={!editor} onclick={() => onEditZone?.('header')} />
  <RibbonButton variant="big" icon="footer" cmd="footer" label={t().ribbon.footer} title={t().toolbarExpanded.editFooter} disabled={!editor} onclick={() => onEditZone?.('footer')} />
  <div class="rb-menu-wrap" use:clickOutside={'pageField'}>
    <RibbonButton variant="big" icon="pageNumber" cmd="pageNumber" label={t().ribbon.pageNumber} title={t().ribbon.pageNumber} caret active={isMenuOpen('pageField')} onclick={() => toggleMenu('pageField')} />
    {#if isMenuOpen('pageField')}
      <div class="ribbon-menu" use:anchored role="menu">
        {#each ['header', 'footer'] as const as zone}
          <div class="rb-menu-label">{zone === 'header' ? t().hf.pageTop : t().hf.pageBottom}</div>
          <div class="page-aligns">
            {#each PAGE_NUMBER_ALIGNS as align}
              <button data-cmd={`pageNumber-${zone}-${align}`} onclick={() => pagePreset(zone, align)}>
                {align === 'left' ? t().hf.pageLeft : align === 'center' ? t().hf.pageCenter : t().hf.pageRight}
              </button>
            {/each}
          </div>
        {/each}
        <label class="check-row">
          <input type="checkbox" bind:checked={pageOfTotal} />
          {t().hf.pageOfTotal}
        </label>
        <div class="rb-menu-label">{t().hf.pageAtCursor}</div>
        <button data-cmd="pageNumber-field" title={t().hf.pageNumberTitle} onclick={() => { closeMenu(); insertPageField(editor, 'pageNumber'); }}>{t().hf.pageNumber}</button>
        <button data-cmd="pageCount-field" title={t().hf.pageCountTitle} onclick={() => { closeMenu(); insertPageField(editor, 'pageCount'); }}>{t().hf.pageCount}</button>
      </div>
    {/if}
  </div>
  <div class="rb-menu-wrap" use:clickOutside={'hfOptions'}>
    <RibbonButton variant="big" icon="settings" cmd="hfOptions" label={t().ribbon.hfOptions} title={t().toolbarExpanded.headerFooter} caret active={isMenuOpen('hfOptions')} onclick={() => toggleMenu('hfOptions')} />
    {#if isMenuOpen('hfOptions')}
      <div class="ribbon-menu" use:anchored role="menu">
        <SetupScopeChoice />
        <label class="check-row" title={t().toolbarExpanded.differentFirstPageHint}>
          <input type="checkbox" bind:checked={differentFirstPage} />
          {t().toolbarExpanded.differentFirstPage}
        </label>
        <label class="check-row" title={t().toolbarExpanded.differentOddEvenHint}>
          <input type="checkbox" bind:checked={differentOddEven} />
          {t().toolbarExpanded.differentOddEven}
        </label>
        <div class="rb-menu-label">{withUnit(t().toolbarExpanded.position)}</div>
        {#each ['header', 'footer'] as const as axis}
          <label class="num-row">
            <span>{t().toolbarExpanded.hfDist[axis]}</span>
            <input
              type="number"
              {...lengthAttrs(hfDistances[axis], 0, 10)}
              onchange={(e) => (hfDistances = { ...hfDistances, [axis]: clampHfDistance(readLength(e.currentTarget)) })}
            />
          </label>
        {/each}
      </div>
    {/if}
  </div>
</RibbonGroup>

<div class="ribbon-sep"></div>

<RibbonGroup label={t().ribbon.groups.text}>
  <div class="rb-menu-wrap" use:clickOutside={'autoText'}>
    <RibbonButton variant="big" icon="quickParts" cmd="autoText" label={t().autoText.menu} title={t().autoText.menuTitle} caret
      disabled={!editor} active={isMenuOpen('autoText')} onclick={() => toggleMenu('autoText')} />
    {#if isMenuOpen('autoText')}
      <div class="ribbon-menu" use:anchored role="menu">
        <RibbonSubmenu key="autoText" label={t().autoText.title}>
          <div class="menu-scroll" role="none">
            {#each autoTextGroups as group (group.key)}
              {#if group.label || autoTextGroups.length > 1}
                <div class="rb-menu-label rb-menu-own">{group.label || t().autoText.noCategory}</div>
              {/if}
              {#each group.entries as entry (entry.id)}
                <button role="menuitem" title={autoTextPreview(entry)} onclick={() => { closeMenu(); if (!insertAutoTextEntry(editor, entry)) alert(t().autoText.cannotInsert); }}>
                  <span class="rb-entry" dir="auto">{entry.name}</span>{#if entry.shortcut}<bdi class="menu-key">{entry.shortcut}</bdi>{/if}
                </button>
              {/each}
            {:else}
              <div class="rb-menu-label rb-menu-empty">{t().autoText.noEntries}</div>
            {/each}
          </div>
          {#if autoTextEntries().length > MENU_ENTRIES}
            <button role="menuitem" disabled={!onAutoText} onclick={() => { closeMenu(); onAutoText?.(); }}>{t().autoText.allEntries(autoTextEntries().length)}</button>
          {/if}
          <hr />
          <button role="menuitem" data-cmd="autoTextSave" disabled={!hasSelection} title={hasSelection ? undefined : t().autoText.needsSelection} onclick={saveSelection}>{t().autoText.saveSelection}</button>
          <button role="menuitem" data-cmd="autoTextManage" disabled={!onAutoText} onclick={() => { closeMenu(); onAutoText?.(); }}>{t().autoText.manage}</button>
        </RibbonSubmenu>
        <hr />
        <RibbonSubmenu key="docProperty" label={t().fields.docProperty}>{@render propertyItems()}<hr />{@render docPropertiesItem()}</RibbonSubmenu>
      </div>
    {/if}
  </div>
  <RibbonButton variant="big" icon="textLibrary" cmd="textLibrary" label={paneTemplates() ? t().textLibrary.title : t().autoText.title} title={paneTemplates() ? t().textLibrary.openHint : t().autoText.title}
    disabled={!editor} active={textLibraryOpen()} pressed={textLibraryOpen()} onclick={() => setTextLibraryOpen(!textLibraryOpen())} />
  <RibbonButton
    variant="big"
    icon="doc"
    cmd="insertTextFromFile"
    label={t().insertFile.menu}
    title={t().insertFile.title}
    disabled={!editor || !onInsertFile}
    onclick={() => onInsertFile?.()}
  />
  <RibbonButton
    variant="big"
    icon="ruby"
    cmd="ruby"
    label={t().ruby.title}
    title={t().ruby.title}
    disabled={!editor}
    onclick={() => (rubyOpen = true)}
  />
  <div class="rb-menu-wrap" use:clickOutside={'dropCap'}>
    <RibbonButton variant="big" icon="dropCap" cmd="dropCap" label={t().ribbon.dropCap.title} title={t().ribbon.dropCap.title} caret disabled={!editor} active={isMenuOpen('dropCap')} onclick={() => toggleMenu('dropCap')} />
    {#if isMenuOpen('dropCap')}
      <div class="ribbon-menu" use:anchored role="menu">
        <button role="menuitemradio" aria-checked={!hasDropCap} class:selected={!hasDropCap} data-cmd="dropCap-none" onclick={() => { closeMenu(); editor?.chain().focus().setDropCap(null).run(); }}>{t().ribbon.dropCap.none}</button>
        <button role="menuitemradio" aria-checked={hasDropCap} class:selected={hasDropCap} data-cmd="dropCap-dropped" onclick={() => { closeMenu(); editor?.chain().focus().setDropCap({}).run(); }}>{t().ribbon.dropCap.dropped}</button>
        <hr />
        <button role="menuitem" data-cmd="dropCap-options" onclick={() => { closeMenu(); window.dispatchEvent(new CustomEvent(OPEN_PARAGRAPH_DIALOG_EVENT, { detail: 'dropCaps' })); }}>{t().ribbon.dropCap.options}</button>
      </div>
    {/if}
  </div>
  <div class="rb-menu-wrap" use:clickOutside={'formControl'}>
    <RibbonButton variant="big" icon="formControl" cmd="formControl" label={t().formControl.title} title={t().formControl.title} caret disabled={!editor} active={isMenuOpen('formControl')} onclick={() => toggleMenu('formControl')} />
    {#if isMenuOpen('formControl')}
      <div class="ribbon-menu" use:anchored role="menu">
        {#each CONTROL_KINDS as kind (kind)}
          <button role="menuitem" onclick={() => { closeMenu(); insertFormControl(editor, kind); }}>{t().formControl.kinds[kind]}</button>
        {/each}
        <hr />
        <button role="menuitem" disabled={controlAt === null} onclick={() => { closeMenu(); if (controlAt !== null) openControlProperties(controlAt); }}>{t().formControl.properties}</button>
      </div>
    {/if}
  </div>
  <div class="rb-menu-wrap" use:clickOutside={'docInfoField'}>
    <RibbonButton variant="big" icon="docInfoField" cmd="docInfoField" label={t().fields.menu} title={t().fields.hint} caret disabled={!editor} active={isMenuOpen('docInfoField')} onclick={() => toggleMenu('docInfoField')} />
    {#if isMenuOpen('docInfoField')}
      <div class="ribbon-menu" use:anchored role="menu">
        {@render fieldItems()}
      </div>
    {/if}
  </div>
  <div class="rb-captioned" data-cmd="dateTime" use:captionClicks>
    <DateTimePicker
      bind:open={dateOpen}
      {editor}
      onInsert={(opts, range) => editor?.chain().focus().setTextSelection(range).insertDateTimeField(opts).run()}
    />
    <span class="rb-caption">{t().ribbon.dateTime}</span>
  </div>
</RibbonGroup>

<div class="ribbon-sep"></div>

<RibbonGroup label={t().ribbon.groups.symbols}>
  <div class="rb-captioned" data-cmd="symbol" use:captionClicks>
    <SpecialCharPicker
      bind:open={charOpen}
      {editor}
      onInsert={(char, range) => editor?.chain().focus().setTextSelection(range).insertContent(char).run()}
    />
    <span class="rb-caption">{t().ribbon.symbol}</span>
  </div>
  <RibbonButton variant="big" content={equationIcon} cmd="equation" label={t().ribbon.equation} title={t().formula.insert} disabled={!editor} onclick={open(EDIT_FORMULA_EVENT)} />
</RibbonGroup>
{#if editorModule?.button}
  {@const button = editorModule.button}
  <div class="ribbon-sep"></div>
  <RibbonGroup label={button.group()} reads>
    <RibbonButton variant="big" icon={button.icon} cmd="modulePane" label={button.label()} title={button.title()} active={modulePaneOpen()} pressed={modulePaneOpen()} onclick={() => setModulePaneOpen(!modulePaneOpen())} />
  </RibbonGroup>
{/if}

<input
  bind:this={imageInput}
  type="file"
  accept="image/*"
  class="file-input"
  onchange={onImageFile}
/>

<RubyDialog bind:open={rubyOpen} {editor} />

<!-- The Field menu's rows, which Quick Parts shows again in its submenus. Only one menu is
     open at a time, so the command search's ids never meet twice. -->
{#snippet propertyItems()}
  {#each DOC_INFO_KINDS as kind (kind)}
    <button role="menuitem" data-cmd={`docInfo-${kind}`} onclick={() => { closeMenu(); insertDocInfo(editor, kind); }}>{docInfoLabel(kind)}</button>
  {/each}
{/snippet}
{#snippet docPropertiesItem()}
  <button role="menuitem" data-cmd="fieldDocProperties" onclick={() => { closeMenu(); openDocProperties(); }}><Icon name="pencil" size={16} />{t().fields.docProperties}</button>
{/snippet}
{#snippet fieldItems()}
  {@render propertyItems()}
  <hr />
  <button role="menuitem" data-cmd="placeholderField" onclick={() => { closeMenu(); void insertPlaceholder(editor); }}>{t().fields.placeholder}</button>
  {#if featureOn('variables')}
    <hr />
    <button role="menuitem" data-cmd="userVariables" onclick={() => { closeMenu(); openUserFieldDialog('variables'); }}>{t().userFields.variables}</button>
    <button role="menuitem" data-cmd="conditionalText" onclick={() => { closeMenu(); openUserFieldDialog('conditional'); }}>{t().userFields.conditional}</button>
    <button role="menuitem" data-cmd="hiddenParagraph" onclick={() => { closeMenu(); openUserFieldDialog('hidden'); }}>{t().userFields.hiddenParagraph}</button>
  {/if}
  <hr />
  {@render docPropertiesItem()}
{/snippet}
<!-- Word's Equation button is a π, as its Symbol button beside it is an Ω. Same
     canvas, baseline and weight as that Ω; the size is 20 rather than its 14
     because π is lowercase, so at one size its x-height reads 1.44× smaller. -->
{#snippet equationIcon()}
  <svg width="28" height="28" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <text x="8" y="12.5" font-size="20" font-weight="700" font-family="var(--font-serif, serif)" fill="currentColor" text-anchor="middle">π</text>
  </svg>
{/snippet}

<style>
  /* Left, centre and right side by side, as they sit on the page. */
  .page-aligns { display: flex; gap: 2px; padding: 0 6px 4px; }
  .page-aligns button { flex: 1; justify-content: center; }
  .rb-col {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    height: 100%;
  }

  .link-anchor { position: relative; }

  .rb-menu-wrap { position: relative; }

  .check-row { display: flex; align-items: center; gap: 6px; padding: 2px 12px 6px; white-space: nowrap; }
  .num-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 2px 12px 6px; white-space: nowrap; }
  .num-row input { width: 72px; }

  .file-input {
    position: absolute;
    width: 0;
    height: 0;
    opacity: 0;
    pointer-events: none;
  }
</style>
