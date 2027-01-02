# Export

`odt.ts` writes ODF, `docx.ts` writes DOCX, `pdf.ts` renders PDF, and `saveFile.ts` chooses
the browser write route. See `frames.md`, `tables.md`, `formatting.md`, `formulas.md`,
`notes.md`, and `encryption.md` for feature-specific contracts.

## Save contract

The format is chosen before bytes are built: a save dialog cannot report a changed extension,
so Save As asks first (`SaveFormatDialog.svelte`); .odt/.docx/.docm bind the document to the
new file, .ott/.dotx/.dotm write a template and leave it alone; a picker then opens for that
type, else a download (`saveFile.ts`). An untitled document asks before its first save too.

Password protection is applied after every format-specific transformation and template
conversion. Never encrypt an intermediate package. The output name derives from the first
non-empty heading when possible and otherwise uses the format default.

## Shared invariants

Importers suppress compatible defaults, so export must not manufacture direct formatting for
body, heading, or list values that the named style or product default already supplies. Named
styles and direct formatting travel separately; direct values override the named reference.
`HEADING_STYLE_OVERRIDES` is shared by styles, import, export, and CSS.

Both ODF and DOCX need post-pack work beyond their libraries. Preserve pass order, unique
sentinel delimiters, and coverage of document body, table cells, headers/footers, text boxes,
footnotes, and endnotes. A newly added package part needs its content type and relationship;
schema-sensitive XML children retain their prescribed order.

## ODF pipeline

`buildOdt` is DOM-free: TipTap JSON passes through `odf-kit`, then content and style XML passes,
and finally `rezipOdt`. Intermediate archives are stored because they are immediately unpacked
again. The final ODT writes `mimetype` first and stored, preserves already-compressed pictures,
and deflates remaining entries once. Every ODT's `settings.xml` carries `AddExternalLeading=true`
(`applySpacingModel`): without it LibreOffice falls back to its legacy default and sets a 12pt
Liberation Serif line at 13.3pt instead of the editor's and DOCX's 13.8pt (probed; ~0.5pt per line
was most of the kitchen sink's ODT/DOCX drift in `lo-render-consistency.test.ts`). What that test
still sees, DOCX against ODT: a block cleared below a top-and-bottom frame +13.9pt (LibreOffice's
DOCX import always sets `AddVerticalFrameOffsets`, adding the block's space above below the frame;
the editor and ODT absorb it, probed), shapes and lines -26.5pt, a CJK line +4.8pt (2026-11-30,
LibreOffice 26.8); the DOCX import drops a chart inside a `wpg` group, and a DOCX endnote referenced before a section in columns
with more text after it can open a page of its own (probed: 7 pages, 6 as ODT). A default list's label hangs 0.635cm at every level. `UseFormerLineSpacing=false` (LibreOffice's own for a
new file) keeps a 150% line's extra below the text as DOCX does; absent, it merged with the space above.

Sentinels carry editor features that `odf-kit` cannot express through every serializer path.
Replacement passes restore inline breaks, tabs and collapsible spaces (every space opening a
paragraph or following another, counted across runs — LibreOffice reads raw `a  b` as `a b`), images, custom paragraph attributes, named
styles, page and section breaks, text boxes, fields, revisions, notes, and other format-specific
nodes. Keep the source definitions and replacement order in `odt.ts` authoritative; do not add
a second serialized representation of the same feature.

Custom paragraphs, headings, and tables use the unknown-node path where native serialization
would drop required attributes. Table cells and list items may need staged blocks because the
library otherwise serializes only a reduced shape; staged content must retain its document order
and survive subsequent inline passes.

Images bypass the native path to preserve geometry, table-cell placement, rotation, wrapping,
and package entries. Floating frames need a graphic style with the appropriate anchor and wrap;
as-character frames remain inline. A floating one is anchored to the **character** it sits on:
the paragraph anchor names no place in the text, and Writer writes such a frame back as the
paragraph's first child, which moved a picture floated beside the last words of a paragraph up
to its first. Text boxes and shapes require their own frame style and must
retain the distinction between auto-growing text boxes and fixed shapes. See `frames.md`.

Named paragraph, character, and list styles are emitted into the right ODF style families.
Automatic styles inherit from their named parent when direct formatting remains. Pair vertical
margins when a direct override changes either side: LibreOffice otherwise resolves the omitted
side from the default style instead of the parent chain.

