<script lang="ts">
  import { OPEN_PARAGRAPH_DIALOG_EVENT } from '../../editor/extensions/paragraphStyle';
  import type { Editor } from '@tiptap/core';
  import { NodeSelection } from '@tiptap/pm/state';
  import Icon from './Icon.svelte';
  import RibbonMenu from './RibbonMenu.svelte';
  import HistoryButton from '../HistoryButton.svelte';
  import ReadGate from '../ReadGate.svelte';
  import RibbonButton from './RibbonButton.svelte';
  import RibbonGroup from './RibbonGroup.svelte';
  import HomeTab from './tabs/HomeTab.svelte';
  import InsertTab from './tabs/InsertTab.svelte';
  import LayoutTab from './tabs/LayoutTab.svelte';
  import ReferencesTab from './tabs/ReferencesTab.svelte';
  import ReviewTab from './tabs/ReviewTab.svelte';
  import ViewTab from './tabs/ViewTab.svelte';
  import TableTabs from './tabs/TableTabs.svelte';
  import HeaderFooterTab from './tabs/HeaderFooterTab.svelte';
  import FrameTabs from './tabs/FrameTabs.svelte';
  import UiLanguagePicker from '../UiLanguagePicker.svelte';
  import { OPEN_TABS_DIALOG_EVENT } from '../../editor/extensions/tabStops';
  import CommandSearch from './CommandSearch.svelte';
  import { runShortcut } from '../shortcutList';
  import type { ZoomFit } from '../../utils/zoom';
  import { clickOutside, isMenuOpen, pinPanels, toggleMenu, closeMenu, showMenu } from './menu.svelte';
  import { RIBBON_COMMANDS, TABS, actOnCommand, searchableCommands, styleCommands, tabOf, type RibbonCommand, type Tab } from './commands';
  import { contextualTabs, inTextBox } from './contextTabs';
  import { visibleStyles } from '../../styles/styleSheet';
  import { showAllStyles, styleSheet } from '../../styles/sheet.svelte';
  import { tick as settled } from 'svelte';
  import { locale, t } from '../../i18n/i18n.svelte';
  import { featureOn } from '../../features';
  import { shortcutHint } from '../../editor/shortcuts';
  import { findTextBox } from '../../editor/extensions/textBox';
  import { OPEN_FRAME_PROPERTIES_EVENT, type FrameKind } from '../frameCommands';
  import { loadRibbonCollapsed, saveRibbonCollapsed, type ThemeMode, type ViewMode } from '../../storage/theme';
  import type { StyleFamily } from '../../styles/styleSheet';
  import { DEFAULT_MARGINS, type PageMargins } from '../../storage/pageMargins';
  import type { Orientation } from '../../storage/pageOrientation';
  import type { PageFormat } from '../../storage/pageFormat';
  import type { StrokeDash } from '../../utils/shapes';
  import { DEFAULT_HF_DISTANCES, type HfDistances, type HfSet, type HfZone } from '../../storage/headerFooter';
  import { isAsianTag, numberingScripts, tagForLanguage, type DocumentLanguage } from '../../storage/documentLanguage';
  import { DEFAULT_PAGE_NUMBERING, type PageNumbering } from '../../storage/pageNumbering';
  import { EMPTY_PAGE_DECOR, type PageDecor } from '../../storage/pageDecor';
  import { DEFAULT_LINE_NUMBERING, type LineNumbering } from '../../storage/lineNumbering';
  import { aiEnabled } from '../../storage/ai.svelte';
  import { dictationAvailable } from '../../dictation/session.svelte';
  import { volatile } from '../../storage/docScope';
  import { embedded, whiteLabel } from '../../embed/mode';
  import { templateOffer } from '../../storage/hostConfig.svelte';

  let {
    editor,
    tick,
    documentName = $bindable(''),
    documentFormat = 'odt',
    dirty = false,
    showFormattingMarks = $bindable(false),
    showFieldShading = $bindable(true),
    showRuler = $bindable(true),
    splitView = $bindable(false),
    pageColumns = $bindable(1),
    viewMode = $bindable('print'),
    focusMode = $bindable(false),
    focusDim = $bindable(false),
    documentLanguage,
    documentLanguageOther,
    onLanguage,
    zoom = 100,
    onZoom,
    zoomFit = 'none',
    onZoomFit,
    onDebugDump,
    pageMargins = $bindable(DEFAULT_MARGINS),
    pageOrientation = $bindable<Orientation>('portrait'),
    pageFormat = $bindable<PageFormat>('A4'),
    extraHfSections = $bindable<HfSet[]>([]),
    hfDistances = $bindable(DEFAULT_HF_DISTANCES),
    differentFirstPage = $bindable(false),
    differentOddEven = $bindable(false),
    hyphenate = $bindable(false),
    pageRtl = $bindable(false),
    pageNumbering = $bindable(DEFAULT_PAGE_NUMBERING),
    pageDecor = $bindable(EMPTY_PAGE_DECOR),
    lineNumbering = $bindable(DEFAULT_LINE_NUMBERING),
    foldMarks = $bindable(false),
    hfActive = null,
    onManageStyles,
    onManageTableStyles,
    onNoteOptions,
    onHeadingNumbering,
    onEditZone,
    onFind,
    namePlaceholder = '',
    themeMode = 'auto',
    onSelectTheme,
    pdfBusy = false,
    hasPassword = false,
    onNew, onNewFromTemplate, onOpen, onSave, onSaveAs, vbaMacros = false, onSaveCopy, onRename, onSaveTemplate, onExportPdf, onPdfOptions, onExportText, onPrintPdf, onPrint, onAbout, onSettings, onDocProperties, onCollab, onBrowserDocuments, onVersionHistory, onProtect, onAutoCorrect, onAutoText, onInsertFile, onNewComment, onReviewSettings,
    navigatorOpen = false, onToggleNavigator,
    aiOpen = false, onToggleAi,
    recentFiles = [], onOpenRecent, onForgetRecent,
  }: {
    editor: Editor | null;
    tick: number;
    documentName?: string;
    documentFormat?: 'odt' | 'docx';
    dirty?: boolean;
    showFormattingMarks?: boolean;
    showFieldShading?: boolean;
    showRuler?: boolean;
    splitView?: boolean;
    pageColumns?: number;
    viewMode?: ViewMode;
    focusMode?: boolean;
    focusDim?: boolean;
    documentLanguage: DocumentLanguage;
    documentLanguageOther: string | null;
    onLanguage: (code: DocumentLanguage) => void;
    zoom?: number;
    onZoom?: (value: number) => void;
    zoomFit?: ZoomFit;
    onZoomFit?: (fit: ZoomFit) => void;
    onDebugDump?: () => void;
    pageMargins?: PageMargins;
    pageOrientation?: Orientation;
    pageFormat?: PageFormat;
    extraHfSections?: HfSet[];
    hfDistances?: HfDistances;
    differentFirstPage?: boolean;
    differentOddEven?: boolean;
    hyphenate?: boolean;
    pageRtl?: boolean;
    pageNumbering?: PageNumbering;
    pageDecor?: PageDecor;
    lineNumbering?: LineNumbering;
    foldMarks?: boolean;
    hfActive?: HfZone | null;
    onManageStyles?: (family: StyleFamily) => void;
    onManageTableStyles?: (family: StyleFamily) => void;
    onNoteOptions?: () => void;
    onHeadingNumbering?: () => void;
    onEditZone?: (zone: HfZone | null) => void;
    onFind?: (mode: 'find' | 'replace') => void;
    namePlaceholder?: string;
    themeMode?: ThemeMode;
    onSelectTheme?: (mode: ThemeMode) => void;
    pdfBusy?: boolean;
    onNew?: () => void;
    onNewFromTemplate?: () => void;
    onOpen?: () => void;
    onSave?: () => void;
    onSaveAs?: (kind: 'odt' | 'docx' | 'docm') => void;
    /** The document carries VBA macros: Save As offers .docm, the one format that keeps them. */
    vbaMacros?: boolean;
    onSaveCopy?: (kind: 'odt' | 'docx') => void;
    onRename?: () => void;
    onSaveTemplate?: () => void;
    recentFiles?: { id: string; name: string }[];
    onOpenRecent?: (id: string) => void;
    onForgetRecent?: () => void;
    onExportPdf?: () => void;
    onExportText?: (kind: 'txt' | 'md' | 'html' | 'rtf' | 'epub') => void;
    onPrintPdf?: () => void;
    onPdfOptions?: () => void;
    onPrint?: () => void;
    onAbout?: () => void;
    onSettings?: () => void;
    onDocProperties?: () => void;
    /** Absent where no relay serves sessions (`collab/channel.ts`). */
    onCollab?: () => void;
    onBrowserDocuments?: () => void;
    onVersionHistory?: () => void;
    onProtect?: () => void;
    hasPassword?: boolean;
    onAutoCorrect?: () => void;
    onAutoText?: () => void;
    onInsertFile?: () => void;
    onNewComment?: () => void;
    onReviewSettings?: () => void;
    navigatorOpen?: boolean;
    onToggleNavigator?: () => void;
    aiOpen?: boolean;
    onToggleAi?: () => void;
  } = $props();

  // Word opens on Home every time, so the active tab is not persisted.
  let tab = $state<Tab>('home');

  // A tab that disappears with its object hands the strip back to Home.
  let textBox = $derived.by(() => (tick >= 0 && editor ? findTextBox(editor.state) : null));
  let boxed = $derived(tick >= 0 && !!editor && inTextBox(editor));

  let frameAttrs = $derived.by<Record<string, unknown> | null>(() => {
    if (tick < 0 || !editor) return null;
    const sel = editor.state.selection;
    if (sel instanceof NodeSelection && !boxed) return sel.node.attrs;
    return textBox?.node.attrs ?? null;
  });

  let shown = $derived([...TABS, ...(tick >= 0 ? contextualTabs(editor, hfActive) : [])] as Tab[]);

  // The one contextual tab that opens itself: a zone is entered to work on the zone,
  // and the tab is the only place its fields and options are.
  $effect(() => {
    if (hfActive) tab = 'headerFooter';
  });

  $effect(() => {
    if (!shown.includes(tab)) tab = 'home';
  });

  // A double-click on a frame brings its Format tab to the front (`openFrameProperties`).
  $effect(() => {
    const open = (e: Event) => {
      e.preventDefault();
      tab = (e as CustomEvent<FrameKind>).detail === 'picture' ? 'pictureFormat' : 'shapeFormat';
      collapsed = false;
    };
    window.addEventListener(OPEN_FRAME_PROPERTIES_EVENT, open);
    return () => window.removeEventListener(OPEN_FRAME_PROPERTIES_EVENT, open);
  });

  let docNameSizerWidth = $state(0);
  const openParagraph = () => window.dispatchEvent(new Event(OPEN_PARAGRAPH_DIALOG_EVENT));
  const openTabs = () => window.dispatchEvent(new CustomEvent(OPEN_TABS_DIALOG_EVENT));

  let collapsed = $state(loadRibbonCollapsed());
  $effect(() => saveRibbonCollapsed(collapsed));

  function run(fn?: () => void) {
    closeMenu();
    fn?.();
  }

  // A hit opens its tab (or the File menu) and clicks the control itself, so the user
  // sees where the command lives and a disabled one stays disabled.
  let searchable = $derived(searchableCommands([
    ...RIBBON_COMMANDS,
    ...styleCommands(visibleStyles(styleSheet(), showAllStyles()).map((s) => s.name)),
  ], shown, { ai: aiEnabled(), volatile, embedded, dictation: dictationAvailable(), collab: !!onCollab, templates: templateOffer() }));

  const act = (id: string) => actOnCommand(document.querySelector(`.ribbon [data-cmd="${CSS.escape(id)}"]`));

  async function runCommand(c: RibbonCommand) {
    closeMenu();
    const to = tabOf(c, shown);
    if (to) {
      tab = to;
      collapsed = false;
    } else showMenu('file');
    await settled();
    if (c.via) {
      act(c.via);
      await settled();
    }
    act(c.id);
  }
  // The tab strip is one stop for Tab: arrows walk the tabs (mirrored right to left) and
  // open each, Home/End go to the ends, Tab or Down enters the open tab's controls.
  async function tabKeys(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const i = shown.indexOf(tab);
    const rtl = getComputedStyle(e.currentTarget as Element).direction === 'rtl';
    const step = e.key === 'ArrowRight' ? (rtl ? -1 : 1) : e.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0;
    let next: Tab | undefined;
    if (step) next = shown[(i + step + shown.length) % shown.length];
    else if (e.key === 'Home') next = shown[0];
    else if (e.key === 'End') next = shown[shown.length - 1];
    else if ((e.key === 'Tab' && !e.shiftKey) || e.key === 'ArrowDown') {
      collapsed = false;
      await settled();
      const first = [...document.querySelectorAll<HTMLElement>('#ribbon-panel button:not([disabled]), #ribbon-panel input:not([disabled]), #ribbon-panel select:not([disabled]), #ribbon-panel [tabindex="0"]')]
        .find((el) => !el.closest('fieldset[disabled]') && el.getClientRects().length);
      if (!first) return;
      e.preventDefault();
      first.focus();
      return;
    }
    if (!next) return;
    e.preventDefault();
    tab = next;
    await settled();
    document.getElementById(`ribbon-tab-${next}`)?.focus();
  }
  const THEME_ICON = { light: 'themeLight', dark: 'themeDark', allBlack: 'themeAllBlack', auto: 'themeAuto' } as const;
