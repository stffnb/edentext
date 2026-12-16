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
left to the engine and marked `data-col-free-rows`, where rows may break, so the tall row
starts below the rows before it and runs on into the next column, as in both word
processors. With `avoid` Chromium pushed it to the next column and past the box's last one.

## Firefox: rows of their own

Firefox never fragments a table in a multi-column box (`tablesWholeInColumns`, a probe:
two rows, the second not fitting, land in one column). There `:root[data-col-table-grid]`
draws a table in a columns section by rows of its own, which do break:

- **flex rows** (`table`/`tbody` blocks, each `tr` a flex row, each cell `flex-basis` its
  column's width `--col-N`, which `tableView.ts` writes beside the `<col>`s). Flex rows also
  break inside, so a row taller than a column splits as above.
- **a grid** for a table with a cell spanning rows or columns (`--col-tracks`, `grid-column`
  / `grid-row: span N` from the `colspan`/`rowspan` attributes up to 6, rows
  `display: contents`). Firefox breaks a grid between its rows but never inside a grid item,
  so there a row taller than a column is still clipped.

A cell overlaps the one above and before by 1px, as collapsed borders would; `rowRects`
measures a row off its own box, or a grid row off a cell spanning only it, less that pixel.
The spacer row's cell carries its height too, since a grid row has no box.

## WebKit: stale pushes

WebKit keeps a row's and its lines' push past a column end after a spacer row above has
moved them on, and a cell laid out anew pushes again (probed: re-padding the cells tore the
row once more). `relayoutCells` (each frame after an update and after the decorations
change) lays the table out whole instead, by a moment's 1px narrower width
(`table[data-col-relayout]`); a row's height is the sum of its fragments.

## The space above a section

A section box is `border-box`: the space above a page break keeps on it is padding, which
`updateDecorations` takes off the plan's room (the box keeps its height), as `reflow` does.

## Checks

`tests/dom/columnFill.mjs` `checkColumnTables` (in `tests/dom/run.mjs`): a balanced section
splits its table over both columns with the header kept with the row below, a table paging
over two pages (with a row spanning both columns, Firefox's grid), a row taller than a
column split, no row outside its section's box; then Enter and a letter in a cell of the
paging table, and the same again.

Not checked: the repeated header row at a column top (LibreOffice repeats it there, the
editor repeats it only at a page top); a row span inside a Firefox grid taller than a column.