Header/footer zones ride the body path: `buildOdt` appends each zone's blocks behind the body
between `HFZ` marker paragraphs, so every content pass covers them, and `cutZones` moves each
region into its master page, copying the automatic styles it reaches into styles.xml under
`Hz*` names (a zone may sit in several masters, so its `xml:id`s go). DOCX writes a zone through
`blocksToDocx`; its sentinel passes run over header and footer parts with their own
relationships, and a zone's list instances are registered before packing, since the package
writes numbering.xml ahead of its header parts.

ODF sections write their own page layout and master-page variants. Header/footer distances are part of page geometry, not body margins, and may
exceed them: the body then starts behind the zone. Only DOCX keeps a blank zone's inside the margin, as Word moves the body for an empty part; an
ODF band is at least 0.2cm, so such a margin reopens as distance + 0.2cm; a first page of its own setup that shows no zone goes without the band (`bareFirst`). Each master writes an explicit zone, including blank ones where needed, so a
section cannot inherit an unintended prior zone. Mirrored margins, right-to-left pages, running fields, and page-number formats travel with their applicable page
layout or master. A first page with its own margins, distances or area frames gets a one-page
master on its own layout, handing over by `style:next-style-name` (LibreOffice's title page;
section 1 splits Standard). DOCX has no first-page margins (those of a document's only page are written as the section's): `w:titlePg` switches zones only, and
LibreOffice splits such a page into a section of its own, which needs the layout's page end. The space under a header's last paragraph goes out as the area's `fo:margin-bottom` (LibreOffice ignores the paragraph's own there), the running header's for all variants of a layout. **A zone's frame that reaches into the text** (`zoneWrap.ts`): LibreOffice has one switch for the file. With `UseFormerTextWrapping` on or missing, a header's or footer's own text wraps round its frames and the body runs under them; off, the body keeps clear and a zone's or note's own text runs through (probed: pictures, boxes, shapes, every wrap; a table's cells in the zone stand the same either way). No frame attribute changes that. So it goes out off only where a frame reaches into the text's area and no own text stands beside one, by rough text widths and heights; where both meet, the own text wins and the body still runs under the frame in LibreOffice. Off also lets body text above a frame's anchor keep clear of that frame. `EdentextZoneTextWraps` beside it tells the import that the document's own text wraps as before.

## DOCX post-pack

The `docx` package handles ordinary runs, paragraphs, and many fields, but post-pack passes add
parts and XML it cannot emit. Text boxes, shapes, some numbering, embedded fonts, custom XML
bibliography sources, and selected fields may require raw package changes. Every added image,
font, or relationship has a unique id and a matching part, relationship, and content type.

A linked zone (`headerLinked`) names no part of its kind, which is Word's Link to Previous; the import reads a `w:sectPr` without references of a kind as linked, and the ODT import a section whose zones of a kind all equal the previous section's (ODF has no link, every master writes its zones). A section's `w:type` follows how the editor starts it: odd/even from `startsOn`, `nextPage` where its first block breaks the page, its paper differs or it restarts the numbering, else `continuous`. An ODF master page always starts a page, so only a section that starts one is a master; one going on on its page (`flowSections.ts`: same paper, zones, numbering and look) is a `<text:section>` named `Continuous<n>`, its side margins the difference to the page's (negative = wider), its other top/bottom margins and zone distances `edentext:` values no other program applies. The import opens a section at every `<text:section>` with margins, except at the document's start. Otherwise The first-page part in force passes through sections without `w:titlePg`: the importer keeps it, hidden, on those it passes, and the exporter lets a section inherit only what the chain of parts resolves to.
DOCX sections after one showing a header (footer) use explicit references, including empty parts, to
prevent Word's "Link to Previous" from leaking that zone; with nothing to inherit they name none. Section page breaks, odd/even
and first-page variants, mirror margins, right-to-left layout, footnote settings, and page-number
format belong on the relevant section properties. Page border, line numbers and `w:bidi` are written per section (`storage/sectionLook.ts`); its later columns groups count on instead of restarting the lines. ODF keeps border and direction on a page layout of the section's own; its line numbers are the document's (the first numbered section's interval, distance and page restart), so `applySectionText` marks the paragraphs of a section without them, puts a restart on a section's first paragraph and names the document's direction on every block of a section running the other way.
The `docx` package writes a section's `w:sectPr` into the section's last paragraph, or into an
empty paragraph of its own after a table, which Word shows as a blank line and LibreOffice folds
into the paragraph before, losing that paragraph's space below. `applySectionMarksDocx` first moves
every mark into a paragraph of its own, then onto the preceding paragraph, where Word writes it,
unless that paragraph holds no run (LibreOffice and the importer drop an empty paragraph carrying a
`w:sectPr`, probed, so the document's own blank line would vanish) or ends in a line break
(LibreOffice drops a break ending a section). A run inside a revision or field counts as content.

Named styles use Word-compatible identifiers and built-in factory slots. Do not create a second
factory definition for a built-in style: readers may discard the inheritance chain. Numbering
styles, table styles, and some raw style definitions are inserted after packing where the library
cannot preserve them.

Word stores some properties on runs that ODF inherits from paragraphs. Stamp those properties
where Word requires them, especially language, while keeping values implicit where its style
chain already supplies them. Rasterize vector images that Word cannot display before emission.

### Language by script

Both formats keep three languages side by side — western, asian, complex — and both word
processors read Chinese, Japanese and Korean text from the **asian** one alone. A run, a
paragraph and the document therefore carry a western and an asian language (`lang`,
`langAsian`), each tag written to the slot of its script (`fo:language`/`w:val`,
`style:language-asian`/`w:eastAsia`), which is also what makes the document's Han default font
(`w:rFonts w:eastAsia`, `style:font-name-asian`) the one that applies. The document keeps a main
language (spell check, dates, number formats) and the other slot's tag (`documentLanguageOther`);
the spell check reads the western one, so a Chinese document checks its Latin words. Both word
processors write an asian and a complex default (`zh-CN`, `ar-SA`, `hi-IN`) into every file
whatever it is written in, so on import such a slot leads only where the body has more
characters of its script than Latin letters (`mainOfSlots`, `dominantScript`); a Chinese
document re-saved by LibreOffice, which adds its own western default, still reads as Chinese.
LibreOffice lifts a run language spanning its paragraph onto the paragraph.

The **complex** slot (`w:lang w:bidi`, `style:language-complex`) is where Arabic, Hebrew,
Indic and Thai text has its language. The model has no attribute of its own for it: such a tag
sits in `lang` and `langSlot` sends it to the complex slot on export. On import a text node of
complex script reads its language from that slot and is measured against the slot's default
(`BlockDefaults.langComplex`), so an Arabic document's runs carry no mark. The spell check
routes each word by its script (`SpellController.checkerOfScript`): Latin words in an Arabic
document go to its western language (`documentLanguageOther`) or stay unchecked, Arabic words
in a western document likewise. DOCX reads weight, slant, size and font of complex-script
text from `w:bCs`, `w:iCs`, `w:szCs` and `w:rFonts w:cs`, as Word does; `w:rtl` is read as
"this run is complex script". Word orders a paragraph by its runs' `w:rtl`, not by the
characters: a run is an embedding of its direction, resolved inside by the Unicode algorithm
(seen in Word: an unflagged run in a `w:bidi` paragraph is laid out left to right, label first,
full stop last). So `directionCuts` cuts every text node where the level the editor shows
turns (`utils/bidi.ts`): in a right-to-left paragraph the text at its level is flagged and
Latin words and numbers are not (what LibreOffice writes), in a left-to-right one a whole
right-to-left stretch with its numbers is. The import joins equal neighbours again. ODF has the three slots for size, weight and
slant as well: `fillScriptSlots`, the last ODT pass, repeats each western value of a
`style:text-properties` block (named and default styles, list labels, index templates, notes)
in the asian and complex slots it leaves open, and a font in the complex one. On import a slot
a style leaves open falls back to the western value.

### Alignment and direction

How `textAlign`, a block's `dir` and the page direction are written and read back is in
`docs/architecture/formatting.md`, "Alignment and direction".

### Font pair

A run, a paragraph mark and a style carry a western font and an asian one (`fontFamily`,
`fontFamilyAsian`), each written to its own slot: `style:font-name` (+ `-complex`) and
`style:font-name-asian`, `w:ascii`/`w:hAnsi`/`w:cs` and `w:eastAsia`. A half the model leaves
unset is not written, so it inherits, as it does on screen. odf-kit copies a run's one font into
all three slots, so `dropKitAsianFonts` removes the copy from its automatic styles before any
other pass, `odfExtraTextProps` adds a run's own asian font, and `declareReferencedFonts` gives
every name a `<style:font-face>`. The Standard style's asian slot is the Han default in an East
Asian document and the western default otherwise.

The Han default font follows the country: SimSun, PMingLiU for Taiwan, Hong Kong and Macau, and
Yu Mincho for Japan — the first face in LibreOffice's Japanese `CJK_TEXT` list (`VCL.xcu`) that
ships with both Windows and macOS, and the default of current Japanese Office.

## Feature boundaries

Tables preserve spans, widths, margins, borders, shading, header rows, formulas, number formats,
and list content; see `tables.md`. Frames preserve inline versus floating anchoring, geometry,
wrap, captions, and shape semantics; see `frames.md`. Formulas, bookmarks, cross-references,
captions, indexes, bibliography, ruby, placeholders, form controls, revisions, and notes retain their semantic
nodes where the format supports them; their focused documents define fallback behavior.

List levels: DOCX numbers nine (`w:ilvl` 0–8), ODF ten. The editor indents to the ninth
(`sinkListItemWithin`, `DOCX_LIST_LEVELS`), so its own lists fit both. A file's deeper list
is moved up onto the last level the format has (`clampListLevels`): its items follow the
item they were in and take that level's kind, which is how LibreOffice shows such a list.
The ODT keeps all ten, LibreOffice's own ceiling, since a file from it may use the tenth; both
importers read no deeper than their format. odf-kit writes six levels of each list style,
so `extendKitListLevels` adds the other four before the per-level passes rewrite them.

Review printing renders the visible markup mode consistently. Raster paths clone live paper;
the vector path rebuilds document markup. Comment bodies print as a final list when markup
printing is enabled, while resolved comments do not print. See `reviewPrint.ts` for layout detail.
**Per-section paper in PDF and print** (`pdf.ts`): the raster paths crop each page from its own `PageBox` and give it that sheet (jsPDF page, a named `@page` per paper size); the vector path puts a later section on a named page with its paper, margins and zones. Named pages take a print engine that has them (Chromium, the desktop app); a page rule there matches no section's first page (probed: Chromium 159 applies neither `:first` nor `:nth()` to a named page), so a later section's first page has a name of its own where it differs, ending where the editor ends it; a new name breaks the page, so a section opening mid-page takes its own from the next page on. A first page with side margins of its own prints with them (`:first` in section 1), and a paragraph or list it ends in goes on at the next page's width, as in LibreOffice, where the editor keeps the first page's. Page counters cannot restart there (probed: `counter-reset` counts on one named page alone), so a counter style gives each sheet the label the editor shows.
**PDF navigation** (File ▸ Export… ▸ PDF, `PdfExportDialog.svelte`): the raster file gets bookmarks from the body's headings (nested by level, at the heading's own spot), link annotations (external links, `#bookmark` links, cross-references, note anchors to their note, rows of a contents or a list of captions to what they list) and the document's title, author, subject, keywords and language, appended as an incremental update (`pdfNav.ts`, UTF-16 strings; jsPDF's own outline only knows page tops and Latin-1). A page range there crops the chosen sheets from the full layout, so paper, zones and page numbers stay the whole document's; the comment list prints only with all pages, and a link whose target page is left out is dropped. The vector page carries `#id` targets (bookmarks, headings, notes) and links, and the contents rows its node view draws, so the print engine makes the jumps; a page cannot hand a browser's print dialog an outline or a range (the dialog asks for the pages, and whether it writes bookmarks is the browser's choice), the desktop app passes `generateDocumentOutline` (tagged PDF always) to `printToPDF` and adds author and subject the same way. PDF/A-2b (raster) and tagged PDF (desktop vector): `docs/architecture/pdfa.md`. Limits: no image-quality choice; a vector range would count the engine's own pages, so none is offered. File ▸ Print opens a preview whose options (range, odd/even, pages per sheet, reverse, grayscale, hidden text) feed the raster print: `docs/architecture/print.md`.

## Validation

`tests/schema-validation.test.ts` guards XML schema conformance and
`tests/package-lint.test.ts` guards package invariants such as relationships, style ids, ranges,
and manifest entries. Run `npm test` for exporter changes and `npm run test:lo` for format I/O.
