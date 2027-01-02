# Editing whole tables

Covers `tableJoin.ts` (split, join, the keys beside a table), `tableConvert.ts` (text to
table and back) and the multi-line inserts of `tableInsert.ts`. The table extensions
themselves are in `docs/architecture/tables.md`.

## Split and page break

- **Split Table** (`splitTable`, Ctrl/Cmd+Shift+Enter, Word's key; Table Layout ▸ Merge, the
  floating toolbar's More menu, the context menu, the command search) splits above the first
  row of the selection: the rows above stay the table, the rest become a second table with
  the same attrs, an empty paragraph between them takes the caret. The lower part gives up
  what only a table's start carries (`sectionBreak`, `repeatHeader`). In the first row it
  only opens a paragraph above the table, as Word does. Refused where a merged cell spans
  the line (`crossed`, `tableReorder.ts`).
- **Ctrl/Cmd+Enter in a table** is `insertPageBreak`, which in a table runs
  `splitTable({ pageBreak: true })`: the same split, the lower table carrying
  `breakBefore: 'page'`. Word puts a paragraph holding the break between the two parts,
  so its second part opens the next page; a table's own `breakBefore` is our nearest form
  and both formats carry it (ODF `fo:break-before` on the table, DOCX `w:pageBreakBefore`
  on its first paragraph). In the first row the break lands on the table itself, below the
  new paragraph. Only a table at the body's top level takes a break: in a cell, a frame or
  a columns section both formats drop one (`pageBreak.ts`), so the key does nothing there.
  Split Table still works at any depth.

## Joining and the gap between tables

- Delete or Backspace in the **empty paragraph between two tables** joins them when their
  column counts (`TableMap.width`) agree, as Word does: the lower table's rows follow the
  upper's, the upper's attrs win, its header cells turn body cells (only a first row may be
  a header). The caret goes to the seam on the side the key came from. With different
  counts nothing happens: that paragraph is the only place to type between them.
- **Two tables touching** (an ODT file, a drag of the move handle) are never a dead end:
  Enter at the very start of the lower table's first cell opens a paragraph between them,
  as it does at the document start (`trailingNode.ts`; also after an index).

## Backspace and Delete beside a table or an index

- Backspace at the start of a paragraph after a table, or Delete at the end of one before
  it, does **nothing** when the paragraph has text: Word never deletes a table from beside
  it, and a second press used to take the table whole. An empty paragraph there is deleted
  as before and the caret goes into the table.
- Beside an **index** (`tableOfContents`) the first press selects it and the second deletes
  the selection, so it is never lost by one key. An empty paragraph there is deleted and the
  index selected, which is ProseMirror's own behaviour.
- A table selected whole (the move handle) is not replaced by typing.

## Up and Down through a table

`tableSteps.ts` takes Up and Down where they enter, leave or move within a table: the caret
goes to the cell drawn at its column (merged, nested and mirrored tables alike), on the line
facing it, as in both word processors; the browsers and prosemirror-tables go to a cell's or
line's start. The column a run of presses began in is held over shorter and empty lines and
ends with any other key, click or change. Chromium and WebKit also stop before a frame at a
paragraph's start and lose the column there, so a step into or out of a paragraph holding a
frame out of the line is made here too (not in Firefox). All other steps stay the browser's.
A picture in the line is part of its line, not one above it. Turned text is left by one
press; its characters are walked with Left and Right.

## Shift+arrows across a table

Shift+Up/Down/Left/Right from outside a table moves the head **past the whole table**
(`extendPast`), so the text before it stays selected; prosemirror-tables would turn a text
selection reaching a cell's start into one cell's selection, or, extending in a cell, into
a cell selection without the text before. A selection starting inside the table keeps
prosemirror-tables' cell selection; at the table's first or last row selected cells stay.
The head keeps the run's column, past a frame out of the line too (`extendStep`).

## Several rows or columns

Insert Above/Below/Left/Right inserts as many rows (columns) as the selection spans, as
both word processors do (`insertLines`): each insert lands beside the same band, so all of
them copy its formatting (`inheritingInsert`). A bare caret inserts one, and so does a table
selected whole by its move handle: that selects the table as an object, not every line of it,
and it stays selected. Else the caret goes into the first new line, in the column (row) it was
in, as in Word; Tab past the last cell goes to the new row's first cell.

Lines set on the cells keep standing around the table (`resetOuterLines`, `tableEdges.ts`):
inserting, deleting, merging, splitting, joining, moving and pasting cells give the outermost cells the outer line
and those now inside the inner one. A line on one side alone is no outer line and stays put.

## Convert text to table and table to text

`textToTable(separator, columns)` and `tableToText(separator)`, separator tab, semicolon,
comma or paragraph, chosen in `TableConvertDialog.svelte` (opened by event,
`openTableConvert`; Insert ▸ Table's panel, Table Layout ▸ Data, the context menu).
- Text to table takes the textblocks of the selection's block range: each one a row cut at
  the separator (its marks kept, the separator dropped, short rows padded with empty cells),
  or with `paragraph` each block a cell, `columns` to a row. Refused where a table cannot go
  (a list item) or the range holds anything but textblocks.
- Table to text makes each row a paragraph, its cells' first blocks joined by the separator;
  a cell's later paragraphs and nested blocks stay blocks of their own, as in Word.
- Pasted plain text with tabs stays text: neither word processor converts a paste by itself.

## Recorded changes

Split, join and both conversions are rebuilds (`REBUILDING`, `trackChanges.ts`): they pass
unrecorded, like merging cells and sorting. Inserted rows and columns are recorded as before,
each one. Ctrl+Enter's page break rides the split and is not recorded either.

## Keys inside a table

- **Backspace** over whole rows or columns (a cell selection that `cutPart` reads as rows or
  columns, `tableClipboard.ts`) deletes them, as in both word processors, recorded as the
  row/column delete is; **Delete** empties them, and over every cell takes the table
  (TipTap's own rule, as LibreOffice does). A cell range only empties, either key.
- **Ctrl/Cmd+A** steps as LibreOffice does (`selectAllStep`, `tableReorder.ts`): the cell's
  text, then the table (selected whole, as by its move handle), then the document; an empty
  cell goes to the table at once. Word selects the document at once.
- **A tab character** in a cell, where Tab moves on: `tabCharacter`, Word's Ctrl+Tab
  (Option+Tab on a Mac). A browser off the Mac keeps Ctrl+Tab for its tabs, so there the
  key works in the desktop app only, and the context menu's Insert ▸ Tab character serves.

## Diagonal lines

A cell's `diagonalDown` (top left to bottom right) and `diagonalUp` attrs take a side's
canonical `'<W>pt <line> #RRGGBB'`, null for none (`tableCellBorders.ts`). The cell draws
them as one SVG background stretched over it, its stroke kept at the painted width
(`diagonalBackground`). The table properties dialog's Borders tab toggles each with the
pen over the selected cells (`setCellDiagonal`). ODF writes `style:diagonal-tl-br` and
`style:diagonal-bl-tr` on the cell style (riding the padding value, `diagonalFlags`), DOCX
`w:tl2br`/`w:tr2bl` in `w:tcBorders`; both are read back, DOCX from the cell's own borders
only (a table style's diagonals are not read). A diagonal is physical: a right-to-left
table does not mirror it.

## AutoFit

Word's AutoFit menu is a lasting table property, `autofit` on `table` (`tableAutofit.ts`):
`content` (AutoFit Contents), `window` (AutoFit Window), null for fixed column widths, the
editor's own layout and the default. Set by the Table Layout tab's three buttons (lit for the
current mode), the floating toolbar's More menu and the properties dialog's Column widths.
`measureAutofit` lays the live table out once with `table-layout: auto` (at `width: auto`
beside its indent, or `100%`), reads each column off its single-span cells, puts the DOM back
and writes the shares as weights, plus the margins for `content` by the alignment. Edits
inside an autofit table mark it dirty (mapped plugin state) and the fit runs 400 ms after
typing stops, off the undo stack, and only where a share moved by more than 0.3 %; remote and
other off-history steps mark nothing. A width set by hand (column drag, Column width, Table
width, the scale handle, Distribute) makes the table fixed again (`setColumnWeights`).
DOCX writes `w:tblLayout w:type="autofit"` with `w:tblW` auto (content) or 100 % (window),
the grid the widths last laid out; only a declared `autofit` is read back, since Word's
implicit one sits on nearly every table and would re-lay a file's columns on any edit.
ODF has no autofit: it rides `edentext:autofit` on `table:table`, which LibreOffice drops on
a re-save (its tables are always fixed). Limits: LibreOffice lays an autofit DOCX out by
its grid; in a shared session each client fits on its own edits only.

## Text wrap

A table with text wrapped around it is the shape both formats keep a floating table in: a
frame holding nothing but the table (`docs/architecture/frames.md`, A floating table), no
padding, outline or fill. Table Properties ▸ Text wrapping (`setTableWrap`, `tableFloat.ts`)
puts a body table into such a frame anchored at the start of the block after it (a new
paragraph at the end), at the width it had, against its alignment side or at its indent,
0.32cm from the text at the sides (Word's default); None takes it back out before its anchor,
its place turned into margins and the alignment. While it floats the dialog shows the
frame's horizontal place (left, right or from the margin), vertical offset from the
paragraph or the page and the two distances, all frame attrs; Width sizes the frame. Both
exports already write the frame as `w:tblpPr` and `draw:frame`/`draw:text-box`. Only a table
directly in the body floats (not in a cell, a frame or a columns section).

## Draw Table and the Eraser

Word's pencil pair, at the foot of Insert ▸ Table's panel in both chromes and in the command
search (`components/tableDraw.svelte.ts`, a pointer mode like Insert ▸ Shapes: a hint at the
top, a crosshair, on until Esc, a click off the page or the button again). The pencil's drag
outside a table inserts a one-cell table at the paragraph under its corner, as wide as the
rectangle (`setTableWidth`), indented to its left edge and with its height as the row's
minimum. A line drawn inside a table, across or down, splits the cell it starts in into two
rows or two columns (`splitCellInto`); the new column line goes where the line was drawn,
for a cell one column wide. The eraser merges the two cells either side of the cell line
nearest a click (within 6px) through `mergeCells`, which refuses a merge that is no rectangle.
The table's floating toolbar stays away from a document just opened (`DOCUMENT_OPENED`, `untouched` in `Editor.svelte`)
until a press, key or selection in it: a table at its start would have the bar over the letterhead.
On a phone (`isPhone`) the bar of a table, picture or text box opens only by the arrow beside it (`BarTab`); `toolbar/phoneBar.ts` places both off the grips.

Limits: a line splits only the cell it starts in, not every cell it crosses as Word's does;
a row split halves nothing (rows take their content's height); the eraser cannot take a
table's outer line, and each drawn table is three undo steps.

## By finger

A finger's own mouse events come only after a tap, so `editor/touchDrag.ts` (an action on each pane) replays a drag on a handle, a selected frame or a page being drawn on as the mouse's, or as the native drag the mouse would start (the table's move handle, a box in the text). `touch-action: none` in `editor.css` is only on these, so anywhere else a finger scrolls and two of them zoom. Where touch is the main pointer (`pointer: coarse`) `--per-px` on `.paper` keeps the handles one size on the screen at any zoom, and `tableTouchGrips.ts` gives the caret's column and row a grip outside the table, since a border is too thin and a drag in a table scrolls. The floating bar leaves these grips free. The page does not scroll along at the edge during such a drag, and drag selecting (Alt+drag, the strips beside a table) stays with the mouse.

A text box being edited is taken by its edge, up to 14px beside or inside its line; inside that the finger scrolls and selects. A selected one moves from anywhere in it, as a picture does.

## Pasted tables

`tablePaste.ts` reads what a table states. Excel keeps a cell's format in a class of its `<style>` block (`.xl65`), which goes onto the cell (`sheetClasses`); the block's `td` rule is the workbook's default and stays out. A table that states lines anywhere (a `border` attribute, a cell's or its own `border` style) has exactly those, each on both cells beside it, and `none` elsewhere; one that says nothing keeps the editor's grid, and cells pasted into a table keep that table's lines. The columns take the `col` widths, else a row's cell widths, and a table narrower than the line at the caret (`PasteTarget.room`) keeps its width through its right margin. An alignment on a cell, its row or the table goes to the text in it, and a `<th>` is bold and centred where neither it, its row nor a page rule for `th` says another; a Markdown header cell stays plain, so the file reads back as written (`cellLooks`).
