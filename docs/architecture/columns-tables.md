# Tables in multi-column sections

Covers how `columnFill.ts`, `columnsFlow.ts`, `tableView.ts` and `editor.css` lay a table out
in a columns section; the section itself is in `docs/architecture/pagination.md`.

## Where a table breaks

Both word processors break a table in columns between its rows, a row taller than a column
inside it (LibreOffice and Word let a row break by default; `keepRows` keeps it whole), the
repeated header rows with the row after them. The engines differ (probed, two columns):

| Engine | A table in columns | A row that fits | A row taller than a column |
|---|---|---|---|
| Chromium | breaks between rows, but a balanced section moved it whole into one column | kept whole (`break-inside: avoid`) | moved to the next column and run past the last one (clipped) |
| Firefox | never broken: moved whole into the next column, the rest clipped | – | – |
| WebKit | breaks rows anywhere, `break-inside: avoid` ignored | split between columns | split |

So the column plan cuts every table itself, in every engine: `measureColumnBlocks` reads a
table as slices of rows (`rowSlices`, spanning the columns at one column's width while it
measures, a row span and the repeated header rows kept with the next row) and `fillColumns`
places them with `rowLead`; `drawPlan` draws each cut as a spacer `<tr data-col-spacer>`
reaching `ROW_LEAD_PX` past the column end, so the next row opens the next column. The open
last fragment of a document gets its table cuts from the plan too.

A row taller than a column has no plan (one slice taller than the column): the section is
left to the engine and marked `data-col-free-rows`, a balanced one too (no height then),
where rows may break, so the tall row starts below the rows before it and runs on into the
next column, as in both word processors. With `avoid` Chromium pushed it to the next column
and past the box's last one. `rowsWithin`, which decides where the flow cuts a table at a
page, opens each column as the plan does (`rowLeadPx`: the spacer's lead and the repeated
header rows, a row fitting to the pixel): it once let rows the plan could not fit stay, so
the fragment went to the engine and a row was pushed past its last column. A row taller than
a column runs on from where it starts there, as the engine breaks it; one that would run past
the last column goes to the next page (WebKit cut it off once a fragment started lower).

A row taller than all the columns of a page cannot be shown in columns: a cut between pages
needs a break in every cell, which the document model has no part for. The flow leaves it
alone in its fragment (`loneRow`; rows a cell spans count as one), and that fragment runs on
in a single column of the section's width (`data-col-lone`). `pageBreaks.ts` walks it like a
table in the body, so its lines break page by page and none is clipped; the columns beside it
stay empty, and what follows it goes on in columns below: the next rows, or, where it is
its table's last, the text or picture after the table. The header rows a table opens with
stay in its fragment, so they stand on the page it starts on. What follows starts on that page
only if its head fits there: for a table the header rows and the row below them, broken over
the columns with a line free at the end of each but the last (`headFitPx`, columnFill.ts, read
by the flow and by `pageBreaks.ts`). Taken as the table's share of the columns, a row too high
for the rest of the page was neither cut nor moved on and ran over the page's edge. Beside
the rest of a long footnote the vector PDF takes its pages' ends in that row as in a table in
the body (`editorSpots`, printNotes.ts); without one the print engine parts it. What the page's
columns hold is told above the notes there (`mostRoom`: a long note's rest shortens a page) and
less the line each column's end may leave free; a row in mid-page may have the next page's room.
The single column comes from `editor.css`: a decoration's `column-count` took the node's own
along when it went. Before the first cut a section's
box is capped at twice the paper's height: Chromium took minutes to balance rows of many
pages.

## Repeated header rows

LibreOffice repeats a table's header rows at the top of every column the table goes on in,
and Word does the same in a section with columns (its Repeat Header Rows acts at every
column break the table crosses, not only at a page's; taken from its documented layout,
not probed here). The plan reserves their height as part of the cut's `rowLead`, and
`drawPlan`'s spacer row gets a copy of each header row after it (`data-col-header`, a widget
out of the rows `tableRowEls` reads, no caret, no pointer), rebuilt when the header changes.
Where the copy leaves no room for the next row the cut is `bare` and nothing is repeated
(LibreOffice repeats it on, page after page).
A part the flow cut off at a page (`joinPrev`, opening its section) repeats the first part's
header rows the same way (`continuationHeads`, copies before its first row; its own
`repeatHeader` is not drawn, `headerRowsOf` reads the copies). They go in a pass of their own
before the plan, which measures them as the first slice's lead: put in with the plan, the
grown fragment read as a spilled one and was left to the engine. A row running on alone takes
them if a line fits below, and `pageBreaks.ts` repeats them on each further page of it
(`repeatedRows`); one that may not break starts its page with them.

Without columns, a header that a page cannot hold with its next row, that row being one that may
not break, or that is itself higher than a page, starts the table on a fresh page in a DOCX
document, as Word does; an ODT document starts it where it stands.

