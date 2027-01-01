# Text, Markdown and HTML; the clipboard

Plain text, Markdown and HTML are read and written beside ODT and DOCX, and the clipboard
shares the writers, so a copy pasted into another application reads as the exported file.

## Opening (`import/textFormats.ts`)

`fileType.ts`'s `unsupportedType` names a file by its content (a tag in an `.html` file without
html, head or body makes it a page fragment); `textFormatOf` picks the three
the editor reads (`text`, `markdown` by the `.md`/`.markdown` extension, `html` by its tags).
RTF has its own reader (below); `.doc`, PDF and flat ODT keep their message naming the
format and how to convert it. The open dialog, the file input, a dropped file, the manifest's
`file_handlers` and the desktop associations list the formats it reads; the file input and a
dropped file take `.doc` too, so opening one gives that message.

- **Encoding** (`decodeText`): a byte order mark (UTF-8, UTF-16 LE/BE) decides; else UTF-8 if
  it decodes; else a page's `<meta charset>`; else Windows-1252. `fileType.ts` reads a sample
  that is no UTF-8 as Windows-1252 too where it has no control bytes, so such a file is text.
- **Text**: one paragraph per line, an empty line an empty paragraph, tabs kept (both word
  processors open it so). Control characters other than tab are dropped.
- **Markdown** (`markdownToHtml`, own parser, CommonMark blocks with GitHub's tables,
  strikethrough and task lists): ATX and setext headings, paragraphs (two trailing spaces or
  a backslash is a line break), `-*+` and `1.`/`1)` lists nested by indentation (an ordered
  list keeps its start), fenced and indented code (one paragraph with line breaks in
  Liberation Mono), inline code (the same font), emphasis, links, autolinks, pictures,
  pipe tables (the separator's colons align the cells), block quotes (indented 1.25 cm per
  level, the schema has no quote). Task items show ☐/☒.
- **HTML** and the Markdown's HTML go through the paste path's clean-up (`localPastedHtml`)
  and the schema's parser, then `unwrapPastedBoxes`/`plainPastedSpaces` as a paste does.
  A picture with a web address is dropped to its alt text (no fetch on open); one carried
  as `data:` stays.
- The document opens like New (`applyTextFile` in `App.svelte`: every side-car at its
  default) under the file's name, bound to **no file**: Save asks for ODT or DOCX, as the
  editor would lose its formatting writing the file back. So it counts as unsaved work, and
  opening another file first asks whether to save it. Compare and merge take the three too.

