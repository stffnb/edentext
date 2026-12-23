# `src/lib/export/`

This directory writes ODF, DOCX, PDF, and browser downloads. `saveFile.ts` applies
password protection after each format-specific pass; Save As picks a template format of its own.

`buildOdt` is a DOM-free pipeline: TipTap JSON passes through `odf-kit`, then content and
style XML post-processing. ODF features `odf-kit` cannot express travel through sentinels;
their replacement passes are order-dependent. Preserve the pipeline order and cover new
sentinels in every relevant document, header/footer, table-cell, and note path.
A staged region (box, nested table) stages the ones inside it first, so no two nest, and a
replacement that brings in another marker resolves in rounds; `leftoverSentinels` (tests)
and the kitchen sink's nesting matrix (box, cell, list, columns in each other) guard both.
In DOCX a box in a box is a drawing in the outer `w:txbxContent`, as LibreOffice writes it.

The final ODT writes `mimetype` first and stored; already-compressed pictures stay stored
and remaining entries are deflated once. DOCX post-pack passes that add parts must also add
relationships and content types. Keep schema-sensitive XML order intact.

`zipParts.ts` stands in for fflate's `unzipSync`/`zipSync` across the chain of passes in `odt.ts` and `docx.ts`: a part handed on unchanged is neither inflated, deflated nor checksummed again, and the bytes are those `zipSync` writes (`docs/architecture/perf.md`).

