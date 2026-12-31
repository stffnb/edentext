# A cell spanning rows across a page break

Covers how `pageBreaks.ts` breaks a cell that spans rows where a page cut falls between
those rows; the table break itself is in `docs/architecture/pagination.md` (Tables across
page breaks), the span's growth in `docs/architecture/tables.md`.

## Where its text breaks

Rows a cell spans move as one while they fit a page (`rowSpanGroups`). A span taller than
a page breaks between its rows, the spacer row inside the span (`spacersInSpans`). The
spanning cell is one box in the browser's table, so its text ran on through the spacer
row, into the page gap. LibreOffice and Word break it with the rows (probed: a cell spanning
60 one-line rows, 80 one-line paragraphs; LibreOffice keeps 36 lines beside the 35 rows on
the first page and sets line 37 level with row 36 at the next page's top; the last row grows
by what is left over).

So the cell's text is a flow of its own (`spanStart`/`spanEnd` on its leaves): `walkTableBody`
walks it after the last row it spans, measured from its first row's top, and the placement
takes it after those rows are placed. It starts at the first row's shift and breaks where the
rows do (`spanCuts`): on each page a cut falls on, its text ends above the cell's bottom
padding at the foot of the last of its rows there, and the next line goes to the next page's
content start, under a repeated header as a cell of a broken row does. A paragraph crossing
several cuts splits at each. A page one of its rows breaks over has no cut: the cell runs on
to the page's end beside it. The main flow then goes on from the last row, as the text's
spacers lengthen only the cell. `tableRow.ts` grows the last row by what the text then needs
(`measureSpans` reads the cell's content with its spacers against the rows and spacer rows).
Each row counts with the height it is set to (`minRowPx`) or its cells need, a spacer row with
its set height: what the sum misses, Chromium and Firefox share out over all rows, which drew
rows 0.3px too high and put the page's text above its opening line. The grown row (`data-grown`)
is watched, as such a share leaves the cell's own box as high as before. It flows like a row
taller than a page, or it moved to the next page whole and left the rest of this one empty.

The cell is left out of its first row's own flow (`flowCells`, the row's spacer test and its
note anchors).

A cell set to the middle or bottom breaks the same way. LibreOffice aligns it within its part
on the first page and runs the rest on from the next page's top (probed: 20 lines in a span
whose first page holds 48 rows start 205pt below its top centred, 410pt set down; 80 lines
move down by half or all of the 3.2pt left below the 36th line; the 44 lines after the cut
sit where a top-aligned cell's do). So its leaves are measured as if at the top (`alignAtTop`,
shared with a broken row's cells) and the placement sets a lead (`cellAlign`, `pb-cell-top`)
of the room between what fits on that page (`fitEnd`) and the cut, or the foot of its last
row where no page cuts it. Left to CSS, the browser centred it in the box its spacers
lengthened, its text running through the gap.

Measured (Chromium, Firefox, WebKit, `checkSpanAcrossPages` in `tests/dom/columnFill.mjs`):
36 lines before the cut in each, none in the gap, the continuation within 2px of the next
row's text, and against LibreOffice's PDF the lines on both pages within 1pt; centred or set
down, the 20 lines within 1px of LibreOffice's place (WebKit fits a row more, its part a row
taller), the 80 aligned in the room below their 36th line. Chromium draws a 0.5pt line 1px
wide, so its one-line rows are 0.3px taller than LibreOffice's and that room is 15px, not 4.

A cell takes the spacer rows in by a decoration that sets its `rowspan`. Taken off again (the rows fit
a page once more), ProseMirror removes the attribute, the model's own with it, and the table fell apart:
`restoreSpans` gives it back in each view, after a composition where one is open (`checkSpanKept`).

The last row's growth holds the breaks in the cell's text, and what stands below it is placed by that
row. So a pass over a cut span has the rows measured at its start and again once its spacers are in
(`growRows`), not in some later frame: the next pass reads them settled. Read a frame late, the rows
below ran up to 12 lines past the page's end, with no pass to follow (`checkTallSpan`).
A grown row is as high as set, so the breaks in its other cells add nothing to it: counted as well,
a long neighbour in the last row put the rows below into the gap or a page too far.

