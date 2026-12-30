// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { withUnit } from '../../i18n/lengthUnit.svelte';
import en, { type Messages } from '../../i18n/locales/en';
import { PAGE_FORMAT_CM, type NamedPageFormat } from '../../storage/pageFormat';
import { SECTION_STARTS, sectionStartLabel } from '../sectionSetup';
import { docInfoName } from '../toolbar/docInfoLabel';
import { COVER_DESIGNS } from '../../templates/coverPages';
import { commandHidden } from '../../features';

export const TABS = ['home', 'insert', 'layout', 'references', 'review', 'view'] as const;
export const CONTEXTUAL = ['tableDesign', 'tableLayout', 'pictureFormat', 'shapeFormat', 'headerFooter'] as const;
/** After View while it holds a command; its buttons stand for controls of the other tabs. */
export const FAVORITES = 'favorites';
export type Tab = (typeof TABS)[number] | typeof FAVORITES | (typeof CONTEXTUAL)[number];

export const OPEN_COMMAND_SEARCH_EVENT = 'odf-open-command-search';
/** Opens the customise dialog; the event's detail names which list, the bar's without one. */
export const OPEN_CUSTOMIZE_EVENT = 'odf-customize-commands';
/** Opens Back up or Restore (`BackupDialog.svelte`); the detail says which. */
export const OPEN_BACKUP_EVENT = 'odf-open-backup';
export type CustomTarget = 'bar' | 'favorites';

// The search box's index. A hit switches to the first of its tabs that is shown (null: the
// File menu), clicks `via` to open a menu if it has one, then the control marked
// `data-cmd="<id>"`, so the control stays the one source of what the command does.
// Ids a loop renders are `<prefix>-<key>`. A `direct` command has no control: the search
// runs it as its key does (`runShortcut`), so its id is a ShortcutId. `alt` names it otherwise for the search.
export type RibbonCommand = { id: string; tab: Tab | Tab[] | null; label: (m: Messages) => string; via?: string; direct?: true; alt?: (m: Messages) => string;
  /** Its name on a button where `label` is longer: the last folder of a path. */
  short?: string };

const c = (tab: Tab | Tab[] | null, id: string, label: (m: Messages) => string, via?: string): RibbonCommand => ({ id, tab, label, via });
const FRAME: Tab[] = ['pictureFormat', 'shapeFormat'];
const CASES = ['sentence', 'lower', 'upper', 'capitalize', 'toggle'] as const;
const WRAPS = [['inline', 'wrapInline'], ['left', 'wrapLeft'], ['right', 'wrapRight'], ['topBottom', 'wrapTopBottom'], ['behind', 'wrapBehind'], ['front', 'wrapFront']] as const;
const GAPS = [['top', 'gapTop'], ['bottom', 'gapBottom'], ['left', 'gapLeft'], ['right', 'gapRight']] as const;
// Bring Forward's and Send Backward's split buttons: the step on the button, the rest in its menu.
const ORDERS = [['forward', 'orderForward'], ['backward', 'orderBackward'], ['front', 'orderFront', 'layerMenu-forward'], ['back', 'orderBack', 'layerMenu-backward'],
  ['textFront', 'orderTextFront', 'layerMenu-forward'], ['textBehind', 'orderTextBehind', 'layerMenu-backward']] as const;
const INDEX_KINDS = ['toc', 'figures', 'tables', 'alphabetical', 'bibliography'] as const;

