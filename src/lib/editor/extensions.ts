// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import './decorationLookup';
import './deleteRange';
import './longMapping';
import type { Attributes, CommandProps, Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import type { Node as PMNode, Slice } from '@tiptap/pm/model';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import Bold from '@tiptap/extension-bold';
import Italic from '@tiptap/extension-italic';
import { TextEffects, UnderlineStyled, StrikeStyled } from './extensions/textEffects';
import { toggleIn, type FormatKind } from './styleToggle';
import { HiddenText } from './extensions/hiddenText';
import { EmphasisMarks } from './extensions/emphasisMarks';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import Highlight from '@tiptap/extension-highlight';
import { Link } from './extensions/link';
import { besideStruck } from './pasteRules';
import { Bookmark } from './extensions/bookmark';
import { Comment } from './extensions/comment';
import { TextStyle, FontSize } from '@tiptap/extension-text-style';

import { FontFamily } from './extensions/fontFamily';
import { FontWeight } from './extensions/fontWeight';
import { FontColor } from './extensions/fontColor';
import { HardBreak } from './extensions/hardBreak';
import Heading, { type Level } from '@tiptap/extension-heading';
import { BulletList } from './extensions/bulletList';
import { OrderedList } from './extensions/orderedList';
import ListItem from '@tiptap/extension-list-item';
import { ListMarker } from './extensions/listMarker';
import { withListsOverCells } from './selectedCells';
import { listShows, ListStyle, sinkListItemWithin, splitListAt } from './extensions/listStyle';
import { Table, TableHeader, TableCell, createTable } from '@tiptap/extension-table';
import { cellSpan } from '../import/importLimits';
import { tableRepair } from './extensions/tableRepair';
import { addColumnAfter, addColumnBefore, addRowAfter, addRowBefore, CellSelection, deleteCellSelection } from '@tiptap/pm/tables';
import { CoreFormats, onTableParts, wholeColumns, wholeColumnsPlugin, withFormatsOverParts } from './extensions/tableParts';
import { ListParts, withListParts } from './extensions/listParts';
import { isInTable, KeepCellSelection, onCellsAll, selectedRect } from './extensions/tableSelection';
import { ResizableTableRow } from './extensions/tableRow';
import { caretToRowStart, insertLines } from './extensions/tableInsert';
import { resetOuterLines } from './extensions/tableEdges';
import History from '@tiptap/extension-history';
import { bodyHistory, undoBackend } from './undo';
import { StateHistory } from './extensions/stateHistory';
import { inNote } from './extensions/notes';
import { Placeholder } from './extensions/placeholder';
import { t } from '../i18n/i18n.svelte';

import { PageBreaks } from './extensions/pageBreaks';
import { ScrollAnchor } from './extensions/scrollAnchor';
import { LineHeight } from './extensions/lineHeight';
import { ParagraphSpacing } from './extensions/paragraphSpacing';
import { DropCapExtension } from './extensions/dropCap';
import { ParagraphFrame, type FrameGeometry } from './extensions/paragraphFrame';
import { DocxParaRaw } from './extensions/docxParaRaw';
import { DocxSdt, DocxSdtMark } from './extensions/docxSdt';
import { ParagraphBox } from './extensions/paragraphBox';
import { BlockFontSize } from './extensions/blockFontSize';
import { ParagraphStyle } from './extensions/paragraphStyle';
import { CharacterStyle } from './extensions/characterStyle';
import { SymbolMark } from './extensions/symbol';
import { BlockProps, PageBreak, ZoneSplit } from './extensions/pageBreak';
import { TextDirection } from './extensions/textDirection';
import { Language } from './extensions/language';
import { Indent } from './extensions/indent';
import { TabStops } from './extensions/tabStops';
import { JustifyShrink } from './extensions/justifyShrink';
import { WrapBothSides } from './extensions/wrapBothSides';
import { FitText } from './extensions/fitText';
import { EastAsianLayout } from './extensions/eastAsianLayout';
import { RunBox } from './extensions/runBox';
import { AutoInk } from './extensions/autoInk';
import { LinkedSection } from './extensions/linkedSection';
import { FormattingMarks } from './extensions/formattingMarks';
import { FrameAnchor } from './extensions/frameAnchor';
import { SpellCheck } from './extensions/spellCheck';
import { GrammarCheck } from './extensions/grammarCheck';
import { SearchReplace } from './extensions/searchReplace';
import { TableView, selectionTableRtl, tableArrow } from './extensions/tableView';
import { columnGoalPlugin, tableStep } from './extensions/tableSteps';
import { tableMovePlugin } from './extensions/tableMove';
import { tableScalePlugin } from './extensions/tableScale';
import { tableClipboardPlugin, cutPart, inCutTable } from './extensions/tableClipboard';
import { tableSelectZonePlugin } from './extensions/tableSelectZone';
import { TableColumnResize } from './extensions/tableColumnResize';
import { TableRowResize } from './extensions/tableRowResize';
import { TableTouchGrips } from './extensions/tableTouchGrips';
import { TableSplit, dropEmptyRows } from './extensions/tableSplit';
import { TableFormula } from './extensions/tableFormula';
import { TableSort } from './extensions/tableSort';
import { TableReorder, selectAllStep } from './extensions/tableReorder';
import { TableJoin } from './extensions/tableJoin';
import { TableConvert } from './extensions/tableConvert';
import { ParagraphSort } from './extensions/paragraphSort';
import { BlockMove } from './extensions/blockMove';
import { TableDistribute } from './extensions/tableDistribute';
import { TableProperties } from './extensions/tableProperties';
import { TableAutofit } from './extensions/tableAutofit';
import { TableFloat } from './extensions/tableFloat';
import { TableCellBackground } from './extensions/tableCellBackground';
import { TableCellAlign } from './extensions/tableCellAlign';
import { TableCellBorders } from './extensions/tableCellBorders';
import { TableCellPadding } from './extensions/tableCellPadding';
import { TableDocxRaw } from './extensions/tableDocxRaw';
import { TableHeaderRow } from './extensions/tableHeaderRow';
import { TableStyle } from './extensions/tableStyle';
import { TrailingNode } from './extensions/trailingNode';
import { CaretInText } from './extensions/caretInText';
import { KeepEmptied } from './extensions/keepEmptied';
import { AutoList, emphasisRules } from './extensions/autoList';
import { Overwrite } from './extensions/overwrite';
import { TypeOver } from './extensions/typeOver';
import { SoftKeyboard } from './extensions/softKeyboard';
import { Image } from './extensions/image';
import { DateTimeField } from './extensions/dateTimeField';
import { PlaceholderField } from './extensions/placeholderField';
import { ForeignField } from './extensions/foreignField';
import { DocInfoField } from './extensions/docInfoField';
import { VariableField, ConditionalText, HiddenParagraph } from './extensions/userFields';
import { MergeField } from './extensions/mergeField';
import { FieldEdit } from './extensions/fieldEdit';
import { ContentControl } from './extensions/contentControl';
import { Checklist } from './extensions/checklist';
import { SequenceField } from './extensions/caption';
import { IndexEntry } from './extensions/indexEntry';
import { BibliographyEntry } from './extensions/bibliographyEntry';
import { CrossReference } from './extensions/crossReference';
import { UpdateFields } from './extensions/updateFields';
import { FieldCodes } from './extensions/fieldCodes';
import { FocusDim } from './extensions/focusDim';
import { OutlineView } from './extensions/outlineView';
import { Ruby } from './extensions/ruby';
import { Formula } from './extensions/formula';
import { TextBox, TextAlignInFrames } from './extensions/textBox';
import { FrameGroup } from './extensions/frameGroup';
import { Columns } from './extensions/columns';
import { ColumnsFlow } from './extensions/columnsFlow';
import { TableOfContents } from './extensions/tableOfContents';
import { Outline } from './extensions/outline';
import { Note, NoteRef, NoteSection, Notes } from './extensions/notes';
import { Shortcuts } from './extensions/shortcuts';
import { PageNumber, PageCount, ChapterField, BodyPageNumber, BodyPageCount } from './extensions/pageField';
import { AutoCorrect, AutoCorrectKeys } from './extensions/autoCorrect';
import { WordCompletion } from './extensions/wordCompletion';
import { Dictation } from './extensions/dictation';
import { FormatPainter } from './extensions/formatPainter';
import { SentenceSelect } from './extensions/sentenceSelect';
import { BlockSelect } from './extensions/blockSelect';
import { AutoText } from './extensions/autoText';
import { HEADING_LEVELS, MAX_HEADING_LEVEL } from '../styles/headings';
import { setOutline, styleSheet } from '../styles/sheet.svelte';
import { headingOf } from '../styles/styleSheet';
import { noteSettings } from '../storage/notes.svelte';
import { recordChanges, recordLock } from '../storage/trackChanges.svelte';
import { modeInForce } from '../storage/editRestriction.svelte';
import { EditRestriction } from './extensions/editRestriction';
import { markupFilterKey, markupView, revisionShown } from '../storage/markup.svelte';
import { authorName } from '../storage/userName.svelte';
import { DELETED_ROWS, Insertion, Deletion, FormatChange, REBUILDING, TrackChanges } from './extensions/trackChanges';
import { ClipboardHistory } from './clipboardHistory.svelte';
import { editorModule } from '../modules';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tableSides: {
      addColumnLeft: () => ReturnType;
      addColumnRight: () => ReturnType;
    };
  }
}