To the reader the parts are one table, and `tableParts.ts` makes them one to the commands:
`onCells` and `onTableParts` run a command on the parts joined (`onWholeTable`) and take its
steps over with the parts left cut. A table command goes through one of them; a toolbar
reads through `wholeState`. Character and paragraph formatting of a table selected whole goes
the same way for the commands named in `FORMATS`. The table's own attributes are the first part's, which
`levelTableParts` gives the others after every edit and undo.
A cell selection lies in one part. Columns selected as such (Select Column, the strip above
the table) carry a mark in `wholeColumnsPlugin`: commands, Copy and Cut take them in every
part, and every part shows them. Where the flow cuts a table between selected cells, they
stay selected in the part of the anchor (`keepCells`). A drag over cells ends at its part.

## Firefox: rows of their own

Firefox never fragments a table in a multi-column box (`tablesWholeInColumns`, a probe:
two rows, the second not fitting, land in one column). There `:root[data-col-table-grid]`
draws a table in a columns section as flex rows (`table`/`tbody` blocks, each `tr` a flex
row), which break between rows and, in a free section, inside one. A cell takes its column's
width `--col-N`, which `tableView.ts` writes beside the `<col>`s. In a table with merged cells
`mergedCellPlaces` (columnsFlow.ts) places each cell by node decoration: its share of the
row in percent, a start margin over the columns a cell from above spans
(`data-col-after-span`), and for a cell spanning rows the height of the rows below it
(`--span-below`), over which a `::after` draws it on with its own borders and fill. Not a
negative margin: in a multi-column box Firefox grows the flex row by the item's overhang
(probed). Such a cell is `contain: size`, its text above the `::after`, so it does not size
its first row; text taller than the rows it spans grows the last of them by a `min-height`
on that row's cells (`spanGrowth`, from the cells' contents, not the grown rows), as
LibreOffice and WebKit do; elsewhere `tableRow.ts` grows that row (`tables.md`).
A grid broke between rows but never inside a grid item, so a tall
row there was clipped.

Collapsed borders draw a shared edge once, the wider winning. The flex rows draw it once
too: a cell drops its top border below another row and its start border after another
cell (`!important` over the cell's own style), so the edge is the border above or before,
whatever its width; a row below a spacer row keeps its top, which closes the cut as
LibreOffice does. Facing borders the commands write alike; where a file gives two widths,
the one above or before is drawn.

## WebKit: stale pushes

WebKit keeps a row's and its lines' push past a column end after a spacer row above has
moved them on, and a cell laid out anew pushes again (probed: re-padding the cells tore the
row once more). `relayoutCells` lays the table out whole instead, by a moment's 1px narrower
width (`table[data-col-relayout]`); a row's height is the sum of its fragments. It runs for
a section only once its node, its decorations or the scale changed (`relayoutChanged`):
measured on a 300-row table in two columns over seven pages, 3 ms a relayout, and every
frame after an update ran it for every section, 22 a key (68 ms) and 7 a caret move;
now 3 a key (11 ms) and none for a caret move.

## The space above a section

A section box is `border-box`: the space above a page break keeps on it is padding, which
`updateDecorations` takes off the plan's room (the box keeps its height), as `reflow` does.
Such a section's top is measured by `offsetTop`, whole px, against a band starting at a
fraction: the check that skips a section mid-move allows a pixel, or one opening a page
with space above was never planned.

## Checks

`tests/dom/columnFill.mjs` `checkColumnTables` (in `tests/dom/run.mjs`): a balanced section
splits its table over both columns with the header kept with the row below, a table paging
over two pages (a row spanning both columns, 1.5pt borders), a row taller than a column
below a cell spanning two rows split, a balanced section with space above, a cell spanning
two one-line rows with eight lines; no row outside its section's box, a header copy at each
column top of a repeating table and its parts on later pages and none elsewhere, the last
spanned row grown (in columns and on the page), and in Firefox each shared edge as wide as its border; then Enter and a letter
in a cell of the paging table, and the same again.

## A list cut at a page end

A list longer than its page is cut like a paragraph or table, before the line the page's columns
have no room for (`splitListInBlock`, the fill of `columnFill.ts` over a list's lines): between two
items, two paragraphs of one, or in one. Each level the cut goes through opens its part with
`joinPrev` (`bulletList`/`orderedList` > `listItem` > `paragraph`), and `joinParts.ts` joins them again
for the flow, the files, text export and undo's text comparison. `listStarts` counts a part on from the part before; the rest of an
item (`data-item-rest`) counts nothing and shows no label. `listParts.ts` joins the parts an edit
reaches before a list command, a sort, or Enter, Backspace or Delete at the cut; the flow cuts again.
Backspace and Delete where a page end parts paragraphs join the sections first in the same way
(`sectionsJoined`), and an Enter in a paragraph's rest leaves the block below it unmarked.
In a shared session nothing is joined, as it would write the rest of the section anew under the other
person's edits: Enter splits a part, and a key at a rest's start acts at the end of the part before.
A copy or drag takes the parts of paragraphs, lists and tables, and of the section, as one
(`wholeCopy`), or a paragraph copied over a page end arrived in two.