export const RIBBON_COMMANDS: RibbonCommand[] = [
  c(null, 'newDocument', (m) => m.app.newDocument),
  c(null, 'newFromTemplate', (m) => m.templates.title),
  c(null, 'open', (m) => m.app.open),
  c(null, 'browserDocuments', (m) => m.browserDocs.title),
  c(null, 'versionHistory', (m) => m.browserDocs.versionsTitle),
  c(null, 'save', (m) => m.app.save),
  c(null, 'saveAs', (m) => m.ribbon.saveAs),
  c(null, 'saveMyTemplate', (m) => m.ownTemplates.saveAs),
  c(null, 'export', (m) => m.app.exportMenu),
  // Export's formats: a hit opens the dialog with that format chosen.
  c(null, 'pdfOptions', (m) => m.app.pdfOptions, 'export'),
  c(null, 'exportText', (m) => m.app.exportText, 'export'),
  c(null, 'exportMarkdown', (m) => m.app.exportMarkdown, 'export'),
  c(null, 'exportHtml', (m) => m.app.exportHtml, 'export'),
  c(null, 'exportRtf', (m) => m.app.exportRtf, 'export'),
  c(null, 'exportEpub', (m) => m.app.exportEpub, 'export'),
  c(null, 'print', (m) => m.app.print),
  c(null, 'printPreview', (m) => m.app.printPreview),
  c(null, 'protect', (m) => m.password.menu),
  c(null, 'docProperties', (m) => m.docProps.title),
  c(null, 'collab', (m) => m.collab.title),
  c(null, 'about', (m) => m.about.label),

  c('home', 'paste', (m) => m.contextMenu.paste),
  c('home', 'cut', (m) => m.contextMenu.cut),
  c('home', 'copy', (m) => m.contextMenu.copy),
  c('home', 'formatPainter', (m) => m.toolbarExpanded.formatPainter),
  c('home', 'clipboardHistory', (m) => m.clipboardHistory.open),
  c('home', 'growFont', (m) => m.toolbarExpanded.growFont),
  c('home', 'shrinkFont', (m) => m.toolbarExpanded.shrinkFont),
  c('home', 'pastePlain', (m) => m.contextMenu.pasteWithoutFormatting, 'paste'),
  c('home', 'fontFamily', (m) => m.toolbarExpanded.fontName),
  c('home', 'fontSize', (m) => m.toolbarExpanded.fontSize),
  c('home', 'changeCase', (m) => m.ribbon.case.title),
  c('home', 'textEffects', (m) => m.ribbon.textEffects.title),
  ...(['outline', 'shadow', 'glow', 'relief', 'hidden', 'clear'] as const).map((k) => c('home', `textEffects-${k}`, (m) => m.ribbon.textEffects[k], 'textEffects')),
  ...CASES.map((k) => c('home', `case-${k}`, (m) => m.ribbon.case[k], 'changeCase')),
  c('home', 'bold', (m) => m.toolbar.bold),
  c('home', 'italic', (m) => m.toolbar.italic),
  c('home', 'underline', (m) => m.toolbar.underline),
  c('home', 'strike', (m) => m.toolbar.strikethrough),
  c('home', 'subscript', (m) => m.toolbarExpanded.subscript),
  c('home', 'superscript', (m) => m.toolbarExpanded.superscript),
  c('home', 'emphasis', (m) => m.ribbon.emphasis.title, 'textEffects'),
  c('home', 'highlight', (m) => m.toolbarExpanded.highlightColor),
  c('home', 'fontColor', (m) => m.toolbarExpanded.fontColor),
  c('home', 'underlineColor', (m) => m.characterDialog.underlineColor, 'underlineMenu'),
  c('home', 'clearFormatting', (m) => m.toolbarExpanded.clearFormatting),
  c('home', 'bulletList', (m) => m.toolbar.bulletList),
  c('home', 'orderedList', (m) => m.toolbar.orderedList),
  c('home', 'checklist', (m) => m.toolbar.checklist, 'bulletsMenu'),
  c('home', 'setNumberingValue', (m) => m.contextMenu.setNumberingValue, 'numberingMenu'),
  c('home', 'numberFormat', (m) => m.contextMenu.numberFormat, 'numberingMenu'),
  c('home', 'indentLess', (m) => m.toolbarExpanded.decreaseIndent),
  c('home', 'indentMore', (m) => m.toolbarExpanded.increaseIndent),
  c('home', 'formattingMarks', (m) => m.toolbarExpanded.formattingMarks),
  { ...c('home', 'sortParagraphs', (m) => m.sort.title), alt: (m) => `${m.sort.asc}, ${m.sort.desc}` },
  c('home', 'sort-asc', (m) => `${m.table.sortAria}: ${m.sort.asc}`, 'sortParagraphs'),
  c('home', 'sort-desc', (m) => `${m.table.sortAria}: ${m.sort.desc}`, 'sortParagraphs'),
  c('home', 'sort-options', (m) => `${m.sort.title}…`, 'sortParagraphs'),
  c('home', 'lineSpacing', (m) => m.toolbarExpanded.lineSpacing),
  c('home', 'lineSpacingOptions', (m) => m.toolbarExpanded.lineSpacingOptions, 'lineSpacing'),
  ...(['left', 'center', 'right', 'justify'] as const).map((a) => c('home', `align-${a}`, (m) => m.align.alignTo(m.align[a]))),
  c('home', 'textDir-ltr', (m) => `${m.paragraphDialog.textDirection}: ${m.paragraphDialog.dirLtr}`, 'textDir'),
  c('home', 'textDir-rtl', (m) => `${m.paragraphDialog.textDirection}: ${m.paragraphDialog.dirRtl}`, 'textDir'),
  c('home', 'paragraphShading', (m) => m.toolbarExpanded.paragraphShading),
  c('home', 'paragraphBorders', (m) => m.toolbarExpanded.paragraphBorders),
  c('home', 'linesBetween', (m) => m.borders.between, 'paragraphBorders'),
  c('home', 'horizontalLine', (m) => m.ribbon.horizontalLine, 'paragraphBorders'),
  c('home', 'find', (m) => m.ribbon.find),
  c('home', 'replace', (m) => m.ribbon.replace),
  c('home', 'dictate', (m) => m.dictation.dictate),
  c('home', 'aiPane', (m) => m.ai.name),

  c('insert', 'coverPage', (m) => m.coverPage.title),
  ...COVER_DESIGNS.map((d) => c('insert', `coverPage-${d}`, (m) => `${m.coverPage.title}: ${m.coverPage.designs[d]}`, 'coverPage')),
  c('insert', 'coverPage-remove', (m) => m.coverPage.remove, 'coverPage'),
  c('insert', 'pageBreak', (m) => m.ribbon.pageBreak),
  c('insert', 'blankPage', (m) => m.ribbon.blankPage),
  c('insert', 'table', (m) => m.ribbon.table),
  c('insert', 'textToTable', (m) => m.table.textToTable, 'table'),
  c('insert', 'drawTable', (m) => m.table.drawTable, 'table'),
  c('insert', 'tableEraser', (m) => m.table.eraser, 'table'),
  c('insert', 'picture', (m) => m.ribbon.picture),
  c('insert', 'pictureFromUrl', (m) => m.image.fromUrl, 'pictureMenu'),
  c('insert', 'textBox', (m) => m.ribbon.textBox),
  c('insert', 'shapes', (m) => m.ribbon.shapes),
  c('insert', 'wordArt', (m) => m.ribbon.wordArt),
  c('insert', 'chart', (m) => m.chart.button),
  c('insert', 'link', (m) => m.ribbon.link),
  c('insert', 'bookmark', (m) => m.ribbon.bookmark),
  c('insert', 'crossRef', (m) => m.ribbon.crossRef),
  c('insert', 'header', (m) => m.ribbon.header),
  c('insert', 'footer', (m) => m.ribbon.footer),
  c('insert', 'pageNumber', (m) => m.ribbon.pageNumber),
  c('insert', 'hfOptions', (m) => m.ribbon.hfOptions),
  { ...c('insert', 'autoText', (m) => m.autoText.menu), alt: (m) => `${m.autoText.title}, ${m.autoText.aliases}` },
  { ...c('insert', 'textLibrary', (m) => m.textLibrary.title), alt: (m) => `${m.autoText.aliases}, ${m.ownTemplates.title}` },
  c('insert', 'autoTextSave', (m) => m.autoText.saveSelection, 'autoText'),
  { ...c('insert', 'autoTextManage', (m) => m.autoText.manage, 'autoText'), alt: (m) => [m.autoText.search, m.autoText.category, m.autoText.importFile, m.autoText.exportFile].join(', ') },
  c('insert', 'insertTextFromFile', (m) => m.insertFile.title),
  c('insert', 'ruby', (m) => m.ruby.title),
  c('insert', 'dropCap', (m) => m.ribbon.dropCap.title),
  c('insert', 'dropCap-none', (m) => `${m.ribbon.dropCap.title}: ${m.ribbon.dropCap.none}`, 'dropCap'),
  c('insert', 'dropCap-dropped', (m) => `${m.ribbon.dropCap.title}: ${m.ribbon.dropCap.dropped}`, 'dropCap'),
  c('insert', 'dropCap-options', (m) => m.ribbon.dropCap.options, 'dropCap'),
  c('insert', 'formControl', (m) => m.formControl.title),
  c('insert', 'dateTime', (m) => m.ribbon.dateTime),
  c('insert', 'docInfoField', (m) => m.fields.menu),
  ...(['title', 'author', 'subject', 'keywords', 'description', 'fileName'] as const).map((k) =>
    c('insert', `docInfo-${k}`, (m) => `${m.fields.menu}: ${docInfoName(m, k)}`, 'docInfoField')),
  c('insert', 'placeholderField', (m) => `${m.fields.menu}: ${m.fields.placeholder}`, 'docInfoField'),
  c('insert', 'userVariables', (m) => `${m.fields.menu}: ${m.userFields.variables}`, 'docInfoField'),
  c('insert', 'conditionalText', (m) => `${m.fields.menu}: ${m.userFields.conditional}`, 'docInfoField'),
  c('insert', 'hiddenParagraph', (m) => `${m.fields.menu}: ${m.userFields.hiddenParagraph}`, 'docInfoField'),
  c('insert', 'fieldDocProperties', (m) => `${m.fields.menu}: ${m.fields.docProperties}`, 'docInfoField'),
  c('insert', 'symbol', (m) => m.ribbon.symbol),
  c('insert', 'equation', (m) => m.ribbon.equation),

  c('layout', 'margins', (m) => m.ribbon.margins),
  ...(['normal', 'narrow', 'wide'] as const).map((k) => c('layout', `margins-${k}`, (m) => m.ribbon.marginPresets[k], 'margins')),
  c('layout', 'orientation', (m) => m.toolbarExpanded.orientation),
  ...(['portrait', 'landscape'] as const).map((o) => c('layout', `orientation-${o}`, (m) => m.toolbarExpanded[o], 'orientation')),
  c('layout', 'pageVAlign', (m) => m.ribbon.vAlign, 'margins'),
  ...([['top', 'vAlignTop'], ['center', 'vAlignCenter'], ['bottom', 'vAlignBottom'], ['both', 'vAlignBoth']] as const)
    .map(([v, key]) => c('layout', `pageVAlign-${v}`, (m) => `${m.ribbon.vAlign}: ${m.ribbon[key]}`, 'margins')),
  c('layout', 'pageSize', (m) => m.ribbon.size),
  ...(Object.keys(PAGE_FORMAT_CM) as NamedPageFormat[]).map((f) => c('layout', `pageSize-${f}`, (m) => m.toolbarExpanded.pageFormats[f], 'pageSize')),
  c('layout', 'columns', (m) => m.toolbarExpanded.columns),
  ...([['1', 'columnsOne'], ['2', 'columnsTwo'], ['3', 'columnsThree']] as const).map(([n, k]) => c('layout', `columns-${n}`, (m) => m.toolbarExpanded[k], 'columns')),
  c('layout', 'columnCount', (m) => m.toolbarExpanded.columnCount, 'columns'),
  c('layout', 'columnSeparator', (m) => m.toolbarExpanded.columnSeparator, 'columns'),
  c('layout', 'breaks', (m) => m.ribbon.breaks),
  c('layout', 'columnBreak', (m) => m.ribbon.columnBreak, 'breaks'),
  ...SECTION_STARTS.map((s) => c('layout', `sectionBreak-${s}`, (m) => `${m.ribbon.sectionBreak}: ${sectionStartLabel(m.ribbon, s)}`, 'breaks')),
  c('layout', 'hyphenation', (m) => m.ribbon.hyphenation),
  c('layout', 'pageRtl', (m) => m.ribbon.pageRtlHint),
  c('layout', 'pageNumberFormat', (m) => m.ribbon.pageNumberFormat),
  c('layout', 'lineNumbers', (m) => m.ribbon.lineNumbers),
  c('layout', 'pageDecor', (m) => m.ribbon.pageDecor),
  c('layout', 'foldMarks', (m) => m.ribbon.foldMarks),
  c('layout', 'indentLeft', (m) => m.ribbon.indentLeft),
  c('layout', 'indentRight', (m) => m.ribbon.indentRight),
  c('layout', 'spaceBefore', (m) => m.ribbon.spaceBefore),
  c('layout', 'spaceAfter', (m) => m.ribbon.spaceAfter),
  c('layout', 'alignObjects', (m) => m.image.alignObjectsHint),
  ...([['left', 'alignLeft'], ['center', 'alignCenter'], ['right', 'alignRight'], ['top', 'alignTop'], ['middle', 'alignMiddle'], ['bottom', 'alignBottom'],
    ['horizontal', 'distributeHorizontally'], ['vertical', 'distributeVertically']] as const)
    .map(([k, key]) => c('layout', `alignObjects-${k}`, (m) => `${m.image.alignObjects}: ${m.image[key]}`, 'alignObjects')),
  c('layout', 'groupObjects', (m) => m.image.groupObjectsHint),
  c('layout', 'groupObjects-group', (m) => m.image.groupFrames, 'groupObjects'),
  c('layout', 'groupObjects-ungroup', (m) => m.image.ungroupFrames, 'groupObjects'),

  c('references', 'toc', (m) => m.ribbon.toc),
  ...INDEX_KINDS.map((k) => c('references', `toc-${k}`, (m) => m.ribbon.indexes[k], 'toc')),
  c('references', 'tocOptions', (m) => m.ribbon.tocOptions),
  c('references', 'indexOptions', (m) => m.indexDialog.title, 'tocOptions'),
  c('references', 'tocUpdate', (m) => m.ribbon.tocUpdate),
  c('references', 'updateFields', (m) => m.ribbon.updateFieldsTitle),
  c('references', 'headingNumbering', (m) => m.ribbon.headingNumbering),
  c('references', 'mailMergeSource', (m) => `${m.mailMerge.group}: ${m.mailMerge.source}`),
  c('references', 'mailMergeField', (m) => `${m.mailMerge.group}: ${m.mailMerge.field}`),
  c('references', 'mailMergePreview', (m) => `${m.mailMerge.group}: ${m.mailMerge.preview}`),
  c('references', 'mailMergeNext', (m) => `${m.mailMerge.group}: ${m.mailMerge.next}`),
  c('references', 'mailMergePrevious', (m) => `${m.mailMerge.group}: ${m.mailMerge.previous}`),
  c('references', 'mailMergeToDocument', (m) => `${m.mailMerge.group}: ${m.mailMerge.toDocument}`, 'mailMergeFinish'),
  c('references', 'mailMergeLabels', (m) => `${m.mailMerge.group}: ${m.mailMerge.labels}`),
  c('references', 'footnote', (m) => m.toolbarExpanded.insertFootnote),
  c('references', 'endnote', (m) => m.toolbarExpanded.insertEndnote),
  c('references', 'noteOptions', (m) => m.ribbon.noteOptions),
  c('references', 'citation', (m) => m.ribbon.citation),
  c('references', 'citationStyle', (m) => m.bibliography.style),
  c('references', 'manageSources', (m) => m.bibliography.manage),
  c('references', 'importSources', (m) => m.bibliography.importTitle, 'manageSources'),
  c('references', 'caption', (m) => m.ribbon.insertCaption),
  c('references', 'indexEntry', (m) => m.ribbon.indexEntry),

  c('review', 'thesaurus', (m) => m.thesaurus.title),
  c('review', 'wordCount', (m) => m.status.statistics),
  c('review', 'accessibilityCheck', (m) => m.accessibility.check),
  c('review', 'autoCorrect', (m) => m.ribbon.autoCorrect),
  c('review', 'newComment', (m) => m.comments.newComment),
  c('review', 'commentPlace', (m) => m.comments.showPane),
  c('review', 'prevComment', (m) => `${m.comments.title}: ${m.revisions.prev}`),
  c('review', 'nextComment', (m) => `${m.comments.title}: ${m.revisions.next}`),
  c('review', 'commentsAll', (m) => m.comments.allMenu),
  c('review', 'resolveAllComments', (m) => m.comments.resolveAll, 'commentsAll'),
  c('review', 'deleteResolvedComments', (m) => m.comments.deleteResolved, 'commentsAll'),
  c('review', 'deleteAllComments', (m) => m.comments.deleteAll, 'commentsAll'),
  c('review', 'changePlace', (m) => m.revisions.showPane),
  c('review', 'prevChange', (m) => `${m.ribbon.groups.revisions}: ${m.revisions.prev}`),
  c('review', 'nextChange', (m) => `${m.ribbon.groups.revisions}: ${m.revisions.next}`),
  c('review', 'trackChanges', (m) => m.revisions.record),
  c('review', 'protectChanges', (m) => m.revisions.protect),
  c('review', 'restrictEditing', (m) => m.restrict.title),
  c('review', 'compareDocument', (m) => m.revisions.compare),
  c('review', 'mergeDocument', (m) => m.revisions.merge),
  c('review', 'markupDisplay', (m) => m.revisions.display),
  c('review', 'accept', (m) => m.revisions.accept),
  c('review', 'acceptAll', (m) => m.revisions.acceptAll),
  c('review', 'reject', (m) => m.revisions.reject),
  c('review', 'rejectAll', (m) => m.revisions.rejectAll),
  c('review', 'reviewSettings', (m) => `${m.settings.title}: ${m.settings.sections.review}`),
  c('review', 'checkSpelling', (m) => m.settings.spelling, 'spellingMenu'),
  c('review', 'spellLanguage', (m) => m.spellPicker.label, 'spellingMenu'),

  c('view', 'view-print', (m) => m.view.modes.print),
  c('view', 'view-web', (m) => m.view.modes.web),
  c('view', 'view-draft', (m) => m.view.modes.draft),
  c('view', 'view-outline', (m) => m.view.modes.outline),
  c('view', 'focusMode', (m) => m.view.focus),
  c('view', 'focusDim', (m) => m.view.focusDim, 'focusMenu'),
  c('view', 'navigator', (m) => m.navigator.title),
  c('view', 'ruler', (m) => m.ruler.show),
  c('view', 'fieldShadings', (m) => m.view.fieldShadings),
  c('view', 'fieldCodes', (m) => m.view.fieldCodes),
  c('view', 'splitView', (m) => m.view.split),
  c('view', 'pagesAcross', (m) => m.view.pagesAcross),
  c('view', 'zoomOut', (m) => m.status.zoomOut),
  c('view', 'zoomIn', (m) => m.status.zoomIn),
  c('view', 'zoomReset', (m) => m.status.resetZoom),

  c('tableDesign', 'tableStyle', (m) => m.table.tableStyle),
  c('tableDesign', 'cellShading', (m) => m.table.cellShading),
  c('tableDesign', 'tableBorders', (m) => m.borders.title),
  c('tableDesign', 'headerRow', (m) => m.styles.regions.headerRow),
  c('tableDesign', 'firstColumn', (m) => m.styles.regions.firstColumn),
  c('tableDesign', 'repeatHeaderRow', (m) => m.ribbon.repeatHeaderRow),
  c('tableLayout', 'tableProperties', (m) => m.tableProps.title),
  c('tableLayout', 'tableDelete', (m) => m.common.remove),
  ...(['deleteRow', 'deleteColumn', 'deleteTable'] as const).map((k) => c('tableLayout', `tableDelete-${k}`, (m) => m.table[k], 'tableDelete')),
  c('tableLayout', 'tableSelect', (m) => m.table.select),
  ...([['cell', 'selectCell'], ['row', 'selectRow'], ['column', 'selectColumn'], ['table', 'selectTable']] as const)
    .map(([k, key]) => c('tableLayout', `tableSelect-${k}`, (m) => m.table[key], 'tableSelect')),
  c('tableLayout', 'tableMove', (m) => m.table.move),
  ...([['rowUp', 'moveRowUp'], ['rowDown', 'moveRowDown'], ['columnLeft', 'moveColumnLeft'], ['columnRight', 'moveColumnRight']] as const)
    .map(([k, key]) => c('tableLayout', `tableMove-${k}`, (m) => m.table[key], 'tableMove')),
  c('tableLayout', 'insertAbove', (m) => m.ribbon.insertAbove),
  c('tableLayout', 'insertBelow', (m) => m.ribbon.insertBelow),
  c('tableLayout', 'insertLeft', (m) => m.ribbon.insertLeft),
  c('tableLayout', 'insertRight', (m) => m.ribbon.insertRight),
  c('tableLayout', 'mergeCells', (m) => m.table.mergeCells),
  c('tableLayout', 'splitCells', (m) => m.table.splitCellsAria),
  c('tableLayout', 'splitTable', (m) => m.table.splitTable),
  ...(['top', 'middle', 'bottom'] as const).flatMap((v) => (['Left', 'Center', 'Right'] as const).map((h) =>
    c('tableLayout', `cellAlign-${v[0].toUpperCase()}${v.slice(1)}${h}`, (m) => m.table.cellAlignGrid[`${v}${h}`]))),
  c('tableLayout', 'cellTextFlow', (m) => m.table.textFlow),
  ...([['textDirectionNone', 'textFlowNone'], ['textDirection', 'textFlowDown'], ['textDirectionUp', 'textFlowUp']] as const)
    .map(([icon, key]) => c('tableLayout', `cellTextFlow-${icon}`, (m) => m.table[key], 'cellTextFlow')),
  c('tableLayout', 'cellMargins', (m) => m.ribbon.cellMargins),
  c('tableLayout', 'distributeColumns', (m) => m.ribbon.distributeColumns),
  c('tableLayout', 'distributeRows', (m) => m.ribbon.distributeRows),
  c('tableLayout', 'rowBreak', (m) => m.ribbon.rowBreak),
  c('tableLayout', 'rowHeight', (m) => m.ribbon.rowHeight),
  c('tableLayout', 'columnWidth', (m) => m.ribbon.columnWidth),
  ...(['Left', 'Center', 'Right'] as const).map((k) => c('tableLayout', `tableAlign-${k}`, (m) => m.table[`table${k}`])),
  c('tableLayout', 'tableWidth', (m) => withUnit(m.toolbarExpanded.hfField(m.image.width))),
  c('tableLayout', 'tableIndent', (m) => m.ribbon.indentLeft),
  c('tableLayout', 'autofitWindow', (m) => m.ribbon.autofitWindow),
  c('tableLayout', 'autofitContent', (m) => m.ribbon.autofitContent),
  c('tableLayout', 'fixedColumnWidth', (m) => m.ribbon.fixedColumnWidth),
  c('tableLayout', 'sort', (m) => m.table.sortAria),
  c('tableLayout', 'tableFormula', (m) => m.table.formulaAria),
  c('tableLayout', 'tableToText', (m) => m.table.tableToText),
  c('tableLayout', 'numberRecognition', (m) => m.table.numberRecognition),

  c(FRAME, 'wrapMenu', (m) => m.contextMenu.wrapText),
  ...WRAPS.map(([k, key]) => c(FRAME, `wrap-${k}`, (m) => m.image[key], 'wrapMenu')),
  ...GAPS.map(([k, key]) => c(FRAME, `wrapGap-${k}`, (m) => `${m.image.wrapGap}: ${m.image[key]}`, 'wrapMenu')),
  ...ORDERS.map(([k, key, via]) => c(FRAME, `order-${k}`, (m) => m.image[key], via)),
  c(FRAME, 'positionMenu', (m) => m.image.position),
  c(FRAME, 'frameAnchor', (m) => m.image.anchor, 'positionMenu'),
  c(FRAME, 'framePos-x', (m) => `${m.image.position}: ${m.image.posHorizontal}`, 'positionMenu'),
  c(FRAME, 'framePos-y', (m) => `${m.image.position}: ${m.image.posVertical}`, 'positionMenu'),
  c(FRAME, 'framePos-from', (m) => `${m.image.position}: ${m.image.posFrom}`, 'positionMenu'),
  c('shapeFormat', 'frameAlign', (m) => `${m.image.position}: ${m.align.section}`, 'positionMenu'),
  c('pictureFormat', 'altText', (m) => m.ribbon.altText),
  c('shapeFormat', 'shapeAltText', (m) => m.ribbon.altText),
  c('pictureFormat', 'picture-scale', (m) => m.image.scale, 'pictureSizeMore'),
  c('pictureFormat', 'picture-reset', (m) => m.image.resetPicture),
  c('pictureFormat', 'picture-originalSize', (m) => m.image.resetPictureSize, 'pictureResetMenu'),
  c('pictureFormat', 'picture-replace', (m) => m.image.replacePicture),
  c('pictureFormat', 'picture-save', (m) => m.image.savePicture),
  c('pictureFormat', 'picture-rotateRight', (m) => m.image.rotateRight),
  c('pictureFormat', 'picture-rotateLeft', (m) => m.image.rotateLeft, 'rotateMenu'),
  ...(['flipVertical', 'flipHorizontal'] as const).map((k) => c('pictureFormat', `picture-${k}`, (m) => m.image[k])),
  c('pictureFormat', 'picture-rotation', (m) => m.textBox.angle, 'rotateMenu'),
  c('pictureFormat', 'picture-cropMode', (m) => m.image.cropMode),
  c('pictureFormat', 'cropMenu', (m) => `${m.image.crop} (%)`),
  ...GAPS.map(([k, key]) => c('pictureFormat', `crop-${k}`, (m) => `${m.image.crop}: ${m.image[key]}`, 'cropMenu')),
  c('pictureFormat', 'pictureCorrections', (m) => m.image.corrections),
  ...(['brightness', 'contrast'] as const).map((k) => c('pictureFormat', `picture-${k}`, (m) => m.image[k], 'pictureCorrections')),
  c('pictureFormat', 'pictureTransparency', (m) => m.image.transparencyMenu),
  c('pictureFormat', 'picture-transparency', (m) => m.image.transparency, 'pictureTransparency'),
  c('pictureFormat', 'picture-colorMode', (m) => m.image.colorMode),
  c('pictureFormat', 'picture-borderColor', (m) => m.image.pictureBorder),
  c('pictureFormat', 'picture-borderWidth', (m) => `${m.image.pictureBorder}: ${m.textBox.borderWidth}`, 'picture-borderColor'),
  c('pictureFormat', 'picture-borderDash', (m) => `${m.image.pictureBorder}: ${m.textBox.borderDash}`, 'picture-borderColor'),
  c('pictureFormat', 'picture-shadow', (m) => m.image.shadow),
  c('shapeFormat', 'shape', (m) => m.textBox.shape),
  c('shapeFormat', 'fillColor', (m) => m.textBox.fillColor),
  c('shapeFormat', 'borderColor', (m) => m.textBox.shapeOutline),
  c('shapeFormat', 'borderWidth', (m) => `${m.textBox.shapeOutline}: ${m.textBox.borderWidth}`, 'borderColor'),
  c('shapeFormat', 'borderDash', (m) => `${m.textBox.shapeOutline}: ${m.textBox.borderDash}`, 'borderColor'),
  c('shapeFormat', 'shapeGradient', (m) => m.textBox.gradient, 'fillColor'),
  c('shapeFormat', 'shapeTransparency', (m) => `${m.textBox.fillColor}: ${m.image.transparency}`, 'fillColor'),
  c('shapeFormat', 'shapeShadow', (m) => m.image.shadow),
  c('shapeFormat', 'shapeAlignText', (m) => m.textBox.alignText),
  c('shapeFormat', 'shapePadding', (m) => withUnit(m.toolbarExpanded.hfField(m.textBox.padding)), 'shapeAlignText'),
  c('shapeFormat', 'shapeGrow', (m) => m.textBox.growWithText, 'shapeAlignText'),
  c('shapeFormat', 'shapeWidth', (m) => withUnit(m.toolbarExpanded.hfField(m.image.width))),
  c('shapeFormat', 'shapeHeight', (m) => withUnit(m.toolbarExpanded.hfField(m.image.height))),
  c('shapeFormat', 'shapeRotation', (m) => m.textBox.angle, 'shapeSizeMore'),
  c('shapeFormat', 'shapeFlip-flipVertical', (m) => m.image.flipVertical, 'shapeSizeMore'),
  c('shapeFormat', 'shapeFlip-flipHorizontal', (m) => m.image.flipHorizontal, 'shapeSizeMore'),
  c('shapeFormat', 'shapeArrows', (m) => m.textBox.arrowHeads, 'shapeSizeMore'),
  c('shapeFormat', 'shapeTextDirection', (m) => m.table.textFlow),
  c('shapeFormat', 'verticalText', (m) => m.textBox.verticalText, 'shapeTextDirection'),
  c('shapeFormat', 'verticalTextUp', (m) => m.textBox.verticalTextUp, 'shapeTextDirection'),
  c('shapeFormat', 'textWarp', (m) => m.textBox.textWarp),
  ...(['Top', 'Middle', 'Bottom'] as const).map((k) => c('shapeFormat', `textAlign-${k}`, (m) => m.textBox[`vAlign${k}`], 'shapeAlignText')),

  c('headerFooter', 'hfPageCount', (m) => m.hf.pageCount),
  c('headerFooter', 'hfChapter', (m) => m.hf.chapter),
  c('headerFooter', 'differentFirstPage', (m) => m.toolbarExpanded.differentFirstPage),
  c('headerFooter', 'differentOddEven', (m) => m.toolbarExpanded.differentOddEven),
  c('headerFooter', 'hfTabs', (m) => m.paragraphDialog.tabsButton),
  c('headerFooter', 'closeHf', (m) => m.ribbon.closeHf),
  c('headerFooter', 'hfLinkPrevious', (m) => m.hf.linkToPrevious),
  c('headerFooter', 'hfRemove', (m) => `${m.hf.removeHeader} / ${m.hf.removeFooter}`),
  { ...c(null, 'shortcutsHelp', (m) => m.keys.helpMenu), direct: true },
  { ...c(null, 'customizeQuickAccess', (m) => m.quickAccess.customize), direct: true },
  { ...c(null, 'customizeFavorites', (m) => m.favorites.customize), direct: true },
  { ...c(null, 'backupSettings', (m) => m.backup.backupTitle), direct: true, alt: (m) => m.backup.aliases },
  { ...c(null, 'restoreSettings', (m) => m.backup.restoreTitle), direct: true, alt: (m) => m.backup.aliases },
  c('home', 'goToPage', (m) => m.keys.goToPage),
  c('review', 'nextSpellingError', (m) => m.keys.nextSpellingError),
  c('view', 'zoomPageWidth', (m) => `${m.status.zoom}: ${m.keys.pageWidth}`),
  c('view', 'zoomWholePage', (m) => `${m.status.zoom}: ${m.keys.wholePage}`),
];