GitHub's footnotes (`[^label]`, `[^label]: …` with indented further paragraphs) become
footnotes, numbered by first reference. In HTML a raised link (`a` round or in a `sup`) to an
element linking back is a note (`linkedNotes`): that element's blocks its paragraphs, without
the link back; `data-note-kind` (the export's) makes it an endnote, a mark not a counter its label.
Limits: a thematic break (`---`) becomes an empty paragraph; reference-style links
and raw HTML in Markdown are not read (raw HTML stays text, but `<br>` and the `<u>`, `<sub>`, `<sup>` the export writes);
an HTML page's `<style>` block is not applied, only inline styles and `<font>`.

## Opening RTF (`import/rtf.ts`, `importRtf`)

One pass over the control words, DOM-free, into the result the ODT and DOCX importers return,
so the page, zones, styles and warnings go the way theirs do (`applyImport`). The document is
bound to no file, as a template is: Save asks for ODT or DOCX. Compare and merge take it too.

- **Text**: `\ansicpg` and each font's `\fcharset` name the code page of `\'hh` bytes
  (multi-byte ones decoded together); `\uN` skips the `\ucN` fallback after it; a Symbol
  font's bytes are mapped to Unicode; of `\upr`'s two spellings the Unicode one (`\ud`) is
  read, and `\binN` data is never text. `\tab`, `\line`, `\~`, `\-`, `\_` and the named quotes
  and dashes are their characters. `\page` and `\pagebb` are a page break before the next block.
- **Formatting** is measured against the block's style (`resolveStyle`): bold, italic,
  underline kinds, strike, sub/superscript, `\up`/`\dn`, font, size, colour, highlight
  (`\highlight`, `\chcbpat`), caps, hidden, spacing, outline, shadow, relief; alignment, indents, spacing, line
  spacing (factor, at least, exactly), keeps, right to left, shading, tab stops, rules (`\brdrt`…, `\box`, `\brsp`).
- **Styles**: `heading N`, a style with an `\outlinelevel` or one based on such a style
  becomes that heading, a name the sheet has (Title, Quotations, …)
  its `styleName`, any other shipped style only its formatting. An author's own (`ownParaStyle`) joins the sheet when first used, as what differs
  from the style it is based on; LibreOffice states styles and paragraphs as differences (`statesDelta`), Word whole. A character style of the author's own (`charStyleOf`: no name either word processor ships) joins the sheet where its text shows all of it. `Normal`'s (or `\deff`'s) font and
  size become Standard's, so its text carries no marks.
- **Beside these**: languages (`\lang`, `\langfe`, `utils/lcid.ts`; the document's own is `Normal`'s, else `\deflang`), the East Asian font (`\dbch\af`), kerning, emphasis marks, two lines in one, rotated and animated text, a run's box and fitted width; contextual spacing, a paragraph frame (`\posx`…), a drop cap (`\dropcapli`: its letters' paragraph joined to the next); a table's direction, side and padding, a cell's own padding, diagonals and wrap; line numbers, hyphenation, the tab interval, `\rtldoc`; ruby (the `EQ \o\ad(\s\up…)` field). Sides are absolute: right to left, `\qr` is no formatting and `\ql` is.
- **Lists**: `\ls`/`\ilvl` through `\listoverridetable` to `\listtable` (format, start,
  prefix and suffix from `\leveltext`, the bullet, indent and hang under the paragraph's own, `\leveljc` right, `\levelfollow`, the label's format), and Word 6's `\pn`; `\listtext` and
  `\pntext` are skipped. A list met again after other blocks counts on (`start`); items
  opening at a deeper level take the list's own kind for the levels above. A chain ("1.1") and a label without a number read as in DOCX. A heading in a
  list no heading style counts in is its item where that is a bullet list or `\listhybrid`; any other list's levels are chapter numbering (`styles.outline`), so the export marks all but the chapters' lists hybrid. An item's further paragraphs carry `{\*\edenitemN}` (its level), as RTF has no word for them and another program's indent alone joins no item; a control word follows each such group, since a space there is text.
- **Tables**: rows from `\trowd`…`\row`, the grid from every row's `\cellx`, widths in px,
  `\clmgf`/`\clmrg` and `\clvmgf`/`\clvmrg` as spans, shading, vertical alignment, and
  leading `\trhdr` rows as repeated header rows of header cells.
- **Pictures**: `\pngblip`/`\jpegblip` with `\picwgoal`×`\picscalex`; WMF and EMF drawn by
  `wmf.ts`/`emf.ts`; other formats a placeholder (`imagesPlaceholder`). `\shppict` is read,
  `\nonshppict` skipped; an object's `\result` is read as text, a
  picture shape's wrap and place (`shapeWrap`: `\shpwr`, `\shpwrk`, `posh`, else its offset) kept. A shape with text (`\shptxt`; a Word 6 `\do` box's `\dptxbxtext`; `gtextUNICODE`, where LibreOffice keeps a drawn shape's text and WordArt its own) is a text box: kind, frame, fill, line, insets, turn, a group's boxes each at their place (`drawing`, `boxAttrs`), and its `\shprslt` skipped, which repeats the text; one inside another box is its paragraphs there. Our drawn shape and the plain box after it are one again (`ownBox`). A shape without text shows its result, else a warning.
- **Fields**: `HYPERLINK` (with `\l`) a link on its result, `PAGE`/`NUMPAGES` the fields,
  any other its result. A formula is its `\mmath` (`math/rtfMath.ts`: OMML as control words, back through `parseOmml`). Bookmarks, footnotes and endnotes (`\ftnalt`; a mark of its own is
  the text right before the group that the note repeats first, `{\super *{\footnote *…}}`), a note paragraph's own settings (`noteParagraph.ts`; one naming no style is written in `footnote text`/`endnote text` with the drawn hang, since LibreOffice drops the settings of a note's last paragraph and keeps its style, probed), `\info`'s title,
  subject, author and keywords, and each section (`readSections`) with its paper, margins, gutter, zones (one it does not state is the section's before),
  page numbers, columns, border, line numbers, watermark and alignment; a continuous one that changes only its columns is a `columns` block.
- **Warnings** (`importWarn`): comments removed, drawings whose `\shprslt` holds no picture or text (a drawn line), nested tables
  flattened to their text (`\itap` > 1), embedded objects as pictures,
  recorded changes accepted (`\deleted` text left out, a deleted paragraph mark joining its
  paragraph to the next, `\revised` kept).

`tests/unit/rtf-import.test.ts` covers each feature, reads our own export back and damaged
files (seeded mutations: never a throw, always a valid document); `tests/lo-fuzz.test.ts`
holds LibreOffice's RTF of the fuzz documents against them, block by block (text box text,
struck text and columns left out, as this reader does).
The clipboard's RTF keeps its own scanner (`rtfPictures` in `editor/wordPaste.ts`, only the
pictures, sharing `groupEnd`): the paste path is in the main bundle, this reader loads on open.
Limits: shapes without text and comments are not read; margins of a first page alone, page numbers and note numbers as 01, 02 and the look of the note separator have no RTF word. A table's lines are the cells' (`\clbrdr…`), else the row's (`\trbrdr…`), else none.