## In the vector PDF

The print page has no spacers, so a page that ends in the grown row is found by its bands, as in a row
set higher than a page (`TALL_ROW` in `export/printNotes.ts`): `partRow` cuts row and cell there, each
part as high as the page shows it. With only the cell's spacer known, no row stood for the place, and the
table moved to the next page whole. A row grown on one page takes its drawn height over, as the print
engine would share the excess out over all rows (`checkTallSpanPdf`).

## Footnotes

A page holds its notes at the foot, so what moves as one fits a page only with the notes anchored
in it (`noteRoom`): a span group, a table kept whole or with the next block, a row that may not
break. Without them, 50 one-line rows with six notes stayed together and lay over the notes.
A spanning cell's text is placed after its rows, too late for them to end above the notes in it:
such a note counts beside those rows in the next placement (`RowNote`, `beside`), as one in a later
cell of a broken row does (`docs/architecture/notes.md`). `checkNotesBelowRows` in
`tests/dom/columnFill.mjs` checks both.

## Turned text

A cell of turned text (`data-text-flow`) is no flow of lines down the page, so no walk enters it
(`flowCells`, `spanEnds`); a row of nothing else is one leaf at its top. The placement reads the
cell's part on each page (`turnedParts`) and the text stands whole in the first one it fits, else
in the tallest (`turnedParts.ts`, measured on a copy), its lines as long as that part, `btLr` up
from its foot (`--row-part`, `--row-lead`). LibreOffice always takes the first part, where a
few px hide the text. In a row without a height turned text is never longer than a page. Firefox
gives the block no auto margin and gets it moved up instead (`--row-rest`). The engine of the
vector PDF cuts no turned cell: `boxTurned` (`printLooks.ts`) puts the text in a turned box of the
part's height in a level cell.

## A row set higher than a page

A height set is a length on paper: such a row (`boxTall`, `rowBox`) goes on over the page's end past its
cells' text and grows by what it crosses between the pages (`--row-gap`, in the row's `height`), as a
cell's own spacers lengthen it; LibreOffice puts what follows at the same place. The mask closes and opens
it at each cut. `checkTallRow` in `tests/dom/columnFill.mjs`. The vector PDF parts it at the same places
(`tallParts`, read from the mask), each part set to the height it has on the page and a page's last one cut
to the room its lines leave (`checkVectorSpans`). A repeated header
stands above every part, over the row, which grows by its height; where no cell's text goes on, a widget
of no height in one of the row's cells draws it (`restHeads`, `data-rest-head`). The raster PDF takes the
page as it is, turned text in a later part included (`turnedText.ts`, `checkRasterTurned`).

## What the break draws

A spacer row inside a span bridges only the row's own columns (`spanReach`), one cell for each
run of them between the cells from above, which take the others. The first cell draws the
closing and opening lines, past its own edges to the table's (`RowSpacer.reach`), as
LibreOffice closes the spanning cell at the page foot and opens it at the next page's top. The
spanning cell's box still crosses the gap: the spacer covers it between its two lines, in the
table itself, so the cover sits on the drawn rows to the pixel. The mask over the page
(`TableBreakBand`) goes by the pass's own numbers and hid the closing line; it stays for breaks
inside cells. `checkSpanLines` in `tests/dom/columnFill.mjs` checks lines, cover and row heights.

## The vector PDF

The print page ends each table where the page does and goes on in a second one (`putFoot`,
`export/printNotes.ts`). A cell spanning that place is parted first (`partSpans`): its `rowspan`
ends at the cut, and the row below takes a cell with the rest of it in the same grid column, the
text from the editor's own spacer on, set to the top. Cut inside a row, that row's own cells are
parted (`partRow`) and the cells beside them take both halves in, then part as above. Turned text
moves whole to the part the page shows it in. Every part draws its lines at the cut, as the page
does. `checkVectorSpans` in `tests/dom/rasterPdf.mjs` checks page, column, shading and lines.

## Not covered

In a columns section a table is cut by the column plan, not by the page placement; a span
taller than a column is left to the engine there (`docs/architecture/columns-tables.md`).
