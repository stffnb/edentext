# `src/lib/import/`

This directory imports ODF and DOCX into the TipTap schema; `imageFormats.ts` is shared. Password-protected files are decrypted before either importer runs. Opening a file starts from New's per-document settings (`resetDocumentSettings` in `App.svelte`), so what the file leaves out (margins, page format, language, tab step, …) is the default, never the previous document's.

`importLimits.ts` bounds ZIP input to 128 MiB compressed, 10,000 entries, 32 MiB XML parts,
64 MiB media parts, 64 MiB other entries, 256 MiB total expansion, and a 1000:1 ratio before
extraction; it rejects over-budget archives and XML declaring entities. A doctype naming only an external DTD is dropped and the part read — old formula objects carry one — and a part an embedded object points at never fails the document, only its own frame. `tiff.ts` reads a TIFF's first directory itself and refuses more than 40 million pixels, 160 MiB of samples, counts or strips the file cannot hold, and camera raw formats
before it hands the decoder a copy with that one frame; all TIFFs of a file together get 2 billion pixels (`docs/architecture/import-media.md`); unsupported images retain the importer's placeholder path. A cell spans at most 1000 columns or rows (`cellSpan`, for a paste too). The mail-merge data source and the signature check unpack within the same limits.

ODF is parsed directly from `content.xml` and `styles.xml`; the library reader loses
structures the editor needs. Choose the importer from the extension, but retry the other
format after a failed parse so renamed files still open. A file that is no package at all is named by its content first (`fileType.ts`): text, Markdown and HTML open as a new unbound document (`textFormats.ts`), RTF through its own reader (`rtf.ts`) into the result the other two importers return, unbound too (`docs/architecture/text-formats.md`); .doc and PDF get a message with how to convert them. Return unsupported content as
warnings where it can be safely flattened or omitted.

`StyleResolver` resolves named and automatic ODF styles through their parent chains;
`DocxStyles` provides the equivalent DOCX resolution. Keep only values that differ from
the resolved named style as direct formatting. Values equal to LibreOffice-compatible
editor defaults must remain implicit, or each round trip accumulates formatting. A body block's style supplies its keep-with-next, keep-together, widow control, page break before, tab stops and language (the registry's `keepNext`/`keepLines`/`widowControl`/`pageBreakBefore`/`tabStops`, `text.lang`), so the block states only a difference (`breakBefore: 'none'`, `tabStops: 'none'`); a block without a style name (cell, list item, zone) and a heading's keep-with-next carry the resolved value. In ODT the `Heading` class's keep-with-next is not the registry's, which Title and Subtitle inherit and the export writes.

Fit imported content to the editor schema without changing its semantic role: paragraph,
heading, list, table, frame, note, and field paths have separate constraints. A DOCX `GOTOBUTTON`/`MACROBUTTON` without a result shows its instruction's text, a GOTOBUTTON's as a `#target` link (`buttonFieldFromInstr`), and a HYPERLINK field's result is a link. DOCX complex fields nest (`FieldFrame` stack in `convertInline`): a field inside another's instruction adds its result to that instruction and shows nothing, one inside a live node's result adds to that result. A field neither format's importer models becomes a `foreignField` (`isForeignInstr`, `ODF_FIELDS`) where its result is plain text with the same changes, comments, bookmarks and link throughout; otherwise, and when it runs on into the next paragraph, its result stays as the file showed it. One showing nothing is kept empty: an ODF field with `text:display="none"` (a `variable-set` other fields read), a DOCX field without a result (no `w:separate`, an empty one, a `fldSimple` without runs: `TC`, `SET`, `ASK`), never `PRIVATE` (`keepsEmpty`); the DOCX export writes it back as a marker field without a result. Keep ODF and
DOCX behavior aligned unless the formats expose an unavoidable difference.
A heading in a cell, a list or a header/footer carries no style name but renders by its level's `Heading N`,
so a file style of that name is imported even where no top-level block uses it; under any
other style its runs state font, size, weight and slant themselves (`statesLook`). A paragraph in a list or a cell loses its style's name to its effect, in both formats; the ODT export writes the style as its parent for that (and for LibreOffice).
`repairContent.ts` checks the imported body against the schema on open; content it rejects is
refitted and reported as a warning. It is a safety net: an importer still emits valid structure.