## Exporting (`export/textExport.ts`)

File ▸ Export… (`ExportDialog.svelte`, both chromes) asks for the file name first, as a download
never reports one, then offers PDF, `.txt`, `.md`, `.html`, `.rtf` and `.epub` (`handleExportText`);
PDF goes on to its options with that name. In all formats a heading has its chapter number (`headingNumbers`; in HTML a `data-chapter-number` span,
which a paste or insertion into a document numbering that level drops), an index its rows (`indexesWritten`: without page numbers but linked to their headings, RTF with them). The document is exported with every recorded change accepted
(`settledDoc`) and each columns section whole (`joinedColumns`: a paragraph split at a page one again), pictures waited for as for any save; the file is a copy, never bound.

- **Plain text** (`plainText`): a line per paragraph; a list item led by its label as the
  page draws it (`listLevelLook`: a named list style's prefix, numbering, suffix and start too, a chain's outer numbers; `countedLists` sets the starts the page derives, and an item without a label shows none, a `-` in Markdown) and a tab, one tab of
  indentation per nesting level; a table row's cells joined by tabs. Notes and pictures are
  left out, a text box's text stands in its line (`besideBox` sets it off by a space), a
  field shows its text (`leafShown`: the spec's `leafText`, else TipTap's `renderText`).
