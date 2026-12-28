# Styles

This directory models paragraph, character, list, and outline styles. Table styles are owned
by `docs/architecture/tables.md`; direct formatting behavior is also described in
`docs/architecture/formatting.md`.

## Model and inheritance

`styleSheet.ts` is the framework-free registry and resolver; `sheet.svelte.ts` is its persisted
reactive wrapper. Paragraph styles contain layout and text properties, character styles contain
text properties, and each definition stores only values it owns. Parent chains resolve
root-first, nearest value wins, and cycles must be safe.

Direct formatting wins over a named style. A missing style property inherits; do not replace an
inherited value with an editor-only default. `HEADING_STYLE_OVERRIDES` is the fallback for
unstyled headings and must agree with built-in styles, CSS, import/export behavior, and tests.

## Assignment and rendering

Only top-level paragraphs and headings carry `styleName`. List items and table-cell paragraphs
use resolved formatting because their style plumbing cannot be applied as a document-level
named style. `setParagraphStyle` changes block type for an outline style while retaining direct
formatting. Clearing direct formatting keeps the named style and hyperlinks.

An **outline level apart from the style** (the paragraph dialog's Outline level, `setOutlineLevel`)
is a `heading` node in a non-outline style, so the navigator, the indexes and the chapter numbering
take it; body text is a `paragraph` in a heading style. Each keeps the style it showed, and keep
with next stays as it was. ODF writes the first as `text:h` in its own style and reads a `text:p` in
a heading style as the second (as LibreOffice does); DOCX writes `w:outlineLvl` (9 for body text),
a direct one beating the style's on import, and numbers the first with the chapters through its
own `w:numPr`, as LibreOffice writes it. Not in a cell, list item or note (they carry no style).

**No space between paragraphs of the same style** (ODF `style:contextual-spacing`, DOCX
`w:contextualSpacing`) is `ParaProps.contextualSpacing` and the block attr of the same name
(true/false over the style's, null takes it); the paragraph dialog and the style manager set it.
`paragraphStyle.ts` decorates siblings of one rendered style (`blockStyleName`): `pm-ctx-before`
on a block whose setting is on and whose predecessor matches, `pm-ctx-after` likewise below;
`editor.css` zeroes `--space-before`/`--space-after` and the margin there, so pagination measures
it. Same style means the same named style (ODF automatic styles are looked through). In lists it
runs from item to item, across levels and lists standing together (`walkList`), so sorting or Enter
needs no repair. An item carries no style name, so `editor/listSpacing.ts` translates: an importer's
item keeps spacing and setting where that draws what the file does, else explicit zeros; an export
states a drop its styles would miss as 0 and takes an end item off the rule beside body text of its
file style. RTF, HTML and EPUB get the zeros (`withDroppedSpace`). A cell's or text beside a list
still resolves on import. Spacing stated only at a list's ends stays there (`edgeSpacing.ts`).

**Text flow and right indent of a style**: `ParaProps.keepNext`, `keepLines`, `widowControl`
(ODF `fo:keep-with-next`, `fo:keep-together`, `fo:widows`/`fo:orphans` 0 or 2; DOCX `w:keepNext`,
`w:keepLines`, `w:widowControl`, an off one and widow control spliced post-pack, `styleFlowXml`)
and `indentRight` (`fo:margin-right`, `w:ind w:right`, drawn by `styleCss`). Pagination reads the
block's data attrs only, so `paragraphStyle.ts` lends the style's flow to each block without its
own (the attrs' `null`; `true` and `false` both overrule the style) as the same `data-keep-next`/`data-keep-lines`/`data-widow-control` (node decorations cached
per top-level block, rebuilt on a sheet change). A heading keeps with the next block unless its
style says `false`; both importers write that `false` for a heading style the file leaves without
it. A heading style's keep-together is read like any other's.

**Lent properties.** Beyond CSS the same plugin lends a style's page break before
(`pageBreakBefore`, ODF `fo:break-before`, DOCX `w:pageBreakBefore`) as `data-page-break-before`,
its tab stops (`tabStops`, in the block attr's form) as `data-tab-stops` and its language
(`text.lang`/`langAsian`, ODF `fo:language`, DOCX `w:lang`) as `lang`, which hyphenation reads.
Code that meets a node without its editor asks `blockStyleOf` (the sheet of the editor last set
up): the tab layout and ruler (`blockStops`), spell and grammar check and the status bar's
language (`blockLangs`; a style's language change re-checks), `breaksBefore` for the toggle
and the paragraph dialog. A block overrules with its own value: `breakBefore: 'none'` (ODF
`fo:break-before="auto"`, DOCX `w:pageBreakBefore w:val="0"`), its own stop set, which replaces the
style's as in ODF (`'none'` is an empty one; DOCX clears each inherited stop it lacks, the DOCX
import adds and clears `w:tabs` along the chain as Word does), its own language. A style's
`tabStops: 'none'` clears its parent's. **Limit:** an ODT `'none'` break or stop set is written
on top-level blocks only; list items and cells carry the resolved values.

Enter at the end of a block opens one in the style's `next` (`applyNextStyle`, run by the split in
`pageBreak.ts`), a heading if that style has an outline level; no `next` means the style itself,
as in both formats (ODF `style:next-style-name`, DOCX `w:next`), and a name the sheet lacks means
Standard. A split inside the text keeps the style. The built-in headings, Title, Subtitle and
Quotations go on in Standard, Caption in Caption. Both exports define the style a used style names
as its next one, so the reference resolves; the style manager's paragraph tab sets it.

`styleCss` projects resolved styles into document-scoped CSS. Heading fallbacks apply only to
headings without a style name. A paragraph style's rules (`borderTop`…, `'<W>pt <line> #RRGGBB'`)
draw only where set and not `'none'`, which overrules a parent's; `borderPadding` pads the ruled
sides only. The style manager's paragraph tab edits all four and the padding.
A ruled or shaded paragraph's box starts where a hanging first line does, or a list item's number (`--item-hang`), as LibreOffice draws
it: every indent source sets `--ind`/`--indent-first`, and the box moves left by `--box-hang`
and takes it back as padding (`editor.css`), so the text stays put. List markers need the list item's resolved text properties, not
only the nested paragraph's. Inline marks and node attributes retain their normal precedence.

## List styles

A named list style belongs on the outermost list. Nested lists inherit it. Each level resolves
as node override, then named style level, then the depth-cycle default. The resolved level kind
controls whether that depth displays numbers or bullets, regardless of the stored list-node
species; applying a list style normalizes the subtree to those kinds.
A level carries its label geometry too (`hanging`, `markerSuffix`: ODF `fo:text-indent` and
`text:label-followed-by`, Word `w:hanging` and `w:suff`); a right-set label ends at the text
start less the hang, as LibreOffice measures it.

Export a named list reference only when no effective level is overridden. ODF list styles have
no parent chain, so an override exports as a fully resolved automatic list style. Importers must
reconstruct named styles and assign the name to the outer list rather than flattening it into
per-level attributes.

## Named-style I/O

Named file styles are registry entries; automatic styles and node/run properties are direct
formatting. On import, resolve the file style chain first and retain only values that differ
from it. Also suppress values supplied by compatible editor defaults, otherwise each round trip
accumulates direct formatting.

ODF exports named styles to `styles.xml`; blocks use named references or automatic clones whose
parent is the named style when direct formatting remains. DOCX exports registry styles with
stable Word identifiers and parent/follow relationships; paragraphs use those identifiers.
Import maps standard Word names to registry names while retaining the file's resolved values.

**Styles nothing uses** stay in the registry and in the saved file (paragraph, character, list), as a
template's are there to be picked; the built-ins take the file's look. Left out are the ones the word
processors define unasked (`productStyles.ts`): in a DOCX `w:customStyle` marks an author's own, which
only Word writes, so without the mark (LibreOffice, generators) and in an ODT the name decides, English
in both formats whatever the program's language. The character half of a `w:link` pair goes too. The
export marks own styles the same way. An unused style its author hid (`w:semiHidden`, ODF `loext:hidden`)
is `Style.hidden`: "show all styles" and the manager list it. **Limit:** an ODT's unused table styles are lost.

**An opened DOCX's table styles** are carried with its settings (`utils/docxTableStyles.ts`). The last
save step (`export/docxTableStyles.ts`) puts them back, names them on their tables and takes from the
cells what the style says; what a cell shows otherwise it states. A table that would not read back the
same keeps all in its cells. The import applies text, fill, borders, cell margins and `w:vAlign` of a
style and its areas. **Limits:** its row properties and `w:jc` are carried, not applied; LibreOffice
takes no area from a style's base.

Character styles follow the same contract for runs: a named text-style reference survives I/O with
its parents (DOCX `w:basedOn` short of a property-less root, ODF `style:parent-style-name`), each
holding what differs from the one above, and run properties are measured against the resolved style. Keep ODF and
DOCX mappings aligned; see `docs/architecture/import.md` and `export.md` for format mechanics.

Text properties of styles that runs inherit, the offs a run states against them in both
formats (lines, letter case, effects, box, width, kerning, East Asian layout) and how a taller
run face sizes its line are in `docs/architecture/style-runs.md`.

## Style management

The manager edits only own properties; an empty input restores inheritance. Creating or updating
from a selection computes the difference from the parent, assigns the style, and removes the
direct formatting now supplied by it. Rename, delete, and parent changes must retag affected
blocks and preserve valid parent chains. Built-ins reset rather than delete.

Paragraph, character, list, and table styles have separate editing capabilities. Keep table
style controls in the table architecture and chrome entry-point behavior in the ribbon/component
documentation.

## Outline numbering

`StyleSheet.outline` stores one document-wide definition: format, prefix, suffix,
`displayLevels`, start value, label formatting, indentation, and tab stop per level. Heading
levels increment their own counter and reset deeper levels. Headings in cells, lists, and frames
are outside that document outline. A tab stop at the level's indent follows a heading's own
hanging indent (`--indent-first`), so a wrapped title lines up under itself (probed in LibreOffice).

The visible label and table-of-contents label use the same counting rules. ODF writes the
definition as an outline style; DOCX writes matching numbering referenced by heading styles.
Keep the heading level explicit so import does not mistake a numbered heading for a list item.

The style manager's Chapters tab edits it level by level (`setOutline`); its presets are
`decimalOutline` (1 / 1.1 / 1.1.1), `romanOutline` (I. / A. / 1. / a) / (1)) and
`chapterOutline` (level 1 only, "Chapter 1" or 第1章 from the UI language). Its one indent field sets
indent, hanging first line and tab together, the only label position DOCX can state.
The numbering button on a heading takes the number off the selected headings and gives it back
(`orderedList.ts`); on a document without chapter numbers it switches them on, on the last
numbered heading off.

**A heading's own place in it** (`numLevel`, `data-num-level`): null counts on the heading's level,
0 has no number and leaves the count alone, 1–10 counts on that level (`numberingLevel`). Applying a
heading style clears it. DOCX: `w:numId` 0 or another `w:ilvl` of the same list, the paragraph's over the
style's; ODT: a style with an empty `style:list-style-name` (read: `text:is-list-header` too), or
`text:outline-level` with the heading's own level in `edentext:heading-level`; RTF: `\ls0` or `\ilvl`.

**A list of its own beside the chapters** ("Appendix A", "A.1"): `StyleSheet.outline` goes on past the
chapters' ten levels, ten more for each further list (`outlineLists`, `withOutlineList`, at most eight).
`numLevel` 11 is the first level of the first one, so counters, labels, contents and PDF need nothing of
their own; a level's chain, resets and the caption's chapter are relative to its list (`listBase`). A style
counting there has `Style.numLevel` and no `outlineLevel`; `headingOf` gives the heading level (its parents')
and `numLevel` of any heading style. Promoting stays in the list where it has the level (`movedHeading`).
The Chapters tab edits the first list only; the numbering button takes the number off such a heading and
gives it back. Loading styles from a file brings their list along.
DOCX: one `w:abstractNum` per list, tied to its styles by `w:pStyle` and `w:numPr`. A list counts as further
only if heading styles name it; one a paragraph alone names stays a list. ODT: a `text:list-style` (its name kept in `listName`)
named by the style, and each heading in a `text:list` continuing the first one: without it LibreOffice
shows no number, so a heading outside its style's list reads as `numLevel` 0. RTF: one list per `\ls`.

**Digits below another format** (`w:isLgl`, LibreOffice's `loext:is-legal`: "Article I." over "1.1"):
an outline level carries `legal`; a list's `multilevel` chain counts in digits anyway, so its top list
carries `chainTop` (the numbering its own level shows). Without the flag each level's number keeps its
format in the labels ("A.1"), as `chainFormat` on that level's list. A level naming other levels than its chain (`%1.%3`, `1-1`) carries them as `numChain`. Every list of a chain has its own `numPrefix`/`numSuffix` around the
whole chain ("1.1" as against the default "1.1."), which a newly indented sub-list takes over; a named
`multilevel` list style has the same per level. `w:lvlRestart` rides in the level's `docx`.

**Levels without a number** (a fixed text or nothing) are `listStyleType` or `numType` `none` with the text in
`numPrefix`, `chainTop: 'none'` on top of a chain, `displayLevels: 0` for a chapter; they still count. ODF
writes an empty `style:num-format`; in a chain, where the level has to count, `1` with a `loext:num-list-format` holding
only the text, as LibreOffice does. Other ODF readers show that level's number behind the text.
Number Format and the style manager show such a label without a `#`; one typed in makes the level count in digits. Picking
a numbering drops the text, and over a named style stays explicit.

## Load styles from a file

The style manager's Load styles… (`loadStyles.ts`, `mergeLoadedStyles`) reads an `.odt`,
`.ott`, `.docx` or `.dotx` by content and takes its paragraph, character, table and list
styles, replacing those of the same name (LibreOffice's Load Styles with Overwrite, Word's
Organizer). A built-in the file leaves at its default does not count as the file's: the
importers add every built-in, so this document keeps its own edit of it. The chapter
numbering and page styles stay this document's. Limit: a file that spells a built-in
exactly as the default cannot reset this document's edit of it.
