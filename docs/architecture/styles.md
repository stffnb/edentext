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
it. Same style means the same named style (ODF automatic styles are looked through). **Limit:** a
list item's or cell's paragraph carries no style name, so both importers resolve the rule into
its spacing there, as before, and it is not written back. A body block beside a list item of
its style gets that side as an explicit 0 too, since the decoration sees no style on the item.

**Text flow and right indent of a style**: `ParaProps.keepNext`, `keepLines`, `widowControl`
(ODF `fo:keep-with-next`, `fo:keep-together`, `fo:widows`/`fo:orphans` 0 or 2; DOCX `w:keepNext`,
`w:keepLines`, `w:widowControl`, an off one and widow control spliced post-pack, `styleFlowXml`)
and `indentRight` (`fo:margin-right`, `w:ind w:right`, drawn by `styleCss`). Pagination reads the
block's data attrs only, so `paragraphStyle.ts` lends the style's flow to each block without its
own as the same `data-keep-next`/`data-keep-lines`/`data-widow-control` (node decorations cached
per top-level block, rebuilt on a sheet change). A heading keeps with the next block unless its
style says `false`; both importers write that `false` for a heading style the file leaves without
it. **Limits:** a block cannot turn keep-together or widow control back on over its style (the
attrs hold only one state).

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
A ruled or shaded paragraph's box starts where a hanging first line does, as LibreOffice draws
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

Character styles follow the same contract for runs: a named text-style reference survives I/O with
its parents (DOCX `w:basedOn` short of a property-less root, ODF `style:parent-style-name`), each
holding what differs from the one above, and run properties are measured against the resolved style. Keep ODF and
DOCX mappings aligned; see `docs/architecture/import.md` and `export.md` for format mechanics.

Kerning is inherited and both enabled and disabled states must survive I/O. The two formats
encode it differently, so never infer a missing explicit state from browser rendering alone.
A run that switches it against its paragraph keeps a `kerning` mark attribute (ODF
`style:letter-kerning`, DOCX `w:kern`, 0 for off); LibreOffice honours it per run (probed).
A DOCX run naming its own starting size (`w:kern` 28: from 14pt) keeps it as `kernFromPt`:
the run kerns at or above it (`runKerns`, also when its size changes later) and writes it back.
ODF has only on or off, so the state drawn at the run's size goes there; LibreOffice turns any
non-zero `w:kern` on and writes 2 back (probed), which Word, the reference, does not draw.

Two lines in one, rotated and animated text (`textCombine`, `textRotation`/`textRotationFit`,
`textAnimation`, `utils/eastAsianLayout.ts`) are `TextProps` keys of both style families too
(ODF `style:text-combine`, `-rotation-angle`, `-blinking`; DOCX `w:eastAsianLayout`, `w:effect`);
`eastAsianLayout.ts` resolves run, character style and paragraph style for drawing them. So are
emphasis marks (`emphasis`, drawn by `textDeclarations`) and the DOCX run properties nobody draws
(`docxRunRaw`, `w:noProof`…, written back to DOCX only). Glyph width, raised text, super-/subscript, a run's box
and highlight (`textScale`, `textPosition`, `vertAlign`, `textBorder`/`-Padding`, `highlight`; ODF
`style:text-scale`, `-position` in percent of the size or `super`/`sub`, `loext:border`,
`fo:background-color`; DOCX `w:w`, `w:position`, `w:vertAlign`, `w:bdr`, `w:shd`/`w:highlight`) are
keys of both families, drawn on the text by `runBox.ts`: one decoration per piece holds the run's
value, else its character style's, else its paragraph style's, so a run's own value is absolute
(both formats, LibreOffice's ODT rendering probed) and the run's own CSS stands down; a scaled piece
is cut per word so lines still break, adjacent boxes merge. A run switches a style's off with 100%,
0pt (on the line in a raised style), `textBorder: 'none'` (DOCX `w:bdr w:val="nil"`, ODF
`loext:border="none"`) and a `transparent` highlight mark (`w:shd w:fill="auto"`,
`fo:background-color="transparent"`); `w:highlight none` drops only a highlight, not shading.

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
The numbering button on a heading switches it as well, as a word processor's multilevel
list bound to the heading styles does (`orderedList.ts`).

**A run in a taller face does raise the line.** A run whose own font or character style
sets a `--natural-line` takes the paragraph's line-height expression with that value
(`editor.css`), so the tallest run sizes the line as in both word processors, and a
fixed spacing stays fixed. The reverse stays: the paragraph's font is the CSS strut, so
a paragraph whose runs are all in a shorter face than its own keeps its own line height.
One run mixing scripts takes the western face's line even where the asian one is taller.
LibreOffice on Linux sets a line at max(ascent + line gap) + max(descent) over its fonts and
as-character frames, the spacing's extra on top; CSS splits each face's gap above and below.
The bundled Liberation Serif and Sans (and the Times New Roman and Arial faces they stand in
for) fold the gap into their ascent (`*-override` in `global.css`). Probed at 12pt on Linux:
a Liberation Mono run makes the line 14.80pt (gap below would give 14.30), a 1cm frame on
the baseline 30.95pt (frame + descent), one hanging from it 39.55pt (ascent + gap + frame),
and a text line's glyphs start the gap below its top.
The gap's side is LibreOffice's per platform, not per version or font file: 26.2 and
26.8.1.1 on macOS put it below the descent (14.30, 31.45, 39.05pt, glyphs at the line top),
26.8.1.1 on Linux above with Ubuntu's Liberation fonts and with its bundled ones alike.
Linux, which CI runs, is the reference; `LAYOUT_LO=docker` gives other platforms its counts.
A face loaded from the system without an `@font-face` of ours keeps the split.

## Load styles from a file

The style manager's Load styles… (`loadStyles.ts`, `mergeLoadedStyles`) reads an `.odt`,
`.ott`, `.docx` or `.dotx` by content and takes its paragraph, character, table and list
styles, replacing those of the same name (LibreOffice's Load Styles with Overwrite, Word's
Organizer). A built-in the file leaves at its default does not count as the file's: the
importers add every built-in, so this document keeps its own edit of it. The chapter
numbering and page styles stay this document's. Limit: a file that spells a built-in
exactly as the default cannot reset this document's edit of it.
