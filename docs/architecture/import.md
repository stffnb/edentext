# Import

`odt.ts` and `styleResolver.ts` import ODF; `docx.ts` and `docxStyles.ts` import DOCX; `imageFormats.ts` is shared. Password-protected files are decrypted before format dispatch. See `frames.md`, `tables.md`, `formatting.md`, `formulas.md`, `notes.md`, and `styles.md` for feature-specific contracts.

## Dispatch and degradation

Choose the importer from the extension, then retry the other format after a failed parse so renamed files still open. ODF reads `content.xml` and `styles.xml` directly: generic readers lose structures such as cell blocks, row heights, and list formats. Unsupported content should be flattened or omitted only where it remains safe, with one actionable warning per kind.

Pictures, metafiles (TIFF, EMF, WMF) and embedded fonts: see `import-media.md`.

## Style resolution and defaults

`StyleResolver` and `DocxStyles` resolve named styles, automatic styles, parent chains, default
styles, fonts, list levels, table properties, and page geometry. Keep named file styles separate
from automatic styles and direct node/run properties. A **paragraph** style naming no parent sits
on `Standard`, Writer's default paragraph style, not on the family `style:default-style` below it:
LibreOffice writes a text box's paragraphs on such a style and keeps its own UI locale on the
family default, so resolving past `Standard` gave every box paragraph that locale as direct
formatting — and every run in it the document's own. A paragraph without a style name is in `Standard` too, except in a frame, a drawing or a note (`nameBareParagraphs`, probed). The sheet always carries the file's default style (`collectStyleSheet`): a block outside the body names none and is measured against it, and a file defining no `Standard` gets the `style:default-style` alone there, or a list item took the editor's font.

For each block and run, build a resolved-style yardstick first. Retain direct formatting only
when it differs from that style or from a compatible editor default. This prevents export-import
cycles from accumulating attributes and requires editor defaults to track LibreOffice behavior:
body font and size, heading values, zero paragraph spacing, list margins, and base colours.

The yardstick depends on where content can carry a named style. Top-level body blocks use their
named style; cell and text-box paragraphs use the default paragraph style; headings retain their
level fallback. List items and cells need their resolved formatting rather than a style name.
Direct vertical spacing remains where CSS or schema rules override the inherited equivalent.

Resolve percentage sizes against the inherited size. Preserve complex-script font and size on
the affected runs. Suppress underline or strike only when its shape and colour match the resolved
style. Language is direct formatting only when it differs from the surrounding paragraph or
document language.

The block's `fontSize` is every line's CSS strut, while both word processors set a line with text
by its runs: runs agreeing on a size give it theirs, runs and fields of several sizes their smallest
(`smallestRunStrut`, both formats; probed: a 12pt mark over 12pt and 10pt runs sets a 10pt-only
line 4.2mm, not 5.0mm), runs and fields at the paragraph's own size keeping it as a mark. A block
without text keeps the mark's size; beside text the mark's own formatting is `markRun` (`utils/markRun.ts`,
ODF `loext:marker-style-name` under `ApplyParagraphMarkFormatToEmptyLineAtEndOfParagraph`), which sets a line holding only
the mark, after a closing break, in both products (probed: 36pt mark under 10pt text, 31.75pt lower); a smaller mark there is the strut. Only a mark formatted itself (DOCX `w:pPr/w:rPr`, a marker style) or closing a break gets one, else each resized paragraph would export a marker style.

## ODF compatibility

