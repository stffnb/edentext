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

The cell is left out of its first row's own flow (`flowCells`, the row's spacer test and its
note anchors), and a cell set to the middle or bottom is not broken: the browser centres it in
a box its spacers would lengthen.

Measured (Chromium, Firefox, WebKit, `checkSpanAcrossPages` in `tests/dom/columnFill.mjs`):
36 lines before the cut in each, none in the gap, the continuation within 2px of the next
row's text, and against LibreOffice's PDF the lines on both pages within 1pt.

## What the break draws

A spacer row inside a span bridges only the row's own columns (`spanReach`): the cells from
above take the others. Its closing and opening lines reach past it over those cells to the
table's edges (`RowSpacer.reach`), as LibreOffice closes the spanning cell at the page foot
and opens it at the next page's top. The spanning cell's box still crosses the gap, so such a
break masks it (`TableBreakBand`): only between the spacer's two lines (`cut`, `end`), which
the spacer draws, not from the page's text end, which drew a second line under the cut.

## Not covered

In a columns section a table is cut by the column plan, not by the page placement; a span
taller than a column is left to the engine there (`docs/architecture/columns-tables.md`).