/** The shown tab a command lives on: null for the File menu, undefined while none of its
 *  tabs is shown. */
export function tabOf(cmd: RibbonCommand, shown: readonly Tab[]): Tab | null | undefined {
  return cmd.tab === null ? null : [cmd.tab].flat().find((x) => shown.includes(x));
}

// The file commands an embedding host application takes over (`embed/mode.ts`).
const HOST_FILE_COMMANDS = new Set(['newDocument', 'open', 'browserDocuments', 'versionHistory', 'saveAs', 'mailMergeLabels']);

/** What the search offers: commands on a shown tab or in the File menu, the assistant
 *  only while it is on, dictation only where it works, the kept-documents list only when
 *  documents are kept, sessions only with a relay, the template gallery as the
 *  installation offers it (`templateOffer`), no file command the host has taken over and
 *  none of a hidden feature (`features.ts`). */
export function searchableCommands(cmds: RibbonCommand[], shown: readonly Tab[], opts: { ai: boolean; volatile: boolean; embedded?: boolean; dictation?: boolean; collab?: boolean; templates: { gallery: boolean; save: boolean }; ownTemplates?: boolean }): RibbonCommand[] {
  return cmds.filter((c) => tabOf(c, shown) !== undefined
    && (opts.ai || !c.id.startsWith('ai'))
    && (opts.dictation || c.id !== 'dictate')
    && !(opts.volatile && ['browserDocuments', 'versionHistory'].includes(c.id))
    && (opts.collab || c.id !== 'collab')
    && (opts.templates.gallery || c.id !== 'newFromTemplate')
    && (opts.ownTemplates || c.id !== 'saveMyTemplate')
    && !(opts.embedded && ['backupSettings', 'restoreSettings'].includes(c.id))
    && !(opts.embedded && HOST_FILE_COMMANDS.has(c.id))
    && !commandHidden(c.id));
}