Both formats carry western, asian and complex-script text properties side by side. The
**font** is read as a pair: `fontFamily` from the western slot, `fontFamilyAsian` from the
asian one (`style:font-name-asian`, `w:rFonts w:eastAsia`), on every run whatever its script,
each suppressed against its own half of the style chain (`fonts`/`asianFonts`). Size, weight
and slant still come from the set the run's own characters belong to (`scriptProps`,
`ASIAN_SCRIPT_RE`), per ODF text node; DOCX has no asian size or weight, and a run of
complex script takes `w:bCs`, `w:iCs`, `w:szCs` and the `cs` font (`runMarks`). A DOCX chain without `w:sz` is 10pt, as in Word; where a
paragraph mark gives the block another size or font, runs without their own keep the style's
(`keepRunDefault`), since the editor's unmarked text renders the block's; a run whose character style states the key keeps the style's (`charStyleFonts`), and both exports bake block and cell formatting below that style. Runs of several sizes give the block their smallest as its strut, in both formats (`smallestRunStrut`); the mark's own formatting beside text is `markRun` (`import.md`). A paragraph of in-line pictures or shapes only keeps the style's size whatever its mark and runs say, as LibreOffice sets that line (probed: a line shape under 5pt and 24pt, 6.9mm both at 14pt). The default style's asian font is dropped where it is the
western one or the language's Han default (`dropDefaultAsianFont`) — what an export writes back
unasked. The **language** is a pair the same way: `lang` from `fo:language`/`w:val`,
`langAsian` from `style:language-asian`/`w:eastAsia`, each suppressed against its own default
(`BlockDefaults.lang`/`langAsian`); DOCX's `RunProps` keeps them apart (`langEastAsia`) so a
run naming one inherits the other. The document's main language is the asian or complex default where the body is mostly in that script (`mainOfSlots`, `dominantScript`), the other one
`languageOther`; complex-script text reads its language from the complex slot (`scriptProps`, `langBidi`).

Runs are measured against their style with its theme font by name (`themed`), and a run with a character style against what its block is measured against (`BlockDefaults.base`). A western language in the asian slot is dropped (`asianLang`); the main language's own tag is `languageTag` (`exportLanguageOf`).

Symbols: `parseXml` turns every DOCX `w:sym` into a `w:t` with its Unicode character (font and code stay as `IMPORT_NS` attributes), so every reader of a run's text has it; `symbolFontsToMarks` (`utils/symbolFonts.ts`) then does the same for text whose own or block font is a symbol font, in all three importers. A font set only by a named style is not looked up. A `SYMBOL` field shows its character; `w:ptab` is read as a tab, and as the only kind of a paragraph gives it stops at its places (`utils/docxPtab.ts`).

A header/footer zone converts through the body's block converter (`'zone'` kind, a
`zone` ctx flag), so a **text box** anchored in one keeps its PAGE field — what Word's
page-number gallery puts there, on every page of the document.

The `sectionBreak` marker is **ordinal** — the editor counts the blocks carrying it to
index the header/footer sets — and only a paragraph, a heading, a table or an index
carries it (`SECTION_CARRIERS`, the types `pageBreak.ts` gives the attr to). A group opening
with anything else is not modelled as a section at all and its set is dropped with it:
marking a later block would leave two sections on one page, and dropping only the marker
would shift every section after it onto the page setup of the one before.
`tests/corpus/17-sections.docx` (opening with a heading), `18-table-sections.docx` (with a
table) and `19-index-sections.docx` (with an index) hold the shapes that have to keep
working. A section can also **end inside a block-level `w:sdt`**: Word wraps an index in
one and puts the `sectPr` on the control's own last paragraph, where a walk of the body's
children never reaches it (`closingSectPr`). Missing it merges two sections, so the index
keeps the page setup of the section before and opens on its page rather than a new one.