// The attributes of a span that belong to the textStyle mark (`language.ts`, `hiddenText.ts`, `textEffects.ts`).
const RUN_FORMAT_ATTR = /^(?:lang|data-(?:lang-asian|hidden|caps|no-underline|no-strike|kern-from|docx-run-raw|outline|shadow|relief|fit-(?:width|id)|text-(?:pos|scale|border|border-pad|combine|combine-id|rotation|rotation-fit|animation|fx-raw|outline|shadow|glow)))$/;
const runFormatAttrs = (el: Element) => el.getAttributeNames().filter((n) => RUN_FORMAT_ATTR.test(n));
/** Marks of one type replace each other when read, so a span within a span takes over what the
 *  outer one says. One without a format of its own (a comment, a control) leaves the mark alone;
 *  a box in the text is not part of the run. */
function inheritRunFormat(outer: HTMLElement, within: Element = outer): void {
  for (const el of Array.from(within.children)) {
    if (el.tagName === 'DIV') continue;
    const own = runFormatAttrs(el);
    if (el.tagName !== 'SPAN' || !(el.hasAttribute('style') || own.length)) { inheritRunFormat(outer, el); continue; }
    const style = outer.getAttribute('style');
    if (style) el.setAttribute('style', `${style};${el.getAttribute('style') ?? ''}`);
    for (const n of runFormatAttrs(outer)) if (!own.includes(n)) el.setAttribute(n, outer.getAttribute(n)!);
  }
}
// None is zero: text typed over a selection across a page end, the browser styles like the
// page gap it took out, whose size is 0, and a web page hides text so.
const pxToPt = (size: string): string | null => {
  if (parseFloat(size) === 0) return null;
  const px = /^([\d.]+)px$/.exec(size)?.[1];
  return px ? `${Math.max(1, Math.round(Number(px) * 0.75 * 10) / 10)}pt` : size || null;
};