/** Runs a hit's control: a field is focused, anything else clicked. A colour split's own
 *  half applies the last colour, so its palette is opened through the chevron. */
export function actOnCommand(el: Element | null): void {
  const target = commandTarget(el);
  if (target instanceof HTMLSelectElement || (target instanceof HTMLInputElement && !['checkbox', 'radio'].includes(target.type))) {
    target.focus();
    if (target instanceof HTMLInputElement) target.select();
  } else target?.click();
}

/** The part of a command's control that carries it out, and shows its state. */
export function commandTarget(el: Element | null): HTMLElement | null {
  return el?.matches('button, input, select') ? el as HTMLElement
    : el?.querySelector<HTMLElement>('.color-chevron') ?? el?.querySelector<HTMLElement>('button, input, select') ?? null;
}

// The paragraph styles the Home gallery shows, under their translated names.
export function styleCommands(names: string[]): RibbonCommand[] {
  return names.map((n) => c('home', `style-${n}`, (m) => m.styleNames[n] ?? n));
}

// Case, accents and umlaut dots fold away, so "uber" finds "Über".
export const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function score(q: string, text: string): number {
  const s = norm(text);
  if (s.startsWith(q)) return 3;
  if (s.split(/[\s\-/()]+/).some((w) => w.startsWith(q))) return 2;
  return s.includes(q) ? 1 : 0;
}

// The English label also matches, so "table" works under every UI language.
// No typo tolerance; a command's `alt` holds its other names.
export function searchCommands(query: string, cmds: RibbonCommand[], m: Messages, recent: string[], limit = 8): RibbonCommand[] {
  const q = norm(query.trim());
  if (!q) return recent.map((id) => cmds.find((cmd) => cmd.id === id)).filter((cmd) => !!cmd).slice(0, limit);
  const rank = (id: string) => (recent.includes(id) ? recent.indexOf(id) : recent.length);
  return cmds
    .map((cmd, i) => ({ cmd, i, s: Math.max(score(q, cmd.label(m)), score(q, cmd.label(en)), cmd.alt ? Math.max(score(q, cmd.alt(m)), score(q, cmd.alt(en))) - 1 : 0) }))
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s || rank(a.cmd.id) - rank(b.cmd.id) || a.i - b.i)
    .slice(0, limit)
    .map((r) => r.cmd);
}