ODF keeps a section's master page on the **first thing on its page**, which for a table is
its own table style and for an index its first body paragraph — both probed against
LibreOffice's own conversion. So `masterPageOf` walks the table family too, and naming a
master is a page break there as it is on a paragraph. The first block's master is the first section's
(`firstBlockMaster`), past the declarations and page-anchored shapes ahead of it (`isPrelude`).

Direct paragraph properties beat the numbering level's: a list item's own `w:ind w:left`
is the list's indent, and a table's `w:tblW w:type="pct"` its width as a share of the
section's text width — the grid is only the columns' weights there, and reading it as a
width collapses a full-width table to a few millimetres.

A DOCX **range marker** (bookmark, comment range) reaches `trackBookmark`/`trackComment`
wherever it sits: a wrapper (revision, move, smart tag, link, simple field) is walked like the
paragraph (`handleInline`), content collapsed to one node or skipped hands its markers on
(`trackRanges`), and one beside table rows or cells moves into the bordering cell paragraph
(`parseXml`), which also unwraps `w:customXml`, `w:dir` and `w:bdo` at every level, an embedding leaving its direction on each run it held (an `IMPORT_NS` marker in the run's `w:rPr`, read by `parseRunProps`). A missed end leaves its range open to the document end; a comment there hides
every later one, as overlapping ranges collapse to the outermost. LibreOffice writes ODF's
`office:annotation-end` beside a deletion, never into the change registry.

An ODF list with `text:continue-numbering="true"` continues the **latest top-level list of
its style**, `text:continue-list` the one with that `xml:id`, unless its first item has a
`text:start-value`; both import as `start`, plus `continueNumbering` where counting on from
the list before gives that start (`keepContinuation`; a list without a start of its own counts from its named style's, there, past a table cut out of it, `liftListTables`, and in DOCX). A later item's `text:start-value` splits the list there (LibreOffice restarts, probed), and so does an item with indents of its own, in both formats: a list has one geometry, the parts count on (`itemPlace`, `StyleResolver.itemIndents`); an automatic level's own `start-value` is the list's `start`. DOCX counts per abstractNum across
numIds; a numId's `w:startOverride` restarts it, while a replaced level's own `w:start` says nothing without one, as in Word. A level without `w:start` starts at 0 (LibreOffice draws "0.", probed); `start: 0` is a real start everywhere (`listStart`). A level's hang and indent step are kept unless exactly the default. Both exports write the link back. An item
opening with a sub-list stays an item without a label, unless that sub-list restarts — our
own export's form of an item's further sub-list, which goes back on the item before.

`utils/shapePresets.json` is generated (`scripts/make-shape-presets.mjs`, MPL-2.0 from LibreOffice): never edit it by hand.

A recorded paragraph mark lands in `revMark` (`docs/architecture/review.md`). A drop cap's recorded change is the `w:pPrChange` of its own framed paragraph (`mergeDropCaps`): its old `w:framePr` becomes `revFormat.old.attrs.dropCap` (none: the change added the cap), and the export writes it back there; a removed cap has no paragraph to carry it in DOCX. A recorded change carries its mark onto line breaks and atoms (picture, formula, field) as onto text; a note anchor takes none and a box is no single character. A deleted DOCX field's instruction is `w:delInstrText`. A deletion region with a `text:insertion` after it, or a `w:del` inside a `w:ins`, is text one author inserted and another struck: it takes both marks. A deletion's registry holds a heading's text as `text:h` and a list item's inside `text:list`/`text:list-item` (LibreOffice's form, probed); both are read. The `w:pPr` properties nobody draws travel as one checked text, `docxParaRaw`, on a block, a note or a paragraph style (`extensions/docxParaRaw.ts`: the list, what an edit drops, their place in the export).

Read `docs/architecture/import.md` before changing parsing, style resolution, default
suppression, image conversion, headers/footers, or format-specific edge cases. Read the
focused architecture document for tables, frames, formulas, formatting, notes, or encryption.

Exercise `npm test` for importer changes; use `npm run test:lo` for format I/O changes. **Shared files** (`shareTarget.ts`): what another app shares with the installed one comes through the service worker and opens as any file; a type `openAccept` gains also goes into the manifest's `share_target` (`docs/architecture/share-target.md`).