// A selection running over cells: dropped, its open rows would split the table it lands in.
// One within a single cell brings only its text; the cell and its table are the wrapping.
function cutsCells({ content, openStart, openEnd }: Slice): boolean {
  for (; openStart && openEnd && content.childCount === 1; openStart--, openEnd--) content = content.firstChild!.content;
  const open = (node: PMNode | null | undefined, depth: number, next: (n: PMNode) => PMNode | null): boolean =>
    depth > 0 && !!node && (!!node.type.spec.tableRole || open(next(node), depth - 1, next));
  return open(content.firstChild, openStart, (n) => n.firstChild) || open(content.lastChild, openEnd, (n) => n.lastChild);
}

// A mark extension's commands with its toggle replaced by the style-aware one.
function styleToggles(name: string, kind: FormatKind) {
  return function (this: { parent?: () => Record<string, unknown> }) {
    return { ...this.parent?.(), [name]: () => ({ state, tr, dispatch }: CommandProps) => toggleIn(state, tr, kind, dispatch ? () => {} : undefined) };
  };
}

const CELL_CONTENT = '(paragraph | heading | bulletList | orderedList | table)+';
// An item opening with a sub-list is ODF's item without a paragraph of its own: no label,
// no count — what a list continued past a table opens with below its first level.
const LIST_ITEM_CONTENT = '(paragraph | heading | bulletList | orderedList) (paragraph | heading | bulletList | orderedList)*';

// TipTap throws on a cell width it cannot use, and a stored document holding one would not open.
const boundedSpans = (own: Attributes = {}): Attributes => ({
  ...own, colwidth: { ...own.colwidth, validate: undefined }, ...Object.fromEntries(['colspan', 'rowspan'].map((k) => [k, { ...own[k], parseHTML: (el: HTMLElement) => cellSpan(el.getAttribute(k)) }])),
});

