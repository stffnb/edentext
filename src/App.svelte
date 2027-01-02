<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { onRestored, prefs, tabPrefs } from './lib/storage/prefs';
  import ReadGate from './lib/components/ReadGate.svelte';
  import { flushSync, onMount, tick as domUpdated, untrack } from 'svelte';
  import { cubicOut } from 'svelte/easing';
  import type { Content, Editor } from '@tiptap/core';
  import { EditorState, Selection, type Transaction } from '@tiptap/pm/state';
  import { StateStep, watchState, noteState, rebaseStates, shareZoneValues, takeStateSteps, flushPending, holdStates } from './lib/editor/extensions/stateHistory';
  import EditorComponent from './lib/components/Editor.svelte';
  import Toolbar from './lib/components/Toolbar.svelte';
  import ToolbarExpanded from './lib/components/ToolbarExpanded.svelte';
  import Ribbon from './lib/components/ribbon/Ribbon.svelte';
  import EventDialogs from './lib/components/EventDialogs.svelte';
  import SaveNotice from './lib/components/SaveNotice.svelte';
  import type { SignatureInfo } from './lib/import/signatures';
  import { formatLosses, unnamedLosses, type FormatLoss, type UnkeptPart } from './lib/export/formatLosses';
  import CommandSearch from './lib/components/ribbon/CommandSearch.svelte';
  import Icon from './lib/components/ribbon/Icon.svelte';
  import { viewModeIcon, viewModeLabel, viewModeTitle } from './lib/components/ribbon/viewModes';
  import { PHONE_VIEW } from './lib/utils/phone';
  import { backToPlace, keepPlace, keptCaret } from './lib/editor/lastPlace';
  import { backCloses, startBackButton } from './lib/utils/backButton.svelte';
  import { coverPanes, panesCover } from './lib/components/paneCover.svelte';
  import { EDIT_REFUSED_EVENT, editsHeld, reading, refusesEdit, setViewOnly } from './lib/collab/reading.svelte';
  import { featureOn } from './lib/features';
  import { RIBBON_COMMANDS, TABS, actOnCommand, searchableCommands, styleCommands, tabOf, type RibbonCommand, type Tab } from './lib/components/ribbon/commands';
  import { contextualTabs } from './lib/components/ribbon/contextTabs';
  import { closeMenu, openMenu, popover } from './lib/components/ribbon/menu.svelte';
  import { ISLAND_PLACE, RIBBON_ONLY, categoryOf, isCategory, islandVia, type Category } from './lib/components/toolbar/island';
  import FindReplaceBar from './lib/components/FindReplaceBar.svelte';
  import { stepSearch } from './lib/editor/zoneSearch';
  import { clearZoneLanguages } from './lib/editor/zoneReview';
  import type { TiptapNode } from 'odf-kit';
  import { exportPdf, printPdf, printRaster } from './lib/export/pdf';
  import { supportsFsAccess, saveDocument, openOdt, allowWrite, protect, mimeOf } from './lib/export/saveFile';
  import { desktopPrint, desktopPrintToPdf, inDesktopApp, takeOpenedFile, type DesktopPrintOptions } from './lib/storage/desktopFiles';
  import { IDB_SRC, imageKey, lackedKeys, mapSrcs, restoreImages, showWaitingWith, srcsSwapped, storedImagesOf, untilHeld, withHeldImages } from './lib/storage/imageStore';
  import { loadRecentFiles, rememberRecentFile, readRecentFile, forgetRecentFile, forgetRecentFiles, pruneRecentFiles, getHandle, type RecentFile } from './lib/storage/recentFiles';
  import { isProtected, decryptPackage, WRONG_PASSWORD } from './lib/crypto/protect';
  import { convertUnsupportedImages } from './lib/import/imageFormats';
  import { repairContent, repairZones } from './lib/import/repairContent';
  import en from './lib/i18n/locales/en';
  import { PASTE_NOTICE_EVENT, dropOrphanPictures, holdsPictureSquare, withoutPictureSquares } from './lib/editor/paste';
  import { blockPages, fieldsDue, getPageBreakDebug, isLayingOut, isPaginating, pageOfPos, PAGES_WANTED } from './lib/editor/extensions/pageBreaks';
  import { RECORDING, UNRECORDED, settledDoc } from './lib/editor/extensions/trackChanges';
  import { getColumnsFlowDebug } from './lib/editor/extensions/columnsFlow';
  import { getTextBoxDebug, withRenderedBoxHeights } from './lib/editor/extensions/textBox';
  import { isCropping, withFloatOffsets } from './lib/editor/extensions/image';
  import { getTableCellDebug } from './lib/editor/extensions/tableCellAlign';
  import { getFrameDebug, renumberCaptions } from './lib/editor/extensions/caption';
  import { getColorDebug } from './lib/utils/colorDebug';
  import { CHUNK_FAILURE, reportLoadFailure } from './lib/utils/loadFailure';
  import { splashShown, holdSplash } from './lib/utils/splash';
  import { afterFonts } from './lib/utils/warmUp';
  import { historySteps, resetHistoryLog } from './lib/utils/historyLog.svelte';
  import { fitFrames, type PaperSetup } from './lib/editor/fitFrames';
  import { undoBackend } from './lib/editor/undo';
  import { countText, type TextStats } from './lib/utils/wordCount';
  import { ensureUserName, shownStats, toggleRecordChanges } from './lib/components/reviewItems';
  import type { Node as PmNode } from 'prosemirror-model';
  import { clampZoom, wheelZoomFactor, MIN_ZOOM, MAX_ZOOM, type ZoomFit } from './lib/utils/zoom';
  import { loadTheme, saveTheme, applyTheme, loadToolbarExpanded, saveToolbarExpanded, loadToolbarCategory, saveToolbarCategory, loadChromeMode, saveChromeMode, loadFormattingMarks, saveFormattingMarks, loadFieldShading, saveFieldShading, loadPageLabels, savePageLabels, loadRuler, saveRuler, rulerStored, themeStored, loadSplitView, saveSplitView, loadPageColumns, savePageColumns, loadViewMode, saveViewMode, loadPhoneZoom, savePhoneZoom, loadFocusDim, saveFocusDim, type ViewMode, ACCENTS, parseAccentHex, applyAccent, loadAccent, type Accent, type ThemeMode, type ChromeMode, modernChromeAvailable } from './lib/storage/theme';
  import { fitMargins } from './lib/storage/pageMargins';
  import { applyTabIntervalVar } from './lib/storage/tabInterval';
  import { pageDimsCm } from './lib/storage/pageFormat';
  import { layout, switchLines, layoutValues, setLayout, resetLayout, adoptLayout, firstSectionOwn, documentLook, persistLayout } from './lib/storage/pageLayout.svelte';
  import { defaultPageRtl } from './lib/storage/writingMode';
  import { dropOwn } from './lib/storage/sectionLook';
  import { withDocumentMarks } from './lib/storage/pageMarks';
  import { setStyleSheet, showAllStyles, styleSheet } from './lib/styles/sheet.svelte';
  import { noteSettings, setNoteSettings } from './lib/storage/notes.svelte';
  import { OPEN_COMPARE_EVENT, OPEN_RECORD_LOCK_EVENT, recordChanges, recordLock, setRecordChanges, setRecordLock } from './lib/storage/trackChanges.svelte';
  import { OPEN_RESTRICT_EDITING_EVENT, editRestriction, hasPassword, modeInForce, restrictionMode, setEditRestriction, type RestrictKind } from './lib/storage/editRestriction.svelte';
  import { RESTRICTION_BYPASS, stepToControl } from './lib/editor/extensions/editRestriction';
  import RestrictEditingDialog from './lib/components/RestrictEditingDialog.svelte';
  import { DEFAULT_NOTE_SETTINGS, type NoteSettings } from './lib/storage/noteSettings';
  import { mergeStoredSheet, setFontClasses, visibleStyles, type StyleFamily, type StyleSheet } from './lib/styles/styleSheet';
  import type { SectionPart } from './lib/editor/extensions/sectionMerge';
  import { applySetup, applySetupSpan, arrangeSections, mergeSection, sectionCount, setupOf, withSection, withSectionProps, zoneSteps, type DocSetup, type FirstSection } from './lib/components/sectionSetup';
  import { pageSetup } from './lib/components/pageSetupScope.svelte';
  import { loadHfDoc, saveHfDoc, hfIsEmpty, pickHfFrames, spreadMargins, zonesInPlay, HF_ZONE_KEYS, EMPTY_HF_SET, loadExtraHfSections, saveExtraHfSections, linkZones, withUids, type HfDoc, type HfZone, type HfSet, type HfZoneKey, type HfDistances } from './lib/storage/headerFooter';
  import { loadDocName, saveDocName, loadDocFormat, saveDocFormat, stripOdtExtension, docNameOfFile, sanitizeNameForFile, deriveFilename, loadDocProtected, saveDocProtected, loadDocUnsaved, saveDocUnsaved, loadDocFile, saveDocFile, type DocumentFormat } from './lib/storage/documentName';
  import { docInfoName } from './lib/components/toolbar/docInfoLabel';
  import { DOC_INFO_EMPTY_EVENT, OPEN_DOC_PROPERTIES_EVENT, setDocInfo, type DocInfoKind } from './lib/editor/extensions/docInfoField';
  import { OPEN_CONDITIONAL_TEXT_EVENT, OPEN_HIDDEN_PARAGRAPH_EVENT, OPEN_VARIABLES_EVENT, setVariables, type UserVariable } from './lib/editor/extensions/userFields';
  import { mailMerge, setMergeSource } from './lib/storage/mailMerge.svelte';
  import { EDIT_FIELD_EVENT, type EditFieldDetail } from './lib/editor/extensions/fieldEdit';
  import { loadDocProperties, saveDocProperties, EMPTY_DOC_PROPERTIES, type DocProperties } from './lib/storage/docProperties';
  import { authorName, userName, setUserName } from './lib/storage/userName.svelte';
  import { uiScale } from './lib/storage/uiScale.svelte';
  import { embedded, collabKey, hostStart } from './lib/embed/mode';
  import { editorModule, type ModuleHost } from './lib/modules';
  import { modulePaneOpen, setModulePaneOpen } from './lib/modules/pane.svelte';
  import CollabDialog, { type CollabNotice } from './lib/components/CollabDialog.svelte';
  import CollabPeople from './lib/components/CollabPeople.svelte';
  import CollabNews from './lib/components/CollabNews.svelte';
  import { goToMention, unseenMentions } from './lib/collab/mentions.svelte';
  import { zoneHolder } from './lib/collab/zones.svelte';
  import { keepReplacedCopy, takeOpening, unload, type Opening } from './lib/collab/leave';
  import { SHELVED, TEMPLATES } from './lib/templates/registry';
  import { collabRelay, collabServing, collabView, joinCollab, leaveCollab, probeRelay, startCollab, type SessionApp } from './lib/collab/appSession.svelte';
  import { startBridge, notify, type EmbedSettings, type ExportFormat } from './lib/embed/bridge';
  import { printMarkup } from './lib/storage/printMarkup.svelte';
  import { commentsInMargin, commentsInPane, changesInPane, listMarkup, setNoMargin, markupAttrs, markupView, printingLayout, printView, setPrintingLayout, setShowChanges, setShowComments, showComments } from './lib/storage/markup.svelte';
  import { NO_LANGUAGE, defaultDocumentLanguage, isAsianTag, loadDocumentLanguage, numberingScripts, loadDocumentLanguageOther, pickDocumentLanguage, saveDocumentLanguage, saveDocumentLanguageOther, loadDocumentLanguageTag, saveDocumentLanguageTag, exportLanguageOf, tagForLanguage, westernCode, spellAltCode, type DocumentLanguage } from './lib/storage/documentLanguage';
  import { setTableLanguage } from './lib/storage/tableOptions.svelte';
  import { spellController } from './lib/spell/controller';
  import { hostGrammarChanged, setGrammarLanguage } from './lib/spell/grammar.svelte';
  import LanguagePicker from './lib/components/LanguagePicker.svelte';
  import BusyIndicator, { type BusyTask } from './lib/components/BusyIndicator.svelte';
  import GrammarToggle from './lib/components/GrammarToggle.svelte';
  import UiLanguagePicker from './lib/components/UiLanguagePicker.svelte';
  import AboutDialog from './lib/components/AboutDialog.svelte';
  import { askText } from './lib/components/PromptDialog.svelte';
  import { bindRegionKeys } from './lib/components/regions';
  import { RUN_SHORTCUT_EVENT, runShortcut } from './lib/components/shortcutList';
  import PoweredBy from './lib/components/PoweredBy.svelte';
  import SettingsDialog, { type Section as SettingsSection } from './lib/components/SettingsDialog.svelte';
  import TemplateGalleryDialog from './lib/components/TemplateGalleryDialog.svelte';
  import type { TemplateData, TemplateEntry } from './lib/templates/types';
  import DocPropertiesDialog from './lib/components/DocPropertiesDialog.svelte';
  import VariablesDialog from './lib/components/VariablesDialog.svelte';
  import ConditionalTextDialog from './lib/components/ConditionalTextDialog.svelte';
  import LabelsDialog from './lib/components/LabelsDialog.svelte';
  import PdfExportDialog, { type PdfChoice } from './lib/components/PdfExportDialog.svelte';
  import PrintPreviewDialog from './lib/components/PrintPreviewDialog.svelte';
  import { DEFAULT_PRINT, type PrintSettings } from './lib/export/printLayout';
  import BrowserDocumentsDialog from './lib/components/BrowserDocumentsDialog.svelte';
  import VersionHistoryDialog from './lib/components/VersionHistoryDialog.svelte';
  import ResumeCard from './lib/components/ResumeCard.svelte';
  import { volatile, docKey, documentReplaced, listDocuments, storedDocument, type BrowserDocument } from './lib/storage/docScope';
  import PasswordDialog from './lib/components/PasswordDialog.svelte';
  import PromptDialog from './lib/components/PromptDialog.svelte';
  import { askComposer } from './lib/components/CommentComposer.svelte';
  import { draftPlace, keepCommentTexts, setDraftPlace } from './lib/storage/commentDrafts.svelte';
  import CommentsPane from './lib/components/CommentsPane.svelte';
  import ChatPane from './lib/components/ChatPane.svelte';
  import { chatMentions, chatOpen, chatUnread, setChatOpen } from './lib/collab/chat.svelte';
  import { collabSettings } from './lib/storage/collab.svelte';
  import { statusStrip } from './lib/components/statusStrip';
  import RevisionsPane from './lib/components/RevisionsPane.svelte';
  import AccessibilityPane from './lib/components/AccessibilityPane.svelte';
  import { readabilityRows } from './lib/components/readabilityRows';
  import { accessibilityOpen, setAccessibilityOpen } from './lib/components/accessibilityCheck.svelte';
  import AltTextPane from './lib/components/AltTextPane.svelte';
  import TextLibraryPane from './lib/components/TextLibraryPane.svelte';
  import { setTextLibraryOpen, textLibraryOpen } from './lib/storage/textLibrary.svelte';
  import ClipboardPane from './lib/components/ClipboardPane.svelte';
  import { clipboardPaneOpen, setClipboardPaneOpen } from './lib/editor/clipboardHistory.svelte';
  import { altTextOpen, setAltTextOpen } from './lib/components/altTextState.svelte';
  import ConnectorLayer from './lib/components/ConnectorLayer.svelte';
  import NavigatorPane from './lib/components/NavigatorPane.svelte';
  import type { PageBox } from './lib/utils/pageStrip';
  import AiPane, { askAi, resetAiChat } from './lib/components/AiPane.svelte';
  import { embedHostSettled, hostDefaults, pickText, setEmbedHostConfig, templateOffer, viewOnly, type HostTemplate } from './lib/storage/hostConfig.svelte';
  import { loadAppLanguage, appLanguageStored } from './lib/storage/appLanguage';
  import { setSpellingOn, spellingChosen, spellingHostOff, spellingOn } from './lib/spell/spelling.svelte';
  import { hostTemplateBytes } from './lib/templates/host';
  import { firstPagePicture, isolated, keepAsOwnTemplate } from './lib/templates/own';
  import { ownTemplateOffer, ownTemplates, ownTemplatesLoaded } from './lib/storage/ownTemplates.svelte';
  import { extensionOf, readTemplateBytes, type OwnTemplate } from './lib/storage/ownTemplates';
  import { aiConfig, aiAnswering, aiEnabled, AI_COMMENT_EVENT, OPEN_AI_CHAT_EVENT } from './lib/storage/ai.svelte';
  import { navigatorSettings, setNavigator } from './lib/storage/navigator.svelte';
  import { aiErrorText, isAbort } from './lib/ai/client';
  import { bindDictation, dictationAvailable, stopDictation, toggleDictation } from './lib/dictation/session.svelte';
  import DictationConsent from './lib/components/DictationConsent.svelte';
  import { abortAll as abortAiRequests, answerComment, startRequest, endRequest, type AiHost } from './lib/ai/tools';
  import { commentDraft, draftGone, commentIdAt, comments, findDraftPlace, OPEN_COMMENT_EVENT } from './lib/editor/extensions/comment';
  import { HeldNode, holdSelection } from './lib/editor/held';
  import AutoCorrectDialog from './lib/components/AutoCorrectDialog.svelte';
  import BackupDialog from './lib/components/BackupDialog.svelte';
  import AutoTextDialog from './lib/components/AutoTextDialog.svelte';
  import AutoTextSaveDialog from './lib/components/AutoTextSaveDialog.svelte';
  import InsertFileDialog from './lib/components/InsertFileDialog.svelte';
  import { UPDATE_LINK_EVENT } from './lib/editor/extensions/linkedSection';
  import { insertableBlocks, linkedRunAround, mergeStylesByName } from './lib/utils/insertDocument';
  import { linkDocName } from './lib/utils/linkedSections';
  import ThesaurusDialog from './lib/components/ThesaurusDialog.svelte';
  import { OPEN_THESAURUS_EVENT } from './lib/spell/thesaurus';
  import { OPEN_DICTATION_SETTINGS_EVENT } from './lib/storage/dictation.svelte';
  import StyleManagerDialog from './lib/components/StyleManagerDialog.svelte';
  import NoteOptionsDialog from './lib/components/NoteOptionsDialog.svelte';
  import SaveFormatDialog from './lib/components/SaveFormatDialog.svelte';
  import ExportDialog, { type ExportKind } from './lib/components/ExportDialog.svelte';
  import { insertPictureFiles } from './lib/components/pictureFile';
  import { insertingPicture, pictureWaitOver } from './lib/utils/insertingPicture.svelte';
  import { takeShare, type Shared } from './lib/import/shareTarget';
  import UnsavedDialog, { askShared, askUnsaved } from './lib/components/UnsavedDialog.svelte';
  import { t, locale, setLocale, uiRtl } from './lib/i18n/i18n.svelte';
  import { localeTag } from './lib/utils/dateTime';
  import { isLocale } from './lib/i18n/config';
  import { fnv1a } from './lib/utils/hash';
  import { ltrIsland } from './lib/i18n/shortcut';
  import { overwriteOn, setOverwrite } from './lib/editor/overwrite.svelte';
  import { chromeHistoryKey, matchesEvent, shortcut, shortcutHint, type ShortcutId } from './lib/editor/shortcuts';
  import { localizeImportMessage } from './lib/i18n/importMessages';
  import type { TextFormat } from './lib/import/textFormats';
  import { unsupportedType, unsupportedError, textFormatOf, type RefusedType, openAccept, isDocumentFile, isPictureFile } from './lib/import/fileType';
  import { DOCUMENT_OPENED, focusInPlace, keepScroll } from './lib/editor/extensions/overlay';
  import { unavailableFonts } from './lib/utils/fontDetect';
  import { registerEmbeddedFonts, clearEmbeddedFonts, embeddedFonts, fontSum, type EmbeddedFont } from './lib/fonts/embeddedFonts';
  import { lackedFontKeys } from './lib/collab/fonts';
  import { saveEmbeddedFonts, loadEmbeddedFonts, clearEmbeddedFontStore } from './lib/storage/embeddedFontStore';
  import { saveMacros, loadMacros } from './lib/storage/macroStore';
  import type { MacroPayload } from './lib/export/macros';
  import { noteEmbeddedFonts } from './lib/components/ribbon/fontList.svelte';
  import { OPEN_COMMAND_SEARCH_EVENT } from './lib/components/ribbon/commands';
  import { OPEN_CHARACTER_DIALOG_EVENT } from './lib/editor/extensions/textEffects';
  import { newDocumentStyleSheet } from './lib/storage/defaultFont.svelte';

  // launchQueue is not in lib.dom yet; reach it through this shape.
  type WithLaunchQueue = Window & {
    launchQueue?: { setConsumer: (c: (p: { files: FileSystemFileHandle[] }) => void) => void };
  };

  let editor: Editor | null = $state(null);
  let tick: number = $state(0);
  let currentPage: number = $state(1);
  let numPages: number = $state(1);
  let aboutOpen = $state(false);
  let styleManagerOpen = $state(false);
  let styleManagerFamily = $state<StyleFamily | 'outline'>('paragraph');
  let styleManagerStyle = $state<string>();
  let noteOptionsOpen = $state(false);

  function openStyleManager(family: StyleFamily | 'outline', name?: string) {
    styleManagerFamily = family;
    styleManagerStyle = name;
    styleManagerOpen = true;
  }

  // Header/footer content + live-edit state. While a zone is being edited, the
  // top toolbars target hfEditor instead of the body editor (activeEditor below).
  // Stored zones pass the zone schema's check, as an import does.
  const storedZones = repairZones({
    header: loadHfDoc('header'), footer: loadHfDoc('footer'),
    headerFirst: loadHfDoc('header', 'first'), footerFirst: loadHfDoc('footer', 'first'),
    headerEven: loadHfDoc('header', 'even'), footerEven: loadHfDoc('footer', 'even'),
  });
  let headerDoc: HfDoc = $state(storedZones.header);
  let footerDoc: HfDoc = $state(storedZones.footer);
  // First-page header/footer, shown on page 1 when the flag is on.
  let headerFirstDoc: HfDoc = $state(storedZones.headerFirst);
  let footerFirstDoc: HfDoc = $state(storedZones.footerFirst);
  // Even-page header/footer, shown on even pages when the flag is on.
  let headerEvenDoc: HfDoc = $state(storedZones.headerEven);
  let footerEvenDoc: HfDoc = $state(storedZones.footerEven);
  // Sections past the first; the layer edits them in place, section 1 stays the
  // per-zone state above.
  let extraHfSections: HfSet[] = $state(loadExtraHfSections().map((z) => repairZones(z)));
  // Counts the zones replaced since start-up: their pictures come back from the image
  // store afterwards, and only into the zones they were read for.
  let zoneEpoch = 0;
  let hfEditor: Editor | null = $state(null);
  let hfActive: HfZone | null = $state(null);
  let hfTick: number = $state(0);

  let activeEditor = $derived(hfActive ? hfEditor : editor);
  let activeTick = $derived(hfActive ? hfTick : tick);

  // Find & Replace bar (searchReplace.ts, zoneSearch.ts): the body, then headers and footers; positioned just
  // below the toolbar region (toolbarRegionH tracks its height, expanded or not).
  let findOpen = $state(false);
  let findMode: 'find' | 'replace' = $state('find');
  let findNonce = $state(0);
  let toolbarRegionH = $state(0);
  // The region is zoomed with the interface, so its own height is in its zoomed pixels.
  let toolbarRegionPx = $derived(toolbarRegionH * uiScale());
  // How far the side panes reach in from each window edge (`--pane-start`/`--pane-end` on
  // main): the find bar, session news and resume card keep to the page's area.
  let paneInset = $state({ left: 0, right: 0 });
  function trackPaneInset(row: HTMLElement) {
    let pages: Element | null = null;
    const measure = () => {
      const now = row.querySelector(':scope > .editor-panes');
      if (now !== pages) { if (pages) ro.unobserve(pages); if (now) ro.observe(now); pages = now; }
      const r = pages?.getBoundingClientRect();
      if (r?.width) paneInset = { left: r.left, right: document.documentElement.clientWidth - r.right };
    };
    const ro = new ResizeObserver(measure);
    ro.observe(row);
    const mo = new MutationObserver(measure);
    mo.observe(row, { childList: true });
    measure();
    return { destroy: () => { ro.disconnect(); mo.disconnect(); } };
  }

  function openFind(mode: 'find' | 'replace') {
    findMode = mode;
    findOpen = true;
    findNonce++;
  }

  function closeFind() {
    findOpen = false;
    editor?.commands.clearSearch();
    if (hfEditor && !hfEditor.isDestroyed) hfEditor.commands.clearSearch();
  }

  // Word/character counts for the status-bar counter. A selection-only transaction
  // keeps the doc object, so nothing recounts; a changed document is counted a beat
  // later, off the keystroke — a long document's walk is not free.
  let wordCountOpen = $state(false);
  backCloses(() => wordCountOpen, () => (wordCountOpen = false));
  let docStats = $state<TextStats>({ words: 0, charsWithSpaces: 0, charsNoSpaces: 0, paragraphs: 0 });
  let countedDoc: PmNode | null = null;
  let countedView = '';
  let countTimer: ReturnType<typeof setTimeout> | undefined;
  // Throttled, not debounced: a document that keeps changing (a settle pass, the spell
  // checker's decorations) would push a debounced count out for as long as it goes on.
  $effect(() => {
    if (tick < 0 || !editor) return;
    const { doc } = editor.state, { hideDeletions, hideInsertions } = markupView();
    const view = `${hideDeletions}${hideInsertions}`;
    if (doc === countedDoc && view === countedView) return;
    countedDoc = doc;
    countedView = view;
    countTimer ??= setTimeout(() => {
      countTimer = undefined;
      const now = editor!.state.doc;
      docStats = shownStats(now);
    }, 300);
  });

  // Changed since the last save into a file — the dot both word processors show.
  // Everything the file holds counts: the text, and the page setup, styles and zones
  // beside it, which is what the exporter is handed.
  let dirty = $state(loadDocUnsaved());
  // What a file holds. The text is compared as a tree: every unchanged node is the very object
  // the saved tree holds, so the comparison is cheap however many pictures ride along.
  type FileState = { id: number; doc: PmNode; rest: number; name: string; handed?: ExportFormat };
  let clean: FileState | null = null;
  // The states files were lately written from, newest last; `handed`: to the embedding host.
  let written: FileState[] = [];
  let stateId = 0;
  let sumTimer: ReturnType<typeof setTimeout> | undefined;
  // Whether there is a file to lose those changes from — a saved file makes the dot,
  // and the unload warning, follow the changes rather than the document's existence.
  let documentHasFile = $state(false);
  // Whether the clean state can be had again without this editor: a file opened or saved,
  // or a template. Only then do changes, not mere content, count as unsaved work; a text,
  // RTF or template opening has no file of its own (Save asks for a format) but is clean.
  let cleanFromFile = $state(false);

  // The page count rides in with the zones but is a layout result, not an edit: a
  // late-loading font repaginating the document must not mark it changed.
  function restSum(): number {
    // Fonts count by their content sum, computed once per face, not by their bytes.
    const [margins, orientation, hf, ...rest] = exportArgs(embeddedFonts().map((f) => ({ ...f, data: fontSum(f) })) as unknown as EmbeddedFont[]);
    const { pageCount: _pages, ...zones } = hf;
    // Pictures count by their content key, so a zone's picture back from the image store is no edit.
    const keyed = mapSrcs([margins, orientation, zones, ...rest], (src) => { const key = imageKey(src); return key ? IDB_SRC + key : src; });
    return fnv1a(JSON.stringify(keyed));
  }

  const fileState = (): FileState | null => (editor ? { id: ++stateId, doc: editor.state.doc, rest: restSum(), name: documentName } : null);
  // The state a file is being written from: taken as its bytes are built, since the reader
  // may type on before the file is stored.
  type FileWrite = { state?: FileState };
  function writeState(): FileState | undefined {
    const state = fileState() ?? undefined;
    if (state) written = [...written.slice(-19), state];
    return state;
  }

  const differs = () => !editor || !clean || !editor.state.doc.eq(clean.doc) || documentName !== clean.name || restSum() !== clean.rest;

  // A document put in front of the reader as its file holds it.
  function markOpened(): void {
    // It brings its page setup; that is no edit.
    rebaseStates();
    if (!inSession) undoBackend().opened?.();
    clean = fileState();
    written = [];
    dirty = false;
    tellDirty();
    editorModule?.opened?.();
  }

  // A module's change that is none of the reader's (`modules/slot.ts`): a clean document
  // stays clean, and the host hears nothing of the steps in between.
  let settling = false;
  function unedited(change: () => void): void {
    flushPending();
    const wasClean = !differs();
    settling = true;
    try {
      change();
      flushSync();
    } finally {
      if (wasClean) { clean = fileState(); dirty = false; }
      flushSync();
      settling = false;
    }
    tellDirty();
  }
  const moduleHost: ModuleHost = {
    body: () => editor,
    active: () => activeEditor,
    language: () => documentLanguageTag ?? tagForLanguage(documentLanguage) ?? null,
    readOnly: reading,
    notify,
    unedited,
  };
  let moduleStarted = false;
  $effect(() => {
    if (!editor || moduleStarted) return;
    moduleStarted = true;
    untrack(() => editorModule?.start?.(moduleHost));
  });
  $effect(() => {
    const on = printingLayout();
    untrack(() => editorModule?.printing?.(on));
  });

  // `state` is stored in a file; what changed since is not. One of a document replaced
  // meanwhile says nothing about this one.
  function markSaved(state: FileState | undefined): void {
    if (!state || !written.includes(state)) return;
    clean = state;
    dirty = differs();
    tellDirty();
  }

  // The host hears of a change before anything that follows from it, such as a saveRequest.
  let toldDirty = false;
  function tellDirty(): void {
    if (embedded && !settling && dirty !== toldDirty && notify('dirty', { dirty })) toldDirty = dirty;
  }

  // What the editor writes itself and keeps out of undo (the columns flow splitting at a
  // page, a field's page number, a picture's store key) is no edit: on the saved text it
  // moves the saved text along, or a file just opened would ask to be saved before reopening.
  $effect(() => {
    const ed = editor;
    if (!ed || collabKey) return;
    const follow = ({ transaction: tr }: { transaction: Transaction }) => {
      if (!tr.docChanged || tr.getMeta('addToHistory') !== false) return;
      for (const state of new Set([clean, ...written])) if (state && state.doc === tr.before) state.doc = ed.state.doc;
    };
    ed.on('transaction', follow);
    return () => { ed.off('transaction', follow); };
  });

  $effect(() => {
    if (tick < 0 || !editor) return; // the tick is the document's own signal
    exportArgs(); // subscribes to every value the file carries beside the text,
    void documentName; // and to the name it is saved under
    // The document the editor comes up with is the file's, taken here and not in the
    // timer: under a repagination the timer can be pushed out past the first edit,
    // which would make that edit the baseline.
    if (clean === null) {
      const unsaved = untrack(() => dirty);
      markOpened();
      // Changed before the reload: what its file holds is not known here, so only a save
      // makes it clean (NaN equals no sum).
      if (unsaved && clean) {
        (clean as FileState).rest = NaN;
        dirty = true;
      }
      return;
    }
    // The first change shows at once: past it, only the way back to clean is left to find.
    if (!untrack(() => dirty) && !editor.state.doc.eq(clean.doc)) dirty = true;
    sumTimer ??= setTimeout(() => {
      sumTimer = undefined;
      dirty = differs();
    }, 300);
  });
  // The same for what the file holds beside the text; apart, as it costs a sum over all of it
  // and the effect above runs with every caret move.
  $effect(() => {
    exportArgs();
    void documentName;
    untrack(() => { if (!dirty && clean && editor) dirty = differs(); });
  });

  $effect(() => {
    // A document with no file behind it lives in this browser alone, so closing the tab
    // is worth the browser's warning as much as changes a file has not got yet. The
    // same test the question before New or Open asks (hasUnsavedWork).
    // Embedded, the host application holds the document and asks about leaving it.
    // A joined session's copy is in this tab alone, whatever file it came as.
    if (embedded || (cleanFromFile && !collabKey ? !dirty : tick < 0 || !isDocNonEmpty())) return;
    const warn = (e: BeforeUnloadEvent) => { if (!unload.quiet) e.preventDefault(); };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  });
  $effect(() => {
    if (!sessionView || sessionView.status === 'closed') return;
    const warn = (e: BeforeUnloadEvent) => { if (!unload.quiet && collabServing()) e.preventDefault(); };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  });
  let selStats = $derived.by<TextStats | null>(() => {
    if (tick < 0 || !editor) return null;
    const { from, to, empty } = editor.state.selection;
    return empty ? null : shownStats(editor.state.doc, from, to);
  });

  let themeMode: ThemeMode = $state(loadTheme());
  let themeOpen = $state(false);
  let toolbarExpanded = $state(loadToolbarExpanded());
  // Which chrome mounts: the floating island or the ribbon. Both drive one editor.
  let chromeMode: ChromeMode = $state(loadChromeMode());
  let showFormattingMarks = $state(loadFormattingMarks());
  let showFieldShading = $state(loadFieldShading());
  let showPageLabels = $state(loadPageLabels());
  let showRuler = $state(loadRuler());
  let splitView = $state(loadSplitView());
  let pageColumns = $state(loadPageColumns());
  // Print, web or draft view (docs/architecture/views.md); focus mode hides the chrome.
  let viewMode = $state<ViewMode>(loadViewMode());
  let focusMode = $state(false);
  // In focus mode the find bar opens below the exit button.
  let focusExitH = $state(0);
  const findBarTop = $derived(focusMode ? (8 + focusExitH) * uiScale() + 8 : toolbarRegionPx + 8);
  let focusDim = $state(loadFocusDim());
  // A zoom the user never chose (no fit stored, as any choice stores one) starts at the installation's.
  const zoomChosen = () => prefs.getItem('edentext-zoom-fit') !== null;
  const presetZoom = zoomChosen() ? undefined : hostDefaults().zoom;
  let pageZoom = $state(typeof presetZoom === 'number' ? presetZoom : clampZoom(parseInt(prefs.getItem('edentext-zoom') ?? '100', 10)));
  // On a phone web view has a zoom of its own: the page's makes its width fit the screen.
  let phoneZoom = $state(loadPhoneZoom());
  const phoneFlow = $derived(PHONE_VIEW && viewMode === 'web');
  const zoom = $derived(phoneFlow ? phoneZoom : pageZoom);
  // Bumped for each document opened (import, new); Editor hides the page until that
  // document's pagination holds still.
  let documentEpoch = $state(0);

  // The document's spell-check language; round-trips through the .odt. The effect
  // below persists it and switches the shared spell controller (loads the dict).
  let documentLanguage: DocumentLanguage = $state(loadDocumentLanguage());
  let documentLanguageOther: string | null = $state(loadDocumentLanguageOther());
  // The opened file's own tag for it, until another language is picked (exportLanguageOf).
  let documentLanguageTag: string | null = $state(loadDocumentLanguageTag());
  // Worked out only while the word count panel is open: it reads every paragraph.
  let readRows = $derived.by(() => (tick >= 0 && editor && wordCountOpen ? readabilityRows(editor.state.doc, documentLanguage) : []));
  // The document's language as the language menu, the settings and the assistant set it. What
  // paragraphs and runs name, in headers and footers too, goes with it, as LibreOffice's
  // "For all text" does, in one undo step. Never recorded: no change record holds the
  // document's own language, and rejecting would bring back only what paragraphs named.
  function setLanguageOfAllText(code: DocumentLanguage) {
    flushPending();
    if (code === NO_LANGUAGE && documentLanguage !== NO_LANGUAGE) languageBefore = { main: documentLanguage, other: documentLanguageOther, tag: documentLanguageTag };
    ({ main: documentLanguage, other: documentLanguageOther } = pickDocumentLanguage(documentLanguage, documentLanguageOther, code));
    // The file's own tag stays where it is what was picked: nothing changed then.
    if (tagForLanguage(code) !== documentLanguageTag) documentLanguageTag = null;
    editor?.chain()
      .command(({ tr }) => { for (const step of takeStateSteps()) tr.step(step); clearZoneLanguages(tr); return true; })
      .selectAll().setBlockLanguage(null).setRunLanguage(null).setMeta(UNRECORDED, true).setTextSelection(editor.state.selection.from).run();
  }

  // "Check spelling" as Settings and the Review tab show it: the app's switch, and a document
  // not set to "No spell check". Where that cannot be undone (a file in a language we do not
  // know, a document nobody may edit here) the app's switch alone says it.
  let languageBefore: { main: DocumentLanguage; other: string | null; tag: string | null } | null = null;
  const languageOff = $derived(documentLanguage === NO_LANGUAGE && !documentLanguageTag && !reading() && !restrictionMode());
  const checksSpelling = $derived(spellingChosen() && !languageOff);
  // Switched on again, the document has the language it had before "No spell check".
  function setSpelling(on: boolean) {
    setSpellingOn(on);
    if (!on || !languageOff) return;
    ({ main: documentLanguage, other: documentLanguageOther, tag: documentLanguageTag } = languageBefore ?? { main: defaultDocumentLanguage(), other: null, tag: null });
  }

  // F7 and the Spelling button: the next misspelt word, or why there is none to go to.
  function nextSpellingError() {
    if (hfActive || readingAlong) return;
    if (spellController.isEnabled()) editorView?.nextSpellingError();
    else if (spellingHostOff()) alert(t().settings.spellingHostOff);
    else if (!checksSpelling) { if (confirm(t().spell.offAsk)) setSpelling(true); }
    else if (!spellController.isLoading()) {
      const tag = documentLanguageTag ?? tagForLanguage(documentLanguage);
      alert(tag ? `${new Intl.DisplayNames([localeTag(locale())], { type: 'language' }).of(tag)} ${t().spellPicker.noDictionary}` : t().spellPicker.noSpellCheck);
    }
  }

  // The document name (without .odt). Source of truth for the save filename;
  // set on open, editable in the header, blank → heading-derived fallback.
  let documentName: string = $state(loadDocName());
  // The loaded file's format; drives the title's extension label and which
  // exporter "Save" round-trips through (odt-opened saves odt, docx-opened saves docx).
  let documentFormat: DocumentFormat = $state(loadDocFormat());
  type SaveAsKind = DocumentFormat | 'docm';
  type SaveKind = SaveAsKind | 'ott' | 'dotx' | 'dotm';
  // The macros the opened file carried (export/macros.ts): kept for a save that can hold
  // them, never run. VBA ones make a DOCX document a .docm.
  let docMacros = $state<MacroPayload | null>(null);
  const vbaMacros = $derived(docMacros?.format === 'docx');
  let docProps: DocProperties = $state(loadDocProperties());
  let docPropsOpen = $state(false);
  // The property whose input File ▸ Properties focuses; a notice after inserting an empty field.
  let docPropsFocus = $state<string | null>(null);
  let fieldNotice = $state<{ message: string; kind: string } | null>(null);
  function openDocProps(focus: string | null) { if (editsHeld()) return; docPropsFocus = focus; docPropsOpen = true; void countPages(); }
  let variablesOpen = $state(false);
  let conditionalOpen = $state(false);
  let hiddenParagraphOpen = $state(false);
  let hiddenKept: (() => boolean) | null = null;
  let hiddenParagraphCondition = $state('');
  // The conditional text being edited, null for a new one.
  let conditionalEdit: { held: HeldNode; fields: { condition: string; then: string; else: string } } | null = $state.raw(null);
  let pdfDialogOpen = $state(false);
  let exportOpen = $state(false);
  // The name File ▸ Export… gave a PDF, used once its options are confirmed.
  let pdfExportName: string | null = null;
  let browserDocsOpen = $state(false);
  let versionsOpen = $state(false);
  let settingsOpen = $state(false);
  let settingsSection = $state<SettingsSection>('general');
  // The switch keeps the user's wish; only A4 portrait, the paper DIN 5008 describes,
  // actually draws and exports the marks. Import and templates set the flag too, so
  // the check sits here, behind all three.
  const foldMarksOn = $derived(layout.foldMarks && layout.pageFormat === 'A4' && layout.pageOrientation === 'portrait');

  // The page setup, styles, note settings and language ride the body's undo stack, as in
  // both word processors (stateHistory.ts): every change, from whichever control, lands.
  const isZoneKey = (k: string) => (HF_ZONE_KEYS as readonly string[]).includes(k);
  const layoutFields = () => ({ ...layoutValues(), sections: extraHfSections });
  // A section's zones are steps of their own (HeaderFooterLayer.svelte), so a step drops them.
  const layoutWatch = watchState('layout', () => editor, layoutFields, (to) => {
    setLayout(to as ReturnType<typeof layoutFields>);
    // The section count is the snapshot's; each keeps the zones it has now.
    extraHfSections = ((to.sections ?? extraHfSections) as HfSet[]).map((set, i) => {
      const zones = extraHfSections.find((s) => s.uid && s.uid === set.uid) ?? extraHfSections[i] ?? EMPTY_HF_SET;
      return { ...set, ...Object.fromEntries(HF_ZONE_KEYS.map((k) => [k, zones[k]])) } as HfSet;
    });
  }, (v) => ({ ...v, sections: (v.sections as HfSet[]).map((set) => Object.fromEntries(Object.entries(set).filter(([k]) => !isZoneKey(k)))) }),
  (tr, was, is) => fitFrames(tr, was as PaperSetup, is as PaperSetup));
  const styleWatch = watchState('styles', () => editor, () => ({ sheet: styleSheet() }), (to) => setStyleSheet(to.sheet as StyleSheet));
  const noteWatch = watchState('notes', () => editor, () => ({ notes: noteSettings() }), (to) => setNoteSettings(to.notes as NoteSettings));
  const languageWatch = watchState('language', () => editor, () => ({ main: documentLanguage, other: documentLanguageOther, tag: documentLanguageTag }), (to) => {
    documentLanguage = to.main as DocumentLanguage;
    documentLanguageOther = to.other as string | null;
    documentLanguageTag = (to.tag as string | null) ?? null;
  });
  for (const w of [layoutWatch, styleWatch, noteWatch, languageWatch]) $effect(() => noteState(w));
  shareZoneValues(() => [hfSetOfState(), ...extraHfSections].flatMap((set, i) => HF_ZONE_KEYS.map((key): [string, unknown] => [`hf:${i}:${key}`, set[key] ?? null])));

  // The scoped page setup (margins, zone distances, first-page and odd/even zones): what
  // the section in question shows, and a change going to it alone or to every section.
  const docSetup = $derived<DocSetup>({
    margins: layout.pageMargins, distances: layout.hfDistances,
    differentFirstPage: layout.differentFirstPage, differentOddEven: layout.differentOddEven,
    marginsFirst: layout.hfFrames.marginsFirst, distancesFirst: layout.hfFrames.distancesFirst,
  });
  $effect(() => { pageSetup.shown = setupOf(extraHfSections, pageSetup.section, docSetup, pageSetup.scope); });
  // A distance field hands over both values; only the one that changed is the change.
  const changedDistances = (v: HfDistances): Partial<HfDistances> =>
    Object.fromEntries((['header', 'footer'] as const).filter((k) => v[k] !== pageSetup.shown.distances[k]).map((k) => [k, v[k]]));
  // The first section's first page follows a change to its margins or distances.
  const keepFirstPage = ({ marginsFirst, distancesFirst }: DocSetup) => {
    if (marginsFirst || distancesFirst) layout.hfFrames = { ...layout.hfFrames, marginsFirst, distancesFirst };
  };
  pageSetup.firstMargins = (marginsFirst) => { layout.hfFrames = { ...layout.hfFrames, marginsFirst }; };
  pageSetup.spreadMargins = (next) => {
    extraHfSections = spreadMargins(extraHfSections, layout.pageMargins, next);
    if (layout.hfFrames.marginsFirst) layout.hfFrames = spreadMargins([{ ...EMPTY_HF_SET, ...layout.hfFrames }], layout.pageMargins, next).map(pickHfFrames)[0];
    layout.pageMargins = next;
  };
  pageSetup.apply = (patch, span) => {
    if (!span && pageSetup.scope === 'section' && !pageSetup.there()) return;
    const out = span ? applySetupSpan(extraHfSections, docSetup, span[0], span[1], pageSetup.count, patch)
      : applySetup(extraHfSections, docSetup, pageSetup.section, pageSetup.count, pageSetup.scope, patch);
    extraHfSections = out.sections;
    if (patch.margins || patch.gutter != null) layout.pageMargins = out.doc.margins;
    if (patch.distances) layout.hfDistances = out.doc.distances;
    keepFirstPage(out.doc);
    layout.differentFirstPage = out.doc.differentFirstPage;
    layout.differentOddEven = out.doc.differentOddEven;
  };

  const firstSection = (): FirstSection => ({
    ...docSetup, ...firstSectionOwn(), format: layout.pageFormat, orientation: layout.pageOrientation, numbering: layout.pageNumbering, look: documentLook(),
    zones: { header: headerDoc, footer: footerDoc, headerFirst: headerFirstDoc, footerFirst: footerFirstDoc, headerEven: headerEvenDoc, footerEven: footerEvenDoc },
  });

  // A section break put in: the edit brings the page setups of all sections past the first.
  function openSections(sections: HfSet[]): StateStep[] {
    const was = firstSection();
    return sections === extraHfSections ? [] : landSections(was, { sections, first: was });
  }

  // Section breaks deleted in the text: each merged section takes the page setup of the
  // one that followed the break (sectionSetup.ts `mergeSection`), last break first.
  function mergeSections(removed: number[]): StateStep[] {
    const was = firstSection();
    let out = { sections: extraHfSections, first: was };
    for (const k of removed.slice().sort((a, b) => b - a)) out = mergeSection(out.sections, out.first, k);
    return out.sections === extraHfSections ? [] : landSections(was, out);
  }

  // Blocks moved across section breaks, or whole sections deleted: the page setups follow.
  function moveSections(parts: SectionPart[], count: number, join: boolean): { steps: StateStep[]; joined: number[] } {
    const was = firstSection();
    const out = arrangeSections(extraHfSections, was, count, parts, join);
    return { steps: landSections(was, out), joined: out.joined };
  }

  // Sets every section's page setup. Returns the zones it changed as steps for the edit's
  // own undo step; the page setup rides it through the layout watch.
  function landSections(was: FirstSection, out: { sections: HfSet[]; first: FirstSection }): StateStep[] {
    // The zone editor commits what it holds as it closes, which must not land mid-dispatch.
    queueMicrotask(() => { hfActive = null; });
    const before = [was.zones, ...extraHfSections], after = [out.first.zones, ...out.sections];
    const steps = zoneSteps(before, after);
    extraHfSections = out.sections;
    const f = out.first;
    if (f === was) return steps;
    if (f.numbering.start !== was.numbering.start || f.numbering.format !== was.numbering.format) layout.pageNumbering = f.numbering;
    layout.pageMargins = f.margins; layout.hfDistances = f.distances;
    layout.differentFirstPage = f.differentFirstPage; layout.differentOddEven = f.differentOddEven;
    layout.pageFormat = f.format; layout.pageOrientation = f.orientation;
    layout.pageVAlign = f.vAlign ?? 'top'; layout.hfFrames = pickHfFrames(f);
    layout.docxSection = f.docxSect ?? null;
    if (JSON.stringify(f.look) !== JSON.stringify(was.look)) {
      layout.pageDecor = { ...withDocumentMarks(layout.pageDecor, f.look.marks), border: f.look.border };
      layout.lineNumbering = f.look.lineNumbering;
      layout.pageRtl = f.look.rtl;
    }
    headerDoc = f.zones.header; footerDoc = f.zones.footer;
    headerFirstDoc = f.zones.headerFirst; footerFirstDoc = f.zones.footerFirst;
    headerEvenDoc = f.zones.headerEven; footerEvenDoc = f.zones.footerEven;
    return steps;
  }

  // What the assistant may set beside the text. An open zone editor keeps its own copy,
  // so it closes first; a first-page or even-page zone switches its variant on.
  const aiHost: AiHost = {
    setZone(zone, variant, doc, section = 1) {
      const key = `${zone}${variant === 'first' ? 'First' : variant === 'even' ? 'Even' : ''}` as const;
      const id = `hf:${section - 1}:${key}`, holder = zoneHolder(id);
      if (holder) throw new Error(`${holder.name} is editing this ${zone} in the shared session; try again once they are done`);
      hfActive = null;
      flushPending();
      const was = [hfSetOfState(), ...extraHfSections];
      // As steps it can be undone and reaches a session; the section it needs comes first.
      const land = () => editor?.view.dispatch([...takeStateSteps(), ...zoneSteps(was, linkZones([hfSetOfState(), ...extraHfSections]))].reduce((tr, step) => tr.step(step), editor.state.tr));
      if (section > 1) {
        // A gap is filled with sets linked to the one before; the section set here gets
        // zones of its own, as unlinking does.
        const out = withSection(extraHfSections, section - 1).slice();
        out[section - 2] = { ...out[section - 2], [key]: doc, [`${zone}Linked`]: false,
          ...(variant === 'first' ? { differentFirstPage: true } : variant === 'even' ? { differentOddEven: true } : {}) };
        extraHfSections = linkZones([hfSetOfState(), ...out]).slice(1);
        return land();
      }
      if (variant === 'first') { layout.differentFirstPage = true; if (zone === 'header') headerFirstDoc = doc; else footerFirstDoc = doc; }
      else if (variant === 'even') { layout.differentOddEven = true; if (zone === 'header') headerEvenDoc = doc; else footerEvenDoc = doc; }
      else if (zone === 'header') headerDoc = doc;
      else footerDoc = doc;
      land();
    },
    setPage({ format, orientation, margins, start, numberFormat, lineNumbers, hyphenation, foldMarks: fold, decor, properties, rtl, section, startsOn }) {
      // One section's page, as the page setup fields set it with their scope on that section.
      if (section != null) {
        const count = editor ? sectionCount(editor.state.doc) : 1;
        if (section > count) throw new Error(`the document has ${count} section${count > 1 ? 's' : ''}`);
        if (startsOn !== undefined && section > 1) extraHfSections = withSectionProps(extraHfSections, section - 1, { startsOn }, count);
        if (margins) {
          const out = applySetup(extraHfSections, docSetup, section - 1, count, 'section', { margins });
          extraHfSections = out.sections;
          layout.pageMargins = out.doc.margins;
          keepFirstPage(out.doc);
        }
        if (format || orientation) {
          if (section > 1) extraHfSections = withSectionProps(extraHfSections, section - 1, { ...(format ? { format } : {}), ...(orientation ? { orientation } : {}) }, count);
          else {
            // The first section's paper is the document's: the others keep what they show.
            extraHfSections = withSection(extraHfSections, count - 1).map((s) => ({ ...s, format: s.format ?? layout.pageFormat, orientation: s.orientation ?? layout.pageOrientation }));
            if (format) layout.pageFormat = format;
            if (orientation) layout.pageOrientation = orientation;
          }
        }
        return;
      }
      if (rtl != null) { layout.pageRtl = rtl; extraHfSections = dropOwn(extraHfSections, 'rtl'); }
      if (format) layout.pageFormat = format;
      if (orientation) layout.pageOrientation = orientation;
      if (margins) {
        const dims = pageDimsCm(layout.pageFormat, layout.pageOrientation);
        const next = fitMargins({ ...layout.pageMargins, ...margins }, dims.w, dims.h);
        pageSetup.spreadMargins(next);
      }
      if (start != null) layout.pageNumbering = { ...layout.pageNumbering, start };
      if (numberFormat) layout.pageNumbering = { ...layout.pageNumbering, format: numberFormat };
      if (lineNumbers != null) {
        layout.lineNumbering = { ...layout.lineNumbering, on: lineNumbers };
        extraHfSections = switchLines(extraHfSections, { on: lineNumbers });
      }
      if (hyphenation != null) layout.hyphenate = hyphenation;
      if (fold != null) layout.foldMarks = fold;
      if (decor) layout.pageDecor = { ...layout.pageDecor, ...decor };
      // A watermark named here is every page's.
      if (decor?.watermark !== undefined) {
        layout.pageDecor = withDocumentMarks(layout.pageDecor, { default: decor.watermark ? { watermark: decor.watermark } : null });
        extraHfSections = dropOwn(extraHfSections, 'marks');
      }
      if (decor?.border !== undefined) extraHfSections = dropOwn(extraHfSections, 'border');
      if (properties) { docProps = { ...docProps, ...properties }; saveDocProperties(docProps); }
    },
    setLanguage: setLanguageOfAllText,
  };

  let templateGalleryOpen = $state(false);
  let autoCorrectOpen = $state(false);
  let autoTextOpen = $state(false);
  let insertFileOpen = $state(false);
  let thesaurusOpen = $state(false);
  // Kept per browser, so the pane is back after a reload, as in both word processors.
  const navigatorOpen = $derived(navigatorSettings().open);
  let editorView = $state<ReturnType<typeof EditorComponent> | null>(null);
  let pageBoxes = $state<PageBox[]>([]);
  const toggleNavigator = () => setNavigator({ open: !navigatorOpen });
  // Page thumbnails need pages: showing them brings print layout back, while a pageless
  // view chosen over them turns the navigator to its headings.
  let thumbsPrev: { flat: boolean; thumbs: boolean } | null = null;
  $effect(() => {
    const flat = viewMode !== 'print';
    const thumbs = navigatorOpen && navigatorSettings().tab === 'pages';
    const prev = thumbsPrev;
    thumbsPrev = { flat, thumbs };
    if (!flat || !thumbs) return;
    if (prev && prev.flat && !prev.thumbs) viewMode = 'print';
    else setNavigator({ tab: 'headings' });
  });
  let aiOpen = $state(false);
  // The kill switch stops whatever is in flight; a new document starts a new chat.
  $effect(() => { if (!aiEnabled()) abortAiRequests(); });
  // Not on mount: the chat kept with this document survives a reload.
  $effect(() => { if (documentEpoch) { abortAiRequests(); resetAiChat(); } });
  // Dictation writes into the editor with the focus; another document or switching it off ends it.
  onMount(() => bindDictation(() => activeEditor, () => tagForLanguage(documentLanguage)));
  // A dialog closed without placing the caret (Escape, Cancel) hands the keys back to the
  // text, not to the button that opened it; a field that opened it keeps them. So does an
  // Escape or a click that closed a menu, a pane or a box and left nothing focused.
  // A mouse click on the ribbon or the status bar hands them back too, unless a menu is open
  // or a field has them; Tab, Enter and Space leave the focus on their button.
  const CHROME = '.chrome-top, .toolbar-region, .statusbar';
  const TYPED_IN = 'input:not([type="range"], [type="checkbox"], [type="radio"], [type="file"]), textarea, select, [contenteditable="true"]';
  onMount(() => {
    const back = (onlyUnfocused: boolean) => setTimeout(() => {
      if (document.querySelector('dialog[open]')) return;
      const active = document.activeElement;
      // A field in a window just hidden keeps the focus until the next frame: no keys there.
      const gone = !active || active === document.body || !active.getClientRects().length;
      if (!gone && (onlyUnfocused || active.closest(TYPED_IN))) return;
      const view = (activeEditor as Editor | null)?.view;
      if (view && !view.isDestroyed) focusInPlace(view);
    });
    const backFromChrome = () => setTimeout(() => {
      const active = document.activeElement;
      if (active && active !== document.body && (!active.closest(CHROME) || active.matches(TYPED_IN))) return;
      // `:is` takes a selector the browser does not know.
      const open = [...document.querySelectorAll(CHROME)].some((el) => el.querySelector(':is([aria-haspopup][aria-expanded="true"], :popover-open)'));
      if (!open) back(false);
    });
    // The focus a closing dialog gives back itself: WebKit scrolls to the caret after it.
    // A caret or text changed since then is the command's, and so is its scroll.
    let returned: { state: unknown; putBack: () => void } | null = null;
    const textView = () => (activeEditor as Editor | null)?.view;
    const onFocusIn = (e: FocusEvent) => {
      const view = textView();
      returned = view && e.target === view.dom && (e.relatedTarget as Element | null)?.closest?.('dialog')
        ? { state: view.state, putBack: keepScroll(view.dom) } : null;
    };
    const onClose = () => {
      if (returned && returned.state === textView()?.state) returned.putBack();
      returned = null;
      back(false);
    };
    // The last press: its kind (not every engine's click says it) and its element (a slider may
    // be let go of elsewhere).
    let pointer = '';
    let pressed: Element | null = null;
    const onPointer = (e: PointerEvent) => { pointer = e.pointerType; pressed = e.target as Element; };
    // Whether the mouse, and no key since, brought the focus into the chrome: Escape from the
    // menu it opened then leads to the text, not to the menu's button.
    let byMouse = false;
    const onKey = (e: KeyboardEvent) => {
      // Enter in the command search or the name box leaves the box.
      if (e.key === 'Enter' && pointer !== 'touch' && (e.target as Element).closest?.(CHROME)) back(true);
      if (e.key !== 'Escape') { byMouse = false; return; }
      back(true);
      if (byMouse) backFromChrome();
    };
    // A tap leaves the on-screen keyboard down.
    const onClick = (e: MouseEvent) => {
      if (pointer === 'touch') return;
      const el = e.target as Element;
      // A click a key or a script makes has no count.
      byMouse = e.detail > 0 && pointer === 'mouse' && !!pressed?.closest(CHROME);
      if (byMouse) backFromChrome();
      setTimeout(() => { if (!el.getClientRects().length) back(true); });
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('close', onClose, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('click', onClick, true);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('close', onClose, true);
      window.removeEventListener('keydown', onKey);
    };
  });
  $effect(() => { if (documentEpoch || !dictationAvailable()) untrack(() => stopDictation(true)); });
  // A caption's chapter number reads the chapter numbering: an opened file's sheet arrives
  // after its content, and a numbering changed in the style manager is no edit either.
  $effect(() => { void styleSheet().outline; untrack(() => { if (editor && !editor.isDestroyed) renumberCaptions(editor.view); }); });
  function openAiChat(prefill: string, send = false) {
    aiOpen = true;
    askAi(prefill, send);
  }
  $effect(() => {
    const onChat = (e: Event) => { const d = (e as CustomEvent<{ prefill: string; send?: boolean }>).detail; openAiChat(d.prefill, d.send); };
    window.addEventListener(OPEN_AI_CHAT_EVENT, onChat);
    return () => window.removeEventListener(OPEN_AI_CHAT_EVENT, onChat);
  });

  // Width of the hidden mirror span (below), so the title input grows/shrinks
  // with its text instead of sitting in a fixed-width box.
  let docNameSizerWidth = $state(0);

  // Shown in the empty title field: what an actual save would name the file — read
  // off the live document, not a JSON of the whole document per transaction.
  let namePlaceholder = $derived.by(() => {
    if (documentName.trim() || tick < 0 || !editor) return t().app.untitled;
    const base = stripOdtExtension(deriveFilename(editor.state.doc, docProps.title));
    return base === 'document' ? t().app.untitled : base;
  });

  // The window or tab names its document, as a word processor's title bar does; an
  // untitled one keeps the bare app name, which search engines show for the site.
  $effect(() => {
    const name = documentName.trim() || namePlaceholder;
    // Unread chat messages count in front, so a tab in the background shows them too.
    const unread = chatOpen() || !collabSettings().titleCount ? 0 : chatUnread();
    document.title = `${unread ? `(${unread > 99 ? '99+' : unread}) ` : ''}${name === t().app.untitled ? 'EdenText' : `${name} – EdenText`}`;
  });

  function suggestedFilename(json: TiptapNode): string {
    const n = documentName.trim();
    return n ? `${sanitizeNameForFile(n)}.odt` : deriveFilename(json, docProps.title);
  }

  function suggestedFilenameDocx(json: TiptapNode): string {
    const n = documentName.trim();
    return n ? `${sanitizeNameForFile(n)}.docx` : deriveFilename(json, docProps.title).replace(/\.odt$/, '.docx');
  }

  // A chrome the embedding host picked is not the reader's own choice to keep; once the
  // reader switches it, it is theirs.
  let hostChrome: ChromeMode | null = null;
  $effect(() => {
    if (chromeMode === hostChrome) return;
    hostChrome = null;
    saveChromeMode(chromeMode);
  });

  $effect(() => {
    saveFormattingMarks(showFormattingMarks);
  });

  $effect(() => {
    saveFieldShading(showFieldShading);
  });

  $effect(() => {
    savePageLabels(showPageLabels);
  });

  // Likewise a ruler the host switched on or off.
  // An unstored ruler (the installation's default, or the window's) is not written either.
  let hostRuler: boolean | null = rulerStored() ? null : loadRuler();
  $effect(() => {
    if (showRuler === hostRuler) return;
    hostRuler = null;
    saveRuler(showRuler);
  });

  $effect(() => {
    saveSplitView(splitView);
  });

  $effect(() => {
    savePageColumns(pageColumns);
  });

  // On a phone only a view the user turns to is kept, not the one it starts in nor the
  // pages laid out for a print or a header.
  let keptView = untrack(() => viewMode);
  $effect(() => {
    const mode = viewMode, passing = printingLayout();
    if (PHONE_VIEW && (mode === keptView || passing || viewBeforePrint !== null || viewBeforeZone !== null)) return;
    keptView = mode;
    saveViewMode(mode);
  });
  // A header or footer stands on a page, so editing one brings print layout. A phone goes
  // back to its view after it.
  let viewBeforeZone: ViewMode | null = null;
  $effect(() => {
    const editing = !!hfActive;
    untrack(() => {
      if (editing && viewMode !== 'print') {
        if (PHONE_VIEW) viewBeforeZone = viewMode;
        viewMode = 'print';
      } else if (!editing && viewBeforeZone) {
        if (viewMode === 'print') viewMode = viewBeforeZone;
        viewBeforeZone = null;
      }
    });
  });

  $effect(() => {
    saveFocusDim(focusDim);
  });

  // An empty document at startup is one page, as after New, so it opens without the page grid.
  $effect(() => {
    if (editor) untrack(() => { if (!isDocNonEmpty()) pageColumns = 1; });
  });

  persistLayout();

  $effect(() => {
    applyTabIntervalVar(layout.tabIntervalCm);
  });

  $effect(() => {
    saveDocumentLanguage(documentLanguage);
    saveDocumentLanguageOther(documentLanguageOther);
    saveDocumentLanguageTag(documentLanguageTag);
    void spellController.setLanguage(westernCode(documentLanguage, documentLanguageOther), spellAltCode(documentLanguage, documentLanguageOther, locale()));
    // A table cell's number is read and written in the document's language.
    setTableLanguage(documentLanguage);
    setGrammarLanguage(westernCode(documentLanguage, documentLanguageOther));
  });

  $effect(() => {
    saveHfDoc('header', headerDoc);
  });

  $effect(() => {
    saveHfDoc('footer', footerDoc);
  });

  $effect(() => {
    saveHfDoc('header', headerFirstDoc, 'first');
  });

  $effect(() => {
    saveHfDoc('footer', footerFirstDoc, 'first');
  });

  $effect(() => {
    saveHfDoc('header', headerEvenDoc, 'even');
  });

  $effect(() => {
    saveHfDoc('footer', footerEvenDoc, 'even');
  });

  $effect(() => {
    saveExtraHfSections(extraHfSections);
  });

  // A section linked to the one before keeps copies of its zones, so every reader (layers,
  // pagination, both exports) sees the zones the page shows.
  $effect(() => {
    const all = [hfSetOfState(), ...extraHfSections];
    const linked = linkZones(all);
    if (linked !== all) extraHfSections = linked.slice(1);
  });

  $effect(() => {
    saveDocName(documentName);
    saveDocFormat(documentFormat);
    saveDocProtected(docProtected);
  });
  $effect(() => {
    if (!volatile) saveDocUnsaved(dirty);
  });

  // Edit Field on a title, author or file name: the values are the document's properties.
  $effect(() => {
    const onEdit = (e: Event) => {
      const { type, pos } = (e as CustomEvent<EditFieldDetail>).detail;
      if (type === 'docInfoField') openDocProps((activeEditor as Editor | null)?.state.doc.nodeAt(pos)?.attrs.kind ?? null);
      else if (type === 'variableField') variablesOpen = true;
      else if (type === 'conditionalText') openConditional(pos);
    };
    const onVariables = () => (variablesOpen = true);
    const onConditional = () => openConditional(null);
    const onHidden = () => {
      const from = (activeEditor as Editor | null)?.state.selection.$from;
      let condition = '';
      from?.parent.forEach((c) => { if (c.type.name === 'hiddenParagraph') condition = c.attrs.condition; });
      hiddenParagraphCondition = condition;
      hiddenKept = activeEditor && holdSelection(activeEditor as Editor);
      hiddenParagraphOpen = true;
    };
    const onDocProps = (e: Event) => openDocProps((e as CustomEvent<{ focus?: string }>).detail?.focus ?? null);
    const onEmpty = (e: Event) => {
      const kind = (e as CustomEvent<{ kind: Exclude<DocInfoKind, 'fileName'> }>).detail.kind;
      fieldNotice = { message: t().fields.empty[kind], kind };
    };
    window.addEventListener(EDIT_FIELD_EVENT, onEdit);
    window.addEventListener(OPEN_DOC_PROPERTIES_EVENT, onDocProps);
    window.addEventListener(DOC_INFO_EMPTY_EVENT, onEmpty);
    window.addEventListener(OPEN_VARIABLES_EVENT, onVariables);
    window.addEventListener(OPEN_CONDITIONAL_TEXT_EVENT, onConditional);
    window.addEventListener(OPEN_HIDDEN_PARAGRAPH_EVENT, onHidden);
    return () => {
      window.removeEventListener(EDIT_FIELD_EVENT, onEdit);
      window.removeEventListener(OPEN_DOC_PROPERTIES_EVENT, onDocProps);
      window.removeEventListener(DOC_INFO_EMPTY_EVENT, onEmpty);
      window.removeEventListener(OPEN_VARIABLES_EVENT, onVariables);
      window.removeEventListener(OPEN_CONDITIONAL_TEXT_EVENT, onConditional);
      window.removeEventListener(OPEN_HIDDEN_PARAGRAPH_EVENT, onHidden);
    };
  });

  // Conditional text: a new one at the caret, or the one at `pos` of the editor in use.
  function openConditional(pos: number | null) {
    const ed = activeEditor as Editor | null;
    const node = ed && pos !== null ? ed.state.doc.nodeAt(pos) : null;
    conditionalEdit?.held.release();
    conditionalEdit = ed && node?.type.name === 'conditionalText'
      ? { held: new HeldNode(ed, pos!), fields: { condition: node.attrs.condition, then: node.attrs.then, else: node.attrs.else } } : null;
    conditionalOpen = true;
  }

  function applyConditional(fields: { condition: string; then: string; else: string }): boolean {
    if (conditionalEdit) {
      const { held } = conditionalEdit, pos = held.take();
      if (pos === null) return false;
      held.editor.chain().focus().updateConditionalText(pos, fields).run();
    } else (activeEditor as Editor | null)?.chain().focus().insertConditionalText(fields).run();
    return true;
  }

  function applyVariables(variables: UserVariable[]) {
    const next: DocProperties = { ...docProps };
    if (variables.length) next.variables = variables; else delete next.variables;
    docProps = next;
    saveDocProperties(next);
  }

  // Variable fields and conditional text show the document's variables as they change.
  $effect(() => setVariables(docProps.variables, editor));

  // The title, author and file name fields show the document's values as they change.
  $effect(() => {
    const name = documentName.trim();
    const { title, author, subject, keywords, description } = docProps;
    setDocInfo({ title, author, subject, keywords, description, fileName: name ? `${name}.${documentFormat}` : '' }, editor);
  });

  // An empty one shows its property's name, faint, on screen only (editor.css): never printed or saved.
  $effect(() => {
    for (const k of ['title', 'author', 'subject', 'keywords', 'description'] as const)
      document.documentElement.style.setProperty(`--docinfo-empty-${k}`, JSON.stringify(docInfoName(t(), k)));
  });

  function setZoom(value: number, keepFit = false) {
    if (phoneFlow) {
      phoneZoom = clampZoom(value);
      savePhoneZoom(phoneZoom);
      return;
    }
    if (!keepFit) setZoomFit('none');
    pageZoom = clampZoom(value);
    prefs.setItem('edentext-zoom', String(pageZoom));
  }
  // Page width and whole page follow the window until another zoom is chosen.
  // A first start in a window narrower than the page fits its width rather than cutting it.
  let pageFit = $state<ZoomFit>((['pageWidth', 'wholePage'] as ZoomFit[]).find((f) => f === prefs.getItem('edentext-zoom-fit'))
    ?? (typeof presetZoom === 'string' ? presetZoom : presetZoom === undefined && (PHONE_VIEW || (prefs.getItem('edentext-zoom') === null && innerWidth < 860)) ? 'pageWidth' : 'none'));
  const zoomFit = $derived<ZoomFit>(phoneFlow ? 'none' : pageFit);
  function setZoomFit(fit: ZoomFit) {
    // There is a page to fit in print layout only.
    if (phoneFlow && fit !== 'none') viewMode = 'print';
    pageFit = fit;
    prefs.setItem('edentext-zoom-fit', fit);
  }
  let zoomMenuOpen = $state(false);
  backCloses(() => zoomMenuOpen, () => (zoomMenuOpen = false));

  // A restored backup changed what is stored: the window shows it without a reload.
  const restoredPrefs: Record<string, () => void> = {
    'edentext-theme': () => selectTheme(loadTheme(), false),
    'edentext-accent': () => applyAccent(loadAccent()),
    'edentext-app-language': () => void setLocale(loadAppLanguage()),
    'edentext-formatting-marks': () => (showFormattingMarks = loadFormattingMarks()),
    'edentext-field-shading': () => (showFieldShading = loadFieldShading()),
    'edentext-page-labels': () => (showPageLabels = loadPageLabels()),
    'edentext-ruler': () => { hostRuler = null; showRuler = loadRuler(); },
    'edentext-page-columns': () => { pageColumns = loadPageColumns(); if (pageColumns > 1) splitView = false; },
    'edentext-split': () => (splitView = loadSplitView() && pageColumns < 2),
    'edentext-view-mode': () => (viewMode = loadViewMode()),
    'edentext-phone-view': () => (viewMode = loadViewMode()),
    'edentext-phone-zoom': () => (phoneZoom = loadPhoneZoom()),
    'edentext-focus-dim': () => (focusDim = loadFocusDim()),
    'edentext-zoom': () => (pageZoom = clampZoom(parseInt(prefs.getItem('edentext-zoom') ?? '100', 10))),
    'edentext-zoom-fit': () => (pageFit = (['pageWidth', 'wholePage'] as ZoomFit[]).find((f) => f === prefs.getItem('edentext-zoom-fit')) ?? 'none'),
  };
  for (const [key, reread] of Object.entries(restoredPrefs)) onRestored(key, reread);

  function selectTheme(m: ThemeMode, keep = true) {
    themeMode = m;
    if (keep) saveTheme(m);
    applyTheme(m);
    themeOpen = false;
  }

  function toggleToolbar() {
    toolbarExpanded = !toolbarExpanded;
    saveToolbarExpanded(toolbarExpanded);
  }

  // The island's Tools category, kept across sessions like the row's open state.
  const storedCategory = loadToolbarCategory();
  let toolbarCategory = $state<Category>(isCategory(storedCategory) ? storedCategory : 'home');
  $effect(() => saveToolbarCategory(toolbarCategory));

  // Where shared sessions go (`collab/channel.ts`); none embedded or without a relay.
  probeRelay();

  // The island's command search: the ribbon's index, offered while the control is there —
  // a contextual tab's commands while its floating toolbar is shown.
  // Join links still work with the offer switched off: someone sent this user there on purpose.
  let collabOffered = $derived(!!collabRelay() && collabSettings().offer);
  let islandShown = $derived([...TABS, ...(activeTick >= 0 ? contextualTabs(activeEditor, hfActive) : [])] as Tab[]);
  let islandCommands = $derived(searchableCommands([
    ...RIBBON_COMMANDS,
    ...styleCommands(visibleStyles(styleSheet(), showAllStyles()).map((s) => s.name)),
  ], islandShown, { ai: aiEnabled(), volatile, embedded, dictation: dictationAvailable(), collab: collabOffered, templates: { ...templateOffer(), gallery: ownTemplateOffer().gallery }, ownTemplates: ownTemplateOffer().save }).filter((c) => !RIBBON_ONLY.has(c.id)));

  // Where the island keeps a command: its own place if it moved one, the ribbon's tab otherwise.
  function islandPlace(c: RibbonCommand): { category: Category | null; via?: string } {
    const tab = c.id in ISLAND_PLACE ? ISLAND_PLACE[c.id].tab : tabOf(c, islandShown);
    return { category: tab ? categoryOf(tab) : null, via: islandVia(c) };
  }

  const focusActiveEditor = () => { const view = (activeEditor as Editor | null)?.view; if (view) focusInPlace(view); };

  const findCommand = (id: string) => document.querySelector(`main [data-cmd="${CSS.escape(id)}"]`);

  // A hit is clicked where it lives, so the user sees the place and a disabled one stays
  // disabled: the File commands in the Save menu, the rest in their Tools category unless
  // the first row or a floating toolbar already shows them.
  async function runIslandCommand(c: RibbonCommand) {
    closeMenu();
    themeOpen = false;
    if (c.direct) return runShortcut(c.id as ShortcutId);
    const { category, via } = islandPlace(c);
    if (c.tab === null && !findCommand(via ?? c.id)) exportMenuOpen = true;
    else if (!findCommand(via ?? c.id) && category) {
      toolbarExpanded = true;
      saveToolbarExpanded(true);
      toolbarCategory = category;
    }
    await domUpdated();
    if (via) {
      actOnCommand(findCommand(via));
      await domUpdated();
    }
    actOnCommand(findCommand(c.id));
  }

  // Horizontal toolbar scrolling: when too narrow for all buttons, the toolbar stack
  // is translated left via a custom scrollbar (a native one auto-hides on macOS), so
  // the document stays centered — the page itself never scrolls horizontally.
  const MIN_THUMB = 24;
  let toolbarClipEl: HTMLDivElement | null = $state(null);
  let toolbarStackEl: HTMLDivElement | null = $state(null);
  // The track lives inside the island (header / expanded row) so its dropdowns can
  // paint above it, and is counter-translated so it stays viewport-fixed while the
  // stack scrolls. Its width spans the visible island minus an edge inset.
  const STACK_PAD_PX = 13.6; // 0.85rem — keep in sync with .toolbar-stack padding
  const TRACK_EDGE = 20;     // track inset from the island's side edges
  let toolbarStackWidth = $state(0); // full content width of the stack
  let toolbarViewWidth = $state(0);  // visible (clipped) width
  let tbScroll = $state(0);          // offset from the stack's start edge in px
  // The stack overflows towards the end side, so its offsets run that way too.
  const tbSign = $derived(uiRtl() ? -1 : 1);
  let tbOverflow = $derived(Math.max(0, toolbarStackWidth - toolbarViewWidth));
  let tbTrackW = $derived(Math.max(0, toolbarViewWidth - 2 * (STACK_PAD_PX + TRACK_EDGE)));
  // Thumb: proportional, but capped short (25% of the track) so it reads clearly.
  let thumbWidth = $derived(
    toolbarStackWidth > 0
      ? Math.max(MIN_THUMB, Math.min(0.25 * tbTrackW, (toolbarViewWidth / toolbarStackWidth) * tbTrackW))
      : 0,
  );
  let thumbTravel = $derived(Math.max(0, tbTrackW - thumbWidth));
  let thumbLeft = $derived(tbOverflow > 0 ? (tbScroll / tbOverflow) * thumbTravel : 0);

  // Track the stack's content width and the visible width; clamp the offset into
  // range when either changes (e.g. window resize, toolbar expand/collapse).
  $effect(() => {
    const clip = toolbarClipEl, stack = toolbarStackEl;
    if (!clip || !stack) return;
    const measure = () => {
      toolbarViewWidth = clip.clientWidth;
      toolbarStackWidth = stack.scrollWidth;
      tbScroll = Math.min(tbScroll, Math.max(0, toolbarStackWidth - toolbarViewWidth));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(clip);
    ro.observe(stack);
    measure();
    return () => ro.disconnect();
  });

  // Wheel over the toolbar scrolls it horizontally (it has no vertical scroll), so a
  // trackpad/mouse can pan to the hidden buttons without grabbing the scrollbar.
  function onToolbarWheel(e: WheelEvent) {
    // A zoom gesture, not a pan: zoom the document rather than let the browser scale
    // the whole app. No pointer anchor here — the document isn't under the cursor.
    if (e.ctrlKey) {
      e.preventDefault();
      setZoom(zoom * wheelZoomFactor(e.deltaY, e.deltaMode));
      return;
    }
    if (tbOverflow <= 0) return;
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX * tbSign : e.deltaY;
    if (delta === 0) return;
    e.preventDefault();
    tbScroll = Math.min(tbOverflow, Math.max(0, tbScroll + delta));
  }

  // Custom scrollbar drag. All handlers live on the track; a press outside the thumb
  // first jumps it under the pointer, then both modes drag from there.
  let tbDragX = 0, tbDragScroll = 0, tbDragging = false;
  function onScrollbarPointerDown(e: PointerEvent) {
    if (thumbTravel <= 0) return;
    const track = e.currentTarget as HTMLElement;
    // The track overlays the island: suppress native text selection under the
    // drag, and re-focus manually since preventDefault also blocks click-focus.
    e.preventDefault();
    track.focus();
    const thumb = track.querySelector('.toolbar-scrollbar-thumb');
    if (!thumb?.contains(e.target as Node)) {
      const rect = track.getBoundingClientRect();
      const fromStart = (uiRtl() ? rect.right - e.clientX : e.clientX - rect.left) / uiScale();
      tbScroll = Math.min(tbOverflow, Math.max(0, ((fromStart - thumbWidth / 2) / thumbTravel) * tbOverflow));
    }
    tbDragging = true;
    tbDragX = e.clientX;
    tbDragScroll = tbScroll;
    track.setPointerCapture(e.pointerId);
  }
  function onScrollbarPointerMove(e: PointerEvent) {
    if (!tbDragging || thumbTravel <= 0) return;
    const delta = (((e.clientX - tbDragX) * tbSign) / uiScale() / thumbTravel) * tbOverflow;
    tbScroll = Math.min(tbOverflow, Math.max(0, tbDragScroll + delta));
  }
  function onScrollbarPointerUp(e: PointerEvent) {
    tbDragging = false;
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* already released */ }
  }
  function onScrollbarKeydown(e: KeyboardEvent) {
    if (thumbTravel <= 0) return;
    let next = tbScroll;
    if (e.key === 'ArrowLeft') next -= 40 * tbSign;
    else if (e.key === 'ArrowRight') next += 40 * tbSign;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tbOverflow;
    else return;
    e.preventDefault();
    tbScroll = Math.min(tbOverflow, Math.max(0, next));
  }

  // Combined height + opacity transition: the extended toolbar slides and fades
  // in/out as one motion when the toolbar is expanded/collapsed.
  function expand(node: HTMLElement, { duration = 180 } = {}) {
    const h = node.scrollHeight;
    return {
      duration,
      easing: cubicOut,
      css: (t: number) => `overflow: hidden; height: ${t * h}px; opacity: ${t};`,
    };
  }

  function clickOutside(node: HTMLElement) {
    function handler(e: MouseEvent) {
      if (!node.contains(e.target as Node)) themeOpen = false;
    }
    window.addEventListener('mousedown', handler);
    return { destroy() { window.removeEventListener('mousedown', handler); } };
  }

  // The file the document is saved to (File System Access API), and its modification
  // time as last read or written, so a save notices the file changed elsewhere.
  let fileHandle: FileSystemFileHandle | null = $state(null);
  let fileModified = 0;
  // The password the document is saved with. Session-only: it is never written to
  // localStorage, and the autosaved copy there stays unencrypted.
  let docPassword: string | null = $state(null);
  // Set after a reload: the document is protected, but the password went with the session.
  let passwordLost = $state(loadDocProtected());
  let docProtected = $derived(docPassword !== null || passwordLost);
  // Set while the file input is picking a file to compare with, not one to open.
  let compareTheirs: boolean | null = null;
  let recordLockOpen = $state(false);
  let recordLockWrong = $state(false);
  // What asked for the password: accepting or rejecting goes on once it is given.
  let afterUnlock: (() => void) | null = null;
  let passwordSetOpen = $state(false);
  let setResolve: ((decided: boolean) => void) | null = null;
  let passwordAskOpen = $state(false);
  let passwordWrong = $state(false);
  let askResolve: ((password: string | null) => void) | null = null;
  // Word's and LibreOffice's recent-documents list; a click reopens the file itself.
  // Only a browser with the File System Access API has handles to reopen from, so
  // elsewhere the list stays empty; a startup prune drops entries whose handle is gone.
  const fsSupported = supportsFsAccess();
  let recentFiles: RecentFile[] = $state(fsSupported ? loadRecentFiles() : []);
  if (fsSupported) void pruneRecentFiles().then((list) => (recentFiles = list));
  // With autosave off no file is recorded, so the menus offer none; Settings still clears the old list.
  const menuRecentFiles = $derived(volatile ? [] : recentFiles);
  // A reload keeps the document's file, as long as the recent list still holds its handle.
  const boundFile = fsSupported ? loadDocFile() : null;
  const boundHandle = boundFile && getHandle(boundFile.id).then((h) => {
    if (h && !fileHandle) { fileHandle = h; fileModified = boundFile.modified; }
  });

  // A name typed over the bound file's is a new file: the next Save asks where to put it,
  // as Save As does, instead of writing the old file under its old name.
  function nameCommitted() {
    documentName = documentName.trim();
    if (fileHandle && documentName && documentName !== docNameOfFile(fileHandle.name)) {
      fileHandle = null;
      saveDocFile(null);
    }
  }

  // Remember the file just opened or saved for the next reload and the next save's check.
  async function bindFile(): Promise<void> {
    const id = fileHandle && recentFiles[0]?.id;
    fileModified = (await fileHandle?.getFile().catch(() => null))?.lastModified ?? 0;
    saveDocFile(id ? { id, modified: fileModified } : null);
  }
  let fileInput: HTMLInputElement | null = $state(null);
  let pdfBusy = $state(false);
  // What the status bar's spinner names; a layout left running after it keeps the name.
  let busyTask = $state<BusyTask | null>(null);
  let busyProgress = $state<number | null>(null);
  // The spinner is painted before a long synchronous step starts, or not until after it.
  const painted = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  // The raster copies are the editor's own pages: hidden text the marks show would leave
  // its lines empty there, so they are laid out with the marks off (Editor.svelte re-paginates).
  // Printing hidden text lays it out the other way round: with the marks on.
  // Web and draft view have no pages to copy, so those are laid out as pages meanwhile,
  // and the page shows the markup the print does (`printView`).
  // Settled is a layout whose fields have read it: an index's numbers follow the pass, and their
  // width can ask for another.
  async function pagesSettled(until: number): Promise<void> {
    for (let quiet = 0; quiet < 2 && editor && Date.now() < until;) {
      quiet = isPaginating(editor.view) || fieldsDue(editor.view) ? 0 : quiet + 1;
      await painted();
    }
  }
  // The document as `view` shows it (a finished text finished, merged paragraphs included), read
  // once the pages are laid out: its fields took their numbers from them.
  function shownJson(view = printView()): TiptapNode {
    const doc = editor!.state.doc;
    return squareless((view.hideDeletions || view.hideInsertions ? settledDoc(doc, view.hideDeletions) : doc).toJSON() as TiptapNode);
  }
  const bodyScroller = () => editor?.view.dom.closest('.editor') ?? null;
  // Out of the pages, at the text's own height and then its zoom, the reader is where they were.
  async function backAt(top: number): Promise<void> {
    for (let i = 0; i < 2; i++) {
      await painted();
      const el = bodyScroller();
      if (el) el.scrollTop = top;
    }
  }
  // One at a time: a second would take the first's pages for the view to go back to.
  let layoutTurn: Promise<unknown> = Promise.resolve();
  function withPrintLayout<T>(run: () => Promise<T>, marksOn = false): Promise<T> {
    const turn = layoutTurn.then(() => laidOut(run, marksOn));
    layoutTurn = turn.catch(() => {});
    return turn;
  }
  // An index made or renewed in a view without pages gets its rows and numbers at once.
  let wanting = false;
  $effect(() => {
    const dom = editor?.view.dom;
    if (!dom) return;
    const wanted = () => {
      if (viewMode === 'print' || wanting) return;
      wanting = true;
      busyTask ??= 'updating';
      void withPrintLayout(async () => {}).finally(() => { wanting = false; if (busyTask === 'updating') busyTask = null; });
    };
    dom.addEventListener(PAGES_WANTED, wanted);
    return () => dom.removeEventListener(PAGES_WANTED, wanted);
  });
  async function laidOut<T>(run: () => Promise<T>, marksOn: boolean): Promise<T> {
    const marks = showFormattingMarks, mode = viewMode, printing = printingLayout();
    if ((marks === marksOn && mode === 'print' && (printing || printMarkup()) && !editorModule?.screenOnly?.()) || !editor) return run();
    const top = bodyScroller()?.scrollTop ?? 0;
    showFormattingMarks = marksOn;
    viewMode = 'print';
    setPrintingLayout(true);
    try {
      await painted();
      await painted();
      await pagesSettled(Date.now() + 15_000);
      return await run();
    } finally {
      showFormattingMarks = marks;
      viewMode = mode;
      setPrintingLayout(printing);
      if (mode !== 'print') await backAt(top);
    }
  }
  // The page a view without pages shows the text of, counted with the pages for a dialog that
  // offers it or their number; null in print layout, whose own count stands.
  let pageRead = $state<number | null>(null);
  async function countPages(): Promise<void> {
    pageRead = null;
    if (!editor || viewMode === 'print') return;
    const view = editor.view, box = view.dom.getBoundingClientRect(), screen = view.dom.closest('.editor')?.getBoundingClientRect() ?? box;
    const pos = view.posAtCoords({ left: box.left + box.width / 2, top: Math.max(box.top, screen.top) + 8 })?.pos ?? view.state.selection.head;
    busyTask ??= 'updating';
    await withPrintLayout(async () => { pageRead = pageOfPos(view, pos); });
    if (busyTask === 'updating') busyTask = null;
  }
  // The page grid builds a view of the whole document per cell, seconds on a long one,
  // so the editor takes a new page count only once the spinner is on screen.
  let gridColumns = $state(loadPageColumns());
  $effect(() => {
    const n = pageColumns;
    if (n === untrack(() => gridColumns)) return;
    if (n <= 1) {
      gridColumns = n;
      return;
    }
    untrack(() => (busyTask ??= 'updating'));
    painted().then(() => {
      gridColumns = pageColumns;
      return painted();
    }).then(() => {
      if (busyTask === 'updating') busyTask = null;
    });
  });
  let exportMenuOpen = $state(false);
  let saveFormatOpen = $state(false);
  // Opened by Save As, which offers the templates too; the first Save asks for a document format.
  let saveFormatAs = $state(false);

  // The editable zones as one section — section 1 of the export.
  function hfSetOfState(): HfSet {
    return {
      header: headerDoc, footer: footerDoc,
      headerFirst: headerFirstDoc, footerFirst: footerFirstDoc,
      headerEven: headerEvenDoc, footerEven: footerEvenDoc, ...firstSectionOwn(),
    };
  }

  // odf-kit export options for the current header/footer + page geometry.
  function hfOpts() {
    return {
      header: headerDoc, footer: footerDoc,
      headerFirst: headerFirstDoc, footerFirst: footerFirstDoc, differentFirstPage: layout.differentFirstPage,
      headerEven: headerEvenDoc, footerEven: footerEvenDoc, differentOddEven: layout.differentOddEven,
      pageCount: numPages,
      sections: [hfSetOfState(), ...extraHfSections],
      headerDistanceCm: layout.hfDistances.header, footerDistanceCm: layout.hfDistances.footer,
    };
  }

  function isDocNonEmpty(): boolean {
    if (!editor) return false;
    // More than the one empty paragraph: a picture or a table alone is content too.
    const body = editor.state.doc.content.size > 2;
    return body || !hfIsEmpty(headerDoc) || !hfIsEmpty(footerDoc) || !hfIsEmpty(headerFirstDoc) || !hfIsEmpty(footerFirstDoc) || !hfIsEmpty(headerEvenDoc) || !hfIsEmpty(footerEvenDoc);
  }

  // Drop the undo/redo stack after loading a document, so it can't be undone back
  // into the previous one. prosemirror-history has no clear command, so re-create
  // the state with a fresh history plugin on the same doc.
  function resetHistory() {
    if (!editor) return;
    // A backend with a stack of its own clears it; the history plugin has no clear.
    if (undoBackend().reset) {
      resetHistoryLog();
      tick++;
      return;
    }
    const { state, view } = editor;
    view.updateState(EditorState.create({
      doc: state.doc, selection: state.selection, plugins: state.plugins,
    }));
    resetHistoryLog();
    tick++;
  }

  // Putting a document in front of the reader is not an edit: while revisions are
  // recorded, the RECORDING meta keeps the whole file from arriving as this author's
  // insertion. Both word processors record what is typed after an open, not the file.
  // A new document opens at its start: the old caret and scroll offset would drop the
  // reader deep into a document that has not paginated yet.
  function loadContent(content: Content): void {
    documentReplaced();
    pictureWaitOver();
    editor?.chain().setMeta(DOCUMENT_OPENED, true).setMeta(RECORDING, true).setMeta(RESTRICTION_BYPASS, true).cancelCommentDraft().setContent(wrapLooseTextBoxes(content))
      .command(({ tr }) => { tr.setSelection(Selection.atStart(tr.doc)); return true; }).run();
    dropOrphanPictures(editor?.view ?? null);
    editor?.view.dom.closest('.editor')?.scrollTo({ top: 0 });
  }

  // A text box used to be a block of its own; it is inline now, so a document written
  // before that (an autosave, a recent file) would lose every box it holds to the
  // schema. Give each one the paragraph it now needs.
  function wrapLooseTextBoxes(content: Content): Content {
    if (!content || typeof content !== 'object' || Array.isArray(content)) return content;
    const doc = content as { content?: { type?: string }[] };
    if (!doc.content?.some(n => n?.type === 'textBox')) return content;
    return { ...doc, content: doc.content.map(n =>
      n?.type === 'textBox' ? { type: 'paragraph', content: [n] } : n) } as Content;
  }

  // Every document side-car at its default; the $effects persist these. New, a template
  // and an opened file start from it, the latter two then assign only what they name,
  // so nothing a file leaves out carries over from the previous document.
  function resetDocumentSettings() {
    zoneEpoch++;
    hfActive = null;
    headerDoc = null;
    footerDoc = null;
    headerFirstDoc = null;
    footerFirstDoc = null;
    headerEvenDoc = null;
    footerEvenDoc = null;
    resetLayout();
    languageBefore = null;
    documentLanguage = defaultDocumentLanguage();
    documentLanguageOther = null;
    documentLanguageTag = null;
    extraHfSections = [];
    documentName = '';
    // Recording belongs to the document, so a new one starts off, as it does in both.
    setRecordLock(null);
    setRecordChanges(false);
    setEditRestriction(null);
    docProps = { ...EMPTY_DOC_PROPERTIES };
    saveDocProperties(docProps);
    fileHandle = null;
    fileModified = 0;
    saveDocFile(null);
    documentFormat = 'odt';
    documentHasFile = false;
    cleanFromFile = false;
    setMacros(null);
    setDraftPlace(null);
    keepCommentTexts(new Set());
    docPassword = null;
    passwordLost = false;
    namedLosses.clear();
    // Styles and note settings live in the document, so a new one starts from the built-ins
    // (the default style in the font Settings names; a file or template replaces the sheet).
    setStyleSheet(newDocumentStyleSheet());
    setNoteSettings(DEFAULT_NOTE_SETTINGS);
    // The mail-merge data source belongs to the document it was picked for.
    setMergeSource(null);
    docSignatures = [];
    signatureWarned = false;
  }

  function setMacros(macros: MacroPayload | null) {
    docMacros = macros;
    void saveMacros(macros);
  }

  // A blank document: the settings plus the page grid and the embedded fonts, which an
  // opened file replaces itself.
  function resetDocumentState() {
    resetDocumentSettings();
    // A new document is one page, so the page grid would show only empty cells.
    pageColumns = 1;
    clearEmbeddedFonts();
    noteEmbeddedFonts([]);
    void clearEmbeddedFontStore();
  }

  // An empty document with every side-car at its default; New and the embed host's `new`.
  function startBlank() {
    loadContent('<p></p>'); // onUpdate fires → autosave
    documentEpoch++;
    resetHistory();
    resetDocumentState();
    layout.pageRtl = defaultPageRtl(documentLanguage);
    markOpened();
  }

  // Changes no file has yet: any content where there is no file (or only a session's copy).
  // Read now, not from `dirty`, which lags an edit by its timer.
  function hasUnsavedWork(): boolean {
    if (!editor) return false;
    if (!cleanFromFile || collabKey) return isDocNonEmpty();
    return differs();
  }

  // Before New, a template or another file replaces unsaved work: Save (and go on only once
  // it is saved), Don't save (a copy stays under Recent documents), or Cancel. True = go on.
  async function settleUnsaved(): Promise<boolean> {
    if (!editor || !hasUnsavedWork()) return true;
    const name = documentName || t().app.untitled;
    let choice = await askUnsaved(name, volatile ? 'lost' : 'kept');
    // A copy that does not fit is said so: the reader saves, lets the work go or stays.
    if (choice === 'discard' && !volatile && editor && !(await keepReplacedCopy(editor))) choice = await askUnsaved(name, 'full');
    if (choice === 'cancel') return false;
    if (choice === 'save') return saveBeforeLeaving();
    return true;
  }

  // Save as the button does; where it first asks for a format (and in a download the name),
  // the save runs from that pick, so it is waited for. Saved = nothing unsaved is left.
  let formatPicked: ((picked: { saving: Promise<void> } | null) => void) | null = null;
  async function saveBeforeLeaving(): Promise<boolean> {
    await handleSave();
    if (saveFormatOpen) {
      const picked = await new Promise<{ saving: Promise<void> } | null>((done) => (formatPicked = done));
      formatPicked = null;
      if (!picked) return false;
      await picked.saving;
    }
    return !hasUnsavedWork();
  }
  $effect(() => { if (!saveFormatOpen) untrack(() => formatPicked?.(null)); });
  function pickSaveFormat(kind: SaveKind, name?: string) {
    // Taken first: the dialog closing under the save would answer it as cancelled. The save
    // runs on every pick; `picked?.(…)` alone would skip it where nothing waits for it.
    const picked = formatPicked;
    formatPicked = null;
    const saving = kind === 'ott' || kind === 'dotx' || kind === 'dotm' ? handleSaveTemplate(kind, name) : handleSaveAs(kind, name);
    picked?.({ saving });
  }

  async function handleNew() {
    if (!editor || embedded || leaveFirst({ blank: true })) return;
    if (!(await settleUnsaved())) return;
    startBlank();
    editor.commands.focus();
  }

  // A built-in template: a full reset, then the template's content and side-cars —
  // the same set an .ott import adopts. No file handle, so the first Save asks where.
  async function applyTemplate(entry: TemplateEntry, asked = false) {
    if (!editor || (!asked && leaveFirst({ template: entry.id }))) return;
    if (!asked && !(await settleUnsaved())) return;
    if (!editor) return;
    openBuilt(entry.build(), entry.name(), true);
  }

  // The mail merge's labels, from its data source or a typed address: nowhere saved yet, so
  // the next New asks. The source stays, so a corrected sheet can be made from it again.
  async function applyLabels(data: TemplateData, asked = false) {
    if (!editor || (!asked && leaveFirst({ built: data }))) return;
    if ((!asked && !(await settleUnsaved())) || !editor) return;
    const source = mailMerge.source;
    openBuilt(data, t().mailMerge.labels, false);
    setMergeSource(source, editor);
  }

  // A document this app builds: a full reset, then its content and side-cars. One from a
  // template counts as unchanged until edited; the reader's own data takes the page's direction.
  function openBuilt(data: TemplateData, name: string, template: boolean) {
    if (!editor) return;
    loadContent(data.content);
    documentEpoch++;
    resetHistory();
    resetDocumentState();
    if (data.format) layout.pageFormat = data.format;
    if (data.margins) layout.pageMargins = { ...data.margins };
    if (data.styles?.length) {
      const sheet = styleSheet();
      const paragraph = { ...sheet.paragraph };
      for (const s of data.styles) paragraph[s.name] = s;
      setStyleSheet({ ...sheet, paragraph });
    }
    layout.foldMarks = data.foldMarks === true;
    documentName = name;
    if (template) cleanFromFile = true;
    layout.pageRtl = template ? data.rtl === true : defaultPageRtl(documentLanguage);
    markOpened();
    editor.commands.focus();
  }

  // An installation's template: fetched first, so a failure leaves the open document as
  // it is, then opened as an .ott is, whatever its extension. Embedded, the host hears of it.
  async function applyHostTemplate(entry: HostTemplate, asked = false) {
    if (!editor || (!asked && leaveFirst({ template: entry.id }))) return;
    const name = pickText(entry.name, locale());
    busyTask = 'loading';
    let bytes: Uint8Array;
    try {
      bytes = await hostTemplateBytes(entry);
      if (isProtected(bytes)) throw new Error('a template cannot be password-protected');
    } catch (err) {
      busyTask = null;
      console.error('[templates] Could not load', entry.url ?? entry.fileName, err);
      alert(t().templates.loadFailed);
      return;
    }
    busyTask = null;
    if (!(await applyImport(bytes, null, entry.fileName, undefined, asked, name))) return;
    if (embedded) notify('template', { template: entry.id, name });
    editor?.commands.focus();
  }

  // One of the reader's own templates, opened as an installation's is; it may ask for its password.
  async function ownTemplateBytes(entry: OwnTemplate): Promise<Uint8Array | null> {
    const bytes = await readTemplateBytes(entry.id).catch((err) => (console.error('[templates] Could not read', err), null));
    if (!bytes) alert(t().templates.loadFailed);
    return bytes;
  }
  async function applyOwnTemplate(entry: OwnTemplate, asked = false) {
    if (!editor || (!asked && leaveFirst({ template: entry.id }))) return;
    const bytes = await ownTemplateBytes(entry);
    if (bytes && await applyImport(bytes, null, entry.fileName, undefined, asked, entry.name)) editor?.commands.focus();
  }
  async function downloadOwnTemplate(entry: OwnTemplate) {
    const bytes = await ownTemplateBytes(entry);
    try {
      if (bytes) await saveDocument(bytes, entry.fileName, extensionOf(entry.fileName) as SaveKind);
    } catch (err) {
      if ((err as DOMException)?.name !== 'AbortError') reportLoadFailure(t().dialogs.couldNotSave, err);
    }
  }

  // Replace the document with a parsed .odt; adopt its geometry/header/footer and
  // track the source handle (null for the fallback file input) so Save overwrites it.
  // Distinct explicit font names (textStyle marks, either half of the pair) anywhere in a
  // TipTap JSON tree.
  function collectFontFamilies(node: unknown, out: Set<string>): void {
    if (!node || typeof node !== 'object') return;
    const n = node as { marks?: { type?: string; attrs?: { fontFamily?: unknown; fontFamilyAsian?: unknown } }[]; content?: unknown[] };
    if (Array.isArray(n.marks)) {
      for (const m of n.marks) {
        if (m?.type !== 'textStyle') continue;
        for (const f of [m.attrs?.fontFamily, m.attrs?.fontFamilyAsian]) if (typeof f === 'string') out.add(f);
      }
    }
    if (Array.isArray(n.content)) for (const c of n.content) collectFontFamilies(c, out);
  }

  // A lock without a key holds nothing to check a password against.
  async function openRecordLock(e: Event): Promise<void> {
    if (viewOnly()) return;
    afterUnlock = (e as CustomEvent<(() => void) | null>).detail ?? null;
    const lock = recordLock();
    if (lock && !hasPassword(lock)) { setRecordLock(null); afterUnlock?.(); return; }
    if (!lock && !(await ensureUserName())) return;
    recordLockWrong = false;
    recordLockOpen = true;
  }

  async function applyRecordLock(password: string | null): Promise<void> {
    if (password == null) return;
    const lock = recordLock();
    const { recordKey, protectionOpens } = await import('./lib/crypto/protect');
    if (!lock) {
      setRecordLock(await lockWith(password, 'trackedChanges'));
      setRecordChanges(true);
    } else if (await protectionOpens(lock, password)) {
      setRecordLock(null);
      afterUnlock?.();
    } else {
      recordLockWrong = true;
      recordLockOpen = true;
    }
  }

  // The key LibreOffice checks and the hash a DOCX gives Word, both from the one password.
  async function lockWith(password: string, edit: string): Promise<{ key: string; word: string }> {
    const [{ recordKey }, { wordProtectionAttrs }] = await Promise.all([import('./lib/crypto/protect'), import('./lib/crypto/wordProtection')]);
    const word = wordProtectionAttrs(password);
    return { key: await recordKey(password), word: edit === 'trackedChanges' ? ` w:edit="trackedChanges" w:enforcement="1"${word}` : word };
  }

  // Review ▸ Restrict Editing: recording under the record lock is one of its kinds.
  let restrictOpen = $state(false);
  let restrictWrong = $state(false);
  const restrictActive = $derived<RestrictKind | null>(editRestriction()?.mode ?? (recordLock() ? 'tracked' : null));
  const restrictNeedsPassword = $derived.by(() => {
    const p = editRestriction() ?? recordLock();
    return !!p && hasPassword(p);
  });

  function openRestrictEditing(): void {
    if (viewOnly()) return;
    restrictWrong = false;
    restrictOpen = true;
  }

  async function startRestriction(kind: RestrictKind, password: string | null): Promise<void> {
    if (kind === 'tracked') {
      if (!(await ensureUserName())) return;
      setRecordLock(password ? await lockWith(password, 'trackedChanges') : {});
      setRecordChanges(true);
      return;
    }
    setEditRestriction({ mode: kind, ...(password ? await lockWith(password, kind) : {}) });
    // The caret goes to the first form control, as it can stand nowhere else.
    if (kind === 'forms' && editor) {
      const tr = stepToControl(editor.state, 1);
      if (tr) editor.view.dispatch(tr);
      editor.commands.focus();
    }
  }

  async function stopRestriction(password: string): Promise<void> {
    const { protectionOpens } = await import('./lib/crypto/protect');
    const current = editRestriction() ?? recordLock();
    if (!current) return;
    if (hasPassword(current) && !(await protectionOpens(current, password))) {
      restrictWrong = true;
      restrictOpen = true;
      return;
    }
    if (editRestriction()) setEditRestriction(null);
    else setRecordLock(null);
  }

  // The view reads whether it is editable on its next update.
  $effect(() => {
    restrictionMode();
    untrack(() => editor?.view.dispatch(editor.state.tr));
  });

  function settleAsk(password: string | null): void {
    const resolve = askResolve;
    askResolve = null;
    resolve?.(password);
  }

  function applyPassword(password: string | null): void {
    if (viewOnly()) return;
    docPassword = password;
    passwordLost = false;
    setResolve?.(true);
    setResolve = null;
  }

  function cancelPasswordSet(): void {
    setResolve?.(false);
    setResolve = null;
  }

  // A reload keeps the document marked protected but not its password: the first save
  // asks for it again, or for the protection to be lifted, rather than writing the
  // file open. False = the user backed out, and the save with it.
  function ensurePassword(): Promise<boolean> {
    if (!passwordLost) return Promise.resolve(true);
    return new Promise((resolve) => {
      setResolve = resolve;
      passwordSetOpen = true;
    });
  }

  // Ask until the password fits or the user gives up; null means give up.
  async function unprotect(bytes: Uint8Array): Promise<{ bytes: Uint8Array; password: string } | null> {
    for (;;) {
      const password = await new Promise<string | null>((resolve) => {
        askResolve = resolve;
        passwordAskOpen = true;
      });
      if (password === null) return null;
      try {
        const plain = await decryptPackage(bytes, password);
        passwordWrong = false;
        return { bytes: plain, password };
      } catch (err) {
        if ((err as Error)?.message !== WRONG_PASSWORD) throw err;
        passwordWrong = true;
      }
    }
  }

  async function importBytes(bytes: Uint8Array, name: string) {
    let isDocx = /\.do[ct][xm]$/.test(name);
    // A file in a format neither importer reads is named as what it is, not as a broken package.
    const unsupported = unsupportedType(bytes, name);
    if (unsupported === 'rtf') return { result: (await import('./lib/import/rtf')).importRtf(bytes), isDocx: false, isRtf: true };
    if (unsupported && !textFormatOf(unsupported)) throw unsupportedError(unsupported as RefusedType);
    // Pre-decode any images in a format the browser can't render (TIFF, …) to PNG.
    // Lazy: the decoder loads only when such an image is present, else this is a no-op.
    const converted = await convertUnsupportedImages(bytes);
    // An extension can be wrong (a renamed or mis-saved file) and both word processors
    // go by content, so the other format is tried before the file is called broken —
    // a file that is neither reports the error for the extension it carries.
    const [{ importOdt }, { importDocx }] = await Promise.all([import('./lib/import/odt'), import('./lib/import/docx')]);
    try {
      return { result: isDocx ? importDocx(bytes, converted) : importOdt(bytes, converted), isDocx, isRtf: false };
    } catch (err) {
      try {
        return { result: isDocx ? importOdt(bytes, converted) : importDocx(bytes, converted), isDocx: !isDocx, isRtf: false };
      } catch { throw err; }
    }
  }

  // A text, Markdown or HTML file opens as a new document under the file's name, bound to
  // no file: saving asks for a format, as the editor writes neither of these back.
  async function applyTextFile(bytes: Uint8Array, format: TextFormat, sourceName: string, ask: boolean): Promise<boolean> {
    const { textFileContent } = await import('./lib/import/textFormats');
    const content = textFileContent(bytes, format, editor!.schema);
    busyTask = null;
    if (ask && !(await settleUnsaved())) return false;
    if (!editor) return false;
    loadContent(content);
    documentEpoch++;
    resetHistory();
    resetDocumentState();
    layout.pageRtl = defaultPageRtl(documentLanguage);
    documentName = docNameOfFile(sourceName);
    cleanFromFile = true;
    markOpened();
    return true;
  }

  // The differences to another file, recorded here. Compared, that file is the older one
  // and the changes lead up to this document; merged in, they lead to that file.
  async function compareWith(bytes: Uint8Array, name: string, theirs: boolean) {
    if (!editor || (!theirs && !(await ensureUserName()))) return;
    try {
      if (isProtected(bytes)) {
        const opened = await unprotect(bytes);
        if (!opened) return;
        bytes = opened.bytes;
      }
      busyTask = 'loading';
      await painted();
      const textFormat = textFormatOf(unsupportedType(bytes, name.toLowerCase()));
      const { result } = textFormat
        ? { result: { content: (await import('./lib/import/textFormats')).textFileContent(bytes, textFormat, editor.schema, styleSheet().outline), props: { author: '' } } }
        : await importBytes(bytes, name.toLowerCase());
      const { recordDifferences, recordZoneDifferences } = await import('./lib/editor/compare');
      const other = settledDoc(editor.schema.nodeFromJSON(repairContent(result.content, editor.schema).content), true);
      const { tr } = editor.state;
      const author = theirs ? result.props.author.trim() || userName() : userName();
      // A zone id is `hf:<section>:<key>`; a text file has no headers or footers.
      const sections: Partial<HfSet>[] = 'hfSections' in result ? (result.hfSections.length ? result.hfSections : [result]) : [];
      const fileZone = (id: string): HfDoc => {
        const [, index, key] = id.split(':');
        const set = sections[Number(index)];
        return set ? repairZones({ [key]: set[key as HfZoneKey] ?? null })[key as HfZoneKey] ?? null : null;
      };
      const bodyDiffers = recordDifferences(tr, other, author, theirs);
      const differs = (sections.length > 0 && recordZoneDifferences(tr, fileZone, author, theirs)) || bodyDiffers;
      busyTask = null;
      if (differs) editor.view.dispatch(tr);
      else alert(t().revisions.noDifferences);
    } catch (err) {
      busyTask = null;
      console.error('[compare] Failed to read the file:', err);
      alert(err instanceof Error ? localizeImportMessage(err.message) : t().dialogs.couldNotOpen);
    }
  }

  async function pickToCompare(theirs: boolean) {
    if (viewOnly()) return;
    if (!fsSupported) {
      compareTheirs = theirs;
      fileInput?.click();
      return;
    }
    try {
      const r = await openOdt();
      if (r) await compareWith(r.bytes, r.name, theirs);
    } catch (err) {
      if ((err as DOMException)?.name !== 'AbortError') alert(t().dialogs.couldNotOpen);
    }
  }

  // `host` is an embedding application's or the session's load: it replaces the document
  // unasked, and hears of warnings and failures instead of the reader. `asked`: the reader
  // already agreed to replace it. False = nothing was opened.
  async function applyImport(bytes: Uint8Array, handle: FileSystemFileHandle | null, sourceName?: string, host?: { warn: (warnings: string[]) => void }, asked = false, templateName?: string): Promise<boolean> {
    if (!editor || (!host && leaveFirst({ file: { bytes, name: sourceName ?? '', handle } }))) return false;
    try {
      // Before anything reads the archive: an encrypted file is not one yet.
      let password: string | null = null;
      if (isProtected(bytes)) {
        const opened = await unprotect(bytes);
        if (!opened) return false;
        ({ bytes, password } = opened);
      }
      busyTask = 'loading';
      await painted();
      const name = sourceName?.toLowerCase() ?? '';
      // A template is loaded for its content but never bound as the handle, so the
      // first Save prompts for a new document instead of overwriting the template.
      const isTemplate = templateName !== undefined || /\.(?:ott|dot[xm])$/.test(name);
      const textFormat = textFormatOf(unsupportedType(bytes, name));
      if (textFormat) return await applyTextFile(bytes, textFormat, sourceName ?? '', !host && !asked);
      const { result, isDocx, isRtf } = await importBytes(bytes, name);
      // With the feature hidden a file's macros are dropped, as before it (`features.ts`).
      const macros = isRtf || !featureOn('macros') ? null : (await import('./lib/export/macros')).readMacros(bytes);
      if (macros) result.warnings.push(en.importWarn.macrosKept);
      const { content, error: bodyError } = repairContent(result.content, editor.schema);
      const zoneErrors: string[] = [];
      Object.assign(result, repairZones(result, zoneErrors));
      result.hfSections = result.hfSections?.map((z) => repairZones(z, zoneErrors));
      const structureError = bodyError ?? zoneErrors[0];
      if (structureError) {
        console.warn('[import] Repaired invalid structure:', structureError);
        result.warnings.push(en.importWarn.structureRepaired);
      }

      busyTask = null;
      if (!host && !asked && !(await settleUnsaved())) return false;
      if (!editor) return false;
      busyTask = 'loading';
      await painted();

      // Register the document's embedded fonts (and persist them for next reload) before
      // rendering, so its text shows in the right face and isn't flagged as missing below.
      await registerEmbeddedFonts(result.fonts);
      void saveEmbeddedFonts(result.fonts);
      noteEmbeddedFonts(result.fonts.map((f) => f.family));

      // Table styles are not stored in the file (ODF has no banding), so the registry
      // survives the reset — an imported table finds its style again by name.
      const tableStyles = styleSheet().table;
      // The content's font fallbacks read the declared classes as it renders.
      setFontClasses(result.styles.fontClasses);
      loadContent(content); // onUpdate fires → autosave
      documentEpoch++;
      resetHistory();
      resetDocumentSettings();
      if (!isRtf && featureOn('signatures')) void checkSignatures(bytes, documentEpoch);
      // Adopt the opened file's name as the document name (drives the save filename).
      if (templateName !== undefined) documentName = templateName;
      else if (sourceName) documentName = docNameOfFile(sourceName);
      // Adopt the document's page setup; what it leaves out stays at the default.
      adoptLayout(result);
      // The file says whether it goes on recording; ours is not the setting that counts.
      setRecordLock(result.recordLock);
      setRecordChanges(result.recordChanges);
      setEditRestriction(result.editRestriction ?? null);
      if (result.recordChanges) void ensureUserName();
      // Adopt the document's spell-check language (the $effect switches the
      // controller + loads its dictionary). null = file declared none: the default.
      if (result.language) {
        documentLanguage = result.language;
        documentLanguageOther = result.languageOther ?? null;
        documentLanguageTag = result.languageTag ?? null;
      }
      // Adopt the document's named paragraph styles (built-ins + the file's own).
      setStyleSheet({ ...result.styles, table: tableStyles });
      setNoteSettings(result.notes);
      docProps = result.props;
      saveDocProperties(docProps);
      // Adopt header/footer + first-page variants (null clears the zone); end any edit.
      hfActive = null;
      headerDoc = result.header;
      footerDoc = result.footer;
      headerFirstDoc = result.headerFirst;
      footerFirstDoc = result.footerFirst;
      headerEvenDoc = result.headerEven;
      footerEvenDoc = result.footerEven;
      extraHfSections = withUids((result.hfSections ?? []).slice(1));
      // An RTF file is read, never written back: like a template, it binds no file and
      // the first Save asks for ODT or DOCX. So is a master document, which saves as an
      // .odt keeping its links.
      const unbound = isTemplate || isRtf || name.endsWith('.odm');
      fileHandle = unbound ? null : handle;
      documentFormat = isDocx ? 'docx' : 'odt';
      setMacros(macros);
      // The file's password belongs to the document once it is actually the open one,
      // and an unprotected file drops the previous document's.
      docPassword = password;
      passwordLost = false;
      // The document as opened is what its file holds — a template's is the new
      // document's own, which is nowhere yet.
      documentHasFile = !unbound;
      cleanFromFile = true;
      markOpened();
      if (sourceName) recentFiles = await rememberRecentFile(sourceName, unbound ? null : handle);
      await bindFile();

      // Warn about fonts the document uses but the browser can't render, so text
      // silently shown in a substitute (Liberation Serif) is at least flagged.
      const fontSet = new Set<string>();
      collectFontFamilies(result.content, fontSet);
      collectFontFamilies(result.header, fontSet);
      collectFontFamilies(result.footer, fontSet);
      collectFontFamilies(result.headerFirst, fontSet);
      collectFontFamilies(result.footerFirst, fontSet);
      collectFontFamilies(result.headerEven, fontSet);
      collectFontFamilies(result.footerEven, fontSet);
      const missingFonts = await unavailableFonts(fontSet);

      busyTask = null;
      const warnings = result.warnings.map(localizeImportMessage);
      if (missingFonts.length) warnings.push(t().importWarn.missingFonts(missingFonts.join(', ')));
      if (warnings.length) {
        console.warn('[import] Opened file with limitations:', result.warnings, missingFonts);
        if (host) host.warn(warnings);
        else alert(t().dialogs.openedWithLimitations(warnings.join('\n• ')));
      }
      return true;
    } catch (err) {
      busyTask = null;
      if (host) throw err;
      console.error('[import] Failed to open file:', err);
      if (err instanceof Error && CHUNK_FAILURE.test(err.message)) reportLoadFailure(t().dialogs.couldNotOpen, err);
      else if (templateName !== undefined) alert(t().templates.loadFailed);
      else alert(err instanceof Error ? localizeImportMessage(err.message) : t().dialogs.couldNotOpen);
      return false;
    }
  }

  function openReviewSettings() { settingsSection = 'review'; settingsOpen = true; }

  // The comment is written beside its text, which stays in view; a second New Comment
  // moves the open card to the new selection and keeps what is typed in it.
  async function addComment() {
    if (!editor || !editor.can().startCommentDraft() || !(await ensureUserName()) || !editor) return;
    const fresh = !commentDraft(editor.state);
    // A comment nobody can see is worse than none: the new one brings its kind back.
    setShowComments(true);
    if (!commentsInMargin()) listMarkup('comments');
    editor.commands.startCommentDraft();
    askComposer(fresh);
  }

  // A comment being written survives a reload: taken up once, then its place is followed.
  let draftsTaken = false;
  $effect(() => {
    if (tick < 0 || !editor) return;
    const ed = editor;
    untrack(() => {
      if (!draftsTaken) {
        draftsTaken = true;
        keepCommentTexts(new Set(comments(ed.state.doc).map((c) => c.id)));
        const place = draftPlace();
        const at = place && showComments() ? findDraftPlace(ed.state.doc, place) : null;
        if (at) ed.commands.startCommentDraft(at);
      }
      // Its text deleted by someone else, what was written waits for an undo.
      if (!draftGone(ed.state)) setDraftPlace(commentDraft(ed.state));
    });
  });

  // The page grid has no balloons: a card being written needs the pane there.
  let draftInPane = $derived.by(() => tick >= 0 && !!editor && gridColumns > 1 && !!commentDraft(editor.state));

  $effect(() => setNoMargin(phoneFlow));
  // The panes beside the document. Where they cover it, opening one closes the others, and
  // on a phone none is open from the last time.
  const dockedPanes: [open: () => boolean, close: () => void][] = [
    [() => navigatorOpen, () => setNavigator({ open: false })],
    [() => aiEnabled() && aiOpen, () => (aiOpen = false)],
    [() => !!inSession && chatOpen(), () => setChatOpen(false)],
    [accessibilityOpen, () => setAccessibilityOpen(false)],
    [altTextOpen, () => setAltTextOpen(false)],
    [clipboardPaneOpen, () => setClipboardPaneOpen(false)],
    [() => textLibraryOpen() && !viewOnly(), () => setTextLibraryOpen(false)],
    [() => !!editorModule?.pane && modulePaneOpen(), () => setModulePaneOpen(false)],
    [commentsInPane, () => listMarkup(null)],
    [changesInPane, () => listMarkup(null)],
  ];
  const paneCovers = $derived(panesCover() && (draftInPane || dockedPanes.some(([open]) => open())));
  // Header and footer editing first, so a menu opened in it is closed before it.
  backCloses(() => focusMode, () => (focusMode = false));
  const cropping = $derived.by(() => { const ed = activeEditor as Editor | null; return tick >= 0 && !!ed && isCropping(ed.state); });
  backCloses(() => cropping, () => (activeEditor as Editor | null)?.commands.toggleCropMode());
  backCloses(() => !!hfActive, () => (hfActive = null));
  backCloses(() => findOpen, closeFind);
  backCloses(() => paneCovers, closeCoverPanes);
  backCloses(() => openMenu() !== null, closeMenu);
  onMount(startBackButton);
  function closeCoverPanes() {
    for (const [open, close] of dockedPanes) if (open()) close();
    if (draftInPane) editor?.commands.cancelCommentDraft();
  }
  let panesWere = dockedPanes.map(() => false);
  onMount(() => { if (PHONE_VIEW) closeCoverPanes(); });
  $effect(() => {
    const now = dockedPanes.map(([open]) => open()), were = panesWere;
    panesWere = now;
    if (!panesCover()) return;
    const fresh = now.findIndex((on, i) => on && !were[i]);
    if (fresh >= 0) untrack(() => dockedPanes.forEach(([, close], i) => {
      // The two lists share one place, which the fresh one has taken.
      if (i !== fresh && now[i] && !(fresh >= dockedPanes.length - 2 && i >= dockedPanes.length - 2)) close();
    }));
  });
  // A tap on a comment opens its card where no balloon shows it; a second one is for the caret.
  let tappedComment: string | null = null;
  function onRowClick(e: MouseEvent) {
    if (!panesCover() || commentsInMargin() || !editor || !(e.target as Element).closest?.('.tiptap')) return;
    // The selection follows the tap.
    setTimeout(() => {
      const id = editor && markupView().comments ? commentIdAt(editor.state) : null;
      if (id && id !== tappedComment) listMarkup('comments');
      tappedComment = id;
    }, 50);
  }

  // Comments hidden while one is being written: it goes with them.
  $effect(() => {
    if (tick >= 0 && editor && !printingLayout() && !markupView().comments && commentDraft(editor.state)) editor.commands.cancelCommentDraft();
  });

  // "@KI" in a comment or reply: the assistant answers in the thread, a turn of its own.
  async function askAiInComment(id: string) {
    const cfg = aiConfig();
    if (!editor || !cfg || aiAnswering.get(id) === '') return;
    aiAnswering.set(id, '');
    const request = startRequest();
    try {
      await answerComment({ cfg, editor, id, host: aiHost, signal: request.signal });
      aiAnswering.delete(id);
    } catch (e) {
      if (isAbort(e)) aiAnswering.delete(id);
      else aiAnswering.set(id, aiErrorText(e, t().ai.errors, cfg.endpoint));
    } finally {
      endRequest(request);
    }
  }

  $effect(() => {
    const ask = (e: Event) => void askAiInComment((e as CustomEvent<{ id: string }>).detail.id);
    window.addEventListener(AI_COMMENT_EVENT, ask);
    return () => window.removeEventListener(AI_COMMENT_EVENT, ask);
  });

  $effect(() => {
    const open = () => addComment();
    window.addEventListener(OPEN_COMMENT_EVENT, open);
    return () => window.removeEventListener(OPEN_COMMENT_EVENT, open);
  });

  // A paste or drop that left web pictures out says so once, without blocking (paste.ts).
  $effect(() => {
    const note = (e: Event) => (lossNotice = t().dialogs.remoteImagesDropped((e as CustomEvent<{ images: number }>).detail.images));
    window.addEventListener(PASTE_NOTICE_EVENT, note);
    return () => window.removeEventListener(PASTE_NOTICE_EVENT, note);
  });

  // A file dragged over the window is caught here, so the browser never opens it in place of
  // the app. A picture on the page is the editor's (`drop` in Editor.svelte), which takes the
  // event first; a document opens as File ▸ Open does. `dragover` repeats while it hovers.
  let fileDragging = $state(false);
  $effect(() => {
    let hide: ReturnType<typeof setTimeout> | undefined;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      fileDragging = true;
      clearTimeout(hide);
      hide = setTimeout(() => (fileDragging = false), 200);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      fileDragging = false;
      clearTimeout(hide);
      if (e.defaultPrevented) return;
      e.preventDefault();
      void openDropped(Array.from(e.dataTransfer!.files));
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      clearTimeout(hide);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  });

  // Of several files that came at once, one opens: the notice says which.
  function tellOthers(opened: string) {
    lossNotice = [t().dialogs.onlyOneOpened(isolated(opened)), lossNotice].filter(Boolean).join(' ');
  }

  async function openDropped(files: File[]) {
    const doc = files.find(isDocumentFile);
    if (doc && !embedded) {
      try {
        const opened = await applyImport(new Uint8Array(await doc.arrayBuffer()), null, doc.name);
        if (opened && files.length > 1) tellOthers(doc.name);
      } catch (err) {
        console.error('[open] Failed to open a dropped file:', err);
        alert(t().dialogs.couldNotOpen);
      }
    } else lossNotice = files.some(isPictureFile) && !doc ? t().dialogs.dropPictureOnPage : t().dialogs.dropRefused;
  }

  // The context menu and both chromes' Thesaurus entries open the one dialog here.
  $effect(() => {
    const open = () => (thesaurusOpen = true);
    window.addEventListener(OPEN_THESAURUS_EVENT, open);
    return () => window.removeEventListener(OPEN_THESAURUS_EVENT, open);
  });

  // The microphone menu's link opens Settings ▸ Editing scrolled to the dictation rows.
  $effect(() => {
    const open = async () => {
      settingsSection = 'editing';
      settingsOpen = true;
      await domUpdated();
      document.getElementById('settings-dictation')?.scrollIntoView({ block: 'start' });
    };
    window.addEventListener(OPEN_DICTATION_SETTINGS_EVENT, open);
    return () => window.removeEventListener(OPEN_DICTATION_SETTINGS_EVENT, open);
  });

  // A document double-clicked in the OS reaches the installed app through launchQueue
  // (the manifest's `file_handlers`). It fires once at startup, so it waits for the
  // editor; the handle comes with write permission, so a later Save writes that file.
  // The desktop app hands its document over by path instead.
  $effect(() => {
    if (!editor || embedded) return;
    (window as WithLaunchQueue).launchQueue?.setConsumer(({ files }) => void openLaunched(files?.[0]));
    void takeOpenedFile().then(openLaunched);
  });

  async function openLaunched(handle: FileSystemFileHandle | null | undefined) {
    if (!handle) return;
    try {
      const file = await handle.getFile();
      await applyImport(new Uint8Array(await file.arrayBuffer()), handle, file.name);
    } catch (err) {
      console.error('[open] Failed to open file:', err);
      alert(t().dialogs.couldNotOpen);
    }
  }

  // What another app shared: a document opens as any file does; text and pictures go to the
  // caret, after a question where there is a document already.
  let shareTaken = false;
  $effect(() => {
    if (!editor || embedded || shareTaken) return;
    shareTaken = true;
    void takeShare().then((shared) => shared && openShared(shared));
  });

  async function openShared(shared: Shared) {
    await restored();
    if (shared === 'failed') return alert(t().dialogs.shareFailed);
    if ('document' in shared) {
      try {
        const opened = await applyImport(new Uint8Array(await shared.document.arrayBuffer()), null, shared.document.name);
        if (opened && shared.others) tellOthers(shared.document.name);
      } catch (err) {
        console.error('[open] Failed to open a shared file:', err);
        alert(t().dialogs.couldNotOpen);
      }
      return;
    }
    if (!editor) return;
    if (isDocNonEmpty() || !editor.isEditable || modeInForce()) {
      const choice = editor.isEditable && !modeInForce() ? await askShared(documentName || t().app.untitled) : 'new';
      if (choice === 'cancel') return;
      if (choice === 'new') {
        if (!(await settleUnsaved())) return;
        startBlank();
      }
    }
    if (!editor) return;
    // The share reloaded the page: back to where the caret was, else to the end.
    editor.commands.focus(keptCaret(editor.state.doc.content.size) ?? 'end');
    if (shared.text) editor.view.pasteText(shared.text);
    if ('pictures' in shared) await insertPictureFiles(editor, shared.pictures);
  }
  onMount(() => keepPlace(() => editor?.view));
  // Once per page, as its stored document stands.
  let placed = false;
  $effect(() => {
    if (!editor || placed) return;
    placed = true;
    const { view } = editor;
    untrack(() => backToPlace(view));
  });

  async function handleOpen() {
    if (!editor || embedded) return;
    if (fsSupported) {
      try {
        const r = await openOdt();
        if (r) await applyImport(r.bytes, r.handle, r.name);
      } catch (err) {
        if ((err as DOMException)?.name !== 'AbortError') {
          console.error('[open] Failed to open file:', err);
          alert(t().dialogs.couldNotOpen);
        }
      }
    } else {
      // A compare whose picker was dismissed left no change event to clear its mark.
      compareTheirs = null;
      fileInput?.click();
    }
  }

  async function handleImportFile(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // allow re-selecting the same file
    const theirs = compareTheirs;
    compareTheirs = null;
    if (!file) return;
    if (theirs != null) await compareWith(new Uint8Array(await file.arrayBuffer()), file.name, theirs);
    else await applyImport(new Uint8Array(await file.arrayBuffer()), null, file.name);
  }

  // Both exporters take the same document-wide arguments, and every save path needs
  // one of them. The exporter module loads on first use.
  function exportLanguage() {
    return exportLanguageOf(documentLanguage, documentLanguageOther, documentLanguageTag);
  }
  // Copies, as an export lets the window answer: what is changed meanwhile is not in the file.
  function exportArgs(fonts = embeddedFonts()) {
    const args = [layout.pageMargins, layout.pageOrientation, hfOpts(), exportLanguage(), layout.pageFormat, styleSheet(), layout.tabIntervalCm, layout.spacingModel, layout.pageRtl, noteSettings(), docProps, layout.hyphenate, layout.pageNumbering, layout.pageDecor, layout.lineNumbering, recordChanges(), foldMarksOn, layout.spacingAtPageStart, fonts, layout.lineGrid, layout.balanceSpaces, recordLock(), layout.justifyShrink, layout.justifyBeforeBreak, layout.docxCompat, layout.docxProtection, editRestriction(), layout.rulesOutside, layout.zoneTextThrough, layout.restartsAnySide] as const;
    return $state.snapshot(args) as typeof args;
  }

  // In a session the document names its pictures by key; a file gets the pictures, never a
  // key, so one still on its way stops the save.
  function withPictures(json: TiptapNode): TiptapNode {
    const { json: full, missing } = withHeldImages(json);
    if (missing) throw new Error(t().collab.picturesPending);
    return full;
  }
  // The zones and the watermark load with their pictures as image-store keys, which come back
  // after start-up; a zone editor opened meanwhile holds its keys, so each call swaps what the
  // store holds into that editor (which writes its zone) and the zones as they are then.
  // Outside a session only: there a key is the session's.
  async function settleStoredPictures(report = () => false): Promise<void> {
    if (inSession) return;
    const zones = () => $state.snapshot([headerDoc, footerDoc, headerFirstDoc, footerFirstDoc, headerEvenDoc, footerEvenDoc, extraHfSections]);
    const { put, of, missing } = await storedImagesOf([zones(), $state.snapshot(layout.pageDecor)]);
    if (missing && report()) alert(t().dialogs.picturesNotRestored(missing));
    if (inSession) return;
    const open = hfActive && hfEditor && !hfEditor.isDestroyed ? srcsSwapped(hfEditor.state, of) : null;
    if (open) hfEditor!.view.dispatch(open);
    const now = zones(), next = put(now);
    if (next !== now) {
      [headerDoc, footerDoc, headerFirstDoc, footerFirstDoc, headerEvenDoc, footerEvenDoc] = next.slice(0, 6) as HfDoc[];
      extraHfSections = next[6] as HfSet[];
    }
    const decor = $state.snapshot(layout.pageDecor), nextDecor = put(decor);
    if (nextDecor !== decor) layout.pageDecor = nextDecor;
  }
  // A zone closed after start-up began: what it wrote back may still name keys.
  $effect(() => { if (!hfActive) untrack(() => void startup.then(() => settleStoredPictures())); });
  // Everything start-up reads back asynchronously (those pictures, the macros, the embedded
  // fonts, the bound file): whatever leaves the app (a file, print, PDF, a session's start)
  // awaits it, or it would go without them.
  let startup: Promise<void> = Promise.resolve();
  async function restored(): Promise<void> {
    await startup;
    await settleStoredPictures();
  }
  // What leaves the editor first waits for pictures still on their way, which a notice says:
  // a session's that nobody here has stop it; a paste's grey squares, filled or settled by the
  // client fetching them, are waited for until their fetch timed out. Returns the document then.
  async function picturesHere(json: TiptapNode): Promise<TiptapNode> {
    await restored();
    const pictureKeys = lackedKeys([json, exportArgs()]);
    const keys = [...pictureKeys, ...lackedFontKeys()];
    // Only fonts still away: the wait and its failure say so, not as pictures.
    const fontsOnly = keys.length > 0 && !pictureKeys.length;
    waitingForFonts = fontsOnly;
    const held = !keys.length || await untilHeld(keys, () => (collabView()?.missing ?? 0) + (collabView()?.missingFonts ?? 0) > 0)
      .finally(() => { waitingForFonts = false; });
    if (!held) throw new Error(fontsOnly ? t().collab.fontsPending : t().collab.picturesPending);
    if (!editor || !holdsPictureSquare(editor.state.doc)) return json;
    collabNotice = 'loading';
    for (const end = Date.now() + 25_000; editor && holdsPictureSquare(editor.state.doc) && Date.now() < end;) await new Promise((ok) => setTimeout(ok, 200));
    if (untrack(() => collabNotice === 'loading')) collabNotice = null;
    return editor ? squareless(editor.getJSON() as TiptapNode) : json;
  }
  // A session's start file leaves its large pictures and its fonts out: the shared doc and
  // stores name them by key, and each joiner asks for them, so its text shows before they come.
  async function startFile(): Promise<Uint8Array> {
    const { buildOdt } = await import('./lib/export/odt');
    const keyed = <T,>(v: T) => mapSrcs(v, (src) => { const key = imageKey(src); return key ? IDB_SRC + key : src; }) as T;
    return buildOdt(keyed(editor!.getJSON() as TiptapNode), ...keyed(exportArgs([])));
  }
  // A file never shows a paste's grey square: one still there goes as a failed fetch would.
  const squareless = <T,>(v: T): T => (editor ? withoutPictureSquares(v, editor.schema) : v);
  // Whether the file holds what only pages tell: an index's and a reference's numbers, the page
  // count, a frame's place in its paragraph and a box's height.
  function readsPages(): boolean {
    let found = JSON.stringify(hfOpts()).includes('"type":"pageCount"');
    // Footnotes counted per page, whose numbers the document holds.
    if (noteSettings().footnote.restart === 'page') editor?.state.doc.lastChild?.forEach((n) => { found ||= n.attrs.kind === 'footnote'; });
    editor?.state.doc.descendants((n) => {
      found ||= ['tableOfContents', 'crossRef', 'pageCount', 'textBox'].includes(n.type.name) || (n.type.name === 'image' && !!n.attrs.wrap && n.attrs.wrap !== 'inline');
      return !found;
    });
    return found;
  }
  // The file for `kind`: a template is relabelled, and the document's macros go where the
  // kind holds them (.odt/.ott for ODF ones, .docm/.dotm for VBA), nowhere else.
  async function fileBytes(kind: SaveKind, json: TiptapNode, write?: FileWrite): Promise<Uint8Array> {
    const odf = kind === 'odt' || kind === 'ott';
    const build = () => buildBytes(odf ? 'odt' : 'docx', json, write);
    await layoutTurn;
    if (editor && fieldsDue(editor.view)) await pagesSettled(Date.now() + 15_000);
    let bytes = await (viewMode !== 'print' && readsPages() ? withPrintLayout(build) : build());
    if (kind === 'ott' || kind === 'dotx' || kind === 'dotm') {
      const { odtToOtt, docxToDotx } = await import('./lib/export/template');
      bytes = odf ? odtToOtt(bytes) : docxToDotx(bytes);
    }
    return docMacros ? (await import('./lib/export/macros')).withMacros(bytes, kind, docMacros) : bytes;
  }
  // What Save writes for the document's format: a DOCX document with VBA macros is a .docm.
  const ownKind = (): SaveKind => (documentFormat === 'docx' && vbaMacros ? 'docm' : documentFormat);
  const fileNameFor = (kind: SaveKind, json: TiptapNode) =>
    kind === 'odt' ? suggestedFilename(json) : suggestedFilenameDocx(json).replace(/\.docx$/, `.${kind}`);
  // Whether a file of `kind` leaves the document's macros out (Word's rule: a .docx holds none).
  async function dropsMacros(kind: SaveKind): Promise<boolean> {
    return !!docMacros && !(await import('./lib/export/macros')).keepsMacros(kind, docMacros);
  }

  // `write` takes the state in the task that reads the document, after the exporter has loaded.
  async function buildBytes(kind: DocumentFormat, json: TiptapNode, write?: FileWrite): Promise<Uint8Array> {
    if (kind === 'docx') {
      const { buildDocx } = await import('./lib/export/docx');
      if (write) write.state = writeState();
      // Word anchors a page's frames in a paragraph on that page, which only the layout knows.
      const [margins, orientation, hf, ...rest] = squareless(exportArgs());
      const pages = editor && viewMode === 'print' ? blockPages(editor.view) : undefined;
      return buildDocx(squareless(withPictures(editor ? withFloatOffsets(editor.view, withRenderedBoxHeights(editor.view) as TiptapNode) : json)), margins, orientation, pages ? { ...hf, blockPages: pages } : hf, ...rest);
    }
    const { buildOdt } = await import('./lib/export/odt');
    if (write) write.state = writeState();
    return buildOdt(squareless(withPictures(editor ? withFloatOffsets(editor.view, withRenderedBoxHeights(editor.view) as TiptapNode) : json)), ...squareless(exportArgs()));
  }

  // The file chosen in a save dialog names the document and the state written into it.
  function nameWritten(state: FileState | undefined, name: string): void {
    documentName = name;
    if (state) state.name = name;
  }

  async function handleSave() {
    if (!editor) return;
    exportMenuOpen = false;
    // Embedded, the host application saves: it is asked to, and fetches the bytes itself,
    // once the reader has agreed to lose the signatures.
    if (embedded) {
      if (viewOnly() || !dropSignatureAsked()) return;
      dirty = differs();
      tellDirty();
      notify('saveRequest');
      return;
    }
    // A reload's bound file comes back with the rest of start-up.
    await startup;
    // A document with no file behind it has no format yet: ask, the way saving an
    // untitled document does everywhere else, and let Save As do the rest.
    if (!fileHandle && !documentHasFile) { saveFormatAs = false; saveFormatOpen = true; return; }
    if (!dropSignatureAsked()) return;
    if (!(await ensurePassword())) return;
    let json = editor.getJSON() as TiptapNode;
    try {
      // Someone else's changes to the file are not overwritten unasked: declining saves
      // under another name instead.
      if (fileHandle) {
        if (!(await allowWrite(fileHandle))) throw new DOMException('', 'NotAllowedError');
        const { lastModified } = await fileHandle.getFile();
        if (fileModified && lastModified !== fileModified && !confirm(t().dialogs.fileChangedElsewhere(fileHandle.name))) return handleSaveAs(documentFormat);
      }
      // A document opened as .docx round-trips through the same format, like both
      // reference word processors — not silently rewritten to .odt under its old name.
      json = await picturesHere(json);
      const kind = ownKind();
      const name = fileNameFor(kind, json);
      const picked = !fileHandle;
      const write: FileWrite = {};
      fileHandle = await saveDocument(await fileBytes(kind, json, write), name, kind, fileHandle, docPassword);
      docSignatures = [];
      // A file chosen in the save dialog names the document, as opening it would.
      if (picked && fileHandle) nameWritten(write.state, docNameOfFile(fileHandle.name));
      recentFiles = await rememberRecentFile(fileHandle?.name ?? name, fileHandle);
      await bindFile();
      documentHasFile = cleanFromFile = true;
      markSaved(write.state);
      noticeLosses(kind, json);
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return;
      // A stored handle may have lost its permission or its file: prompt for a new one,
      // in the document's own format. Every other error is reported, not papered over.
      const name = (err as DOMException)?.name;
      if (fileHandle && (name === 'NotAllowedError' || name === 'NotFoundError')) { fileHandle = null; return handleSave(); }
      console.error('[save] Failed to save file:', err);
      reportLoadFailure(t().dialogs.couldNotSave, err);
    }
  }

  // What the saved format leaves out is said after the first save that drops it; the
  // document itself keeps everything (formatLosses.ts).
  let lossNotice = $state<string | null>(null);

  // The opened file's digital signatures (`import/signatures.ts`): checked in the
  // background, shown in the status bar, and named once before a save drops them.
  let docSignatures = $state<SignatureInfo[]>([]);
  let signatureWarned = false;
  async function checkSignatures(bytes: Uint8Array, epoch: number) {
    try {
      const found = await (await import('./lib/import/signatures')).readSignatures(bytes);
      if (epoch !== documentEpoch || !found.length) return;
      docSignatures = found;
      lossNotice = signatureText();
    } catch (err) {
      console.warn('[signatures] check failed:', err);
    }
  }
  const signatureStatus = $derived(docSignatures.some((s) => s.status === 'changed') ? 'changed'
    : docSignatures.some((s) => s.status === 'unknown') ? 'unknown' : 'valid');
  function signatureText(): string {
    const s = t().status;
    const when = (d: string | null) => {
      const date = d ? new Date(d) : null;
      return date && !isNaN(date.getTime()) ? new Intl.DateTimeFormat(document.documentElement.lang || undefined, { dateStyle: 'medium' }).format(date) : '';
    };
    return docSignatures.map((g) => `${s.signedBy(g.signer ?? s.unknownSigner, when(g.date))} ${
      g.status === 'valid' ? s.signatureValid : g.status === 'changed' ? s.signatureChanged : s.signatureUnknown}`).join(' ');
  }
  // False: the reader keeps the signed file as it is.
  function dropSignatureAsked(): boolean {
    if (!docSignatures.length || signatureWarned) return true;
    if (!confirm(t().status.signatureSaveRemoves)) return false;
    signatureWarned = true;
    return true;
  }
  const namedLosses = new Set<string>();
  function noticeLosses(format: string, json: TiptapNode, macrosLeft = false) {
    // Macros left out are said at every such save: the file is missing what the document had.
    if (macrosLeft) lossNotice = t().macros.leftOut;
    const sections = [hfSetOfState(), ...extraHfSections];
    const zones = sections.map(zonesInPlay).flatMap((set) => HF_ZONE_KEYS.map((key) => set[key]));
    const losses = unnamedLosses(formatLosses(json as never, format, styleSheet(), zones as never, sections, { notes: noteSettings(), onePage: numPages === 1 && sections.length === 1 }), format, namedLosses);
    if (!losses.length) return;
    const text: Record<Exclude<FormatLoss, UnkeptPart>, string> = { textEffects: t().ribbon.textEffects.odtLoss, charts: t().dialogs.chartsSavedAsPictures, objects: t().dialogs.objectsSavedAsPictures, smartArt: t().dialogs.smartArtAsShapes, fontFeatures: t().characterDialog.featDocxLoss, hiddenParagraphs: t().userFields.hiddenParagraphLoss, boxDropCaps: t().ribbon.dropCap.boxLoss, boxWrap: t().ribbon.boxWrapLoss, pageVAlign: t().ribbon.vAlignLoss };
    const parts = t().dialogs.notKeptParts, name = format === 'rtf' ? 'RTF' : 'DOCX';
    const isPart = (k: FormatLoss): k is UnkeptPart => k in parts;
    const sentences = losses.flatMap((k) => (isPart(k) ? [] : [k === 'textEffects' || format !== 'rtf' ? text[k] : text[k].replace('DOCX', 'RTF')]));
    // The smaller losses are one list, so the notice stays short where several apply.
    const list = losses.filter(isPart).map((k) => parts[k]);
    if (list.length) sentences.push(t().dialogs.notKept(name, new Intl.ListFormat(document.documentElement.lang || undefined, { type: 'conjunction' }).format(list)));
    lossNotice = [...(macrosLeft ? [t().macros.leftOut] : []), ...sentences].join(' ');
  }

  // Save As asks for the format first (SaveFormatDialog): it has to be settled before the
  // bytes are built, and a download cannot read one back. Without a save picker the dialog
  // asks for the name too, since a download never reports the name it was saved under.
  function openSaveAs() {
    if (!editor) return;
    exportMenuOpen = false;
    saveFormatAs = true;
    saveFormatOpen = true;
  }

  // A document format picked in Save As: it is the document's format from then on.
  async function handleSaveAs(kind: SaveAsKind, typedName?: string) {
    if (!editor) return;
    exportMenuOpen = false;
    if (typedName !== undefined) documentName = typedName;
    if (!dropSignatureAsked()) return;
    if (!(await ensurePassword())) return;
    let json = editor.getJSON() as TiptapNode;
    const name = fileNameFor(kind, json);
    try {
      json = await picturesHere(json);
      const dropped = await dropsMacros(kind);
      const write: FileWrite = {};
      fileHandle = await saveDocument(await fileBytes(kind, json, write), name, kind, null, docPassword);
      docSignatures = [];
      documentFormat = kind === 'odt' ? 'odt' : 'docx';
      // The saved file is the document now: macros it cannot hold are gone from it.
      if (dropped) setMacros(null);
      if (fileHandle) nameWritten(write.state, docNameOfFile(fileHandle.name));
      recentFiles = await rememberRecentFile(fileHandle?.name ?? name, fileHandle);
      await bindFile();
      documentHasFile = cleanFromFile = true;
      markSaved(write.state);
      noticeLosses(kind, json, dropped);
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return;
      console.error('[save] Failed to save file:', err);
      reportLoadFailure(t().dialogs.couldNotSave, err);
    }
  }

  // A template picked in Save As, in its own format whatever the document's. It is never
  // bound as the current file, exactly as opening one isn't; a typed name names the file only.
  async function handleSaveTemplate(kind: 'ott' | 'dotx' | 'dotm', typedName?: string) {
    if (!editor) return;
    exportMenuOpen = false;
    if (!(await ensurePassword())) return;
    let json = editor.getJSON() as TiptapNode;
    try {
      json = await picturesHere(json);
      const base = typedName ? sanitizeNameForFile(typedName) : '';
      await saveDocument(await fileBytes(kind, json), `${base || stripOdtExtension(suggestedFilename(json))}.${kind}`, kind, null, docPassword);
      noticeLosses(kind, json, await dropsMacros(kind));
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return;
      console.error('[save] Failed to save template:', err);
      reportLoadFailure(t().dialogs.couldNotSave, err);
    }
  }

  // File ▸ Save as My Template: the bytes a template save writes, in the document's own family,
  // kept in the browser. The document, its name, file and saved state stay as they are.
  async function handleSaveMyTemplate() {
    if (!editor || !ownTemplateOffer().save) return;
    exportMenuOpen = false;
    const kind = documentFormat === 'docx' ? (vbaMacros ? 'dotm' : 'dotx') : 'ott';
    let json = editor.getJSON() as TiptapNode;
    try {
      const name = await keepAsOwnTemplate(documentName || stripOdtExtension(suggestedFilename(json)), async () => {
        if (!(await ensurePassword()) || !editor) return null;
        pdfBusy = true;
        busyTask = 'template';
        await painted();
        json = await picturesHere(editor.getJSON() as TiptapNode);
        const bytes = await protect(await fileBytes(kind, json), docPassword);
        // A protected document's first page is not shown to whoever opens the gallery.
        const preview = docPassword ? null : await withPrintLayout(() => firstPagePicture(editor!, pageBoxes, printMarkup())).catch(() => null);
        return { ext: kind, bytes, preview };
      });
      if (name === null) return;
      lossNotice = null;
      noticeLosses(kind, json, await dropsMacros(kind));
      lossNotice = [t().ownTemplates.saved(isolated(name)), lossNotice].filter(Boolean).join(' ');
    } catch (err) {
      console.error('[templates] Failed to save template:', err);
      reportLoadFailure(t().dialogs.couldNotSave, err);
    } finally {
      if (busyTask === 'template') { busyTask = null; pdfBusy = false; }
    }
  }

  // Insert ▸ Text from File (utils/insertDocument.ts): another document's body and styles.
  type Inserted = { content: TiptapNode; styles: StyleSheet | null };
  async function documentOfFile(bytes: Uint8Array, name: string): Promise<Inserted | null> {
    if (!editor) return null;
    if (isProtected(bytes)) {
      const opened = await unprotect(bytes);
      if (!opened) return null;
      bytes = opened.bytes;
    }
    const lower = name.toLowerCase();
    const textFormat = textFormatOf(unsupportedType(bytes, lower));
    if (textFormat) return { content: (await import('./lib/import/textFormats')).textFileContent(bytes, textFormat, editor.schema, styleSheet().outline) as unknown as TiptapNode, styles: null };
    const { result } = await importBytes(bytes, lower);
    return { content: result.content as TiptapNode, styles: result.styles };
  }
  async function documentOfStore(id: string): Promise<Inserted | null> {
    const stored = storedDocument(id);
    if (!stored) return null;
    await restoreImages(stored.doc);
    return { content: stored.doc as TiptapNode, styles: stored.styles ? mergeStoredSheet(stored.styles) : null };
  }
  // The blocks to put in, linked to `href` or not, with the source's styles merged in by name.
  function insertedBlocks(source: Inserted, href: string | null): TiptapNode[] {
    if (source.styles) setStyleSheet(mergeStylesByName(styleSheet(), source.styles));
    const { content } = repairContent(source.content as never, editor!.schema);
    return insertableBlocks(((content as TiptapNode).content ?? []) as never, href) as TiptapNode[];
  }
  async function insertDocument(load: () => Promise<Inserted | null>, href: string | null) {
    const target = editor;
    if (!target) return;
    try {
      busyTask = 'loading';
      await painted();
      const source = await load();
      busyTask = null;
      if (!source) return;
      // A link is a run of top-level blocks: inside a table or a list the text goes in as a copy.
      const top = target.state.selection.$from.depth === 1;
      target.chain().focus().insertContent(insertedBlocks(source, top ? href : null)).run();
    } catch (err) {
      busyTask = null;
      console.error('[insert] Failed to read the file:', err);
      alert(err instanceof Error ? localizeImportMessage(err.message) : t().dialogs.couldNotOpen);
    }
  }
  const insertFromFile = (file: File, link: boolean) =>
    insertDocument(async () => documentOfFile(new Uint8Array(await file.arrayBuffer()), file.name), link ? file.name : null);
  const insertFromStored = (doc: BrowserDocument, link: boolean) =>
    insertDocument(() => documentOfStore(doc.id), link ? `${doc.label}.odt` : null);

  // A linked section's source: a file of that name in the recent list, else a document of
  // that name this browser keeps.
  async function linkSource(href: string): Promise<Inserted | null> {
    const name = linkDocName(href).toLowerCase();
    for (const entry of recentFiles) {
      if (docNameOfFile(entry.name).toLowerCase() !== name) continue;
      const r = await readRecentFile(entry.id);
      if (r !== 'gone' && r !== 'denied') return documentOfFile(r.bytes, r.name);
    }
    const doc = (await listDocuments()).find((d) => !d.mine && d.label.trim().toLowerCase() === name);
    return doc ? documentOfStore(doc.id) : null;
  }
  async function updateLink() {
    const target = editor;
    if (!target) return;
    const { doc } = target.state;
    const blocks = (doc.toJSON().content ?? []) as TiptapNode[];
    const run = linkedRunAround(blocks as never, target.state.selection.$from.index(0));
    if (!run) return;
    try {
      const source = await linkSource(run.href);
      if (!source) return alert(t().insertFile.missing(linkDocName(run.href)));
      let from = 0;
      for (let i = 0; i < run.from; i++) from += doc.child(i).nodeSize;
      let to = from;
      for (let i = run.from; i < run.to; i++) to += doc.child(i).nodeSize;
      // The source's text, as a copy of it now; the editor's undo takes it back in one step.
      if (target.state.doc !== doc) return;
      const nodes = insertedBlocks(source, run.href).map((b) => target.schema.nodeFromJSON(b));
      target.view.dispatch(target.state.tr.replaceWith(from, to, nodes));
    } catch (err) {
      console.error('[link] Failed to update:', err);
      alert(err instanceof Error ? localizeImportMessage(err.message) : t().dialogs.couldNotOpen);
    }
  }
  $effect(() => {
    const onUpdate = () => void updateLink();
    window.addEventListener(UPDATE_LINK_EVENT, onUpdate);
    return () => window.removeEventListener(UPDATE_LINK_EVENT, onUpdate);
  });

  // Reopen a file from the recent list. Only a file that is really gone drops the
  // entry; a permission prompt declined or dismissed keeps it for the next try.
  async function handleOpenRecent(entry: RecentFile) {
    exportMenuOpen = false;
    try {
      const r = await readRecentFile(entry.id);
      if (r === 'gone') {
        alert(t().dialogs.recentUnavailable(entry.name));
        recentFiles = forgetRecentFile(entry.id);
        return;
      }
      if (r === 'denied') {
        alert(t().dialogs.recentDenied(entry.name));
        return;
      }
      await applyImport(r.bytes, r.handle, r.name);
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return;
      console.error('[open] Failed to reopen a recent file:', err);
      alert(t().dialogs.couldNotOpen);
    }
  }

  function handleForgetRecent() {
    forgetRecentFiles();
    recentFiles = [];
    exportMenuOpen = false;
  }

  // File ▸ Export…: the name and format are settled first, a PDF then asks for its options.
  function openExport() {
    if (!editor) return;
    exportMenuOpen = false;
    exportOpen = true;
  }
  function pickExport(kind: ExportKind, name: string) {
    if (kind !== 'pdf') return void handleExportText(kind, name);
    pdfExportName = name;
    pdfDialogOpen = true;
    void countPages();
  }
  // The base of an exported file's name: the one typed in Export, else the document's.
  const exportBase = (json: TiptapNode, typed?: string | null) =>
    (typed ? sanitizeNameForFile(typed) : '') || stripOdtExtension(suggestedFilename(json));

  // Plain text, Markdown, one HTML file, RTF or an EPUB book: a copy of the document in that
  // format, never the file it is bound to, as the editor cannot read its formatting back.
  async function handleExportText(kind: Exclude<ExportKind, 'pdf'>, typedName?: string) {
    if (!editor) return;
    exportMenuOpen = false;
    try {
      if (viewMode !== 'print' && readsPages()) await withPrintLayout(async () => {});
      const json = withPictures(await picturesHere(editor.getJSON() as TiptapNode));
      const doc = (await import('./lib/export/textExport')).joinedColumns(settledDoc(editor.schema.nodeFromJSON(json), true));
      const lang = exportLanguage();
      const title = docProps.title.trim() || documentName.trim() || t().app.untitled;
      const meta = { title, lang: lang ? `${lang.language}${lang.country ? `-${lang.country}` : ''}` : '', rtl: layout.pageRtl };
      let bytes: Uint8Array;
      if (kind === 'rtf') {
        const { rtfDocument, pngPictures, mathPictures } = await import('./lib/export/rtf');
        const dims = pageDimsCm(layout.pageFormat, layout.pageOrientation);
        const [body, hf, decor] = await pngPictures([doc.toJSON(), $state.snapshot(hfOpts()), $state.snapshot(layout.pageDecor)]);
        const formulas = await mathPictures([body, hf]);
        bytes = new TextEncoder().encode(rtfDocument(editor.schema.nodeFromJSON(body), {
          widthCm: dims.w, heightCm: dims.h, margins: layout.pageMargins, hf: hf as ReturnType<typeof hfOpts>, pageNumbering: layout.pageNumbering, decor, rtl: layout.pageRtl, spacingModel: layout.spacingModel, spacingAtPageStart: layout.spacingAtPageStart, rulesOutside: layout.rulesOutside, notes: $state.snapshot(noteSettings()), mathPictures: formulas,
          lang: meta.lang, langAsian: lang?.other, lineNumbering: $state.snapshot(layout.lineNumbering), hyphenate: layout.hyphenate, tabIntervalCm: layout.tabIntervalCm,
        }, { title, author: docProps.author, subject: docProps.subject, keywords: docProps.keywords, description: docProps.description }, $state.snapshot(styleSheet())));
      } else if (kind === 'epub') {
        const [{ epubPackage }, { pageLook }] = await Promise.all([import('./lib/export/epub'), import('./lib/export/textExport')]);
        bytes = epubPackage(doc, pageLook(editor.view.dom as HTMLElement, $state.snapshot(styleSheet())), { ...meta, author: docProps.author.trim() || undefined, subject: docProps.subject, description: docProps.description });
      } else {
        const { textFile, markdown, htmlDocument, pageLook } = await import('./lib/export/textExport');
        const sheet = $state.snapshot(styleSheet());
        bytes = new TextEncoder().encode(kind === 'txt' ? textFile(doc.content, sheet) : kind === 'md' ? markdown(doc.content, sheet)
          : htmlDocument(doc, pageLook(editor.view.dom as HTMLElement, sheet), meta));
      }
      await saveDocument(bytes, `${exportBase(json, typedName)}.${kind}`, kind);
      noticeLosses(kind, json);
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return;
      console.error('[export] Failed:', err);
      alert(t().dialogs.couldNotSave);
    }
  }

  // The PDF's info: the document's properties and its language.
  function pdfInfo() {
    const { title, author, subject, keywords } = docProps;
    return { title, author, subject, keywords, lang: documentLanguageTag ?? tagForLanguage(documentLanguage) ?? undefined };
  }

  function exportPdfAs(choice: PdfChoice) {
    const name = pdfExportName;
    pdfExportName = null;
    if (choice.kind === 'vector') void handlePrintPdf(choice.bookmarks, name);
    else void rasterPdf(false, choice, name);
  }

  // `toBytes` hands the PDF to an embedding host, which hears of a failure itself.
  async function rasterPdf(toBytes: boolean, choice?: PdfChoice, name?: string | null): Promise<ArrayBuffer | undefined> {
    if (!editor || pdfBusy) {
      if (toBytes) throw new Error('busy');
      return;
    }
    exportMenuOpen = false;
    try {
      await picturesHere(editor.getJSON() as TiptapNode);
    } catch (err) {
      if (toBytes) throw err;
      reportLoadFailure(t().dialogs.couldNotExportPdf, err);
      return;
    }
    pdfBusy = true;
    busyTask = 'pdf';
    await painted();
    try {
      return await withPrintLayout(() => {
        const json = shownJson();
        return exportPdf({
          toBytes,
          source: editor!.view.dom as HTMLElement,
          json,
          fileName: `${exportBase(json, name)}.pdf`,
          orientation: layout.pageOrientation,
          pageFormat: layout.pageFormat,
          numPages,
          pages: pageBoxes,
          range: choice?.range ?? undefined,
          bookmarks: choice?.bookmarks ?? true,
          pdfa: choice?.pdfa ?? false,
          info: pdfInfo(),
          commentLabels: { heading: t().comments.title, onPage: t().comments.onPage },
          printMarkup: printMarkup(),
          onProgress: (done) => { busyProgress = done; },
        });
      });
    } catch (err) {
      if (toBytes) throw err;
      console.error('[pdf] Export failed:', err);
      reportLoadFailure(t().dialogs.couldNotExportPdf, err);
    } finally {
      pdfBusy = false;
      busyTask = null;
      busyProgress = null;
    }
  }

  // Embedded, the host application loads and saves the document through the bridge
  // (lib/embed/bridge.ts); the reader's own file commands are gone.
  // The host's `readOnly`, switched at any time. What the reader was in the middle of lands
  // first (an open header, a value just typed) and stays as an edit; then everything closes.
  function configureReadOnly(value: boolean): void {
    if (!editor || value === viewOnly()) return;
    if (value) {
      stopDictation();
      editor.chain().cancelCommentDraft().run();
      for (const d of document.querySelectorAll('dialog[open]')) (d as HTMLDialogElement).close();
      flushSync(() => { hfActive = null; exportMenuOpen = false; templateGalleryOpen = false; });
      flushPending();
      dirty = differs();
    }
    setViewOnly(editor, value);
  }
  // A document the host opens brings its own page setup, styles and language.
  let hostOpening = 0;
  holdStates(() => viewOnly() && !hostOpening);

  // What the host sets holds for this page and is never stored: a page framing the
  // editor must not leave a name or a look behind for the reader's own visits.
  const hostSet = { locale: false, theme: false, ruler: false };
  function configureEmbed(s: EmbedSettings): void {
    if (typeof s.user === 'string') setUserName(s.user, false);
    if (typeof s.locale === 'string' && isLocale(s.locale)) { hostSet.locale = true; void setLocale(s.locale, false); }
    if (s.theme === 'light' || s.theme === 'dark' || s.theme === 'allBlack' || s.theme === 'auto') { hostSet.theme = true; selectTheme(s.theme, false); }
    if (s.chrome === 'ribbon' || (s.chrome === 'modern' && modernChromeAvailable)) chromeMode = hostChrome = s.chrome;
    if (typeof s.ruler === 'boolean') { hostSet.ruler = true; showRuler = hostRuler = s.ruler; }
    if (typeof s.accent === 'string') {
      const accent: Accent | null = (ACCENTS as readonly string[]).includes(s.accent) ? (s.accent as Accent) : parseAccentHex(s.accent);
      if (accent) applyAccent(accent);
    }
    if (s.ai !== undefined) setEmbedHostConfig('ai', s.ai);
    if (s.dictation !== undefined) setEmbedHostConfig('dictation', s.dictation);
    if (s.grammar !== undefined) {
      setEmbedHostConfig('grammar', s.grammar);
      hostGrammarChanged();
    }
    if (s.templates !== undefined) setEmbedHostConfig('templates', s.templates);
    if (s.spelling !== undefined) setEmbedHostConfig('spelling', s.spelling);
    if (typeof s.readOnly === 'boolean') configureReadOnly(s.readOnly);
    if (s.defaults !== undefined) {
      setEmbedHostConfig('defaults', s.defaults);
      presetDefaults();
      hostGrammarChanged();
    }
    embedHostSettled();
    if (typeof s.name === 'string') {
      // The file's name as the host keeps it, which is no edit of the document.
      documentName = s.name;
      for (const state of [clean, ...written]) if (state) state.name = s.name;
    }
    tellDirty();
  }

  // The host's defaults reach what was read once at start, where the reader has chosen nothing
  // and the host does not set the value outright; the rest follows hostDefaults() by itself.
  function presetDefaults(): void {
    const d = hostDefaults();
    if (d.locale && !hostSet.locale && !appLanguageStored()) void setLocale(d.locale, false);
    if (d.theme && !hostSet.theme && !themeStored()) selectTheme(d.theme, false);
    if (d.ruler !== undefined && !hostSet.ruler && !rulerStored()) showRuler = hostRuler = d.ruler;
    if (d.zoom !== undefined && !zoomChosen()) {
      if (typeof d.zoom === 'number') { pageZoom = d.zoom; pageFit = 'none'; } else pageFit = d.zoom;
    }
  }

  // Spelling switched on or off (Settings, the installation, a host's defaults): check again.
  let spellingWas = spellingOn();
  $effect(() => {
    const on = spellingOn();
    if (on === spellingWas) return;
    spellingWas = on;
    void spellController.spellingChanged();
  });

  // Once a host saves by exporting, a bare markSaved means an export, never what is on screen.
  let hostExported = false;
  async function exportForHost(format: ExportFormat): Promise<{ bytes: Uint8Array; mime: string; name: string; revision?: number }> {
    if (!editor) throw new Error('editor not ready');
    await restored();
    const json = editor.getJSON() as TiptapNode;
    if (format === 'pdf') {
      const state = writeState();
      const pdf = await rasterPdf(true);
      if (!pdf || !state) throw new Error('nothing to export');
      state.handed = format;
      hostExported = true;
      return { bytes: new Uint8Array(pdf), mime: mimeOf('pdf'), name: `${stripOdtExtension(suggestedFilename(json))}.pdf`, revision: state.id };
    }
    // The host's own format keeps the macros as Save would (a .docm); the other one drops them.
    const kind = format === documentFormat ? ownKind() : format;
    const write: FileWrite = {};
    const bytes = await protect(await fileBytes(kind, json, write), docPassword);
    if (write.state) write.state.handed = format;
    hostExported = true;
    return { bytes, mime: mimeOf(kind), name: fileNameFor(kind, json), revision: write.state?.id };
  }

  // The host has stored an export of this document: the one it names, else the last ODT or
  // DOCX, else the last PDF. A host that never exported saves another way: what is shown now.
  function markStored(revision?: number): void {
    const state = revision !== undefined ? written.find((s) => s.id === revision)
      : written.findLast((s) => s.handed && s.handed !== 'pdf') ?? written.findLast((s) => s.handed) ?? (hostExported ? undefined : writeState());
    if (!state) return;
    documentHasFile = cleanFromFile = true;
    markSaved(state);
  }

  // A host that announced its first document (`awaitLoad`) keeps the start screen up until that
  // `load` (or `new`) is laid out and painted: the load is to start within FIRST_LOAD_MS of the
  // editor's start, and is waited for LOADING_MS from its arrival at most (a slow line's chunks).
  const FIRST_LOAD_MS = 10_000;
  const LOADING_MS = 30_000;
  let documentIn: (() => void) | null = null;
  let documentLimit: ReturnType<typeof setTimeout> | undefined;
  if (hostStart.awaitLoad) {
    holdSplash(new Promise<void>((r) => { documentIn = r; documentLimit = setTimeout(r, FIRST_LOAD_MS); }), true);
  }
  function firstLoadStarted(): void {
    if (!documentIn) return;
    clearTimeout(documentLimit);
    documentLimit = setTimeout(documentIn, LOADING_MS);
  }
  async function firstDocumentShown(): Promise<void> {
    if (!documentIn) return;
    const frame = () => new Promise((r) => { requestAnimationFrame(r); setTimeout(r, 100); });
    for (let i = 0; i < 100 && editor && isLayingOut(editor.view); i++) await frame();
    await frame();
    await frame();
    clearTimeout(documentLimit);
    documentIn?.();
    documentIn = null;
  }

  let bridged = false;
  $effect(() => {
    if (!embedded || !editor || bridged) return;
    bridged = true;
    void startBridge({
      configure: configureEmbed,
      load: (bytes, name) => {
        firstLoadStarted();
        hostOpening++;
        return applyImport(bytes, null, name, { warn: (warnings) => notify('warning', { warnings }) })
          .finally(() => { flushSync(); hostOpening--; void firstDocumentShown(); });
      },
      newDocument: (name) => {
        hostOpening++;
        try {
          startBlank();
          if (name !== undefined) { documentName = name; markOpened(); }
          flushSync();
        } finally { hostOpening--; }
        void firstDocumentShown();
      },
      exportAs: exportForHost,
      markSaved: markStored,
      messages: editorModule?.messages,
    });
  });
  $effect(() => { void dirty; tellDirty(); });

  // A shared session (`collab/appSession.svelte.ts`); here only what the reader sees of it.
  let collabOpen = $state(false);
  let collabAsking = $state(false);
  let collabOpening = $state(false);
  let collabNotice = $state<CollabNotice | null>(null);
  let waitingForFonts = false;
  showWaitingWith((on) => {
    if (on) collabNotice = waitingForFonts ? 'loadingFonts' : 'loading';
    else if (untrack(() => collabNotice === 'loading' || collabNotice === 'loadingFonts')) collabNotice = null;
  });
  const sessionView = $derived(collabView());
  const inSession = $derived(!!sessionView && sessionView.status !== 'closed');
  // A session that cannot go on (a bad link, a full room, another version, nobody there)
  // opens the dialog; a line out of reach or breaking, while editing goes on, is a notice.
  // Once per change, not per update.
  let collabShown: string | undefined;
  $effect(() => {
    const s = sessionView?.status;
    if (s === collabShown) return;
    collabShown = s;
    if (s === 'invalid' || s === 'full' || s === 'version' || s === 'mismatch' || s === 'empty') collabOpen = true;
    if (s === 'unreachable' || s === 'failing') collabNotice = s;
    else if (untrack(() => collabNotice === 'unreachable' || collabNotice === 'failing')) collabNotice = null;
  });
  // A joiner hears once when nobody in the session stores the document any more; the
  // pause lets the starter's presence arrive after a join or a reconnect.
  let unkeptTold = false;
  // A reader hears instead when nobody who writes is left, as nothing will change then.
  const collabUnwritten = $derived(!!sessionView?.reading && sessionView.status === 'live' && !sessionView.peers.length);
  const collabUnkept = $derived.by(() => sessionView?.status === 'live' && !sessionView.kept && !collabUnwritten);
  let unwrittenTold = false;
  $effect(() => {
    if (!collabUnwritten) {
      unwrittenTold = false;
      if (untrack(() => collabNotice === 'unwritten')) collabNotice = null;
      return;
    }
    if (unwrittenTold) return;
    const timer = setTimeout(() => { unwrittenTold = true; collabNotice = 'unwritten'; }, 2000);
    return () => clearTimeout(timer);
  });
  // Once a session is live, started or joined, its status-bar group pulses and says what it
  // holds for CUE_MS, so a newcomer finds it; a click on the group ends that early.
  const CUE_MS = 6000;
  const sessionLive = $derived(sessionView?.status === 'live');
  let sessionCue = $state(false);
  let sessionCued = false;
  $effect(() => {
    if (!sessionView) sessionCued = false;
    if (!sessionLive || sessionCued) return;
    sessionCued = true;
    sessionCue = true;
    setTimeout(() => (sessionCue = false), CUE_MS);
  });
  // Keys that would edit, in a tab that only reads (along in a session, as the embedding
  // host asked, or under Restrict Editing), say briefly why nothing happens.
  const readingAlong = $derived((!!sessionView?.reading && sessionView.status !== 'closed') || viewOnly());
  let readerNudge = $state(false);
  $effect(() => {
    if (!readingAlong && !restrictionMode()) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const nudge = () => {
      readerNudge = true;
      clearTimeout(timer);
      timer = setTimeout(() => (readerNudge = false), 3000);
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, button, dialog, [contenteditable="true"]')) return;
      const mod = e.ctrlKey || e.metaKey;
      const edits = mod ? /^[vxzy]$/i.test(e.key) : !e.altKey && (e.key.length === 1 || e.key === 'Enter' || e.key === 'Backspace' || e.key === 'Delete');
      if (!edits) return;
      nudge();
    };
    addEventListener('keydown', onKey, true);
    addEventListener(EDIT_REFUSED_EVENT, nudge);
    return () => { removeEventListener('keydown', onKey, true); removeEventListener(EDIT_REFUSED_EVENT, nudge); clearTimeout(timer); readerNudge = false; };
  });

  // WebKit goes back a page on Backspace outside a text field: from a focused button, a
  // checkbox or a read-only text, an embedding host's page included.
  $effect(() => {
    const stay = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== 'Backspace' || el?.isContentEditable || el?.matches?.('textarea, input:not([type=checkbox], [type=radio], [type=range], [type=button])')) return;
      e.preventDefault();
    };
    addEventListener('keydown', stay);
    return () => removeEventListener('keydown', stay);
  });
  $effect(() => {
    if (!collabUnkept) {
      unkeptTold = false;
      if (untrack(() => collabNotice === 'unkept')) collabNotice = null;
      return;
    }
    if (unkeptTold) return;
    const timer = setTimeout(() => { unkeptTold = true; collabNotice = 'unkept'; }, 2000);
    return () => clearTimeout(timer);
  });
  // So does a picture or font no one here could send.
  let collabMissing = 0;
  $effect(() => {
    const n = (sessionView?.missing ?? 0) + (sessionView?.missingFonts ?? 0);
    if (n > collabMissing) collabNotice = 'missing';
    else if (!n && untrack(() => collabNotice === 'missing')) collabNotice = null;
    collabMissing = n;
  });
  // And an edit of this tab's that a change around it left no place for.
  let collabDropped = 0;
  $effect(() => {
    const n = sessionView?.dropped ?? 0;
    if (n > collabDropped) collabNotice = 'dropped';
    collabDropped = n;
  });
  const sessionApp: SessionApp = {
    editor: () => editor,
    snapshot: async () => { await restored(); return startFile(); },
    load: (bytes, name) => applyImport(bytes, null, `${name || 'document'}.odt`, { warn: () => {} }),
    name: () => documentName,
    fonts: () => embeddedFonts(),
    gotFonts: (fonts) => {
      void registerEmbeddedFonts(fonts);
      void saveEmbeddedFonts(fonts);
      noteEmbeddedFonts(fonts.map((f) => f.family));
    },
    askName: () => new Promise((resolve) => { collabNamed = resolve; collabNaming = true; collabOpen = true; }),
  };
  let collabNaming = $state(false);
  let collabNamed: ((name: string) => void) | null = null;
  // Another document opened in a session opens in this tab alone, after asking: it never
  // replaces the shared one. True = the dialog asks, and the caller stops here.
  let pendingOpening: Opening | null = null;
  function leaveFirst(opening: Opening): boolean {
    if (!collabView() || collabView()!.status === 'closed') return false;
    pendingOpening = opening;
    collabOpening = true;
    collabOpen = true;
    return true;
  }
  // The starter opens it in place; a joiner's tab reloads into a new document, which takes it.
  async function openAlone(opening: Opening) {
    if ('file' in opening) await applyImport(opening.file.bytes, opening.file.handle, opening.file.name || undefined, undefined, true);
    else if ('template' in opening) {
      // The installation's entries are loaded again by now; one that is gone opens an empty document.
      const offer = templateOffer();
      const own = offer.items.find((e) => e.id === opening.template);
      const entry = [...TEMPLATES, ...SHELVED].find((e) => e.id === opening.template);
      await ownTemplatesLoaded();
      const mine = ownTemplates().find((e) => e.id === opening.template);
      if (own) await applyHostTemplate(own, true);
      else if (mine) await applyOwnTemplate(mine, true);
      else if (entry && offer.builtIn) applyTemplate(entry, true);
      else startBlank();
    } else if ('built' in opening) await applyLabels(opening.built, true);
    else {
      startBlank();
      editor?.commands.focus();
    }
  }
  let openingTaken = false;
  $effect(() => {
    if (!editor || embedded || collabKey || openingTaken) return;
    openingTaken = true;
    void takeOpening().then((o) => o && openAlone(o), () => {});
  });
  // `choice` is a joiner's: keep its copy as a new document or drop it, then reload alone.
  async function leaveSession(choice: 'keep' | 'discard' | null) {
    // Others may still load pictures only this tab holds, and a kept copy lacks the pictures
    // not come, in the body, the zones and the watermark alike, and the fonts.
    const keeps = choice === 'keep' && !!editor;
    const serving = collabServing(), lacking = keeps && editor ? withHeldImages([editor.getJSON(), hfOpts(), layout.pageDecor]).missing : 0;
    const lackingFonts = keeps ? lackedFontKeys().length : 0;
    if (serving && !confirm(t().collab.stillServing(serving))) return;
    if (lacking && !confirm(t().collab.keepLacking(lacking))) return;
    if (lackingFonts && !confirm(t().collab.keepLackingFonts(lackingFonts))) return;
    const opening = collabOpening ? pendingOpening : null;
    pendingOpening = null;
    let left: boolean;
    try {
      left = await leaveCollab(sessionApp, choice, opening);
    } catch (err) {
      console.error('[collab] Could not carry the document over:', err);
      return alert(t().dialogs.couldNotOpen);
    }
    if (!left) return alert(t().collab.keepFailed);
    collabOpen = false;
    collabNotice = null;
    if (opening && !choice) await openAlone(opening);
  }
  $effect(() => {
    if (collabKey && collabRelay() && editor) joinCollab(sessionApp, collabKey);
  });
  // Switching collaboration off ends a running session the way its Leave button does.
  let collabDialog: CollabDialog | undefined = $state();
  function collabOff() {
    if (!sessionView) return;
    settingsOpen = false;
    // Only a joiner's question about keeping a copy needs the dialog.
    if (!sessionView.keeps) collabOpen = true;
    collabDialog?.leave();
  }

  // File ▸ Print and Ctrl+P open the print preview; there Ctrl+P prints, as its button does.
  let printOpen = $state(false);
  let printDialog = $state<{ print: () => void } | null>(null);
  // Print goes straight to the browser's print dialog, which picks printer, copies and
  // pages, with the settings kept (markup); the preview window adds what that dialog cannot.
  // The desktop app has no such dialog: its print window is the one dialog.
  function handlePrint() {
    if (!editor) return;
    exportMenuOpen = false;
    if (printOpen) printDialog?.print();
    else if (inDesktopApp) handlePrintPreview();
    else void printNow({ ...DEFAULT_PRINT }, null);
  }
  async function handlePrintPreview() {
    if (!editor) return;
    exportMenuOpen = false;
    if (printOpen || pdfBusy) return;
    await countPages();
    printOpen = true;
  }
  // While the preview is open the page is laid out as it will print, hidden text or not,
  // and as pages in every view.
  let marksBeforePrint: boolean | null = null;
  let viewBeforePrint: typeof viewMode | null = null;
  let topBeforePrint = 0;
  function previewLayout(hidden: boolean | null) {
    if (hidden === null) {
      if (marksBeforePrint === null) return;
      showFormattingMarks = marksBeforePrint;
      if (viewBeforePrint !== null) viewMode = viewBeforePrint;
      if (viewBeforePrint !== null && viewBeforePrint !== 'print') void backAt(topBeforePrint);
      marksBeforePrint = viewBeforePrint = null;
      setPrintingLayout(false);
      return;
    }
    marksBeforePrint ??= showFormattingMarks;
    if (viewBeforePrint === null) topBeforePrint = bodyScroller()?.scrollTop ?? 0;
    viewBeforePrint ??= viewMode;
    showFormattingMarks = hidden;
    viewMode = 'print';
    setPrintingLayout(true);
  }

  // Print via the browser's print dialog using the exact raster of the editor (tables,
  // header/footer, band masks intact) — print or "Save as PDF", since the vector path
  // re-paginates and mangles tables. The preview's settings pick and lay out the pages.
  // `pages` null prints every page; `device` sends the sheets to a desktop printer.
  async function printNow(s: PrintSettings, pages: number[] | null, device?: DesktopPrintOptions) {
    if (!editor || pdfBusy) return;
    try {
      await picturesHere(editor.getJSON() as TiptapNode);
    } catch (err) {
      return reportLoadFailure(t().dialogs.couldNotPrint, err);
    }
    pdfBusy = true;
    busyTask = 'print';
    await painted();
    try {
      await withPrintLayout(() => {
        const json = editor!.getJSON() as TiptapNode;
        return printRaster({
          onError: (err) => reportLoadFailure(t().dialogs.couldNotPrint, err),
          range: pages ?? undefined,
          hiddenText: s.hiddenText,
          sheets: { perSheet: s.perSheet, reverse: s.reverse, grayscale: s.grayscale },
          source: editor!.view.dom as HTMLElement,
          json,
          fileName: suggestedFilename(json),
          orientation: layout.pageOrientation,
          pageFormat: layout.pageFormat,
          numPages,
          pages: pageBoxes,
          commentLabels: { heading: t().comments.title, onPage: t().comments.onPage },
          printMarkup: printMarkup(),
          onProgress: (done) => { busyProgress = done; },
          printTo: device && desktopPrint ? (html) => desktopPrint!(html, device).catch((e) => { if (!/cancelled/.test(String(e))) throw e; }) : undefined,
        });
      }, s.hiddenText);
    } catch (err) {
      console.error('[pdf] Print failed:', err);
      reportLoadFailure(t().dialogs.couldNotPrint, err);
    } finally {
      pdfBusy = false;
      busyTask = null;
      busyProgress = null;
    }
  }

  // Vector PDF via the browser's print dialog: crisp, tiny, fonts embedded. Tables
  // break natively; header/footer become CSS @page boxes (basic text + page numbers).
  async function handlePrintPdf(bookmarks = true, name?: string | null) {
    if (!editor) return;
    exportMenuOpen = false;
    try {
      // This page is built from the document, so a view showing a finished text gets it settled.
      const view = printView();
      await picturesHere(editor.getJSON() as TiptapNode);
      // Laid out as printed: the frames take their places from the page (`placeFrames`).
      await withPrintLayout(() => {
        const json = shownJson(view);
        return printPdf({
          onError: (err) => reportLoadFailure(t().dialogs.couldNotPrintPdf, err),
          json,
          fileName: `${exportBase(json, name)}.pdf`,
          margins: layout.pageMargins,
          orientation: layout.pageOrientation,
          pageFormat: layout.pageFormat,
          headerDoc,
          footerDoc,
          headerFirstDoc,
          footerFirstDoc,
          differentFirstPage: layout.differentFirstPage,
          headerEvenDoc,
          footerEvenDoc,
          differentOddEven: layout.differentOddEven,
          sections: extraHfSections,
          firstPage: layout.hfFrames,
          rtl: layout.pageRtl,
          commentLabels: { heading: t().comments.title, onPage: t().comments.onPage },
          pageDecor: layout.pageDecor,
          hfDistances: layout.hfDistances,
          printMarkup: printMarkup(),
          markupAttrs: markupAttrs(view),
          spacingModel: layout.spacingModel,
          rulesOutside: layout.rulesOutside,
          flatStart: layout.spacingAtPageStart === false,
          zoneTextThrough: layout.zoneTextThrough,
          bookmarks,
          info: pdfInfo(),
        });
      });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      console.error('[pdf] Print failed:', err);
      reportLoadFailure(t().dialogs.couldNotPrintPdf, err);
    }
  }

  function exportMenuClickOutside(node: HTMLElement) {
    function handler(e: MouseEvent) {
      if (!node.contains(e.target as Node)) exportMenuOpen = false;
    }
    window.addEventListener('mousedown', handler);
    return { destroy() { window.removeEventListener('mousedown', handler); } };
  }

  function wordCountClickOutside(node: HTMLElement) {
    function handler(e: MouseEvent) {
      if (!node.contains(e.target as Node)) wordCountOpen = false;
    }
    window.addEventListener('mousedown', handler);
    return { destroy() { window.removeEventListener('mousedown', handler); } };
  }

  onMount(() => {
    // Saving must not depend on the server: a redeploy deletes this build's lazy chunks, so
    // everything a save loads comes in once the editor is idle. The tiny ODT export pulls
    // odf-kit's own lazy chunk; a failure here is reported by the save that needs it.
    const preloadSave = () => void Promise.all([
      buildBytes('odt', { type: 'doc', content: [{ type: 'paragraph' }] }),
      import('./lib/export/docx'), import('./lib/export/template'), import('./lib/export/macros'), import('./lib/crypto/odf'), import('./lib/crypto/ooxml'),
      import('./lib/export/rtf'), import('./lib/export/epub'),
    ]).catch(() => {});
    // Behind the start screen once its fonts are in: WebKit has no idle callback to wait for.
    if (splashShown()) void afterFonts().then(preloadSave);
    else if (typeof requestIdleCallback === 'function') requestIdleCallback(preloadSave, { timeout: 5000 });
    else setTimeout(preloadSave, 2000);
    // Re-register the restored document's embedded fonts so it renders in the right face;
    // registering sends 'loadingdone', which Editor.svelte re-paginates on. Only for the
    // restored document: a file opened meanwhile has its own (or none), and another
    // document's VBA must never ride along into its .docm.
    const startEpoch = documentEpoch;
    startup = Promise.all([
      settleStoredPictures(() => documentEpoch === startEpoch && zoneEpoch === 0),
      featureOn('macros') ? loadMacros().then((macros) => { if (documentEpoch === startEpoch) docMacros ??= macros; }) : null,
      loadEmbeddedFonts().then((fonts) => {
        if (embeddedFonts().length || documentEpoch !== startEpoch) return;
        noteEmbeddedFonts(fonts.map((f) => f.family));
        void registerEmbeddedFonts(fonts);
      }),
      boundHandle,
    ]).then(() => {}, () => {});

    // Shortcuts that must work regardless of focus and that suppress the browser's
    // own binding (save page, find, open, zoom). Everything editor-scoped lives in
    // the Shortcuts extension instead.
    const appActions: [ShortcutId, () => void][] = [
      ['save', handleSave],
      ['open', handleOpen],
      ['print', handlePrint],
      ['find', () => openFind('find')],
      ['replace', () => openFind('replace')],
      // Closing the bar clears the search, so F3 with no bar starts one.
      ['findNext', () => (findOpen && activeEditor ? stepSearch(activeEditor as Editor, 1) : openFind('find'))],
      ['findPrevious', () => (findOpen && activeEditor ? stepSearch(activeEditor as Editor, -1) : openFind('find'))],
      ['formattingMarks', () => (showFormattingMarks = !showFormattingMarks)],
      ['navigator', toggleNavigator],
      ['thesaurus', () => { if (!viewOnly()) thesaurusOpen = true; }],
      ['splitView', () => (splitView = !splitView)],
      ['recordChanges', () => { if (!refusesEdit()) void toggleRecordChanges(); }],
      // A header or footer takes no comment, and a reader writes none.
      ['newComment', () => { if (!hfActive && (!editsHeld(true) || !refusesEdit())) void addComment(); }],
      // The body's fields with the focus outside it; inside an editor its keymap took the key.
      ['updateFields', () => editor?.commands.updateFields()],
      ['zoomIn', () => setZoom(zoom + 10)],
      ['zoomOut', () => setZoom(zoom - 10)],
      ['zoomReset', () => setZoom(100)],
      ['commandSearch', () => window.dispatchEvent(new Event(OPEN_COMMAND_SEARCH_EVENT))],
      ['newDocument', () => void handleNew()],
      ['saveAs', openSaveAs],
      ['goToPage', () => void goToPage()],
      ['nextSpellingError', nextSpellingError],
      ['shortcutsHelp', () => { settingsSection = 'shortcuts'; settingsOpen = true; }],
      ['characterDialog', () => activeEditor && !refusesEdit() && window.dispatchEvent(new Event(OPEN_CHARACTER_DIALOG_EVENT))],
    ];

    function onKeydown(e: KeyboardEvent) {
      // The editor gets the key first: F3 expands an AutoText shortcut where the caret
      // has one (both word processors' key for it) and only otherwise finds the next
      // match, which is what the extension leaves unhandled.
      // The editor view claims every Escape, so an open find bar is closed before that check.
      if (e.key === 'Escape' && findOpen) { closeFind(); return; }
      // Focus mode ends on Escape unless a window, a menu or a header zone has it.
      if (e.key === 'Escape' && focusMode && !hfActive && !document.querySelector('dialog[open], .ribbon-menu, .island-menu, .cm-menu')) {
        e.preventDefault();
        focusMode = false;
        return;
      }
      if (e.defaultPrevented) return;
      // Focus on the chrome: undo/redo reach the active editor (body or open zone), not behind a dialog.
      const history = chromeHistoryKey(e, e.target instanceof Element ? e.target as HTMLElement : null);
      if (history && activeEditor && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        historySteps(activeEditor as Editor, history);
        return;
      }
      // Drafting needs the body editor; without the assistant the key is the browser's.
      if (dictationAvailable() && matchesEvent(e, shortcut('dictate'))) {
        e.preventDefault();
        void toggleDictation();
        return;
      }
      if (aiEnabled() && !hfActive && matchesEvent(e, shortcut('aiDraft'))) {
        e.preventDefault();
        openAiChat('/draft ');
        return;
      }

      for (const [id, run] of appActions) {
        if (!matchesEvent(e, shortcut(id))) continue;
        e.preventDefault();
        run();
        return;
      }
      // Escape closes the bar (when it isn't handled inside an input).
      if (e.key === 'Escape' && findOpen) closeFind();
    }
    // A ribbon control that stands for one of these keys (shortcutList.ts).
    const onRunShortcut = (e: Event) => appActions.find(([id]) => id === (e as CustomEvent<ShortcutId>).detail)?.[1]();
    window.addEventListener(RUN_SHORTCUT_EVENT, onRunShortcut);
    window.addEventListener('keydown', onKeydown);
    window.addEventListener(OPEN_RECORD_LOCK_EVENT, openRecordLock);
    window.addEventListener(OPEN_RESTRICT_EDITING_EVENT, openRestrictEditing);
    const onCompare = (e: Event) => void pickToCompare((e as CustomEvent<boolean>).detail);
    window.addEventListener(OPEN_COMPARE_EVENT, onCompare);
    return () => {
      window.removeEventListener(OPEN_COMPARE_EVENT, onCompare);
      window.removeEventListener('keydown', onKeydown);
      window.removeEventListener(RUN_SHORTCUT_EVENT, onRunShortcut);
      window.removeEventListener(OPEN_RECORD_LOCK_EVENT, openRecordLock);
      window.removeEventListener(OPEN_RESTRICT_EDITING_EVENT, openRestrictEditing);
    };
  });

  // Word's Go To for pages: a number, or +n/-n from the current page.
  async function goToPage() {
    const typed = await askText(t().keys.goToPrompt(numPages), String(currentPage), t().keys.goToHint);
    const m = typed && /^\s*([+-]?)\s*(\d+)\s*$/.exec(typed);
    if (!m) return;
    const n = Number(m[2]);
    const page = m[1] === '+' ? currentPage + n : m[1] === '-' ? currentPage - n : n;
    editorView?.showPage(Math.min(numPages, Math.max(1, page)));
  }

  onMount(() => bindRegionKeys(() => (activeEditor as Editor | null)?.view));

  function handleDebugDump() {
    if (!editor) return;
    const snapshot = getPageBreakDebug(editor.view);
    if (!snapshot) {
      console.warn('[debug] No page-break snapshot yet — try again after the editor has rendered.');
      return;
    }
    const payload = {
      // First what went wrong and where it ran: the rest is evidence for it.
      problems: snapshot.problems,
      capturedAt: new Date().toISOString(),
      app: __APP_VERSION__,
      userAgent: navigator.userAgent,
      devicePixelRatio: window.devicePixelRatio,
      zoom,
      drawnZoom: snapshot.overlay?.scale ?? null,
      doc: editor.getJSON(),
      pageBreaks: snapshot,
      columnsFlow: getColumnsFlowDebug(editor.view),
      textBoxes: getTextBoxDebug(editor.view),
      // Where each picture sits in the column beside its caption: the rest of the dump
      // measures the flow downwards, and a misplaced caption is a sideways question.
      frames: getFrameDebug(editor.view),
      // Cell alignment reads as broken whenever the content fills the box, so the
      // dump carries the spacing that decides that: the sheet and the model it uses.
      tableCells: getTableCellDebug(editor.view),
      spacingModel: layout.spacingModel,
      spacingAtPageStart: layout.spacingAtPageStart,
      styles: styleSheet(),
      colors: getColorDebug(editor),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pagebreak-debug-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }
</script>

<!-- The ribbon docks in flow, so only the modern island needs the editor's top
     padding to clear an overlay. -->
<main class:focus-mode={focusMode} style="--toolbar-overlay-h: {chromeMode === 'ribbon' || focusMode ? 0 : toolbarRegionPx}px; --pane-start: {uiRtl() ? paneInset.right : paneInset.left}px; --pane-end: {uiRtl() ? paneInset.left : paneInset.right}px">
  {#snippet toolbarScrollbar()}
    {#if tbOverflow > 0}
      <div
        class="toolbar-scrollbar"
        style="width: {tbTrackW}px; transform: translateX({tbSign * (tbScroll + TRACK_EDGE)}px);"
        role="scrollbar"
        tabindex={0}
        aria-orientation="horizontal"
        aria-controls="primary-toolbar"
        aria-valuemin={0}
        aria-valuemax={Math.round(tbOverflow)}
        aria-valuenow={Math.round(tbScroll)}
        onpointerdown={onScrollbarPointerDown}
        onpointermove={onScrollbarPointerMove}
        onpointerup={onScrollbarPointerUp}
        onkeydown={onScrollbarKeydown}
      >
        <div class="toolbar-scrollbar-thumb" style="width: {thumbWidth}px; transform: translateX({tbSign * thumbLeft}px);"></div>
      </div>
    {/if}
  {/snippet}
  {#if focusMode}
    <button class="focus-exit ui-zoom" bind:offsetHeight={focusExitH} onclick={() => (focusMode = false)}>{t().view.focusExit}</button>
  {/if}
  {#if chromeMode === 'ribbon'}
  <div class="ui-zoom chrome-top" bind:clientHeight={toolbarRegionH}>
    <Ribbon
      editor={activeEditor}
      tick={activeTick}
      bind:documentName
      {documentFormat}
      {dirty}
      bind:showFormattingMarks
      bind:showFieldShading
      bind:showRuler
      bind:splitView
      bind:pageColumns
      bind:viewMode
      bind:focusMode
      bind:focusDim
      {documentLanguage}
      {documentLanguageOther}
      {documentLanguageTag}
      onLanguage={setLanguageOfAllText}
      {checksSpelling}
      onSpelling={setSpelling}
      {zoom}
      onZoom={setZoom}
      {zoomFit}
      onZoomFit={setZoomFit}
      onDebugDump={import.meta.env.DEV ? handleDebugDump : undefined}
      bind:pageMargins={layout.pageMargins}
      bind:pageOrientation={layout.pageOrientation}
      bind:pageFormat={layout.pageFormat}
      bind:extraHfSections
      bind:hfDistances={() => pageSetup.shown.distances, (v) => pageSetup.apply({ distances: changedDistances(v) })}
      bind:differentFirstPage={() => pageSetup.shown.differentFirstPage, (v) => pageSetup.apply({ differentFirstPage: v })}
      bind:differentOddEven={() => pageSetup.shown.differentOddEven, (v) => pageSetup.apply({ differentOddEven: v })}
      bind:hyphenate={layout.hyphenate}
      bind:pageRtl={layout.pageRtl}
      bind:pageNumbering={layout.pageNumbering}
      bind:pageDecor={layout.pageDecor}
      bind:lineNumbering={layout.lineNumbering}
      bind:foldMarks={layout.foldMarks}
      {hfActive}
      onManageStyles={openStyleManager}
      onManageTableStyles={() => openStyleManager('table')}
      onNoteOptions={() => (noteOptionsOpen = true)}
      onHeadingNumbering={() => openStyleManager('outline')}
      onEditZone={(zone) => (hfActive = zone)}
      onFind={openFind}
      {namePlaceholder}
      {themeMode}
      onSelectTheme={selectTheme}
      {pdfBusy}
      onNew={handleNew}
      onNewFromTemplate={() => (templateGalleryOpen = true)}
      onOpen={handleOpen}
      onSave={handleSave}
      onSaveAs={openSaveAs}
      onSaveMyTemplate={handleSaveMyTemplate}
      onRename={nameCommitted}
      recentFiles={menuRecentFiles}
      onOpenRecent={(id) => { const f = recentFiles.find((r) => r.id === id); if (f) void handleOpenRecent(f); }}
      onForgetRecent={handleForgetRecent}
      onExport={openExport}
      onPrint={handlePrint}
      onPrintPreview={handlePrintPreview}
      onAbout={() => (aboutOpen = true)}
      onSettings={() => (settingsOpen = true)}
      onDocProperties={() => openDocProps(null)}
      onCollab={collabOffered ? () => (collabOpen = true) : undefined}
      onBrowserDocuments={() => (browserDocsOpen = true)}
      onVersionHistory={() => (versionsOpen = true)}
      onProtect={() => (passwordSetOpen = true)}
      hasPassword={docProtected}
      onAutoCorrect={() => (autoCorrectOpen = true)}
      onAutoText={() => (autoTextOpen = true)}
      onInsertFile={() => (insertFileOpen = true)}
      onNewComment={addComment}
      onReviewSettings={openReviewSettings}
      {navigatorOpen}
      onToggleNavigator={toggleNavigator}
      {aiOpen}
      onToggleAi={() => (aiOpen = !aiOpen)}
    />
  </div>
  {:else}
  <div class="toolbar-region ui-zoom" bind:clientHeight={toolbarRegionH}>
    <div class="toolbar-clip" id="primary-toolbar" bind:this={toolbarClipEl} onwheel={onToolbarWheel}>
      <div class="toolbar-stack" bind:this={toolbarStackEl} style="transform: translateX({-tbSign * tbScroll}px);">
  <header class:expanded={toolbarExpanded}>
    <button class="logo-btn" data-cmd="about" onclick={() => (aboutOpen = true)} aria-label={t().about.label} title={t().about.label}>
      <img src="EdenText.png" alt="EdenText" class="app-logo" />
    </button>
    <Toolbar editor={activeEditor} tick={activeTick} onManageStyles={openStyleManager} scripts={numberingScripts(documentLanguage, documentLanguageOther, locale())} />
    <div class="header-actions">
      <CommandSearch variant="island" commands={islandCommands} onRun={runIslandCommand} onCancel={focusActiveEditor} />
      {#snippet saveIcon()}
        <!-- Floppy disk -->
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M2.75 2.5h7.65L13.5 5.6V12.75a.75.75 0 0 1-.75.75H3.25a.75.75 0 0 1-.75-.75V3.25a.75.75 0 0 1 .25-.75z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
          <path d="M5 2.5v3h4.5v-3" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
          <rect x="4.75" y="8.75" width="6.5" height="4.75" rx="0.5" stroke="currentColor" stroke-width="1.3"/>
        </svg>
      {/snippet}
      <div class="doc-name" dir="ltr" class:has-value={documentName.trim().length > 0}>
        <!-- Document with lines -->
        <svg class="doc-name-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M9 1.75H4.5A1.25 1.25 0 0 0 3.25 3v10A1.25 1.25 0 0 0 4.5 14.25h7A1.25 1.25 0 0 0 12.75 13V5.5L9 1.75z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
          <path d="M9 1.75V5.5h3.75" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
          <line x1="5.5" y1="8.25" x2="10" y2="8.25" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
          <line x1="5.5" y1="10.5" x2="10" y2="10.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
        </svg>
        <span class="doc-name-sizer" aria-hidden="true" bind:clientWidth={docNameSizerWidth}>{documentName || namePlaceholder}</span>
        <input
          class="doc-name-input"
          type="text"
          style="width: {docNameSizerWidth + 4}px"
          bind:value={documentName}
          readonly={embedded}
          placeholder={namePlaceholder}
          title={t().app.documentName}
          onkeydown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
          onblur={nameCommitted}
        />
        <span class="doc-name-ext">.{documentFormat}</span>
        {#if dirty}<span class="doc-dirty">• {t().app.unsavedChanges}</span>{/if}
        <svg class="doc-name-pencil" width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M11.3 2.3a1 1 0 0 1 1.4 0l1 1a1 1 0 0 1 0 1.4l-7 7-2.8.9.9-2.8 7-7.5z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"/>
        </svg>
      </div>
      <div class="file-actions">
        {#if !embedded}
        <button class="file-action-btn" data-cmd="newDocument" onclick={handleNew} disabled={!editor} title={t().app.newDocument}>
          <!-- Page with folded corner + plus -->
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M9 1.75H4.5A1.25 1.25 0 0 0 3.25 3v10A1.25 1.25 0 0 0 4.5 14.25h7A1.25 1.25 0 0 0 12.75 13V5.5L9 1.75z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
            <path d="M9 1.75V5.5h3.75" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
            <path d="M8 8v3.5M6.25 9.75h3.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
          </svg>
        </button>
        {/if}
        {#if ownTemplateOffer().gallery}
        <button class="file-action-btn" data-cmd="newFromTemplate" onclick={() => (templateGalleryOpen = true)} disabled={!editor} title={t().templates.title}>
          <!-- Page with folded corner + text lines: new from template -->
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M9 1.75H4.5A1.25 1.25 0 0 0 3.25 3v10A1.25 1.25 0 0 0 4.5 14.25h7A1.25 1.25 0 0 0 12.75 13V5.5L9 1.75z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
            <path d="M9 1.75V5.5h3.75" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
            <path d="M5.5 8.5h5M5.5 10.5h5M5.5 12.5h3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
          </svg>
        </button>
        {/if}
        {#if !embedded}
        <button class="file-action-btn" data-cmd="open" onclick={handleOpen} disabled={!editor} title={`${t().app.open} (${shortcutHint('open')})`}>
          <!-- Folder -->
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M1.75 12.5V4a1 1 0 0 1 1-1h3.2a1 1 0 0 1 .8.4l.7.95a1 1 0 0 0 .8.4h4.2a1 1 0 0 1 1 1v6.75a1 1 0 0 1-1 1H2.75a1 1 0 0 1-1-1z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
          </svg>
        </button>
        {/if}
        <!-- Single Save / Export button → ODT, Raster PDF, or Vector PDF (beta). -->
        <div class="save-split" use:exportMenuClickOutside>
          <div class="save-control">
            <button class="file-action-btn save-main" data-cmd="save" onclick={handleSave} disabled={!editor || pdfBusy} title={`${t().app.save} (${shortcutHint('save')})`}>
              {@render saveIcon()}
            </button>
            <button
              class="save-chevron"
              onclick={() => (exportMenuOpen = !exportMenuOpen)}
              disabled={!editor || pdfBusy}
              title={t().app.saveExport}
              aria-haspopup="menu"
              aria-expanded={exportMenuOpen}
            >
              <svg width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true">
                <path d="M1 2.5l3 3 3-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </button>
          </div>
          {#if exportMenuOpen}
            <div class="theme-dropdown" role="menu">
              <div class="theme-heading">{t().app.saveExport}</div>
              {#if !embedded}
              <button class="theme-option" onclick={handleSave} role="menuitem">
                <span>{t().app.odt}</span>
                <span class="theme-option-hint">{t().app.openDocument}</span>
              </button>
              <button class="theme-option" data-cmd="saveAs" onclick={openSaveAs} role="menuitem">
                <span>{t().ribbon.saveAs}</span>
              </button>
              {#if ownTemplateOffer().save}
              <button class="theme-option" data-cmd="saveMyTemplate" onclick={handleSaveMyTemplate} disabled={!editor || pdfBusy} role="menuitem">
                <span>{t().ownTemplates.saveAs}</span>
              </button>
              {/if}
              {/if}
              <button class="theme-option" data-cmd="export" onclick={openExport} disabled={!editor || pdfBusy} role="menuitem">
                <span>{t().app.exportMenu}</span>
              </button>
              <button class="theme-option" data-cmd="printPreview" onclick={handlePrintPreview} disabled={!editor || pdfBusy} role="menuitem">
                <span>{t().app.printPreview}</span>
              </button>
              {#if !volatile}
                <button class="theme-option" data-cmd="browserDocuments" onclick={() => { exportMenuOpen = false; browserDocsOpen = true; }} role="menuitem">
                  <span>{t().browserDocs.title}</span>
                </button>
                {#if featureOn('versionHistory')}
                <button class="theme-option" data-cmd="versionHistory" onclick={() => { exportMenuOpen = false; versionsOpen = true; }} role="menuitem">
                  <span>{t().browserDocs.versionsTitle}</span>
                </button>
                {/if}
              {/if}
              {#if menuRecentFiles.length}
                <div class="theme-heading">{t().app.recentFiles}</div>
                {#each menuRecentFiles as f (f.id)}
                  <button class="theme-option" onclick={() => handleOpenRecent(f)} role="menuitem">
                    <span class="recent-name">{ltrIsland(f.name)}</span>
                  </button>
                {/each}
                <button class="theme-option" onclick={handleForgetRecent} role="menuitem">
                  <span class="theme-option-hint">{t().app.clearRecentFiles}</span>
                </button>
              {/if}
              <button class="theme-option" data-cmd="protect" onclick={() => { exportMenuOpen = false; passwordSetOpen = true; }} role="menuitem">
                <span>{t().password.menu}</span>
                {#if docProtected}<span class="theme-option-hint">{t().password.menuOn}</span>{/if}
              </button>
              <div class="theme-heading">{t().docProps.title}</div>
              <button class="theme-option" data-cmd="docProperties" onclick={() => { exportMenuOpen = false; openDocProps(null); }} role="menuitem">
                <span>{t().docProps.title}</span>
              </button>
              {#if collabOffered}
                <button class="theme-option" data-cmd="collab" onclick={() => { exportMenuOpen = false; collabOpen = true; }} role="menuitem">
                  <span>{t().collab.menu}</span>
                </button>
              {/if}
            </div>
          {/if}
        </div>
        <button class="file-action-btn" data-cmd="print" onclick={handlePrint} disabled={!editor || pdfBusy} title={`${t().app.print} (${shortcutHint('print')})`}>
          <!-- Printer -->
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M4.5 6V2.25h7V6" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
            <path d="M4.5 12H3.25A1.25 1.25 0 0 1 2 10.75V7.25A1.25 1.25 0 0 1 3.25 6h9.5A1.25 1.25 0 0 1 14 7.25v3.5A1.25 1.25 0 0 1 12.75 12H11.5" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
            <rect x="4.5" y="10" width="7" height="4" rx="0.5" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
          </svg>
        </button>
      </div>
      {#if aiEnabled()}
        <button class="theme-btn" class:active={aiOpen} data-cmd="aiPane" onclick={() => (aiOpen = !aiOpen)} title={t().ai.chatTitle} aria-pressed={aiOpen}>
          <Icon name="sparkle" size={16} />
        </button>
      {/if}
      <div class="theme-wrap" use:clickOutside>
        <button
          class="theme-btn"
          onclick={() => (themeOpen = !themeOpen)}
          title={t().appearance.title}
          aria-haspopup="true"
          aria-expanded={themeOpen}
        >
          {#if themeMode === 'light'}
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle cx="8" cy="8" r="2.8" stroke="currentColor" stroke-width="1.5"/>
              <line x1="8" y1="1" x2="8" y2="3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
              <line x1="8" y1="13" x2="8" y2="15" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
              <line x1="1" y1="8" x2="3" y2="8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
              <line x1="13" y1="8" x2="15" y2="8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
              <line x1="2.93" y1="2.93" x2="4.34" y2="4.34" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
              <line x1="11.66" y1="11.66" x2="13.07" y2="13.07" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
              <line x1="2.93" y1="13.07" x2="4.34" y2="11.66" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
              <line x1="11.66" y1="4.34" x2="13.07" y2="2.93" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
          {:else if themeMode === 'dark'}
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M13.5 10A6 6 0 0 1 6 2.5a6 6 0 1 0 7.5 7.5z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
            </svg>
          {:else if themeMode === 'allBlack'}
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle cx="8" cy="8" r="5.5" fill="currentColor"/>
            </svg>
          {:else}
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle cx="8" cy="8" r="5.75" stroke="currentColor" stroke-width="1.5"/>
              <path d="M12.07 3.93a5.75 5.75 0 0 1-8.14 8.14z" fill="currentColor"/>
            </svg>
          {/if}
        </button>
        {#if themeOpen}
          <div class="theme-dropdown" role="menu">
            <div class="theme-heading">{t().appearance.title}</div>
            {#each (['light', 'dark', 'allBlack', 'auto'] as const) as m}
              <button
                class="theme-option"
                class:selected={themeMode === m}
                onclick={() => selectTheme(m)}
                role="menuitem"
              >
                <span>{t().appearance[m]}</span>
                {#if m === 'allBlack'}
                  <span class="theme-option-hint">{t().appearance.allBlackHint}</span>
                {/if}
              </button>
            {/each}
            <div class="theme-heading">{t().autoCorrect.title}</div>
            <button class="theme-option" onclick={() => { themeOpen = false; autoCorrectOpen = true; }} role="menuitem">
              <span>{t().ribbon.autoCorrect}</span>
            </button>
            <button class="theme-option" onclick={() => { themeOpen = false; autoTextOpen = true; }} role="menuitem">
              <span>{t().autoText.title}</span>
            </button>
            <button class="theme-option" onclick={() => { themeOpen = false; thesaurusOpen = true; }} role="menuitem" title={t().thesaurus.hint}>
              <span>{t().thesaurus.title}</span>
              <span class="theme-option-hint">{shortcutHint('thesaurus')}</span>
            </button>
            <button class="theme-option" onclick={() => { themeOpen = false; settingsOpen = true; }} role="menuitem">
              <span>{t().settings.title}</span>
            </button>
          </div>
        {/if}
      </div>
      <UiLanguagePicker />
    </div>
    {#if !toolbarExpanded}
      {@render toolbarScrollbar()}
    {/if}
  </header>
  <div class="toolbar-secondary" class:expanded={toolbarExpanded}>
    <button
      class="expand-toggle"
      class:active={toolbarExpanded}
      onclick={toggleToolbar}
      title={toolbarExpanded ? t().app.hideExtraTools : t().app.showExtraTools}
      aria-expanded={toolbarExpanded}
    >
      <!-- Sliders icon -->
      <svg class="tools-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <line x1="2" y1="4" x2="14" y2="4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="2" y1="8" x2="14" y2="8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="2" y1="12" x2="14" y2="12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        <circle cx="5" cy="4" r="1.5" fill="var(--color-surface)" stroke="currentColor" stroke-width="1.2"/>
        <circle cx="10" cy="8" r="1.5" fill="var(--color-surface)" stroke="currentColor" stroke-width="1.2"/>
        <circle cx="7" cy="12" r="1.5" fill="var(--color-surface)" stroke="currentColor" stroke-width="1.2"/>
      </svg>
      <span class="expand-label">{t().app.tools}</span>
      <svg class="chevron" width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true">
        <path d="M2.5 1l3 3-3 3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    </button>
    {#if toolbarExpanded}
      <div class="extended-wrap" transition:expand>
        <ToolbarExpanded
          editor={activeEditor}
          tick={activeTick}
          bind:category={toolbarCategory}
          bind:showFormattingMarks
          bind:showFieldShading
          bind:showRuler
          bind:splitView
          bind:pageColumns
          bind:viewMode
          bind:focusMode
          bind:focusDim
          bind:pageMargins={layout.pageMargins}
          bind:pageOrientation={layout.pageOrientation}
          bind:pageFormat={layout.pageFormat}
          bind:extraHfSections
          bind:hfDistances={() => pageSetup.shown.distances, (v) => pageSetup.apply({ distances: changedDistances(v) })}
          bind:differentFirstPage={() => pageSetup.shown.differentFirstPage, (v) => pageSetup.apply({ differentFirstPage: v })}
          bind:differentOddEven={() => pageSetup.shown.differentOddEven, (v) => pageSetup.apply({ differentOddEven: v })}
          bind:hyphenate={layout.hyphenate}
          bind:pageRtl={layout.pageRtl}
          bind:pageNumbering={layout.pageNumbering}
          bind:pageDecor={layout.pageDecor}
          bind:lineNumbering={layout.lineNumbering}
          bind:foldMarks={layout.foldMarks}
          {hfActive}
          asianDocument={isAsianTag(tagForLanguage(documentLanguage) ?? '') || isAsianTag(locale())}
          {documentLanguage}
          {documentLanguageOther}
          onLanguage={setLanguageOfAllText}
          {zoom}
          onZoom={setZoom}
          {navigatorOpen}
          onToggleNavigator={toggleNavigator}
          onEditZone={(zone) => (hfActive = zone)}
          onDebugDump={import.meta.env.DEV ? handleDebugDump : undefined}
          onManageTableStyles={() => openStyleManager('table')}
          onNoteOptions={() => (noteOptionsOpen = true)}
          onHeadingNumbering={() => openStyleManager('outline')}
          onFind={openFind}
          onAutoCorrect={() => (autoCorrectOpen = true)}
          onAutoText={() => (autoTextOpen = true)}
          onInsertFile={() => (insertFileOpen = true)}
          onNewComment={addComment}
          onReviewSettings={openReviewSettings}
        />
      </div>
      {@render toolbarScrollbar()}
    {/if}
  </div>
      </div>
    </div>
  </div>
  {/if}
  <EventDialogs editor={activeEditor} tick={activeTick} bind:tabIntervalCm={layout.tabIntervalCm} />
  {#if lossNotice}<SaveNotice message={lossNotice} onClose={() => (lossNotice = null)} />
  {:else if fieldNotice}{@const kind = fieldNotice.kind}<SaveNotice message={fieldNotice.message} onClose={() => (fieldNotice = null)} action={{ label: t().fields.fillIn, run: () => openDocProps(kind) }} />{/if}
  {#if fileDragging}<div class="drop-hint" aria-hidden="true"><span>{t().dialogs.dropHint}</span></div>{/if}
  <!-- Outside the chrome fork: `handleOpen` clicks it wherever the File System
       Access API is missing, and both chromes reach that path. -->
  <input
    bind:this={fileInput}
    type="file"
    accept={openAccept()}
    class="file-input"
    onchange={handleImportFile}
  />
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="editor-row" class:cover={panesCover()} use:trackPaneInset use:coverPanes={closeCoverPanes} onclick={onRowClick}>
  <EditorComponent
    bind:this={editorView}
    bind:pages={pageBoxes}
    onDocumentLost={resetDocumentState}
    {documentEpoch}
    pageRtl={layout.pageRtl}
    bind:editor
    bind:tick
    bind:currentPage
    bind:numPages
    bind:headerDoc
    bind:footerDoc
    bind:headerFirstDoc
    bind:footerFirstDoc
    differentFirstPage={layout.differentFirstPage}
    bind:headerEvenDoc
    bind:footerEvenDoc
    differentOddEven={layout.differentOddEven}
    bind:hfEditor
    bind:hfActive
    bind:hfTick
    hfDistances={layout.hfDistances}
    hfFrames={layout.hfFrames}
    tabIntervalCm={layout.tabIntervalCm}
    spacingModel={layout.spacingModel}
    spacingAtPageStart={layout.spacingAtPageStart}
    hyphenate={layout.hyphenate}
    {documentLanguage}
    pageNumbering={layout.pageNumbering}
    pageDecor={layout.pageDecor}
    pageVAlign={layout.pageVAlign}
    lineNumbering={layout.lineNumbering}
    lineGrid={layout.lineGrid}
    balanceSpaces={layout.balanceSpaces}
    justifyShrink={layout.justifyShrink}
    justifyBeforeBreak={layout.justifyBeforeBreak}
    rulesOutside={layout.rulesOutside}
    zoneTextThrough={layout.zoneTextThrough}
    restartsAnySide={layout.restartsAnySide}
    foldMarks={foldMarksOn}
    commentAuthor={authorName()}
    bind:extraHfSections
    {zoom}
    onZoom={setZoom}
    {zoomFit}
    onFitZoom={(z) => setZoom(z, true)}
    onSectionsOpened={openSections}
    onSectionsRemoved={mergeSections}
    onSectionsMoved={moveSections}
    {showFormattingMarks}
    {showFieldShading}
    {showPageLabels}
    {showRuler}
    {splitView}
    {viewMode}
    focusDim={focusMode && focusDim}
    pageColumns={gridColumns}
    pageMargins={layout.pageMargins}
    orientation={layout.pageOrientation}
    pageFormat={layout.pageFormat}
  />
  <!-- For a finger beside the pane; the pane's own button and Escape are for everyone. -->
  {#if paneCovers}<div class="pane-cover" aria-hidden="true" onclick={(e) => { e.stopPropagation(); closeCoverPanes(); }}></div>{/if}
  <!-- On the right the panes stand in this order; docked left, each sets a CSS order:
       the navigator outermost, the reviewing panes nearest the page. -->
  {#if navigatorOpen}
    <NavigatorPane {editor} {tick} pages={pageBoxes} {currentPage} onShowPage={(p) => { if (panesCover()) setNavigator({ open: false }); editorView?.showPage(p); }} onClose={() => setNavigator({ open: false })} />
  {/if}
  {#if aiEnabled() && aiOpen}
    <AiPane {editor} host={aiHost} onClose={() => (aiOpen = false)} onSettings={() => { settingsSection = 'ai'; settingsOpen = true; }} />
  {/if}
  {#if inSession && chatOpen()}
    <ChatPane {editor} onClose={() => setChatOpen(false)} />
  {/if}
  {#if accessibilityOpen()}
    <AccessibilityPane {editor} {tick} title={docProps.title} language={documentLanguage} onProperties={() => openDocProps(null)} onClose={() => setAccessibilityOpen(false)} />
  {/if}
  {#if altTextOpen()}
    <AltTextPane editor={activeEditor} tick={activeTick} onClose={() => setAltTextOpen(false)} />
  {/if}
  {#if clipboardPaneOpen()}
    <ClipboardPane editor={activeEditor} bodyEditor={editor} tick={activeTick} onClose={() => setClipboardPaneOpen(false)} />
  {/if}
  {#if textLibraryOpen() && !viewOnly()}
    <TextLibraryPane editor={activeEditor} tick={activeTick} bar={chromeMode === 'ribbon'}
      onPick={applyTemplate} onPickHost={applyHostTemplate} onPickOwn={applyOwnTemplate} onSaveTemplate={handleSaveMyTemplate}
      onManage={() => (autoTextOpen = true)} onClose={() => setTextLibraryOpen(false)} />
  {/if}
  {#if editorModule?.pane && modulePaneOpen()}
    <editorModule.pane host={moduleHost} tick={activeTick} onClose={() => setModulePaneOpen(false)} />
  {/if}
  {#if commentsInPane() || draftInPane}
    <CommentsPane {editor} {tick} author={authorName()} onClose={() => { if (panesCover()) closeCoverPanes(); else setShowComments(false); }} />
  {/if}
  {#if changesInPane()}
    <RevisionsPane {editor} {tick} onClose={() => { if (panesCover()) closeCoverPanes(); else setShowChanges(false); }} />
  {/if}
  {#if !panesCover() && (commentsInPane() || changesInPane())}
    <ConnectorLayer {editor} {tick} />
  {/if}
  </div>
  {#if findOpen && editor}
    <div class="find-bar-anchor" style="--find-top: {findBarTop}px;">
      <FindReplaceBar editor={activeEditor as Editor | null} tick={activeTick} mode={findMode} focusNonce={findNonce} onClose={closeFind} />
    </div>
  {/if}
  <footer class="statusbar ui-zoom" class:w-chrome={chromeMode === 'ribbon'} use:statusStrip>
    <div class="sb-left">
      {#if docSignatures.length}
        <button class="sb-signature" class:broken={signatureStatus === 'changed'} data-signature={signatureStatus} onclick={() => (lossNotice = signatureText())} title={signatureText()}>{signatureStatus === 'valid' ? t().status.signed : signatureStatus === 'changed' ? t().status.signedChanged : t().status.signedUnknown}</button>
      {/if}
      {#if overwriteOn()}
        <button class="sb-overwrite" onclick={() => setOverwrite(false)} title={t().status.overwriteHint}>{t().status.overwrite}</button>
      {/if}
      {#if PHONE_VIEW}
        {@const other = viewMode === 'print' ? 'web' : 'print'}
        <button class="sb-view" data-cmd="phoneView" onclick={() => (viewMode = other)} title={viewModeTitle(other)} aria-label={viewModeLabel(other)}><Icon name={viewModeIcon(other)} size={16} /><span class="sb-view-label">{other === 'print' ? t().status.pages : viewModeLabel(other)}</span></button>
      {/if}
      {#if !phoneFlow}<button class="sb-page" data-cmd="goToPage" onclick={() => void goToPage()} title={`${t().keys.goToPage} (${shortcutHint('goToPage')})`}><span class="sb-long">{t().status.pageOf(currentPage, numPages)}</span><span class="sb-short" data-short="{currentPage}/{numPages}"></span></button>{/if}
      <div class="wordcount-wrap" use:wordCountClickOutside>
        <button
          class="wordcount-btn"
          onclick={() => { wordCountOpen = !wordCountOpen; if (wordCountOpen && !phoneFlow) void countPages(); }}
          title={t().status.statistics}
          aria-haspopup="dialog"
          aria-expanded={wordCountOpen}
        >
          {#if selStats}
            <span class="sb-long">{t().status.selectedOf(selStats.words, docStats.words)}</span><span class="sb-short" data-short="{t().status.num(selStats.words)}/{t().status.num(docStats.words)}"></span>
          {:else}
            <span class="sb-long">{t().status.words(docStats.words)}</span><span class="sb-short" data-short={t().status.num(docStats.words)}></span>
          {/if}
        </button>
        {#if wordCountOpen}
          <div class="wordcount-popup" role="dialog" aria-label={t().status.statistics}>
            <div class="wc-heading">{t().status.statistics}</div>
            {#if selStats}
              <div class="wc-section">{t().status.selection}</div>
              <div class="wc-row"><span>{t().status.wordsLabel}</span><span>{t().status.num(selStats.words)}</span></div>
              <div class="wc-row"><span>{t().status.charsWithSpaces}</span><span>{t().status.num(selStats.charsWithSpaces)}</span></div>
              <div class="wc-row"><span>{t().status.charsNoSpaces}</span><span>{t().status.num(selStats.charsNoSpaces)}</span></div>
              <div class="wc-divider"></div>
              <div class="wc-section">{t().status.document}</div>
            {/if}
            <div class="wc-row"><span>{t().status.wordsLabel}</span><span>{t().status.num(docStats.words)}</span></div>
            <div class="wc-row"><span>{t().status.charsWithSpaces}</span><span>{t().status.num(docStats.charsWithSpaces)}</span></div>
            <div class="wc-row"><span>{t().status.charsNoSpaces}</span><span>{t().status.num(docStats.charsNoSpaces)}</span></div>
            <div class="wc-row"><span>{t().status.paragraphs}</span><span>{t().status.num(docStats.paragraphs)}</span></div>
            {#if !phoneFlow}<div class="wc-row"><span>{t().status.pages}</span><span>{t().status.num(numPages)}</span></div>{/if}
            {#if readRows.length}
              <div class="wc-divider"></div>
              <div class="wc-section">{t().status.readability}</div>
              {#each readRows as r}
                <div class="wc-row" title={r.hint}><span>{r.label}</span><span>{r.value}</span></div>
              {/each}
            {/if}
          </div>
        {/if}
      </div>
    </div>
    <div class="sb-center">
      <ReadGate><LanguagePicker value={documentLanguage} other={documentLanguageOther} onChange={setLanguageOfAllText} editor={activeEditor} tick={activeTick} /></ReadGate>
      <GrammarToggle value={documentLanguage} other={documentLanguageOther} {editor} {tick} />
    </div>
    <div class="sb-right">
    <!-- Embedding must keep the notice (NOTICE.md); the app itself shows it too, as branding. -->
    <PoweredBy onAbout={embedded ? undefined : () => (aboutOpen = true)} />
    {#if sessionView && sessionView.status !== 'closed'}
      <!-- A paused binding takes the button over until an update fits again. -->
      <!-- A reader's button says so; the others show as circles before it. -->
      <!-- One framed group, so the session reads as one thing: who is here, its state, the chat. -->
      <div class="session-group" class:cue={sessionCue} role="group" aria-label={t().collab.title} data-status={sessionView.status}
        onclickcapture={() => (sessionCue = false)}>
      {#if sessionCue}<span class="session-cue" role="status">{t().collab.cue}</span>{/if}
      <CollabPeople view={sessionView} onAll={() => (collabOpen = true)} />
      <button class="collab-btn" class:paused={sessionView.paused} class:reading={sessionView.reading} class:count={!sessionView.paused && !sessionView.reading && sessionView.status === 'live'} data-status={sessionView.status} aria-live="polite" onclick={() => (collabOpen = true)}
        title={sessionView.paused ? t().collab.pausedHint : sessionView.reading ? t().collab.readingHint : t().collab.status[sessionView.status]}>
        {#if sessionView.paused}{t().collab.paused}
        {:else if sessionView.reading && sessionView.status === 'live'}{t().collab.readOnly}
        {:else if sessionView.status === 'live'}<span class="sb-long">{t().collab.peers(sessionView.peers.length + sessionView.readers.length)}</span><span class="sb-short" data-short={sessionView.peers.length + sessionView.readers.length}></span>
        {:else}{t().collab.status[sessionView.status]}{/if}
      </button>
      <button class="chat-btn" class:active={chatOpen()} class:unread={chatUnread() > 0 && !chatOpen()} data-cmd="chatToggle" aria-pressed={chatOpen()} onclick={() => setChatOpen(!chatOpen())}
        title={chatUnread() ? `${t().collab.chat.title} · ${t().collab.chat.unread(chatUnread())}` : t().collab.chat.title} aria-label={chatUnread() ? `${t().collab.chat.title} · ${t().collab.chat.unread(chatUnread())}` : t().collab.chat.title}>
        <Icon name="chat" size={14} /><span class="chat-label">{t().collab.chat.button}</span>
        {#if chatUnread() && !chatOpen()}{#key chatUnread()}<span class="chat-unread" class:mention={chatMentions() > 0}>{chatMentions() ? '@' : ''}{chatUnread() > 99 ? '99+' : chatUnread()}</span>{/key}{/if}
      </button>
      {#if unseenMentions().length && !showComments()}
        <button class="chat-btn" data-cmd="mentions" onclick={() => goToMention(unseenMentions()[0])} title={t().collab.mentions(unseenMentions().length)} aria-label={t().collab.mentions(unseenMentions().length)}>
          <Icon name="comment" size={14} /><span class="chat-unread">{unseenMentions().length}</span>
        </button>
      {/if}
      </div>
      <CollabNews covered={!!collabNotice} endCovered={!!collabNotice || readerNudge} />
    {/if}
    {#if viewOnly()}<span class="view-only" title={t().status.viewOnly}><Icon name="lock" size={14} />{t().collab.readOnly}</span>{/if}
    {#if readerNudge}<span class="collab-hint" role="status" data-hint="reading">{viewOnly() ? t().status.viewOnly : readingAlong ? t().collab.readingNudge : t().restrict.activeNote(t().restrict[restrictionMode() ?? 'readOnly'])}</span>{/if}
    <BusyIndicator {editor} task={busyTask ?? (insertingPicture() ? 'picture' : null)} progress={busyProgress} />
    <div class="zoom-controls">
      <button class="zoom-btn" onclick={() => setZoom(zoom - 10)} disabled={zoom <= MIN_ZOOM} title={t().status.zoomOut}>−</button>
      <input
        type="range"
        class="zoom-slider"
        min={MIN_ZOOM}
        max={MAX_ZOOM}
        step="1"
        value={zoom}
        oninput={(e) => setZoom(parseInt((e.target as HTMLInputElement).value, 10))}
        title={t().status.zoom}
      />
      <button class="zoom-btn" onclick={() => setZoom(zoom + 10)} disabled={zoom >= MAX_ZOOM} title={t().status.zoomIn}>+</button>
      <div class="zoom-pct-wrap">
        <button class="zoom-pct" data-cmd="zoomMenu" onclick={() => (zoomMenuOpen = !zoomMenuOpen)} title={t().status.zoom} aria-haspopup="dialog" aria-expanded={zoomMenuOpen}>{zoom}%</button>
        {#if zoomMenuOpen}
          <div class="zoom-menu" role="dialog" aria-label={t().status.zoom} use:popover={() => (zoomMenuOpen = false)}>
            <label class="zoom-field">
              <span>{t().keys.zoomPercent}</span>
              <!-- svelte-ignore a11y_autofocus -->
              <input type="number" min={MIN_ZOOM} max={MAX_ZOOM} step="10" value={zoom} autofocus
                onchange={(e) => { const v = parseInt((e.currentTarget as HTMLInputElement).value, 10); if (Number.isFinite(v)) setZoom(v); }}
                onkeydown={(e) => { if (e.key === 'Enter') { (e.currentTarget as HTMLInputElement).blur(); zoomMenuOpen = false; } }} />
            </label>
            <button class:selected={zoom === 100 && zoomFit === 'none'} onclick={() => { setZoom(100); zoomMenuOpen = false; }}>{t().status.resetZoom}</button>
            <button class:selected={zoomFit === 'pageWidth'} data-cmd="zoomPageWidth" onclick={() => { setZoomFit('pageWidth'); zoomMenuOpen = false; }}>{t().keys.pageWidth}</button>
            <button class:selected={zoomFit === 'wholePage'} data-cmd="zoomWholePage" onclick={() => { setZoomFit('wholePage'); zoomMenuOpen = false; }}>{t().keys.wholePage}</button>
          </div>
        {/if}
      </div>
    </div>
    </div>
  </footer>

  <AboutDialog bind:open={aboutOpen} />
  <TemplateGalleryDialog bind:open={templateGalleryOpen} onPick={applyTemplate} onPickHost={applyHostTemplate}
    onPickOwn={applyOwnTemplate} onDownloadOwn={downloadOwnTemplate} />
  <AutoCorrectDialog bind:open={autoCorrectOpen} />
  <DictationConsent />
  <AutoTextDialog bind:open={autoTextOpen} editor={activeEditor} bodyEditor={editor} />
  <InsertFileDialog bind:open={insertFileOpen} onFile={(file, link) => void insertFromFile(file, link)} onDocument={(doc, link) => void insertFromStored(doc, link)} />
  <ThesaurusDialog bind:open={thesaurusOpen} editor={activeEditor} />
  <BrowserDocumentsDialog bind:open={browserDocsOpen} />
  <VersionHistoryDialog bind:open={versionsOpen} editor={editor} shared={inSession} />
  <SettingsDialog
    bind:open={settingsOpen}
    onCollabOff={collabOff}
    bind:section={settingsSection}
    {themeMode}
    onSelectTheme={selectTheme}
    bind:showRuler
    bind:showFormattingMarks
    bind:showFieldShading
    bind:showPageLabels
    bind:chromeMode
    recentCount={recentFiles.length}
    onClearRecent={() => { forgetRecentFiles(); recentFiles = []; }}
    onAutoCorrect={() => (autoCorrectOpen = true)}
    {documentLanguage}
    onLanguage={setLanguageOfAllText}
    {checksSpelling}
    onSpelling={setSpelling}
  />
  <ResumeCard show={!focusMode && !volatile && tick >= 0 && !!editor && !isDocNonEmpty()} onShowAll={() => (browserDocsOpen = true)} />
  <BackupDialog bodyEditor={editor} />
  <PromptDialog />
  <AutoTextSaveDialog />
  <ExportDialog bind:open={exportOpen} name={documentName.trim() || (namePlaceholder === t().app.untitled ? '' : namePlaceholder)} placeholder={namePlaceholder} onPick={pickExport} />
  <PdfExportDialog bind:open={pdfDialogOpen} {numPages} currentPage={pageRead ?? currentPage} desktop={!!desktopPrintToPdf} onExport={exportPdfAs}
    pageCount={viewMode === 'print' && !showFormattingMarks && printMarkup() ? undefined : () => withPrintLayout(async () => numPages)} />
  <PrintPreviewDialog bind:this={printDialog} bind:open={printOpen} {editor} {tick} pages={pageBoxes} currentPage={pageRead ?? currentPage} busy={pdfBusy}
    onPrint={(s, pages, device) => void printNow(s, pages, device)} onLayout={previewLayout} />
  <VariablesDialog bind:open={variablesOpen} variables={docProps.variables ?? []} onApply={applyVariables}
    onInsert={(name) => (activeEditor as Editor | null)?.chain().focus().insertVariableField(name).run()} />
  <LabelsDialog {editor} onApply={(data) => void applyLabels(data)} />
  <ConditionalTextDialog bind:open={conditionalOpen} variables={docProps.variables ?? []} columns={mailMerge.source?.fields} record={mailMerge.record} initial={conditionalEdit?.fields ?? null} onApply={applyConditional} />
  <ConditionalTextDialog bind:open={hiddenParagraphOpen} hidden variables={docProps.variables ?? []} columns={mailMerge.source?.fields} record={mailMerge.record} initial={{ condition: hiddenParagraphCondition, then: '', else: '' }}
    onApply={(f) => { if (!hiddenKept?.()) return false; (activeEditor as Editor | null)?.chain().focus().setHiddenParagraph(f.condition.trim() ? f.condition : null).run(); }} />
  <DocPropertiesDialog bind:open={docPropsOpen} focus={docPropsFocus} props={docProps} stats={docPropsOpen && editor ? { ...countText(editor.state.doc, 0, editor.state.doc.content.size), pages: numPages } : null} onApply={(p) => { docProps = p; saveDocProperties(p); }} />
  <CollabDialog bind:this={collabDialog} bind:open={collabOpen} bind:asking={collabAsking} bind:opening={collabOpening} bind:notice={collabNotice} bind:naming={collabNaming} view={sessionView}
    onStart={(name) => void restored().then(() => startCollab(sessionApp, name))} onNamed={(name) => { collabNamed?.(name); collabNamed = null; }} onLeave={(c) => void leaveSession(c)} />
  <PasswordDialog
    bind:open={passwordSetOpen}
    mode="set"
    hasPassword={docProtected}
    lost={passwordLost}
    onApply={applyPassword}
    onCancel={cancelPasswordSet}
  />
  <PasswordDialog
    bind:open={passwordAskOpen}
    mode="ask"
    wrong={passwordWrong}
    onApply={settleAsk}
    onCancel={() => settleAsk(null)}
  />
  <PasswordDialog
    bind:open={recordLockOpen}
    mode={recordLock() ? 'ask' : 'set'}
    title={recordLock() ? t().revisions.protectOff : t().revisions.protect}
    note={t().revisions.protectNote}
    wrong={recordLockWrong}
    onApply={applyRecordLock}
  />
  <RestrictEditingDialog
    bind:open={restrictOpen}
    active={restrictActive}
    needsPassword={restrictNeedsPassword}
    wrong={restrictWrong}
    onStart={startRestriction}
    onStop={stopRestriction}
  />
  <!-- One instance for every entry point (styles gallery, insert-table menu): the
       callers only say which family to land on. -->
  <StyleManagerDialog bind:open={styleManagerOpen} family={styleManagerFamily} name={styleManagerStyle} editor={activeEditor} asianDocument={isAsianTag(tagForLanguage(documentLanguage) ?? '')} scripts={numberingScripts(documentLanguage, documentLanguageOther, locale())} />
  <NoteOptionsDialog bind:open={noteOptionsOpen} />
  <SaveFormatDialog bind:open={saveFormatOpen} saveAs={saveFormatAs} current={ownKind() as SaveAsKind} templates={templateOffer().save} askName={!fsSupported} name={documentName} placeholder={namePlaceholder} macros={vbaMacros && featureOn('macros')} onPick={pickSaveFormat} />
  <UnsavedDialog />
</main>

<style>
  main {
    display: flex;
    flex-direction: column;
    height: 100%;
    padding-bottom: 26px;
    position: relative;
  }

  /* The document scroller and the comments pane side by side; min-height keeps the
     scroller from growing past the row instead of scrolling inside it. */
  .editor-row {
    display: flex;
    flex: 1;
    min-height: 0;
    /* The origin ConnectorLayer draws in — it spans the scroller and the panes. */
    position: relative;
  }

  /* Focus mode: only the page; the find bar and windows still open over it. The panes are
     child components, so the row's children are matched globally. */
  main.focus-mode { padding-bottom: 0; }
  main.focus-mode > :is(.chrome-top, .toolbar-region, .statusbar),
  main.focus-mode .editor-row > :global(:not(.editor-panes)) {
    display: none;
  }
  .focus-exit {
    position: fixed;
    top: 8px;
    inset-inline-end: 16px;
    z-index: 30;
    padding: 4px 10px;
    border: 1px solid var(--color-border);
    border-radius: 4px;
    background: var(--color-toolbar-bg);
    color: var(--color-text);
    font: 12px var(--font-sans);
    opacity: 0.35;
    cursor: pointer;
    transition: opacity 0.15s;
  }
  .focus-exit:hover, .focus-exit:focus-visible { opacity: 1; }

  /* A pane's dock side is a physical one, so the row keeps its left-to-right order. */
  :global(html[dir='rtl']) .editor-row { flex-direction: row-reverse; }

  /* Find & Replace bar: floats at the top-right of the editing area, just under the
     toolbar, clear of the panes (top and end set inline). Below the toolbar's z-index. */
  .find-bar-anchor {
    position: fixed;
    top: var(--find-top);
    inset-inline-end: calc(var(--pane-end) + 1.5rem);
    z-index: 190;
  }
  /* On a phone the bar takes the screen's width and its rows wrap (FindReplaceBar.svelte). It
     stands under the text, over the keyboard: the little that shows of the text is all clear. */
  @media (max-width: 700px), (pointer: coarse) and (max-height: 500px) {
    .find-bar-anchor { position: relative; top: auto; inset-inline-end: auto; margin: 4px 8px; }
  }
  /* A keyboard on a phone on its side leaves the text no line: ribbon body and status bar make room. */
  @media (pointer: coarse) and (max-height: 300px) {
    main:has(> .find-bar-anchor) { padding-bottom: 0; }
    main:has(> .find-bar-anchor) :global(:is(.statusbar, .ribbon-band)) { display: none; }
  }
  @media (pointer: coarse) and (orientation: landscape) and (max-height: 500px) {
    :global([data-keyboard]) main:has(> .find-bar-anchor) { padding-bottom: 0; }
    :global([data-keyboard]) main:has(> .find-bar-anchor) :global(:is(.statusbar, .ribbon-band)) { display: none; }
  }

  /* Toolbar scroll region: an overlay pinned over the full-height editor, so the document
     scrolls under the floating island and stays visible in the gaps around it. Pointer
     events pass through except on the island; z-index lifts it (and its dropdowns). */
  .toolbar-region {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 200;
    pointer-events: none;
  }

  .toolbar-region header,
  .toolbar-region .expand-toggle,
  .toolbar-region .toolbar-secondary.expanded {
    pointer-events: auto;
  }

  /* Clips the off-screen part of the toolbar horizontally only, so the page never
     scrolls sideways (document stays centered). overflow-y stays visible so the
     toolbar dropdowns can still open downward over the document. */
  .toolbar-clip {
    overflow-x: clip;
  }

  /* Both toolbar rows share one column sized to its widest row (buttons don't shrink);
     translated left via inline transform to reveal hidden buttons. min-width keeps it
     filling the viewport when the window is wide. */
  .toolbar-stack {
    width: max-content;
    min-width: 100%;
    position: relative;
    z-index: 1;
    /* Inset that floats the toolbar island off the window edges. */
    padding: 0.55rem 0.85rem 0.35rem;
  }

  /* Custom scrollbar strip under the toolbar (a native one auto-hides on macOS).
     The thumb's width/position track the visible fraction of the stack; only rendered
     when the toolbar overflows. */
  /* Runs along the inside of the island's bottom edge, counter-translated (inline style)
     so it stays put while the stack scrolls; z:1 paints it above the island surface but
     below the dropdowns (z ≥ 200 in the same stacking context). */
  .toolbar-scrollbar {
    position: absolute;
    inset-inline-start: 0;
    bottom: 4px;
    height: 3px;
    z-index: 1;
    background: color-mix(in srgb, var(--color-btn-hover) 35%, transparent);
    border-radius: 2px;
    cursor: pointer;
    touch-action: none;
  }

  .toolbar-scrollbar-thumb {
    position: absolute;
    top: 0;
    inset-inline-start: 0;
    height: 100%;
    border-radius: 2px;
    background: var(--scrollbar-thumb, var(--color-btn-hover));
    cursor: grab;
    touch-action: none;
  }

  .toolbar-scrollbar-thumb:hover {
    background: var(--scrollbar-thumb-hover, var(--color-text-muted));
  }

  .toolbar-scrollbar-thumb:active {
    cursor: grabbing;
  }

  /* Basic toolbar: a floating rounded "command island" (frosted card) rather than
     an edge-to-edge bar. When the extended toolbar opens, the island's bottom half
     moves to .toolbar-secondary so the two rows read as one card. */
  header {
    display: flex;
    align-items: center;
    position: relative;
    /* backdrop-filter makes this a stacking context; z-index keeps its dropdowns
       above .toolbar-secondary (160). */
    z-index: 200;
    background: color-mix(in srgb, var(--color-toolbar-bg) 92%, transparent);
    backdrop-filter: blur(12px) saturate(1.35);
    -webkit-backdrop-filter: blur(12px) saturate(1.35);
    border: 1px solid var(--color-border);
    border-radius: var(--island-radius);
    box-shadow: 0 8px 24px -12px rgba(0, 0, 0, 0.22), 0 1px 3px rgba(0, 0, 0, 0.06);
    transition: background 0.18s, border-color 0.18s, box-shadow 0.18s, border-radius 0.18s;
  }

  /* Brand hairline: the signature gradient along the island's top edge. */
  header::before {
    content: '';
    position: absolute;
    top: -1px;
    left: 1.25rem;
    right: 1.25rem;
    height: 2px;
    border-radius: 2px;
    background: var(--brand-gradient);
    opacity: 0.65;
    pointer-events: none;
  }

  header.expanded {
    border-radius: var(--island-radius) var(--island-radius) 0 0;
    border-bottom-color: transparent;
    box-shadow: none;
  }

  .logo-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: var(--toolbar-btn-size);
    padding: 0 0.4rem;
    margin-block: 0;
    margin-inline: 1.4rem 0.25rem;
    border: 1px solid transparent;
    border-radius: var(--radius);
    background: transparent;
    cursor: pointer;
    transition: background 0.15s, border-color 0.15s;
    flex-shrink: 0;
  }
  .logo-btn:hover {
    background: var(--color-btn-hover);
    border-color: var(--color-primary);
  }

  .app-logo {
    height: 15px;
    width: auto;
    display: block;
    opacity: 1.0;
    flex-shrink: 0;
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-inline-start: auto;
    margin-inline-end: 1rem;
  }

  .file-actions {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  /* Editable document title, borderless at rest: the text auto-sizes to its content (via
     the hidden .doc-name-sizer mirror), an underline grows in on focus, a pencil hint
     fades in on hover. Drives the suggested save filename. */
  .doc-name {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0 0.4rem;
    margin-inline-end: 0.25rem;
    height: var(--toolbar-btn-size);
    border-radius: var(--radius);
    color: var(--color-text-muted);
    transition: background 0.15s;
  }

  .doc-name:hover,
  .doc-name:focus-within {
    background: var(--color-btn-hover);
  }

  .doc-name-icon {
    flex-shrink: 0;
    transition: color 0.15s;
  }

  .doc-name:focus-within .doc-name-icon {
    color: var(--w-accent);
  }

  /* Invisible twin of the input's text; its measured width drives the
     input's width so the field grows/shrinks like a title, not a box. */
  .doc-name-sizer {
    position: absolute;
    visibility: hidden;
    white-space: pre;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  .doc-name-input {
    min-width: 3ch;
    max-width: 15rem;
    height: 100%;
    padding: 0 1px;
    border: none;
    border-bottom: 1.5px solid transparent;
    background: transparent;
    color: var(--color-text);
    font-family: var(--font-sans);
    font-size: 0.85rem;
    outline: none;
    transition: border-color 0.15s ease;
  }

  .doc-name-input::placeholder {
    color: var(--color-text-muted);
    font-style: italic;
  }

  .doc-name-input:focus {
    border-bottom-color: var(--color-primary);
  }

  .doc-name-ext {
    flex-shrink: 0;
    font-size: 0.72rem;
    letter-spacing: 0.01em;
    color: var(--color-text-muted);
    opacity: 0.7;
  }

  .doc-name:not(.has-value) .doc-name-ext {
    display: none;
  }

  .doc-dirty {
    flex-shrink: 0;
    white-space: nowrap;
    font-size: 0.72rem;
    color: var(--color-text-muted);
  }

  .doc-name-pencil {
    flex-shrink: 0;
    color: var(--color-text-muted);
    opacity: 0;
    transform: translateX(-3px);
    transition: opacity 0.15s ease, transform 0.15s ease;
  }

  .doc-name:hover .doc-name-pencil,
  .doc-name:focus-within .doc-name-pencil {
    opacity: 1;
    transform: none;
  }

  .file-action-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--toolbar-btn-size);
    height: var(--toolbar-btn-size);
    border: none;
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text);
    cursor: pointer;
    transition: background 0.15s;
  }

  .file-action-btn:hover:not(:disabled) {
    background: var(--color-btn-hover);
  }

  .file-action-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  /* Standalone file actions get a hover outline; save-main lives inside
     .save-control, which carries its own shared border, so it's excluded. */
  .file-actions > .file-action-btn {
    border: 1px solid transparent;
    transition: background 0.15s, border-color 0.15s;
  }

  .file-actions > .file-action-btn:hover:not(:disabled) {
    border-color: var(--color-primary);
  }

  /* Save split button: floppy + chevron that opens the Save As menu, joined in
     one bordered control whose shared border highlights on hover. */
  .save-split {
    position: relative;
    display: inline-flex;
    align-items: center;
  }

  .save-control {
    display: inline-flex;
    align-items: stretch;
    height: var(--toolbar-btn-size);
    border: 1px solid transparent;
    border-radius: var(--radius);
    overflow: hidden;
    transition: border-color 0.15s;
  }

  .save-control:hover:not(:has(:disabled)) {
    border-color: var(--color-primary);
  }

  .save-control:hover:not(:has(:disabled)) .save-chevron {
    border-inline-start-color: var(--color-border);
  }

  .save-main {
    width: auto;
    height: 100%;
    padding-block: 0;
    padding-inline: 0.5rem 0.2rem;
    border-radius: 0;
  }

  .save-chevron {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1rem;
    height: 100%;
    padding: 0;
    border: none;
    border-inline-start: 1px solid transparent;
    border-radius: 0;
    background: transparent;
    color: var(--color-text);
    cursor: pointer;
    transition: background 0.15s, border-color 0.15s;
  }

  .save-chevron:hover:not(:disabled) {
    background: var(--color-btn-hover);
  }

  .save-chevron:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  /* Second toolbar row: collapsed it's a transparent strip holding only the
     floating Tools tab; expanded it becomes the extended-toolbar bar. */
  .toolbar-secondary {
    display: flex;
    align-items: flex-start;
    position: relative;
    /* Above the editor overlays (≤151) so the tab and extended dropdowns stay on
       top, but below the basic toolbar (200) so its dropdowns open over this row;
       the header menus sit above everything via a higher z-index. */
    z-index: 160;
    /* The toggle is absolute while collapsed (adds no height) so the bar is 0-height
       and the document fills up to here; expanded, the toggle joins the flex flow
       (rule below) and the extended toolbar follows it — no reserved column needed. */
    padding: 0 1rem;
    background: transparent;
    border: 1px solid transparent;
    border-top: none;
    border-radius: 0 0 var(--island-radius) var(--island-radius);
    transition: background 0.18s, border-color 0.18s, box-shadow 0.18s;
  }

  /* Expanded it becomes the island's bottom half: same frosted fill, side/bottom
     borders and the bottom corner radius complete the card. Shadow casts downward
     only so it doesn't bleed up into the junction with the basic toolbar. */
  .toolbar-secondary.expanded {
    padding-bottom: 0.5rem;
    background: color-mix(in srgb, var(--color-toolbar-bg) 92%, transparent);
    backdrop-filter: blur(12px) saturate(1.35);
    -webkit-backdrop-filter: blur(12px) saturate(1.35);
    border-color: var(--color-border);
    box-shadow: 0 10px 26px -14px rgba(0, 0, 0, 0.25);
  }

  .extended-wrap {
    flex: 1;
    min-width: 0;
  }

  /* "Tools" expander. Overlay (out of flow) so it never reserves row height;
     top: -1px straddles the basic toolbar's bottom border. Base shape is a normal
     pill (used when expanded); the bulged tab look is collapsed-only below. */
  .expand-toggle {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: var(--toolbar-btn-size);
    padding: 0 0.45rem;
    position: absolute;
    /* Clear of the island's rounded bottom corner at the side the bar starts. */
    inset-inline-start: 1.35rem;
    top: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-toolbar-bg);
    color: var(--color-text);
    font-size: 0.8rem;
    font-family: var(--font-sans);
    cursor: pointer;
    transition: border-color 0.15s, background 0.15s, color 0.15s;
  }

  /* Collapsed: the tab hangs from the basic toolbar's bottom edge — straddle the
     island's border, drop the top border and round only the bottom so the divider
     bulges around it, and carry the toolbar's elevation so it reads as part of it. */
  .toolbar-secondary:not(.expanded) .expand-toggle {
    top: -1px;
    border-top-color: transparent;
    border-radius: 0 0 var(--radius) var(--radius);
    box-shadow: var(--shadow);
  }

  /* Expanded: the toggle sits in the flex flow so its width is content-driven (any
     language) and the extended toolbar starts right after it, never overlapping. */
  .toolbar-secondary.expanded .expand-toggle {
    position: relative;
    inset-inline-start: auto;
    top: auto;
    flex: none;
    margin: 0;
    margin-inline: 0.35rem 0.6rem;
  }

  .expand-toggle:hover {
    border-color: var(--color-primary);
  }

  .expand-label {
    line-height: 1;
  }

  .expand-toggle .chevron {
    transition: transform 0.2s ease;
  }

  .expand-toggle.active .chevron {
    transform: rotate(180deg);
  }

  .theme-wrap {
    position: relative;
  }

  .theme-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--toolbar-btn-size);
    height: var(--toolbar-btn-size);
    border: 1px solid transparent;
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text);
    cursor: pointer;
    transition: background 0.15s, border-color 0.15s;
  }

  .theme-btn:hover {
    background: var(--color-btn-hover);
    border-color: var(--color-primary);
  }

  .theme-btn.active {
    background: var(--color-primary);
    color: white;
  }

  .theme-dropdown {
    position: absolute;
    top: calc(100% + 0.4rem);
    inset-inline-end: 0;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
    min-width: 100px;
    max-width: 240px;
    z-index: 300;
    overflow: hidden;
  }

  .theme-heading {
    padding: 0.45rem 0.75rem 0.3rem;
    border-bottom: 1px solid var(--color-border);
    font-size: 0.65rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--color-text);
    font-family: var(--font-sans);
    user-select: none;
  }

  .theme-option {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 1px;
    width: 100%;
    padding: 0.5rem 0.75rem;
    border: none;
    background: transparent;
    color: var(--color-text);
    font-size: 0.85rem;
    font-family: var(--font-sans);
    cursor: pointer;
    text-align: start;
    transition: background 0.1s;
  }

  .theme-option:hover:not(:disabled) {
    background: var(--color-btn-hover);
  }

  .theme-option:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .theme-option.selected {
    color: var(--w-accent);
    font-weight: 600;
  }

  .theme-option-hint {
    font-size: 0.7rem;
    color: var(--color-text-muted);
    font-style: italic;
    font-weight: 400;
    white-space: normal;
    line-height: 1.3;
  }

  .file-input {
    display: none;
  }

  /* Lets every drag event through to what lies under it, so the page still places a picture. */
  .drop-hint {
    position: fixed;
    inset: 0;
    z-index: 450;
    pointer-events: none;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 3px dashed var(--w-accent);
    background: color-mix(in srgb, var(--w-accent) 8%, transparent);
  }
  .drop-hint span {
    max-width: 32em;
    padding: 10px 16px;
    border-radius: 6px;
    background: var(--w-surface);
    color: var(--w-text);
    font: 14px var(--w-font);
    text-align: center;
    box-shadow: 0 2px 10px rgb(0 0 0 / 0.2);
  }

  .statusbar {
    position: fixed;
    /* Over a screen keyboard that leaves the window its height (utils/visibleHeight.ts). */
    bottom: calc(100% - var(--visible-h, 100%));
    left: 0;
    right: 0;
    height: 26px;
    display: flex;
    align-items: center;
    gap: 0.85rem;
    padding: 0 1rem;
    background: var(--color-toolbar-bg);
    border-top: 1px solid var(--color-border);
    font-family: var(--font-sans);
    font-size: 0.75rem;
    color: var(--color-text);
    white-space: nowrap;
    user-select: none;
    z-index: 50;
  }

  /* Too narrow for its items, the bar scrolls sideways like the ribbon's strip (statusStrip.ts). */
  .statusbar:global(.scrolls) { overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }

  /* The bar closes the frame the chrome above it opens, so under the ribbon it takes
     the ribbon's palette — the same token remap .ribbon does for its pickers, which
     is what the popup and the language picker inside here read too. */
  .statusbar.w-chrome {
    --color-toolbar-bg: var(--w-chrome);
    --color-surface: var(--w-surface);
    --color-border: var(--w-border);
    --color-text: var(--w-text);
    --color-text-muted: var(--w-text-dim);
    --color-primary: var(--w-accent);
    --color-btn-hover: var(--w-hover);
    --font-sans: var(--w-font);
    --radius: 3px;

    border-top-color: var(--w-border-strong);
  }

  /* Three zones: page count left, language picker centered, zoom right. The
     equal-flex sides keep the center cell centered regardless of side widths. */
  .sb-left {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 0.85rem;
  }

  .wordcount-wrap {
    position: relative;
    display: inline-flex;
  }

  .collab-btn {
    display: flex;
    align-items: center;
    gap: 4px;
    border: none;
    background: transparent;
    color: var(--color-text);
    font-family: var(--font-sans);
    font-size: 0.75rem;
    padding: 0 6px;
    height: 18px;
    border-radius: 3px;
    cursor: pointer;
    white-space: nowrap;
  }
  .view-only {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 2px 6px;
    border-radius: 4px;
    box-shadow: inset 0 0 0 1px var(--color-border);
    font-size: 0.75rem;
    white-space: nowrap;
  }
  .collab-btn:hover { background: var(--color-btn-hover); }
  .collab-btn.paused { color: var(--w-accent); font-weight: 600; box-shadow: inset 0 0 0 1px var(--color-primary); }
  .collab-btn.reading { box-shadow: inset 0 0 0 1px var(--color-border); }
  .chat-btn {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    border: none;
    background: transparent;
    color: var(--color-text);
    padding: 0 4px;
    height: 18px;
    border-radius: 3px;
    cursor: pointer;
  }
  .chat-btn:hover, .chat-btn.active { background: var(--color-btn-hover); }
  .chat-btn.unread { background: color-mix(in srgb, var(--color-primary) 16%, transparent); color: var(--w-accent); font-weight: 600; }
  .chat-label { font-family: var(--font-sans); font-size: 0.75rem; }
  .session-group {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 22px;
    padding-inline: 2px;
    border: 1px solid var(--color-border);
    border-radius: 11px;
    box-sizing: border-box;
  }
  .session-group > :global(.collab-people) { margin-inline-start: 1px; }
  .session-group { position: relative; }
  .session-group.cue { border-color: var(--color-primary); }
  @media (prefers-reduced-motion: no-preference) {
    .session-group.cue { animation: session-cue 1.4s ease-out 4; }
  }
  @keyframes session-cue {
    0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--color-primary) 55%, transparent); }
    100% { box-shadow: 0 0 0 10px transparent; }
  }
  /* The hint above the group, its arrow pointing down at it; it takes no clicks or focus. */
  .session-cue {
    position: absolute;
    bottom: calc(100% + 10px);
    inset-inline-end: 0;
    z-index: 50;
    width: max-content;
    max-width: min(260px, calc(100vw / var(--zoomed, 1) - 32px));
    padding: 6px 10px;
    border-radius: 6px;
    background: var(--color-primary);
    color: #fff;
    box-shadow: var(--w-menu-shadow);
    font-family: var(--font-sans);
    font-size: 0.75rem;
    pointer-events: none;
  }
  .session-cue::after {
    content: '';
    position: absolute;
    top: 100%;
    inset-inline-end: 18px;
    border: 6px solid transparent;
    border-top-color: var(--color-primary);
  }
  .session-group .chat-btn, .session-group .collab-btn { height: 18px; border-radius: 9px; }
  /* The session's state as a dot, coloured as in the session dialog. */
  .session-group .collab-btn::before { content: ''; flex: none; width: 7px; height: 7px; border-radius: 50%; background: #d39b22; }
  .session-group[data-status='live'] .collab-btn::before { background: #2e9e5b; }
  .session-group[data-status='invalid'] .collab-btn::before { background: #c0463c; }
  .chat-unread {
    min-width: 14px;
    padding: 0 3px;
    border-radius: 7px;
    background: var(--color-primary);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 0.65rem;
    line-height: 14px;
    text-align: center;
  }
  /* Each new message re-creates the count, so it pops and rings again. */
  .chat-btn .chat-unread { animation: chat-pop 0.9s ease-out 2; }
  @keyframes chat-pop {
    0% { transform: scale(0.4); box-shadow: 0 0 0 0 var(--color-primary); }
    35% { transform: scale(1.5); }
    60% { transform: scale(1); }
    100% { transform: scale(1); box-shadow: 0 0 0 9px transparent; }
  }
  @media (prefers-reduced-motion: reduce) { .chat-btn .chat-unread { animation: none; } }
  /* Above the status bar's end, where the session button is; it takes no focus. */
  .chat-unread.mention { background: var(--color-text); color: var(--color-bg, #fff); }
  .collab-hint {
    position: fixed;
    inset-inline-end: calc(16px + var(--pane-end, 0px) / var(--zoomed, 1));
    bottom: 34px;
    z-index: 50;
    padding: 5px 10px;
    border: 1px solid var(--w-border-strong);
    border-radius: 6px;
    background: var(--w-surface);
    color: var(--w-text);
    box-shadow: var(--w-menu-shadow);
    font-family: var(--font-sans);
    font-size: 0.75rem;
    pointer-events: none;
  }

  .wordcount-btn, .sb-page, .sb-overwrite, .sb-signature, .sb-view {
    border: none;
    background: transparent;
    color: var(--color-text);
    font-family: var(--font-sans);
    font-size: 0.75rem;
    padding: 0 6px;
    height: 18px;
    border-radius: 3px;
    cursor: pointer;
    transition: background 0.1s;
  }

  .wordcount-btn:hover, .sb-page:hover, .sb-overwrite:hover, .sb-signature:hover, .sb-view:hover {
    background: var(--color-btn-hover);
  }
  /* The way between text and pages on a phone: a button of a finger's size, over the bar's edge. */
  .sb-view { display: inline-flex; align-items: center; gap: 4px; position: relative; font-weight: 600; color: var(--w-accent); box-shadow: inset 0 0 0 1px var(--color-border); }
  .sb-view::after { content: ''; position: absolute; inset: -18px -6px -6px; }
  .sb-overwrite { font-weight: 600; color: var(--w-accent); }
  .sb-signature.broken { color: var(--color-danger); }

  /* Opens upward from the status bar; mirrors the theme/export dropdown styling. */
  .zoom-pct-wrap { position: relative; }
  .zoom-menu {
    position: absolute;
    bottom: calc(100% + 6px);
    inset-inline-end: 0;
    display: flex;
    flex-direction: column;
    min-width: 180px;
    padding: 0.35rem 0;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
    z-index: 300;
    font-size: 0.78rem;
  }
  .zoom-menu button { border: none; background: transparent; color: var(--color-text); text-align: start; padding: 0.3rem 0.75rem; cursor: pointer; font: inherit; }
  .zoom-menu button:hover, .zoom-menu button.selected { background: var(--color-hover, rgba(0, 0, 0, 0.06)); }
  .zoom-field { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; padding: 0.2rem 0.75rem 0.4rem; }
  .zoom-field input { width: 4.5rem; }

  .wordcount-popup {
    position: absolute;
    bottom: calc(100% + 6px);
    inset-inline-start: 0;
    min-width: 220px;
    padding: 0 0 0.35rem;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
    z-index: 300;
  }

  .wc-heading {
    padding: 0.45rem 0.75rem 0.3rem;
    border-bottom: 1px solid var(--color-border);
    margin-bottom: 0.3rem;
    font-size: 0.65rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--color-text);
  }

  .wc-section {
    padding: 0.25rem 0.75rem 0.1rem;
    font-size: 0.62rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--color-text-muted);
  }

  .wc-row {
    display: flex;
    justify-content: space-between;
    gap: 1.5rem;
    padding: 0.18rem 0.75rem;
    font-size: 0.78rem;
    color: var(--color-text);
  }

  .wc-row span:last-child {
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }

  .wc-divider {
    height: 1px;
    margin: 0.3rem 0;
    background: var(--color-border);
  }

  .sb-center {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
  }

  .sb-right {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 12px;
  }

  .zoom-controls {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .zoom-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--color-text);
    font-size: 14px;
    line-height: 1;
    cursor: pointer;
    border-radius: 2px;
    transition: background 0.1s;
  }

  .zoom-btn:hover:not(:disabled) {
    background: var(--color-btn-hover);
  }

  .zoom-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .zoom-slider {
    -webkit-appearance: none;
    appearance: none;
    width: 80px;
    height: 3px;
    border-radius: 2px;
    background: var(--color-border);
    outline: none;
    cursor: pointer;
  }

  .zoom-slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--color-text);
    cursor: pointer;
    transition: background 0.1s;
  }

  .zoom-slider:hover::-webkit-slider-thumb,
  .zoom-slider:focus::-webkit-slider-thumb {
    background: var(--color-primary);
  }

  .zoom-slider::-moz-range-thumb {
    width: 10px;
    height: 10px;
    border: none;
    border-radius: 50%;
    background: var(--color-text);
    cursor: pointer;
    transition: background 0.1s;
  }

  .zoom-slider:hover::-moz-range-thumb,
  .zoom-slider:focus::-moz-range-thumb {
    background: var(--color-primary);
  }

  .zoom-pct {
    min-width: 36px;
    padding: 0 3px;
    border: none;
    background: transparent;
    color: var(--color-text);
    font-family: var(--font-sans);
    font-size: 0.75rem;
    text-align: end;
    cursor: pointer;
    border-radius: 2px;
    transition: background 0.1s;
  }

  .zoom-pct:hover {
    background: var(--color-btn-hover);
  }

  /* Too little room, the bar compacts in steps (`statusStrip.ts`), the least telling
     first, before it scrolls: c1 slider and the chat's word, c2 −/+ and a session's count
     beside its circles, c3 the language's name and Grammar, c4 texts to numbers, c5 the
     language beside a session's circles. */
  .statusbar:global(.c1) .zoom-slider,
  .statusbar:global(.c1) .chat-label,
  .statusbar:global(.c2) .zoom-btn,
  :global(.statusbar.c2 .collab-people) + .collab-btn.count,
  .statusbar:global(.c3) :global(.lang-picker span),
  .statusbar:global(.c3) :global(.gr-toggle span),
  .statusbar:global(.c4) .sb-long,
  :global(.statusbar.c5:has(.collab-people)) .sb-center { display: none; }
  /* The short form is drawn, not written, so the bar's text stays the long one. */
  .statusbar:global(.scrolls) .sb-view-label { display: none; }
  /* What runs is told where the bar starts to scroll, not past the phone's edge. */
  .statusbar:global(.scrolls) :global(.busy) { position: sticky; inset-inline-end: 0; padding-inline: 6px; background: var(--color-toolbar-bg); z-index: 1; }
  .statusbar:global(.scrolls) :global(.busy:empty) { padding: 0; }
  .sb-short { display: none; }
  .statusbar:global(.c4) .sb-short { display: inline; }
  .sb-short::before { content: attr(data-short); }
  .statusbar:global(.c4), .statusbar:global(.c4) .sb-left { gap: 0.5rem; }
  .statusbar:global(.c4) { padding: 0 0.5rem; }
  .statusbar:global(.c4) .sb-right { gap: 8px; }
</style>