ODF paragraph vertical margins resolve as a pair: when a style names one side, the other may
come from the default style rather than its parent. Preserve that rule when resolving and when
deciding whether an imported value is direct formatting. Contextual spacing becomes an explicit
zero where the editor has no equivalent mode.
DOCX automatic spacing (`w:beforeAutospacing`/`w:afterAutospacing`, Word's HTML spacing)
is 14pt in place of the twips (`readSpacing`); it is an explicit zero above the body's first
paragraph and between two numbered paragraphs (`applyAutoSpacing`), as LibreOffice lays such
a file out (probed on a 212-page manual: list items line-tight, 14pt around the list, none
above the cover title; its first or last paragraph in a table cell is not probed yet). Under `w:doNotUseHTMLParagraphAutoSpacing` it is a fixed 5pt above and 10pt below, everywhere, and the document adds its spacings (`storage/spacingModel.ts`).

A replaced level's own start counts only in a file of this editor (`ownFile`: EdenText up to 0.18 wrote no `w:startOverride`). Alignment tabs (`docxPtab.ts`) become stops, or a line break. A DOCX level's number format the editor lacks (`ordinal`, `ideographZodiac`) counts 1, 2, 3; it, `w:lvlRestart`
(a level counting on over the one above, in lists by `listStarts`, in headings by `countHeading`; an ODT states the numbers), a centred `w:lvlJc` (drawn as `data-marker-align="center"`) and `w:legacy` ride to the next DOCX (`utils/docxLevel.ts`) until the user picks a type (the level's tab stops stay).
Named list styles apply to the outer list; their levels determine bullet or number kind. Import
the definition into the style registry instead of flattening it. A list item's own heading is
chapter numbering, not a nested heading; a following heading remains nested content. Manual
page breaks apply to list paragraphs but not table-cell paragraphs. With `TabOverSpacing` on and
`TabOverMargin` off, LibreOffice shows no space above a `fo:break-before` but at a section start:
the document's `spacingAtPageStart: 'sections'` (`storage/spacingModel.ts`), the value stays.

Master-page changes open document sections. The first block's master is the first section's (`firstBlockMaster`), past what `isPrelude` names; where it hands over, the successor's layout is the document's page setup and its own the first page's (`marginsFirst`, `distancesFirst`, held with `layout.hfFrames`). Read page setup, headers, footers, edge distances,
first-page and left/right variants from the governing master, and calculate content width per
section. A section whose distances match the first page layout's inherits them, so the document
carries them once any section has a zone, not only the first: a manual whose title page has
no footer otherwise set every later footer at the 1.25cm default, 8.5mm low. An explicit empty master-page name means no change. A left/right master pair represents
mirrored layout; distinguish it from a first-page hand-over. Naming the current master again
opens a new section only where that restarts something — a hand-over to a successor, or a
`page-usage` side demand — which is how a book reopens Chapter Intro for every chapter.
A master with `style:header-first` but no `style:footer-first` (or the reverse) shows the running
footer on page one: LibreOffice shares each zone with the first page separately (probed, 4-line first
header under a 2-line footer: 44 lines on page 1, 45 when the footer was read as blank). DOCX `titlePg`
without a first reference is a blank zone in both word processors.

A negative left or right indent sets a paragraph out into the margin (a page-wide picture's) and is kept, in a table cell too, where LibreOffice runs the line past the cell's padding and edge by it and widens it as much (probed, fixed and autofit tables, both formats).

Header/footer body reach is the rendered zone height plus applicable gap, respecting dynamic
spacing, wrapped content, and internal paragraph spacing. A trailing zone margin does not add
to the reach. Both importers convert a zone with the body's block converter under a `'zone'`
kind: its lists, tables, text boxes and frames keep their structure, page fields become live
atoms anywhere in it (cells and boxes too), other fields keep their cached result, and notes,
comments and revisions are left out. A zone paragraph carries no style name and bakes its
Header/Footer style in, as a cell paragraph does, measured against the default style's text half, which the sheet draws it in. A frame's x measured from the page edge is
kept against the text column, which is how both exporters write it back.

## DOCX compatibility

Use the default paragraph style and named style chain as the DOCX yardstick. Word's `Normal` maps
to the registry default even if its display name differs. A file without `w:rPrDefault` or
`w:pPrDefault` gets Word's: 12pt Aptos (or the theme's font), 8pt after and lines of 278/240;
empty ones are the format's, 10pt and no spacing. A section without `w:pgSz` or `w:pgMar` is Letter with inch margins, as Word sets it.
A `w:pStyle` the file does not define counts as none (`namedStyleOf`). A heading is known by its style's `w:name` before its id (`headingStyleLevel`), or by its outline level. WPS repeats the chapter numbering's `w:numPr` on every heading paragraph; that
stays chapter numbering, and where the heading style carries none, the first heading of a level
supplies it. Chapter numbering takes every list format, the CJK ones included. A heading becomes a
list item only when the list is its own: a `w:numPr` naming another numbering than its style's,
or, where the style has none, a bullet, a list level a body paragraph also uses (`bodyNumLevels`)
or a plain list (`hybridMultilevel`/`singleLevel`, its level naming no `w:pStyle`; chapter
numbering is `multilevel`), its heading style's spacing unrestated. In ODF, a `text:list` around
headings is chapter numbering when it is the outline style, the list the heading's named style
carries, or unnamed (`isChapterList`). LibreOffice's bullet on a heading puts the list on the
automatic style alone, and that heading stays a heading in the item.

DOCX has no further paragraph of a list item. LibreOffice and this editor write one with
`w:numId="0"`, indented to the item's text; other producers indent it alone. A paragraph whose
left indent meets an open level's text start (±10 twips, no hang) and that has no number joins that
level's last item (`continuedLevel`); from the first two only with `w:ilvl` and numId 0, since both write other
paragraphs there plainly, this editor a number turned off without `w:ilvl` (`furtherMarked`).

A nonzero `w:beforeLines`/`w:afterLines` wins over `w:before`/`w:after`, as in Word, at 12pt a
line. LibreOffice keeps the twips when both are written, which WPS does (`w:after="0"
w:afterLines="100"`), so there the editor follows Word, not LibreOffice.
A `wrapNone` picture aligned in the column (`wp:align` against `margin`/`column`), or an ODF
`run-through` one by `style:horizontal-pos` against its paragraph or `page-content`, becomes
the x that alignment gives, since nothing floats a run-through frame to a side.
An ODF frame aligned `left`/`top` against the `page` is offset 0 from the page's corner
(`wrapFromPage`), how a header carries a cover picture filling the first sheet.
A `wp:align` on `positionV` against the `page` or the text area (`margin`) becomes the y it
gives there — top, centre or bottom — which is where Word's picture watermark sits; ODF's
`style:vertical-pos` `middle`/`bottom` against `page`/`page-content` reads the same way.
A VML shape out of the line (`position:absolute`, `mso-position-*`, `w10:wrap`, a negative
`z-index` behind the text) is read as the `wp:anchor` DrawingML writes for it (`vmlAnchor`),
so both forms go through `anchorWrap`; without it the shape stood in the line. Colours read through `vmlColor` (named, `#rgb`, `#00f [12]`; probed).
Read: rect/oval/roundrect, line/polyline/curve, group, a v:shape's path or its v:shapetype's (o:spt 1–3 and 202 as boxes, 20/32 as lines); arcs and `@` formula paths warn.

Resolve table borders, conditional table-style areas, cell margins and `w:vAlign` before baking them into cells, because
the editor registry does not retain file table styles. Honor compatibility mode when interpreting
table indentation and page-top spacing (probed, and measured in Word's own PDFs: 24pt gone after a `w:br` in modes 14 and 15 and
under `pageBreakBefore` in 15, kept at a section start): a `w:br` page break drops the next block's space above; `pageBreakBefore` drops it from compatibility mode 15 on, but never for the document's first
block or a section opener. A grid column without a width takes its cells' `w:tcW` (`gridWeights`). The first becomes an explicit 0, the second `spacingAtPageStart: 'sections'`. Grid columns a row leaves without a cell (`w:gridBefore`/`w:gridAfter`) become an empty borderless
cell. A floating table becomes the text-box representation the schema supports.
Resolve theme colours and the theme minor body font before falling back to editor defaults.

Resolve linked numbering through numbering styles; otherwise a list may silently lose its level
definitions. Read section properties per section, including bidi layout, odd/even zones,
page-number format, columns, and header/footer references. A missing reference can mean Word's
link-to-previous behavior, while a present empty part deliberately clears the zone. Border, line numbers (`w:lnNumType` without `w:restart` is per page, `w:start` one less than the first number) and `w:bidi` come from the first section, a later one keeps what differs; a continuous columns region differing in them, its margins, zone distances, number format, vertical alignment or carried properties opens a section (`goesOnSetUp`). ODT reads the same from the master page's layout (the successor's where it hands over) and, for line numbers, from the section's paragraphs (`sectionLineNumbering`); `StyleResolver.sectionRtl` is what a paragraph naming no direction runs in.

## Feature mapping

A DOCX paragraph frame (`w:framePr`, not a drop cap's) is kept as the block's `framePr` (`paragraphFrame.ts`), CT_FramePr's attributes verbatim, and written back on the drop cap's `DCAP` path; Enter carries it on, as consecutive paragraphs with one frame share it in Word. A paragraph style's frame is that style's own (`ParaProps.framePr`, inherited along `w:basedOn`, written back into its `w:pPr`); a block without a style name (cell, list item, zone) carries its chain's instead. A recorded format change keeps its old frame (`revFormat`), a text box's paragraphs theirs. A header or footer draws it where the frame stands (`framePlacement`, decorations from the zone's page, `HeaderFooterLayer.svelte`'s `--hf-page-*`): a float beside the text from its x (no `w`: from x to the column's end) or against its edge, a line of its own for `notBeside`/`none`, over the text for `through` or a frame placed from the page or margin after text (no `vAnchor` is the margin, as LibreOffice reads it); a continuation (the same attributes) stacks under it and shares its one height, and frames that follow each other lie over the text at their places, a spacer on each side keeping it clear, as a float never stands above one before it (`fitFrames` measures both; a page's copy ends with its sheet, `cutZoneFrames`), `hSpace`/`vSpace` are its distance, and its foot below the zone's text does not make the zone taller (`fitFrameOverhang`; probed: LibreOffice starts the body under the address, the logo reaching past it), while a frame placed from the margin keeps the height it has in the flow (`frameRoom`; probed: from the text or the page it does not). The body, a cell, a list or a text box keeps the paragraph in the flow: a floated block would need pagination to split around it. ODT has no paragraph frame, so it keeps text and picture only.
Map paragraphs, headings, lists, tables, inline content, fields, and frames to their semantic
editor nodes. Keep fields' cached values where the editor cannot recalculate them. An index
keeps its cached rows (text, level from the row's entry style, page numbers after the last
tab) as its entries: both word processors show those until the reader updates it. A DOCX
`GOTOBUTTON`/`MACROBUTTON` shows text from its instruction and is often written without a
result, so that text is kept where no result is: a GOTOBUTTON's as an internal `#target`
link, a MACROBUTTON's as plain text. LibreOffice 26.2 keeps MACROBUTTON's text (as
`text:execute-macro`, which the ODT importer reads as text) but drops a result-less
GOTOBUTTON's; the editor goes further, since its link writes back in both formats. Text boxes,
shapes, charts, formulas, bookmarks, cross-references, ruby, bibliography, revisions, notes,
and placeholders have focused mappings in their architecture documents.

Page-anchored frames are out of flow and require page-relative positioning. Floating frames
without free-position support collapse to the nearest supported wrap mode. A chart is an SVG
picture that keeps the chart's own parts for a save in its format (`charts.md`); one it cannot
draw is a placeholder under `chartsReplaced` (DOCX) or its replacement picture (ODT). Ink, a 3D model and Office 2016's charts (`cx:chart`) are the picture Word saves in their `mc:Fallback`.
Unknown hyperlinks flatten only with warnings.
A `w:altChunk` (an HTML, RTF or DOCX part standing in for its content) is not read, in body,
cell, zone or note, and reported as `embeddedPartsRemoved`.

Known limits of fields kept as a `foreignField` (one atom, one set of marks): a DOCX field
whose result runs differ in formatting is that one atom only where the runs share their
changes, comments, bookmarks and link (`FIELD_FRAME_MARKS`), and then wears the **first
run's** formatting throughout — bold on one word of a cached result is lost; its own format's
export writes the result back in that one look. A field holding another in its instruction
(an `IF` over a `MERGEFIELD`) stays **flattened text**: its result shows, but the outer
instruction is not kept, so the field is gone after a save. Both would need a field node with
inline content of its own. An embedded or linked object of any program — DOCX `w:object` (in a run or either `mc:AlternateContent`
branch), a `w:pict` beside an `o:OLEObject`, an ODF `draw:object`/`draw:object-ole` that is
no formula or readable chart — comes in as its preview picture at its place and size, or a
placeholder of the object's size without one, with the `objectsAsPictures` warning: no part
is kept for re-export, so a save writes the picture only; the carrier charts use (`charts.md`)
would hold them too. An `Equation.3` object stays its picture.

**Live collections in jsdom.** Every `length` read of an `HTMLCollection` scans the whole
collection there (a named-property lookup), so `Array.from`/`for…of` over one is quadratic in
the tests while browsers stay linear. A walk over a whole part copies it once (`list`, or
`querySelectorAll`) and child lookups go by sibling (`fc`, `firstChild`); probed, a 4 MB
`document.xml` took over 20 minutes under Vitest and 0.7 s in Chromium.

## Verification

`tests/roundtrip.test.ts` covers editor export-import. `tests/lo-roundtrip.test.ts` adds a
LibreOffice re-save leg. Run `npm test` for importer changes and `npm run test:lo` for format I/O.

## Frames in a figure paragraph (ODT)

- A `draw:text-box` frame whose styles name no `fo:padding` has none: LibreOffice's own "Frame"
  style writes its 0.15cm out, a document's own frame style often does not (probed: a caption
  293px wide stands on one line in a 302px frame, starting at the frame's edge).
- A `draw:text-box` frame naming no style is in LibreOffice's `Frame` (probed: 0.2cm margins,
  0.15cm padding, hairline border, with or without `settings.xml`); a file that does not define
  `Frame` gets the built-in one (`LO_FRAME_STYLE`, `styleResolver.ts`). An as-character frame's
  margins (any kind, `asCharGap`) are its `wrapDist`: LibreOffice widens and heightens its place in the line by them.
- A picture alone in a paragraph *inside* an as-character box is an image line too
  (`imageLinePlugin` descends into a textblock that holds a box); unmarked, a picture as wide as
  the box wrapped the caret shim onto a line of its own, 47px on a figure box.