export const extensions = [
  CoreFormats,
  ListParts,
  // Only the document admits columns (a text box is inline); note sections stand anywhere, as
  // two made at once merge at the end (notes.ts). Blocks come first: TipTap's clearNodes
  // converts a block into the match's first type (`contentMatchAt(i).defaultType`).
  Document.extend({
    content: '(block | columns | noteSection)+',
  }),
  Paragraph,
  Text,
  // Typed emphasis follows the AutoCorrect option: `*bold*` as in Word, `_italic_`. Every
  // toggle takes a style's property off where the style draws it (styleToggle.ts).
  Bold.extend({ addPasteRules() { return besideStruck(this.parent?.()); }, addInputRules() { return emphasisRules('bold', this.type); }, addCommands: styleToggles('toggleBold', 'bold') }),
  Italic.extend({ addPasteRules() { return besideStruck(this.parent?.()); }, addInputRules() { return emphasisRules('italic', this.type); }, addCommands: styleToggles('toggleItalic', 'italic') }),
  UnderlineStyled.extend({ addCommands: styleToggles('toggleUnderline', 'underline') }),
  StrikeStyled.extend({ addPasteRules() { return besideStruck(this.parent?.()); }, addCommands: styleToggles('toggleStrike', 'strike') }),
  Link,
  // Named range of text, the target of a cross-reference or an internal link;
  // round-trips to ODF text:bookmark-start/-end and DOCX w:bookmarkStart/End.
  Bookmark,
  // An annotation on a range of text; round-trips to ODF office:annotation and DOCX
  // w:commentRangeStart/-End + word/comments.xml.
  Comment,
  // Neither format can raise and lower the same run, and the file keeps whichever it
  // writes last — so each drops the other instead of stacking with it.
  Subscript.extend({ excludes: 'subscript superscript', addCommands: styleToggles('toggleSubscript', 'subscript') }),
  Superscript.extend({ excludes: 'subscript superscript', addCommands: styleToggles('toggleSuperscript', 'superscript') }),
  // TipTap reads only a span with a style, and hands a span within it the style alone; here a
  // run format written as an attribute (a language, what is kept for DOCX) comes back as well.
  TextStyle.extend({
    parseHTML() {
      return [{ tag: 'span', consuming: false, getAttrs: (el: HTMLElement) => {
        // A copied box's or group's span carries the frame's own style, not a run's.
        if (el.matches('[data-tbx], .frame-group') || (!el.hasAttribute('style') && !runFormatAttrs(el).length)) return false;
        inheritRunFormat(el);
        return null;
      } }];
    },
    // TipTap's own strips the mark from a whole inline node with content (a text box, a
    // note) around the selection, emptying its text's style; here only a leaf loses it.
    addCommands() {
      return {
        ...this.parent?.(),
        removeEmptyTextStyle: () => ({ tr }) => {
          for (const { $from, $to } of tr.selection.ranges) tr.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
            if (!node.isInline || !node.isLeaf) return true;
            if (!node.marks.some((m) => m.type === this.type && Object.values(m.attrs).some((v) => !!v))) {
              tr.removeMark(pos, pos + node.nodeSize, this.type);
            }
            return true;
          });
          return true;
        },
      };
    },
  }),
  FontFamily,
  // The browser's own editing and a web page's paste style a size in px; the model, the
  // size box and both formats count in pt.
  FontSize.extend({
    addGlobalAttributes() {
      return (this.parent?.() ?? []).map((g) => ({ ...g, attributes: { fontSize: { ...g.attributes.fontSize,
        parseHTML: (el: HTMLElement) => pxToPt(el.style.fontSize) } } }));
    },
  }),
  FontWeight,
  FontColor,
  // Letter case, raised/lowered runs and the line styles of underline/strikethrough.
  TextEffects,
  HiddenText,
  EmphasisMarks,
  // multicolor stores the chosen color on the `highlight` mark's `color` attr;
  // odf-kit exports that natively to fo:background-color. See export/odt.ts
  // applyRuns for the custom-attr-paragraph export path.
  Highlight.extend({ addPasteRules() { return besideStruck(this.parent?.()); } }).configure({ multicolor: true }),
  // Shift+Enter line breaks; round-trips to ODF <text:line-break/> (export/odt.ts
  // replaceHardBreaks, import/odt.ts).
  HardBreak,
  // Inline, as-character image; round-trips to ODF <draw:frame>/<draw:image>
  // (export/odt.ts replaceImages/applyImages, import/odt.ts).
  Image,
  // Inline date/time field (fixed or auto-updating); round-trips to ODF
  // <text:date>/<text:time> and DOCX DATE/TIME fields.
  DateTimeField,
  // A template placeholder the user clicks and types over; round-trips to ODF
  // <text:placeholder> and a tagged DOCX content control.
  PlaceholderField,
  // A file's field the editor has no model for, showing its cached result; written back
  // as it came to its own format (foreignField.ts).
  ForeignField,
  // Title, author, file name, … of the document, live (docInfoField.ts).
  DocInfoField,
  // User variables and conditional text over them (docs/architecture/fields.md).
  VariableField,
  ConditionalText,
  HiddenParagraph,
  // A mail-merge field, «Name» or the previewed record's value (mergeField.ts).
  MergeField,
  // A double-click on a field or an index opens its dialog (fieldEdit.ts).
  FieldEdit,
  // A form control (checkbox, list, date, text); round-trips to a DOCX w:sdt and an
  // ODF loext:content-control.
  ContentControl,
  ...(editorModule?.extensions ?? []),
  // Paragraphs opening with a checkbox control: toggle, and Enter carries the box on (checklist.ts).
  Checklist,
  // A caption's running number, one counter per category in document order. Round-trips
  // to an ODF <text:sequence> and a DOCX SEQ field.
  SequenceField,
  // A place marked for the alphabetical index. Round-trips to ODF
  // <text:alphabetical-index-mark> and a Word XE field.
  IndexEntry,
  // A citation carrying its whole source record. Round-trips to ODF
  // <text:bibliography-mark> and a Word CITATION field over a custom-XML source.
  BibliographyEntry,
  // Inline reference to a bookmark, showing its text or its page; kept live by its
  // node view. Round-trips to ODF <text:bookmark-ref> and DOCX REF/PAGEREF fields.
  CrossReference,
  // The page number and count at a place in the text, drawn per page by their node view;
  // a header or footer takes the plain nodes, which its layer fills in.
  BodyPageNumber,
  BodyPageCount,
  // F9: every index, cross-reference and automatic date/time renewed at once.
  UpdateFields,
  FieldCodes,
  FocusDim,
  OutlineView,
  // A reading printed over its base text; round-trips to ODF <text:ruby> and DOCX w:ruby.
  Ruby,
  // Mathematical formula; stores LaTeX, renders native MathML, round-trips to an ODF
  // embedded formula object and DOCX OMML. See docs/architecture/formulas.md.
  Formula,
  // Inline text box / basic shape with editable block content; round-trips to ODF
  // draw:frame/draw:text-box + draw:custom-shape and DOCX wps:wsp/wps:txbx.
  TextBox,
  FrameGroup,
  // Multi-column (newspaper) section; round-trips to ODF <text:section> +
  // style:columns and DOCX continuous sections with w:cols. ColumnsFlow splits a
  // section into per-page fragments so the text flows across page breaks.
  Columns,
  ColumnsFlow,
  // Generated table of contents from headings; round-trips to ODF
  // <text:table-of-content> (export/odt.ts, import/odt.ts) and a DOCX TOC field.
  TableOfContents,
  // The document's chapters for the Navigator pane, plus LibreOffice's move and
  // promote/demote of a whole chapter.
  Outline.configure({ maxLevel: MAX_HEADING_LEVEL, numbering: () => styleSheet().outline, sheet: styleSheet }),
  BlockMove.configure({ maxLevel: MAX_HEADING_LEVEL, sheet: styleSheet }),
  // Footnotes and endnotes: the anchor rides the text, the note text lives in the one
  // noteSection at the document end. pageBreaks.ts lifts a footnote to the foot of its
  // anchor's page. Round-trips to ODF <text:note> and DOCX word/footnotes.xml.
  NoteRef,
  Note,
  NoteSection,
  Notes.configure({ settings: () => noteSettings() }),
  LineHeight,
  ParagraphSpacing,
  // Drop caps (initials): ODF style:drop-cap, DOCX a w:framePr w:dropCap paragraph.
  DropCapExtension,
  // A DOCX paragraph frame (w:framePr), kept verbatim for the round trip.
  ParagraphFrame,
  // The DOCX paragraph properties nobody draws, kept for the round trip.
  DocxParaRaw,
  // The DOCX content controls around blocks, rows, cells and runs, kept for the round trip.
  DocxSdt,
  DocxSdtMark,
  // Paragraph background ("colored field") + borders ("colored rule line"); round-trips
  // to ODF fo:background-color/fo:border-* and DOCX w:shd/w:pBdr.
  ParagraphBox,
  // Paragraph-mark font size: sizes empty lines (and text typed into them).
  BlockFontSize,
  KeepCellSelection,
  // Named paragraph style (LibreOffice style:style / Word w:pStyle); the document
  // stylesheet in Editor.svelte renders it, direct formatting still wins.
  ParagraphStyle.configure({ sheet: styleSheet }),
  // Named character style on a run (LibreOffice style:family="text" / Word w:rStyle).
  CharacterStyle,
  // A character of a symbol font (DOCX w:sym), kept beside its Unicode text.
  SymbolMark,
  BlockProps,
  PageBreak,
  // Per-block base direction, overriding the page's (storage/writingMode.ts).
  TextDirection,
  Language,
  Indent,
  TabStops,
  JustifyShrink,
  WrapBothSides,
  FitText,
  EastAsianLayout,
  RunBox,
  // The automatic text colour on a cell's, block's or run's own fill (allBlack theme).
  AutoInk,
  LinkedSection,
  // Its own Mod-Alt-N is dropped: a keymap plugin runs ahead of every plugin from
  // addProseMirrorPlugins, so it would beat the code-based binding in shortcuts.ts
  // and set the level without the heading's named style.
  Heading.extend({ addKeyboardShortcuts: () => ({}) }).configure({ levels: HEADING_LEVELS as Level[] }),
  // Typed markers make a list on Enter (`autoList.ts`), not as soon as the space is typed.
  BulletList.extend({ addInputRules: () => [] }),
  AutoList,
  Overwrite,
  TypeOver,
  SoftKeyboard,
  OrderedList.extend({ addInputRules: () => [] }).configure({ headingNumbering: { get: () => styleSheet().outline, set: setOutline, styleLevel: (name) => headingOf(styleSheet(), String(name ?? ''))?.numLevel ?? null } }),
  // The tail is narrower than `block*`: neither file keeps a table (or a table of
  // contents) in a list item, and a list toggle over one would wrap it in silently.
  // Indenting stops at the ninth level, as at any other limit: deeper has no .docx form.
  ListItem.extend({ content: LIST_ITEM_CONTENT, addCommands: () => ({ sinkListItem: sinkListItemWithin }) }),
  // Bullet/number formatting: it follows the item's first text portion, as in
  // LibreOffice (the sheet resolves a character style on that portion).
  ListMarker.configure({ sheet: styleSheet }),
  // Named list style on the outermost list (LibreOffice Listenformatvorlage / Word
  // numbering style); also owns the effective-marker walk both list types render by.
  ListStyle.configure({ sheet: styleSheet }),
  // resizable:false keeps TipTap's columnResizing plugin off; TableView, the two
  // resize plugins, and ResizableTableRow supply the drag handling instead. Table
  // (unlike TableKit) doesn't auto-add children, so ResizableTableRow is listed here.
  // No table in a note (whose inline content would take it wrapped in a text box); a cell
  // and a columns section may hold one. In a list it goes between the list's two parts, as in both word
  // processors: neither format keeps one in a list item, and the second part counts on.
  Table.extend({
    addProseMirrorPlugins() {
      return [tableRepair(), columnGoalPlugin(), wholeColumnsPlugin(), tableClipboardPlugin(this.editor), ...(this.parent?.() ?? []), new Plugin({ props: { handleDrop: (_view, _event, slice) => cutsCells(slice) } }), tableMovePlugin(), tableScalePlugin(this.editor), tableSelectZonePlugin()];
    },
    addKeyboardShortcuts() {
      const parent = this.parent?.() ?? {};
      // Backspace over whole rows or columns deletes them, as in both word processors;
      // Delete keeps emptying them (and takes the table when every cell is selected).
      const lines = () => {
        const part = cutPart(this.editor.state);
        return part === 'row' ? this.editor.commands.deleteRow() : part === 'column' ? this.editor.commands.deleteColumn() : part === 'table' && inCutTable(this.editor.state) && this.editor.commands.deleteTable();
      };
      // All the cells of one part of a cut table are no whole table: Delete empties them.
      const remove = (key: 'Delete' | 'Mod-Delete') => (props: { editor: Editor }) => (inCutTable(this.editor.state)
        ? cutPart(this.editor.state) === 'table' ? this.editor.commands.deleteTable()
          : wholeColumns(this.editor.state) && this.editor.commands.command(onTableParts(({ state, dispatch }) => deleteCellSelection(state, dispatch))) : !!parent[key]?.(props));
      return {
        ...parent,
        // Past the last cell a new row begins at its first one, whatever column an insert leaves the caret in.
        Tab: () => this.editor.commands.goToNextCell()
          || (this.editor.can().addRowAfter() && this.editor.chain().addRowAfter().command(({ tr }) => caretToRowStart(tr)).run()),
        Backspace: (props) => lines() || !!parent.Backspace?.(props),
        'Mod-Backspace': (props) => lines() || !!parent['Mod-Backspace']?.(props),
        Delete: remove('Delete'),
        'Mod-Delete': remove('Mod-Delete'),
        'Mod-a': () => selectAllStep(this.editor),
        ArrowLeft: ({ editor }) => tableArrow(editor.view, 'left', false),
        ArrowRight: ({ editor }) => tableArrow(editor.view, 'right', false),
        ArrowUp: ({ editor }) => tableStep(editor.view, -1),
        ArrowDown: ({ editor }) => tableStep(editor.view, 1),
        'Shift-ArrowLeft': ({ editor }) => tableArrow(editor.view, 'left', true),
        'Shift-ArrowRight': ({ editor }) => tableArrow(editor.view, 'right', true),
      };
    },
    addCommands() {
      const parent = this.parent?.() ?? {};
      // A split cell regroups a table as a merge does; neither has a form for a change.
      const rebuilding = (command: keyof typeof parent) => () => (props: CommandProps) => {
        props.tr.setMeta(REBUILDING, true);
        return (parent[command] as () => (p: CommandProps) => boolean)()(props);
      };
      const merging = (command: 'mergeCells' | 'mergeOrSplit') => () => (props: CommandProps) => {
        const rect = isInTable(props.state) ? selectedRect(props.state) : null;
        if (!rebuilding(command)()(props)) return false;
        if (props.dispatch) {
          dropEmptyRows(props.tr);
          // The merged cell has its first cell's lines: where it reaches the edge, the table's.
          if (rect) for (const axis of ['row', 'column'] as const) resetOuterLines(props.tr, rect.table, rect.tableStart - 1, axis);
        }
        return true;
      };
      // Deleting every row or column of a table deletes the table, as in both word processors.
      const orTable = (command: 'deleteRow' | 'deleteColumn') => () => (props: CommandProps) => {
        const rect = isInTable(props.state) ? selectedRect(props.state) : null;
        if (rect && command === 'deleteRow') props.tr.setMeta(DELETED_ROWS, { table: rect.table, at: rect.tableStart - 1, top: rect.top, bottom: rect.bottom });
        if (parent[command]!()(props)) {
          if (rect && props.dispatch) resetOuterLines(props.tr, rect.table, rect.tableStart - 1, command === 'deleteRow' ? 'row' : 'column');
          return true;
        }
        if (!rect) return false;
        const whole = command === 'deleteRow' ? rect.top === 0 && rect.bottom === rect.map.height : rect.left === 0 && rect.right === rect.map.width;
        return whole && parent.deleteTable!()(props);
      };
      return {
        ...onCellsAll({
          ...parent,
          mergeCells: merging('mergeCells'), splitCell: rebuilding('splitCell'), mergeOrSplit: merging('mergeOrSplit'),
          deleteRow: orTable('deleteRow'), deleteColumn: orTable('deleteColumn'),
          addRowBefore: () => insertLines(addRowBefore, 'row', 'before'),
          addRowAfter: () => insertLines(addRowAfter, 'row', 'after'),
          addColumnBefore: () => insertLines(addColumnBefore, 'column', 'before'),
          addColumnAfter: () => insertLines(addColumnAfter, 'column', 'after'),
          // A side the reader sees: a right-to-left table's columns run mirrored.
          addColumnLeft: () => ({ state, view, commands }) => (selectionTableRtl(view, state.selection.from) ? commands.addColumnAfter() : commands.addColumnBefore()),
          addColumnRight: () => ({ state, view, commands }) => (selectionTableRtl(view, state.selection.from) ? commands.addColumnBefore() : commands.addColumnAfter()),
        }),
        // Moving between or selecting cells is no table command: the table would be selected again.
        setCellSelection: parent.setCellSelection, goToNextCell: parent.goToNextCell, goToPreviousCell: parent.goToPreviousCell,
      insertTable: (options) => (props) => {
        if (inNote(props.state)) return false;
        const { $from } = props.state.selection;
        let item = 0;
        for (let d = $from.depth; d > 0 && !item; d--) if ($from.node(d).type.name === 'listItem') item = d;
        // Over selected cells the table goes into one and the others are emptied, so the caret's
        // place comes from the mapping; TipTap takes the old one, which can lie past the document.
        const cells = props.state.selection;
        if (cells instanceof CellSelection) {
          if (!props.dispatch) return true;
          const { tr } = props, at = cells.ranges[0].$from.pos;
          tr.replaceSelectionWith(createTable(props.state.schema, options?.rows ?? 3, options?.cols ?? 3, options?.withHeaderRow ?? true));
          tr.setSelection(TextSelection.near(tr.doc.resolve(tr.mapping.map(at, -1) + 1))).scrollIntoView();
          return true;
        }
        if (!item) {
          if (!parent.insertTable?.(options)(props)) return false;
          // A table ending a columns section keeps a paragraph after it: the caret would
          // have nowhere to go there, as at the document end (trailingNode.ts).
          const { $from: $in } = props.tr.selection;
          for (let d = $in.depth; d > 1; d--) {
            if ($in.node(d).type.name !== 'table' || $in.node(d - 1).type.name !== 'columns') continue;
            if ($in.index(d - 1) === $in.node(d - 1).childCount - 1) props.tr.insert($in.after(d), props.state.schema.nodes.paragraph.create());
            break;
          }
          return true;
        }
        const { tr, state } = props;
        const at = splitListAt(tr, $from, item, true);
        if (at == null) return false;
        tr.insert(at, createTable(state.schema, options?.rows ?? 3, options?.cols ?? 3, options?.withHeaderRow ?? true));
        tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1))).scrollIntoView();
        return true;
      },
      };
    },
  }).configure({ resizable: false, View: TableView, allowTableNodeSelection: true }),
  ResizableTableRow,
  // A cell holds what both exporters can write into one, a nested table included.
  TableHeader.extend({ content: CELL_CONTENT, addAttributes() { return boundedSpans(this.parent?.()); } }),
  TableCell.extend({ content: CELL_CONTENT, addAttributes() { return boundedSpans(this.parent?.()); } }),
  TableColumnResize,
  TableRowResize,
  TableTouchGrips,
  // "Split Cells…" (N×M); merge uses extension-table's built-in mergeCells.
  TableSplit,
  TableFormula,
  TableSort,
  ParagraphSort,
  TableReorder,
  TableJoin,
  TableConvert,
  TableDistribute,
  TableProperties,
  TableAutofit,
  TableFloat,
  // Cell shading: backgroundColor attr on tableCell/tableHeader (→ fo:background-color).
  TableCellBackground,
  // Cell content set against the middle/bottom of its box (→ style:vertical-align).
  TableCellAlign,
  // Border presets: per-side border attrs on cells (→ fo:border-*).
  TableCellBorders,
  // The table's cell margins (→ w:tblCellMar / fo:padding on the cell style).
  TableCellPadding,
  TableDocxRaw,
  // "Header row" styling preset: bold + light shading on the first row (toggle).
  TableHeaderRow,
  // Named table style (Word table style / LibreOffice AutoFormat): paints the table's
  // conditional regions into cell attrs and re-bands on structural changes.
  TableStyle.configure({ styles: () => styleSheet().table }),
  // Guarantees a paragraph after a trailing table so the cursor isn't trapped
  // and the user can keep writing below a table at the document's end.
  TrailingNode,
  // A caret a command left between blocks goes into the nearest text.
  CaretInText,
  KeepEmptied,
  // Undo and redo run on whichever history is in use (undo.ts).
  History.extend({
    addProseMirrorPlugins() { return [bodyHistory(this.options)]; },
    addCommands: () => ({
      undo: () => ({ state, dispatch, tr }) => undoBackend().run('undo', state, dispatch, tr),
      redo: () => ({ state, dispatch, tr }) => undoBackend().run('redo', state, dispatch, tr),
    }),
  }),
  StateHistory,
  Placeholder.configure({ placeholder: () => t().app.startTyping }),
  // No defaultAlignment: it would put textAlign:'left' on every block, and that inline
  // style beats the paragraph style's alignment. Unset = follow the style; an explicit
  // 'left' stays direct formatting that overrides it, as in Word/LibreOffice.
  // Taught that a selected box means the block it sits in (textBox.ts).
  TextAlignInFrames.configure({
    types: ['paragraph', 'heading'],
    alignments: ['left', 'center', 'right', 'justify'],
  }),
  PageBreaks,
  // The text being read stays where it is on screen as the layout changes around it.
  ScrollAnchor,
  FormattingMarks,
  FrameAnchor,
  SpellCheck,
  GrammarCheck,
  // Last of the typing extensions: its handleTextInput runs after every input rule.
  // Recorded revisions: an insertion is marked text, a deletion is text kept and
  // marked. Round-trips to ODF <text:tracked-changes> and DOCX w:ins/w:del.
  Insertion,
  Deletion,
  FormatChange,
  TrackChanges.configure({
    recording: recordChanges,
    author: authorName,
    plain: () => markupView().plainRevisions,
    locked: () => !!recordLock(),
    shown: revisionShown,
    filterKey: markupFilterKey,
  }),
  // Restrict Editing and an embedding host's readOnly: what the mode in force lets through.
  EditRestriction.configure({ mode: modeInForce }),
  AutoCorrect,
  AutoCorrectKeys,
  WordCompletion,
  // Named blocks of text kept beside the documents; F3 expands a typed shortcut.
  AutoText,
  // Spoken words at the caret, from the dictation session (docs/architecture/dictation.md).
  Dictation,
  // The picked format lands on the next mouse selection, in the body and in a zone alike.
  FormatPainter,
  // Ctrl/Cmd+click selects the sentence.
  SentenceSelect,
  BlockSelect,
  // This tab's copies and cuts for the clipboard pane, in memory only.
  ClipboardHistory,
  SearchReplace.configure({ sheet: styleSheet }),
  // Word/LibreOffice key bindings that aren't TipTap defaults.
  Shortcuts,
].map((e) => withListsOverCells(e, listShows)).map(withFormatsOverParts).map(withListParts);