</script>

<div class="ribbon">
  <div class="ribbon-tabs" class:strip-only={collapsed} use:pinPanels>
    <div class="file-tab-wrap" use:clickOutside={'file'}>
      <button
        class="ribbon-tab-file"
        class:open={isMenuOpen('file')}
        onclick={() => toggleMenu('file')}
        aria-haspopup="menu"
        aria-expanded={isMenuOpen('file')}
      >
        {t().ribbon.tabs.file}
      </button>
      {#if isMenuOpen('file')}
        <RibbonMenu minWidth={230}>
          <!-- Embedded, the host application opens and saves; Save asks it to. -->
          {#if !embedded}
          <button data-cmd="newDocument" onclick={() => run(onNew)} disabled={!editor}>
            <Icon name="newDoc" size={16} />{t().app.newDocument}
            <span class="menu-key">{shortcutHint('newDocument')}</span>
          </button>
          {/if}
          <!-- The installation decides which templates there are, and an embedding host whether. -->
          {#if templateOffer().gallery}
          <button data-cmd="newFromTemplate" onclick={() => run(onNewFromTemplate)} disabled={!editor}>
            <Icon name="foldMarks" size={16} />{t().templates.title}
          </button>
          {#if embedded}<hr />{/if}
          {/if}
          {#if !embedded}
          <button data-cmd="open" onclick={() => run(onOpen)} disabled={!editor}>
            <Icon name="folder" size={16} />{t().app.open}
            <span class="menu-key">{shortcutHint('open')}</span>
          </button>
          <!-- Nothing is kept when autosave is off, so there is no list to open. -->
          {#if !volatile}
            <button data-cmd="browserDocuments" onclick={() => run(onBrowserDocuments)}>
              <Icon name="folder" size={16} />{t().browserDocs.title}
            </button>
            {#if featureOn('versionHistory')}
            <button data-cmd="versionHistory" onclick={() => run(onVersionHistory)}>
              <Icon name="folder" size={16} />{t().browserDocs.versionsTitle}
            </button>
            {/if}
          {/if}
          <hr />
          {/if}
          <button data-cmd="save" onclick={() => run(onSave)} disabled={!editor || pdfBusy}>
            <Icon name="save" size={16} />{t().app.save}
            <span class="menu-key">{shortcutHint('save')}</span>
          </button>
          {#if !embedded}
          <button data-cmd="saveAsOdt" onclick={() => run(() => onSaveAs?.('odt'))} disabled={!editor || pdfBusy}>
            <Icon name="save" size={16} />{t().ribbon.saveAs} (.odt)
            {#if documentFormat !== 'docx'}<span class="menu-key">{shortcutHint('saveAs')}</span>{/if}
          </button>
          <button data-cmd="saveAsDocx" onclick={() => run(() => onSaveAs?.('docx'))} disabled={!editor || pdfBusy}>
            <Icon name="save" size={16} />{t().ribbon.saveAs} (.docx)
            {#if documentFormat === 'docx'}<span class="menu-key">{shortcutHint('saveAs')}</span>{/if}
          </button>
          {#if vbaMacros}
            <button data-cmd="saveAsDocm" onclick={() => run(() => onSaveAs?.('docm'))} disabled={!editor || pdfBusy}>
              <Icon name="save" size={16} />{t().ribbon.saveAs} (.docm)
            </button>
          {/if}
          <button data-cmd="saveCopyOdt" onclick={() => run(() => onSaveCopy?.('odt'))} disabled={!editor || pdfBusy}>
            <Icon name="save" size={16} />{t().ribbon.saveCopy} (.odt)
          </button>
          <button data-cmd="saveCopyDocx" onclick={() => run(() => onSaveCopy?.('docx'))} disabled={!editor || pdfBusy}>
            <Icon name="save" size={16} />{t().ribbon.saveCopy} (.docx)
          </button>
          {/if}
          <hr />
          <button data-cmd="rasterPdf" onclick={() => run(onExportPdf)} disabled={pdfBusy}>
            <Icon name="export" size={16} />{pdfBusy ? t().app.exporting : t().app.rasterPdf}
            <span class="menu-sub">{t().app.rasterHint}</span>
          </button>
          <button data-cmd="vectorPdf" onclick={() => run(onPrintPdf)}>
            <Icon name="export" size={16} />{t().app.vectorPdf}
            <span class="menu-sub">{t().app.vectorHint}</span>
          </button>
          <button data-cmd="pdfOptions" onclick={() => run(onPdfOptions)} disabled={!editor || pdfBusy}>
            <Icon name="export" size={16} />{t().app.pdfOptions}
          </button>
          {#if featureOn('textFiles')}
          <button data-cmd="exportText" onclick={() => run(() => onExportText?.('txt'))} disabled={!editor}>
            <Icon name="export" size={16} />{t().app.exportText}
          </button>
          <button data-cmd="exportMarkdown" onclick={() => run(() => onExportText?.('md'))} disabled={!editor}>
            <Icon name="export" size={16} />{t().app.exportMarkdown}
          </button>
          <button data-cmd="exportHtml" onclick={() => run(() => onExportText?.('html'))} disabled={!editor}>
            <Icon name="export" size={16} />{t().app.exportHtml}
          </button>
          {/if}
          {#if featureOn('exportFormats')}
          <button data-cmd="exportRtf" onclick={() => run(() => onExportText?.('rtf'))} disabled={!editor}>
            <Icon name="export" size={16} />{t().app.exportRtf}
          </button>
          <button data-cmd="exportEpub" onclick={() => run(() => onExportText?.('epub'))} disabled={!editor}>
            <Icon name="export" size={16} />{t().app.exportEpub}
          </button>
          {/if}
          {#if templateOffer().save}
          <button data-cmd="saveTemplate" onclick={() => run(onSaveTemplate)}>
            <Icon name="export" size={16} />{t().app.template}
            <span class="menu-sub">{t().app.templateHint}</span>
          </button>
          {/if}
          {#if recentFiles.length}
            <hr />
            {#each recentFiles as f (f.id)}
              <button onclick={() => { closeMenu(); onOpenRecent?.(f.id); }}>
                <Icon name="folder" size={16} /><bdi>{f.name}</bdi>
              </button>
            {/each}
            <button onclick={() => run(onForgetRecent)}>
              <span class="menu-sub">{t().app.clearRecentFiles}</span>
            </button>
          {/if}
          <hr />
          <button data-cmd="print" onclick={() => run(onPrint)} disabled={!editor || pdfBusy}>
            <Icon name="print" size={16} />{t().app.print}
            <span class="menu-key">{shortcutHint('print')}</span>
          </button>
          <button data-cmd="protect" onclick={() => run(onProtect)}>
            <Icon name="lock" size={16} />{t().password.menu}
            {#if hasPassword}<span class="menu-key">{t().password.menuOn}</span>{/if}
          </button>
          <ReadGate><button data-cmd="docProperties" onclick={() => run(onDocProperties)}>
            <Icon name="info" size={16} />{t().docProps.title}
          </button></ReadGate>
          {#if onCollab}
            <button data-cmd="collab" onclick={() => run(onCollab)}>
              <Icon name="people" size={16} />{t().collab.menu}
            </button>
          {/if}
          <button data-cmd="shortcutsHelp" onclick={() => run(() => runShortcut('shortcutsHelp'))}>
            <Icon name="settings" size={16} />{t().keys.helpMenu}
            <span class="menu-key">{shortcutHint('shortcutsHelp')}</span>
          </button>
          <button data-cmd="about" onclick={() => run(onAbout)}>
            <Icon name="info" size={16} />{t().about.label}
          </button>
        </RibbonMenu>
      {/if}
    </div>

    <button class="qa-btn" onclick={onSave} disabled={!editor || pdfBusy} title={`${t().app.save} (${shortcutHint('save')})`}>
      <Icon name="save" size={16} />
    </button>
    <ReadGate>
      <HistoryButton {editor} {tick} direction="undo" />
      <HistoryButton {editor} {tick} direction="redo" />
    </ReadGate>
    <span class="qa-sep"></span>

    <div class="ribbon-tablist" role="tablist" aria-label={t().keys.ribbonTabs} tabindex="-1" onkeydown={tabKeys}>
    {#each shown as id}
      <button
        class="ribbon-tab"
        role="tab"
        id="ribbon-tab-{id}"
        aria-selected={tab === id}
        aria-controls="ribbon-panel"
        tabindex={tab === id ? 0 : -1}
        data-tab={id}
        class:active={tab === id}
        class:contextual={!(TABS as readonly string[]).includes(id)}
        onclick={() => { tab = id; collapsed = false; }}
      >
        {t().ribbon.tabs[id]}
      </button>
    {/each}
    </div>

    <span class="ribbon-tabs-spacer"></span>

    <CommandSearch commands={searchable} onRun={runCommand} onCancel={() => editor?.commands.focus()} />

    <div class="doc-name" dir="ltr">
      <span class="doc-name-sizer" aria-hidden="true" bind:clientWidth={docNameSizerWidth}>{documentName || namePlaceholder}</span>
      <input
        class="doc-name-input"
        type="text"
        style="width: {docNameSizerWidth + 14}px"
        bind:value={documentName}
        readonly={embedded}
        placeholder={namePlaceholder}
        title={t().app.documentName}
        onkeydown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
        onblur={() => (onRename ? onRename() : (documentName = documentName.trim()))}
      />
      <span class="doc-name-ext">.{documentFormat}</span>
    </div>
    <!-- Beside the name, not inside it: the name box is capped at 16rem, and the
         label would take that width off the name itself. -->
    {#if dirty}<span class="doc-dirty">• {t().app.unsavedChanges}</span>{/if}

    {#if onCollab}
      <button class="rb-share" data-cmd="share" onclick={() => run(onCollab)} title={t().collab.shareTitle} aria-label={t().collab.share}>
        <Icon name="people" size={16} /><span class="rb-share-label">{t().collab.share}</span>
      </button>
    {/if}

    <!-- Word puts this chevron in the band's corner. It rides the strip so the band
         keeps its full width: a flex row can only reserve a column, never a corner. -->
    <button
      class="qa-btn rb-collapse"
      class:rb-collapse-up={!collapsed}
      onclick={() => (collapsed = !collapsed)}
      title={collapsed ? t().ribbon.expand : t().ribbon.collapse}
      aria-label={collapsed ? t().ribbon.expand : t().ribbon.collapse}
      aria-expanded={!collapsed}
    >
      <Icon name="chevronDown" size={16} />
    </button>

    <div class="appearance-wrap" use:clickOutside={'appearance'}>
      <button
        class="qa-btn"
        class:open={isMenuOpen('appearance')}
        onclick={() => toggleMenu('appearance')}
        title={t().appearance.title}
        aria-haspopup="menu"
        aria-expanded={isMenuOpen('appearance')}
      >
        <Icon name={THEME_ICON[themeMode]} size={16} />
      </button>
      {#if isMenuOpen('appearance')}
        <RibbonMenu align="right" minWidth={220} heading={t().appearance.title}>
          {#each (['light', 'dark', 'allBlack', 'auto'] as const) as m}
            <button class:selected={themeMode === m} onclick={() => { onSelectTheme?.(m); closeMenu(); }}>
              {t().appearance[m]}
              {#if m === 'allBlack'}<span class="menu-sub">{t().appearance.allBlackHint}</span>{/if}
            </button>
          {/each}
        </RibbonMenu>
      {/if}
    </div>

    <button class="qa-btn" onclick={() => run(onSettings)} title={t().settings.title} aria-label={t().settings.title}>
      <Icon name="settings" size={16} />
    </button>

    <UiLanguagePicker />

    {#if !whiteLabel}
    <button class="rb-logo-btn" onclick={() => run(onAbout)} title={t().about.label} aria-label={t().about.label}>
      <img src="favicon.svg" alt="" aria-hidden="true" />
    </button>
    {/if}
  </div>

  {#if !collapsed}
  <div class="ribbon-body" id="ribbon-panel" role="tabpanel" aria-labelledby="ribbon-tab-{tab}" use:pinPanels>
    {#if tab === 'home'}
      <HomeTab {editor} {tick} asianDocument={isAsianTag(tagForLanguage(documentLanguage) ?? '') || isAsianTag(locale())} scripts={numberingScripts(documentLanguage, documentLanguageOther, locale())} bind:showFormattingMarks {onManageStyles} {onFind} onParagraphDialog={openParagraph} />
    {:else if tab === 'insert'}
      <InsertTab {editor} {tick} {hfActive} {pageMargins} {pageOrientation} {pageFormat} bind:hfDistances bind:differentFirstPage bind:differentOddEven {onEditZone} {onManageTableStyles} {onAutoText} {onInsertFile} />
    {:else if tab === 'layout'}
      <LayoutTab {editor} {tick} {hfActive} bind:pageMargins bind:pageOrientation bind:pageFormat bind:extraHfSections bind:hyphenate bind:pageRtl bind:pageNumbering bind:pageDecor bind:lineNumbering bind:foldMarks onParagraphDialog={openParagraph} />
    {:else if tab === 'references'}
      <ReferencesTab {editor} {tick} {hfActive} {onNoteOptions} {onHeadingNumbering} />
    {:else if tab === 'review'}
      <ReviewTab {editor} {tick} {documentLanguage} {documentLanguageOther} {onLanguage} {onAutoCorrect} {onNewComment} {onReviewSettings} />
    {:else if tab === 'view'}
      <ViewTab {editor} {tick} bind:showRuler bind:showFormattingMarks bind:showFieldShading bind:splitView bind:pageColumns bind:viewMode bind:focusMode bind:focusDim {zoom} {onZoom} {zoomFit} {onZoomFit} {onDebugDump} {navigatorOpen} {onToggleNavigator} />
    {:else if tab === 'headerFooter'}
      <HeaderFooterTab {editor} {hfActive} bind:hfDistances bind:differentFirstPage bind:differentOddEven {onEditZone} onTabsDialog={openTabs} />
    {:else if tab === 'tableDesign' || tab === 'tableLayout'}
      <TableTabs {editor} {tick} which={tab === 'tableDesign' ? 'design' : 'layout'} />
    {:else if tab === 'pictureFormat' || tab === 'shapeFormat'}
      <FrameTabs
        {editor}
        {tick}
        which={tab === 'pictureFormat' ? 'picture' : 'shape'}
        wrap={(frameAttrs?.wrap ?? 'inline') as never}
        wrapDist={frameAttrs?.wrapDist}
        inFront={frameAttrs?.inFront === true}
        alt={(frameAttrs?.alt ?? '') as string}
        shapeKind={frameAttrs?.shapeKind as never}
        fillColor={frameAttrs?.fillColor as string | null}
        strokeColor={frameAttrs?.strokeColor as string | null}
        strokeWidthPt={frameAttrs?.strokeWidthPt as number}
        strokeDash={frameAttrs?.strokeDash as StrokeDash | null}
        textVertical={frameAttrs?.textVertical === 'up' ? 'up' : frameAttrs?.textVertical === true}
        textVAlign={frameAttrs?.textVAlign as never}
        width={(frameAttrs?.width ?? null) as number | null}
        height={(frameAttrs?.height ?? null) as number | null}
        rotation={(frameAttrs?.rotation ?? 0) as number}
      />
    {/if}
    <!-- The assistant on every tab, at the right end; gone while it is switched off. -->
    {#if aiEnabled()}
      <div class="rb-ai">
        <div class="ribbon-sep"></div>
        <RibbonGroup label={t().ai.group}>
          <RibbonButton variant="big" icon="sparkle" cmd="aiPane" label={t().ai.chat} title={t().ai.chatTitle} active={aiOpen} onclick={() => onToggleAi?.()} />
        </RibbonGroup>
      </div>
    {/if}
  </div>
  {/if}
</div>

<style>
  /* Word's palette reaches the reused pickers (ColorPicker, HistoryButton, the
     table pickers …) by remapping the app's own tokens here: custom properties
     inherit, so those components adopt the ribbon's look with no edits, and the
     modern toolbar keeps the themed set. */
  .ribbon {
    --color-surface: var(--w-surface);
    --color-toolbar-bg: var(--w-chrome);
    --color-border: var(--w-border);
    --color-text: var(--w-text);
    --color-text-muted: var(--w-text-dim);
    /* Those pickers paint --color-primary as a surface under white far more than
       as text, so it takes the fill accent. */
    --color-primary: var(--w-accent-fill);
    --color-btn-hover: var(--w-hover);
    --font-sans: var(--w-font);
    --radius: 3px;
    --toolbar-btn-size: 30px;

    flex-shrink: 0;
    background: var(--w-chrome);
    border-bottom: 1px solid var(--w-border-strong);
    font-family: var(--w-font);
    color: var(--w-text);
    user-select: none;
  }

  /* Points down to bring the band back, up to send it away. */
  .rb-collapse :global(svg) { transition: transform 0.12s ease; }
  .rb-collapse-up :global(svg) { transform: rotate(180deg); }

  /* Those pickers frame their trigger for the modern toolbar's tinted island. A
     ribbon row is borderless icon buttons, so the frame comes off and the hover
     tint takes over — same 30px box as .rb-icon, so a row reads as one strip. */
  .ribbon :global(.color-split) {
    border-color: transparent;
    background: none;
  }

  .ribbon :global(.color-split:hover) {
    border-color: transparent;
    background: var(--w-hover);
  }

  .ribbon :global(.color-main) {
    min-width: 28px;
    padding: 0 4px;
  }

  .ribbon :global(.color-chevron) {
    width: 13px;
    border-inline-start: none;
    color: var(--w-text-dim);
  }

  .ribbon :global(.color-chevron:hover) { background: var(--w-pressed); }

  .ribbon :global(.bp-trigger) { height: 30px; }

  /* Scrolls sideways once the tabs, the name and the chrome buttons stop fitting.
     Its menus are pinned `position: fixed` (`anchored`, `pinPanels`), so the scroll
     container does not clip them. */
  .ribbon-tabs {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 3px 10px 2.5px;
    margin-bottom: -2.5px;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .ribbon-tabs > :global(*) { flex-shrink: 0; }
  .ribbon-tablist { display: contents; }

  /* The active tab's underline hangs below its box, onto the band: the padding keeps
     it inside the scroller, the negative margin lays it over the band's top edge.
     Collapsed there is no band, so the strip keeps the room. */
  .ribbon-tabs.strip-only { padding-bottom: 5px; margin-bottom: 0; }

  /* The tabs sit in a display: contents list, so the rule above does not reach them:
     a squeezed strip scrolls rather than wrapping a two-word label onto a second line. */
  .ribbon-tab {
    position: relative;
    flex-shrink: 0;
    white-space: nowrap;
    border: none;
    background: none;
    padding: 5px 9px;
    border-radius: 4px 4px 0 0;
    color: var(--w-text);
    font-family: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .ribbon-tab:hover { color: var(--w-accent); }

  /* Word tints a contextual tab so it reads as belonging to the selected object
     rather than to the document. Ours takes the logo's second colour, so the pair
     appears where the two tab kinds sit side by side. */
  .ribbon-tab.contextual { color: var(--w-contextual); }
  .ribbon-tab.contextual::before {
    content: '';
    position: absolute;
    inset: 2px 4px auto;
    height: 2px;
    border-radius: 1px;
    background: var(--brand-clay);
  }
  .ribbon-tab.active { color: var(--w-accent); }

  /* Word's underline is inset from the tab's edges, not full width. */
  .ribbon-tab.active::after {
    content: '';
    position: absolute;
    left: 13px;
    right: 13px;
    bottom: -2.5px;
    height: 2.5px;
    border-radius: 1px;
    background: var(--w-accent);
  }

  .file-tab-wrap {
    position: relative;
  }

  /* The one place the accent is a surface rather than a line, so it has its own
     token: the accent that reads on the chrome is too light to carry white. */
  .rb-logo-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    margin-inline-start: 6px;
    padding: 0;
    border: none;
    background: none;
    border-radius: 4px;
    cursor: pointer;
  }
  .rb-logo-btn:hover { background: var(--w-hover); }
  .rb-logo-btn img { height: 22px; width: auto; display: block; }

  .ribbon-tab-file {
    border: none;
    background: var(--w-accent-fill);
    color: #fff;
    border-radius: 4px;
    padding: 5px 14px;
    margin-inline-end: 6px;
    font-family: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .ribbon-tab-file:hover,
  .ribbon-tab-file.open { background: var(--w-accent-fill-open); }

  .qa-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 26px;
    border: none;
    background: none;
    border-radius: 4px;
    color: var(--w-text);
    cursor: pointer;
  }

  .qa-btn:hover:not(:disabled),
  .qa-btn.open { background: var(--w-hover); }
  .qa-btn:disabled { color: var(--w-text-tertiary); cursor: default; }

  .qa-sep {
    width: 1px;
    height: 16px;
    margin: 0 6px;
    background: var(--w-border-strong);
  }

  .ribbon-tabs-spacer { flex: 1; }

  /* Filled, the strip's one call to action; its own hover outranks the plain button's. */
  .rb-share {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 26px;
    margin-inline: 6px 2px;
    padding: 0 12px;
    border: none;
    border-radius: 13px;
    background: var(--w-accent-fill);
    color: #fff;
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }
  .rb-share:hover { background: var(--w-accent-fill-open); color: #fff; }
  .rb-share:focus-visible { outline: 2px solid var(--w-accent); outline-offset: 2px; }
  @media (max-width: 900px) {
    .rb-share { width: 26px; padding: 0; justify-content: center; }
    .rb-share-label { display: none; }
  }

  .appearance-wrap { position: relative; }

  /* The name field grows with its text: the sizer mirrors the value and lends the
     input its width. */
  /* Anchors the hidden sizer here: placed against the page, it widened a phone's
     layout viewport and pushed centred dialogs off screen. */
  .doc-name {
    position: relative;
    display: inline-flex;
    align-items: center;
    color: var(--w-text-dim);
    font-size: 12px;
  }

  .doc-name-sizer {
    position: absolute;
    visibility: hidden;
    white-space: pre;
    font-size: 12px;
    font-family: inherit;
  }

  .doc-name-input {
    min-width: 2rem;
    max-width: 16rem;
    border: 1px solid transparent;
    border-radius: 3px;
    padding: 2px 4px;
    background: none;
    color: var(--w-text-dim);
    font: inherit;
    font-size: 12px;
    text-align: right;
    text-overflow: ellipsis;
  }

  .doc-name-input:hover { border-color: var(--w-border-strong); }
  .doc-name-input:focus { outline: none; border-color: var(--w-accent); color: var(--w-text); }

  .doc-name-ext { margin-right: 6px; }
  /* The name box reads left to right in any interface, so its gap to the next item
     goes on its outer side when that item lies to its left. */
  :global(html[dir='rtl']) .doc-name { margin-left: 6px; }
  :global(html[dir='rtl']) .doc-name-ext { margin-right: 0; }
  .doc-dirty { margin-block: 0; margin-inline: -4px 6px; white-space: nowrap; font-size: 11px; color: var(--w-text-dim); }

  .ribbon-body {
    display: flex;
    align-items: stretch;
    height: var(--w-ribbon-h);
    padding: 3px 10px;
    /* Fixed height, scroll instead of Word's responsive group collapsing — the
       scrollbar is hidden so the band stays clean. */
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
  }

  .ribbon-body::-webkit-scrollbar { display: none; }
  .rb-ai { display: flex; margin-inline-start: auto; }
</style>