Headings and body defaults must match the importers and `HEADING_STYLE_OVERRIDES`. Emit
named styles and direct formatting separately so values matching product defaults remain
implicit. `saveDocument` settles the format before constructing bytes; do not infer it from
the browser save dialog.
A block's own size and font (`fontSize`, `fontFamily`) render its unmarked text, so both go
onto the runs too: DOCX via `runForce`, ODT cells via `emitSegment` (the body's FSZ style covers it).
A mark of its own (`markRun`) is the mark's `w:rPr` as a run's (`runPropsFromMarks`, the block's font behind it) and in ODT a closing sentinel run whose span style becomes `loext:marker-style-name` (`stampMarkRuns`, `applyMarkerStyles`).

A shape's text is drawing text to LibreOffice, where a link holds plain text: `shapeLinks` writes a span outside `text:a`, since one inside comes back empty (probed).

Recorded changes (paragraph marks: `carryParagraphMarks`, see `docs/architecture/review.md`): an ODF deletion region is one stretch of one paragraph, since the import puts its text back at its marker, so the runs of one change that other text or a block boundary separates go out as regions of their own. Text one author inserted and another struck goes out as LibreOffice writes it (probed): the deletion region with the insertion's `text:insertion` after it; in DOCX, the `w:del` inside the `w:ins` (`applyStackedRevisionsDocx`). A deletion's registry block is the kind it was cut from (`text:h` for a heading's text), and every empty element a sentinel turns into (a change marker, an index mark) keeps the space after it as `<text:s/>` where a space or the paragraph start precedes it (`keepSpacesAcross`, `registrySpaces`): odf-kit wrote those spaces around text, and LibreOffice folds them away (probed). An atom (picture, formula, field, note anchor, text box) takes its change as text does: in ODF its sentinel carries the mark into the region; in DOCX it is bracketed and `applyAtomRevisionsDocx` wraps its runs in the `w:ins`/`w:del`, a field there as a complex one (`w:fldSimple` may not sit in a revision) with `w:delInstrText` when deleted. LibreOffice itself keeps neither a formula's mark in DOCX nor a deleted formula in ODT (it reads back as its replacement picture), probed.

A field with marks (SEQ, STYLEREF, DATE, REF, CITATION, a kept foreign field) is a complex field with the run properties on every run (`styledField`, `styledFieldXml` in text boxes): LibreOffice reads no formatting inside `w:fldSimple` (probed), and with the instruction run formatted Word keeps the look on update without `\* MERGEFORMAT`.

A form control read from a **legacy form field** (DOCX `FORMCHECKBOX`/`FORMDROPDOWN`/`FORMTEXT` with `w:ffData`, ODF `field:fieldmark`) carries `legacy` and goes back out as one, so protected forms keep working: DOCX the complex field with its `w:ffData`, ODT LibreOffice's fieldmarks and params (probed: a point `field:fieldmark` for a box or a list, `fieldmark-start`/`-separator`/`-end` round a text field's result, `Content` its default, `Hint`/`Help` the status and help texts). Its name is `tag` and, in ODF, the bookmark of that name itself, so none is written beside it and the import gives the control that bookmark; an empty text field's result is five en spaces, as both products write. A text field's `maxLength`, `type` and `format` (`legacyProps`) have no ODF param, and LibreOffice drops them too.

A list item in a table cell writes every paragraph and sub-list it holds, in order (`buildCellContent`); `mergeListItemBlocks` leaves cells alone. A list style holds one geometry and one label format per level: a nested or cell list with another gets a style of its own (`ListLook`), and a DOCX box writes its lists from a `Numbering` registry like the body's.
A sub-list with its own `start` keeps it: ODF writes `text:start-value` from an `NLI#n` paragraph (only top-level lists carry an L# style); DOCX forks a numbering for an item's later sub-list or one starting off its level's start, as Word counts a shared level on. Its `continueNumbering` changes nothing; an item's opening sub-list counts on and writes no start in either format.

Read `docs/architecture/export.md` before changing ODF/DOCX export, post-pack passes,
sentinels, heading defaults, review printing, or header/footer export. Read the focused
architecture document for tables, frames, formulas, formatting, notes, or encryption.

A symbol (`symbol` mark) is `w:sym` again in DOCX. ODF has no element for it (`symbolMarksToFonts`): its Unicode character in the symbol font, the font's private-use code where text fonts have no glyph (LibreOffice drew a gap), which it recodes itself, and plain text below U+0100, where the font would draw another glyph.

The raster PDF and print paths (`pdf.ts`) capture the page copy in strips of pages, since one
canvas for a long document exceeds every engine's limit and comes out blank; each strip keeps
only the blocks it reaches and a measured stand-in above them. Anything html2canvas cannot
evaluate (counter() markers, outline counter-set) becomes literal text first, boxed like the
live pseudo-element, or the copy's layout drifts from the editor's pagination.
The same goes for what it draws wrongly: a section's `column-rule` becomes background strips, a turned or
translucent `<svg>` (the watermark) gets an HTML wrapper for its turn and opacity, the page's CSP `<meta>`
stays out of html2canvas's frame (Firefox refused the stylesheet there), and `vite.config.ts` patches
html2canvas's negative z-index order (the page sheets covered the page border), and `plainColors` gives its copy rgba() for each colour it cannot parse (`color-mix()`'s computed `color(srgb …)`, a comment's tint; lab spaces), which failed the whole export, an emphasis mark's radial gradient gets doubled stops and a resolved centre (`plainEmphasis`), and a formula is a picture the browser typeset itself (`bakeFormulas`, `formulaPicture.ts`) over its transparent `<math>`: html2canvas drew MathML blank in Chromium and as loose text without bars or roots elsewhere; `tests/dom/rasterPdf.mjs` checks all engines.
A strip clones only the parts it keeps (`utils/pageStrip.ts`, also the navigator's thumbnails), and page JPEGs are cropped and encoded in
`pageWorker.ts` workers while the next strip renders.

`pdfNav.ts` adds bookmarks, links and info to finished PDF bytes as an incremental update (classic xref tables only, as jsPDF and Chromium write them); `collectNav` in `pdf.ts` locates headings and link targets in the raster's page copy (`docs/architecture/export.md`, PDF navigation).
`pdfTextLayer.ts` writes the raster's invisible text as an update too: a Type0 font without a font program, whose codes are UTF-16 units (ToUnicode maps them back), right-to-left stretches in display order (`utils/bidi.ts`), so any script reads back; jsPDF's own text knows Latin-1 only.
`pdfa.ts` makes the raster PDF PDF/A-2b in a further update (output intent, XMP, matching info); the desktop vector PDF is always tagged (`docs/architecture/pdfa.md`).
`printLayout.ts` decides the print preview's pages and sheets (range, odd/even, n-up, reverse) for `printRaster` (`docs/architecture/print.md`); `printTo` hands the print page to the desktop app's printer instead of the browser's dialog.
The vector PDF's page is static HTML, which no decoration reaches: `printLooks.ts` writes the page's inline decorations into it as innermost marks (`runBox.ts` walked anew; fitted text, East Asian layout and justified spaces from the live view's plugin states). A new decoration that draws a look belongs there too.

The vector PDF draws each header and footer (`printZones.ts`) as the page has it into that corner picture, its fonts inside, and each run with a page or chapter field as a margin box, its number or name the page's own by a counter style of every sheet's label (`numberStyle`, `chapterStyle`; the header takes the 15 boxes from the front, the footer from the back, and a zone with more than 7 runs draws those of the page count alone in the picture); `placeTabs` (`printTabs.ts`) gives each tab the editor's way to its stop. The vector PDF (`printPdf`) builds one print page, in the document's named styles (`styleCss`, as the editor's `#document-styles`), taking over what node views and decorations draw (`nodeViewLooks`: each list's `listStyleAttrs`, a formula's MathML by `renderFormula`; `drawnShapes`: a shape's, a line's and WordArt's SVG layers from the body's node views, `checkVectorPage` in `tests/dom/rasterPdf.mjs`; `placeFrames` in `printPlaces.ts`: each text box in the line (one higher than a page stays a block after its paragraph) and each wrapped or free frame's place relative to its anchor, so with any the side margins are padding, as the engine cuts what stands in a page margin; one in the top or bottom margin moves into the text area; `printDecor.ts`: the page border and the watermark, on the page's own geometry (`borderRing`, `zoneEdges`, `watermarkBox`, `pictureMarkBox`), as a page-sized picture in each `@page`'s top left corner box, the one thing the engine draws over a whole page. `:first` cannot name a later section's first page, so one unlike the section's others has a named page to itself, and a section opening mid-page has its own zones and border from the next page on (`carriedSections`, through `placeNotes`, which ends the pages up to there); `printNumbers.ts`: the drawn line numbers, each hung on its line's text, in the padded side margin; `printNotes.ts`: the engine has no footnotes, so the page is laid out in a shadow root and each page the editor ends, up to the last note's, ends in a `.print-foot` holding its notes, a paragraph or table going on in a second one; where the print page runs longer it finds a place of its own, and a page it cannot end, in a columns block, leaves its notes to the next; `:left` is an even sheet to the engine, so a section whose sheets are odd where its numbers are even takes `:right`); a browser opens its print dialog on it, the desktop app turns it into the PDF file directly (`desktopPrintToPdf`).
Every page goes out on its own section's paper with its own zones (`docs/architecture/export.md`); the smoke leg checks each page's MediaBox and header text through the `__edentextPdfSink`/`__edentextPrintSink` seams (`tests/smoke/pdfSections.mjs`).

Everything a save loads (ODT with odf-kit's lazy chunk, DOCX, templates, encryption) is loaded once the editor is idle (`App.svelte`): a deploy deletes the build's lazy chunks, and saving must still work in a tab opened before it. The Pages deploy keeps earlier assets for 30 days (`assets.txt`) for everything else.

`textExport.ts` writes plain text, Markdown and self-contained HTML, for File ▸ Export… and the clipboard's text and HTML parts alike; `rtf.ts` and `epub.ts` write RTF and EPUB 3 (`docs/architecture/text-formats.md`).

`macros.ts` reads a package's macros on open and puts them back after the build (`withMacros`), only in a kind that holds them (`docs/architecture/macros.md`).

A zone's unstyled paragraph takes only the default style's text half (`zoneParagraph`, both formats), so its spacing and line height go out explicitly; a paragraph holding only page-anchored pictures goes out as body-level frames in ODT (`hoistPageFramesOdf`), else LibreOffice gave it a line and broke the page before a master page after it; an index row in the file's own level style carries the page number's tab stop and leader itself (`indexTabStyles`) until LibreOffice updates the index.

A caption counter keeps the name its file gave it (`name`, "Figure" in an ODF file): `stampSeqNames` hands every number and caption index of the category the first field's name, else a built-in spelling standing as the label before it ("Figure "), so LibreOffice's "category and value" reference still finds its label. In ODF a bookmark may open or close on a field that is still an atom when ranges are bracketed (`BOOKMARK_EDGE_ATOMS`), so a range over "Figure 1" ends after the number. In DOCX a caption reference gets a bookmark of its own per format (`seqRefBookmarks`: label and number, text after it, the whole caption), since a REF shows what its bookmark covers, as LibreOffice writes it. A numbered bibliography's configuration carries the brackets; without them LibreOffice shows bare numbers (probed). Style names that strip to one DOCX id get numbered ids (`idsOf`), table and list styles after paragraph and character ones, since one id names one style of any type: a shared id chained a style to itself and crashed LibreOffice (probed). A paragraph of page-anchored frames only puts them in DOCX into the first paragraph starting on their page (`blockPages`, read off the print layout at save), else the next one after it, as Word anchors a frame in the text of its page; without a layout into the next paragraph, those on the last page into the last one (`pageFramesIntoText`).
A DOCX text box holds pictures only in its lines (Word; LibreOffice's own DOCX also makes them characters, and it draws an anchored one there clipped, probed): a band's picture takes a line of its own (`w:br` around it), and a line of pictures only, some free, goes out as one in-line group of them all where the editor draws them (`boxPictureRow`), else the free ones took room in the line and the box's fixed height cut its caption. LibreOffice puts its default insets on a box holding a group (probed), Word does not. Every `wp:docPr` id is unique across the package's parts (`uniqueDocPrIds` in `patchPackedXml` renumbers them all where two passes met), as Word demands.