// What a header or footer has no use for: the page flow, notes, generated indexes,
// comments, and the typing aids that watch the body.
const BODY_ONLY = new Set([
  'doc', 'placeholder', 'noteRef', 'note', 'noteSection', 'notes', 'pageBreak', 'pageBreaks',
  'pageNumber', 'pageCount', 'columns', 'columnsFlow', 'tableOfContents', 'outline', 'comment', 'autoText', 'wordCompletion', 'autoCorrect', 'autoCorrectKeys', 'spellCheck', 'grammarCheck', 'focusDim', 'outlineView', 'clipboardHistory', 'scrollAnchor',
  // A zone's live editor undoes on the body's stack (stateHistory.ts).
  'undoRedo', 'stateHistory',
]);
// Typing aids the zone being edited does have: a stored zone is only drawn, never typed in.
const LIVE_ZONE = new Set(['autoText', 'autoCorrect', 'autoCorrectKeys', 'spellCheck', 'grammarCheck', 'clipboardHistory']);

// A header or footer is a text area like the body, with the page fields on top.
// Only a zone being edited records: the others show a stored zone, never an edit of it,
// and add no caret paragraph after a final table, which LibreOffice's zone does not have.
// `page` places the zone's paragraph frames (paragraphFrame.ts); without it they stay in the flow.
export function zoneExtensions(placeholder = '', live = false, page: (() => FrameGeometry) | null = null) {
  return [
    Document.extend({ content: 'block+' }),
    ...extensions.filter((e) => (live ? !BODY_ONLY.has(e.name) || LIVE_ZONE.has(e.name) : !BODY_ONLY.has(e.name) && e.name !== 'trailingNode'))
      .map((e) => (e.name === 'trackChanges' && !live ? (e as typeof TrackChanges).configure({ recording: () => false })
        : e.name === 'paragraphFrame' && page ? (e as typeof ParagraphFrame).configure({ zone: page }) : e)),
    ZoneSplit,
    PageNumber,
    PageCount,
    // The running head's chapter name, resolved per page by HeaderFooterLayer.
    ChapterField,
    Placeholder.configure({ placeholder }),
  ];
}