- **Markdown** (`markdown`): headings `#` (a Title-style paragraph as `#`), emphasis, strike, links, `<u>`/`<sub>`/`<sup>`,
  `-`/`1.` lists (counted from the start the page shows, a named style's too; a fixed text without a number leads a `-` item; a sub-list right under its item's text, so the list stays tight), GitHub pipe tables (the first row is the header; a merged cell spans
  empty ones; in a cell a heading is bold, a table its rows' text), pictures as `data:`
  addresses (a text box's pictures too, beside its text), brackets and spaces in an address
  percent-encoded, notes as GitHub footnotes `[^id]` defined after the text. What Markdown cannot say (fonts, colours,
  sizes, alignment) is dropped. Its text is escaped, so it reads back as the same blocks
  (`tests/unit/text-formats.test.ts` round-trips a sample).
- **HTML** (`htmlDocument`): one file needing nothing else: the editor's own serializer,
  every style resolved by `selfContained` (below), editor attributes and recorded deletions
  removed, tables collapsed with a 0.5 pt grid, the body in the page's font, each list's labels and step in as the page draws them, a named list style's too (`listLooks`, `listLevelLook` shared with RTF: the label a CSS string after the nearest keyword). The document's
  named styles, which the page draws from its own stylesheet, go onto each block and run
  ahead of its own formatting (`namedStyles`, the default style on a block naming none, `pageLook`'s
  `sheet`); a style's or a run's hidden text is `display: none`; the editor's spacing variables
  become `margin-top` and `line-height`; a side-wrapped picture floats to its side of the column
  (`floats`), one wrapped above and below stands on its own line. A note anchor
  links to its note (one `div` round its paragraphs, keeping `data-note-kind`) below a rule
  at the end, which leads with its number linking back; a
  bookmark is an `id`, so a link within the document lands, in its own window; a space in a
  bookmark's name is `_` in the id. A text box leaves its paragraph for a block beside it
  (`hoistBoxes`), as no paragraph holds blocks. A formula is its MathML, the LaTeX in its annotation and `alttext` (the HTML reader takes any `<math>` as a formula, a web page's too). Headers, footers and comments are left out.
  A drop cap's letters float over its lines (`dropCaps`; `data-drop-cap` and `data-drop-letters` let the reader take it back). HTML has no tab stops: a block with tabs keeps them (`white-space: pre-wrap`) at one step, its first stop or the page's interval, so right, centre and decimal stops and leaders are lost. Line numbers have no form, as a page breaks its lines anew at every width.
- **RTF** (`export/rtf.ts`, `rtfDocument`, DOM-free): the page's paper and margins, a
  stylesheet with `Normal` (the default style), `heading 1`–`9` (outline levels; the document's
  heading styles, else the editor's heading font and sizes) and every other named paragraph style
  in use (`\s10` on), each paragraph repeating its style's formatting as RTF readers expect,
  a character style's on its runs behind its `\cs2000` on (`textProps`; the reader takes the styles the editor has by name),
  paragraph alignment, indents, spacing, line spacing, tab stops, rules and their padding, page breaks, widow control and hyphenation switched off (`\widowctrl` stands for the file), a block's font and size;
  runs with bold, italic (with `\ab`/`\ai` under `\rtlch`, which right-to-left text reads), underline kinds, strike, sub/superscript, highlight (`\chcbpat`),
  font, size (`\afs` under `\rtlch` too), colour, caps, spacing, hidden, raised, outline, shadow, relief; links (`HYPERLINK`, `\l` to a bookmark),
  bookmarks; lists in `\listtable` (a definition per top-level list in its named list style, each level’s label, start and margin as the editor draws it (`effectiveListLevel`), its levels from the
  nested lists, `\listtext` as fallback); what a run switches off over its style, text width; tables at their margins with column widths, row heights, rows kept whole, the cell padding (`\trpadd*`), merged cells both ways,
  shading, a cell's own rules, its unstyled paragraphs without the default style's spacing (as the ODT and DOCX exports), header cells bold, repeated header rows (`\trhdr`); PNG/JPEG pictures as `\pict`, a
  wrapped one as a `\shp` at its side or offset (LibreOffice ignores `posh`: the rectangle places it), a page-anchored one from its page's corner in front of or behind the text, as DOCX has it; footnotes and endnotes
  (`\footnote`, `\ftnalt`) with their text, a note’s own mark as LibreOffice writes it, the note settings' format, start, restart and footnote place (`\ftnn…`, `\aftnn…`, `\enddoc`; read back too) and the text round the number in the note. Each section (`sectionBreak`, `HfExport.sections`) is a `\sect` with its own paper, margins, page-number start and format, side gutter, border (`\pgbrdr…`), watermark (the shape Word names in a header), the page colour (`\background`) and zones (`\header`, `\headerf` under `\titlepg`, `\headerl`/`\headerr` under `\facingp`; a blank zone written too, so none is taken from the section before); a columns section (its page fragments joined, `joinedColumns`) a continuous one with `\cols`, then one back. Comments are annotations round their range (`\atrfstart`…`\annotation`, replies as annotations after); PAGE, NUMPAGES, a running head (`STYLEREF n`) and an automatic date or time (`DATE \@`) fields with their text; a picture read from EMF/WMF goes back as that metafile, any other non-PNG/JPEG picture (SVG, a chart) is drawn to PNG first (`pngPictures`, in the app). A picture's crop is `\piccrop…` off its whole size, its turn, flips, outline, alternative text, shadow, levels and colour mode drawing properties (`pictureContrast`, `pictureBrightness`, `pictureGray`, `pictureBiLevel`; LibreOffice shows of the last four the washed-out pair only, probed; RTF has none for transparency): the shape's where it is one (in the `pib` too, LibreOffice drew it twice, probed), else `\picprop`. LibreOffice shows a cropped in-line picture at its whole size (probed). `tests/lo-roundtrip.test.ts` has LibreOffice
  open one and checks text, formatting, lists, table, rules, pictures, note, bookmark, margins, and of the kitchen sink its zones, sections, columns and comments.
  Text boxes, shapes and WordArt are drawing shapes (`shape`): the kind's `shapeType` (a freeform, a preset's snapshot too, as `pVerticies`/`pSegmentInfo`), fill (a gradient's
  `fillAngle` 0° runs top to bottom, probed), line, dash, arrow heads, shadow, turn (the rectangle unturned, as LibreOffice writes and reads it: Word's binary drawing form swaps width and height at 45–135° and 225–315°, which LibreOffice's RTF reader does not undo, `rtfsdrimport.cxx`, so it would open that shape misshapen), insets, wrap gaps, place
  (`anchor`), WordArt's warp as `gtext` in its first run's font and colour; the text in `\shptxt`, and the words as `\shprslt` for a reader without drawings (set off there by a space). LibreOffice sizes a drawn shape holding `\shptxt` to that text (probed; only `gtextUNICODE` stops it, which makes the shape
  fontwork), so a drawn shape's text is a borderless text box of its own over its text area, wrapping nothing; that box has no fill, so on a dark shape its automatic text is written white (`onDark`, a `\cf` before the `\s`), which the import reads as automatic. A shape in line with the text has no RTF form
  LibreOffice reads (`fPseudoInline` ignored, probed): it stands in a band above its paragraph's text, side by side, the paragraph's space before grown by the band.
  LibreOffice reads no arrow heads, dashes or `anchorText`, and turns no text frame.
  A note in a shape stands beside it, the shape showing its number: LibreOffice drops the document from a `\footnote` in `\shptxt` on (probed), and Word allows none there. A comment stands in one text, the body if any of its range does, and beside a shape without `\shptxt`. `\clpadl` holds the top and `\clpadt` the left, as word processors write and read them (probed). A diagonal goes ahead of the cell's sides: LibreOffice knows neither and gives its line to the side before it. Ruby has an empty result, as LibreOffice shows both. RTF has no word for font features, coloured text outline, shadow and glow, or a language without a number.
  Limits: without a canvas (tests) an SVG leaves its alt text; a table inside a cell is a nested
  table (`\itap`, `\nestcell`, `\nesttableprops`) at the cell's width, which LibreOffice keeps; a script's own numbering counts in digits. A formula is an `\mmath` group, OMML in control words (`rtfMath`), which LibreOffice opens as a formula (probed), with an `\mmathPict` picture inside it for a reader without RTF math: the browser's own typesetting at the formula's size (`mathPictures`, `formulaPicture.ts`), which LibreOffice and this reader skip (probed).
- **EPUB 3** (`export/epub.ts`, `epubPackage`): `htmlBody` (the HTML export's blocks) split
  into one XHTML file per top-level level-1 heading (what precedes the first is a chapter
  too), serialized as XML; pictures carried as data (base64 or percent-encoded) become files under `images/`, a web
  address its alt text; `nav.xhtml` lists the chapters and their level-2 headings; a link
  into another chapter names its file. `mimetype` is stored first, then `container.xml`, the
  OPF (title, language, author, subject, description, a fresh `urn:uuid`, modified time, the first chapter’s first picture as `cover-image`, spine in reading order, `mathml` on a chapter holding a formula,
  `rtl` progression for a right-to-left page), `toc.ncx` for EPUB 2 readers and `style.css` (the body font; no fonts are embedded). A note reference is a `noteref`, a footnote an `aside epub:type="footnote"` after the block of its reference (its chapter, so a reader pops it up there; several in their order), an endnote an `aside` at the end; a run’s `direction`/`unicode-bidi`, which EPUB style sheets may not set, becomes its `dir` or a `bdo`. Characters XML
  forbids are left out (`xmlChars`); a heading without text gets no navigation entry. The unit
  test checks the package (mimetype first, manifest equal to the files, XHTML well formed, no
  block in a paragraph, no direction in a style, footnotes beside their references, an NCX); epubcheck 5.2 (by hand, in Docker) passes the corpus and the kitchen sink without a message. `tests/unit/export-formats.test.ts` runs the kitchen sink
  and the fuzz documents through every exporter: no word lost (`tests/shownText.ts`), RTF
  groups balanced and read back, the EPUB's manifest, XML, links and pictures, HTML links.

## The clipboard

`Editor.svelte` and `HeaderFooterLayer.svelte` set ProseMirror's `clipboardSerializer` and `clipboardTextSerializer` (direct props, so they win over `textBox.ts`'s plugin serializer, which the body's wraps).

- **Text part**: `plainText` of the slice, so list markers and tab-separated cells reach a
  plain-text target. A selection inside one paragraph is that text alone.
- **HTML part** (`selfContainedSerializer`, once over the whole slice): real `ul`/`ol`/`table`, each
  style attribute resolved (`resolvedStyle`): the element's own custom properties and the
  sheet's (`getComputedStyle` of the editor root, `pageLook`) are substituted into `var()`,
  sums of lengths in `calc()` become one `pt` value, logical sides become physical ones,
  font stacks name each family once, and what still needs a custom property is dropped.
  Every paragraph and heading gets the font, size (and a heading's weight and colour) the
  page shows, and zero margins, so a word processor does not apply its own.
- **Back into the editor**: the original style rides `data-pm-style`; `localPastedHtml` (`ownStyles`) puts it back before the schema reads it: the same content (node equality).
- **A picture**: a clipboard holding a picture file (a screenshot, a phone's gallery) inserts it at the caret, in the body and in a header or footer. The paste event (`pastePictures`) and the menu's Paste, which reads `navigator.clipboard` (`readClipboard`), decide alike (`pictureWins` in `components/pictureFile.ts`): text beside the picture wins, as does our own copy's HTML.

## Pasting from LibreOffice

LibreOffice's clipboard HTML carries a run's font, colour and size in `<font face color size>` (its exact size again in the tag's `style`), a style's own font and colour too (probed, 26.8). `fontTags` in `paste.ts` turns each into the `span` the schema reads (size steps 1–7 as 8–36 pt). Its `<style>` block (default paragraph, headings) is not applied: it would make the style defaults direct formatting on every paragraph.

## Pasting from the web

`localPastedHtml` reads what a page states inline (`highlightRuns`, `webBlocks`): a run's
`background-color` is the highlight, a block's `margin-left` and `text-indent` its indents,
a `blockquote`'s paragraphs take the Quotations style (1 cm), each nested quote 1 cm more,
and `pre`, `code`, `kbd`, `samp`, `tt` the monospaced font. A `div` of text alone and a
quote's loose text are paragraphs first (`textContainers`), so a mail's quoted reply keeps its
look. A CSS colour name becomes hex (`normalizeColor`), as neither format takes a name; a
keyword or a fully transparent colour is no highlight. A colour stated on the block itself goes onto its runs, links and black aside (`blockLooks`). A `line-height` is the block's spacing (`lineSpacings`): a percentage as it is, a bare number over the font's own line, as CSS counts it from the size, a length as a least height, unless Word's `mso-line-height-rule` says exactly.
The editor's own copy skips all this.

## Paste without formatting

Chromium and Firefox paste plain text natively on Ctrl+Shift+V off the Mac, which stays unbound there. A Mac browser has no such key, so `pastePlain` (`Mod-Shift-v`, `editor/shortcuts.ts`) pastes `navigator.clipboard.readText()` on a Mac only (the browser may ask for permission once). No paste-options button after a paste yet.
