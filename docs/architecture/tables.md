# Tables

Covers the `table*.ts` extensions in `src/lib/editor/extensions/` and the table-style family
(`src/lib/styles/tableStyles.ts`, `components/TableStylePicker.svelte`).

## Table extensions

- **`tableView.ts`** (`TableView`) — custom table node view. Unlike TipTap's built-in view it renders the `<colgroup>` with **percentage** widths and keeps the table at `width:100%`, so the table fills its wrapper (by default the full text width, matching the ODT export) and stays responsive to margin/orientation changes. The per-column `colwidth` cell attrs are treated as proportional *weights* (only ratios matter; `null` = equal share). The table's own `marginLeft`/`marginRight` attrs (cm, from the outer-edge drag) go on the `.tableWrapper` — that's what narrows the table. A right-to-left table mirrors its columns and its cells' sides; see "Table direction" in `docs/architecture/formatting.md`.
- **`tableRow.ts`** (`ResizableTableRow`) — `TableRow` extended with a `rowHeight` attr (unscaled doc px @96dpi), rendered as a CSS min-height (`height` on `<tr>`) **plus the cells' top and bottom margins**, as LibreOffice lays a minimum row height out for either format (probed: `w:trHeight` 337tw with 28tw margins draws 6.92mm, 9.92mm with 113tw ones; its ODT export keeps the 0.594cm), exported as `style:min-row-height` / `w:trHeight` unchanged, and a dragged height stored without those margins; `fixedHeight` marks an exact row (`w:hRule="exact"`, ODF `style:row-height`, both ways), drawn at its height plus the **bottom** margin only, as LibreOffice does in either format (probed 337tw: 9.47mm with 28tw top / 200tw bottom, 6.44mm with 200/28, 10.58mm for 600tw without margins; `w:hRule="auto"` with a value stays a minimum); LibreOffice clips content taller than an exact row, the editor still grows the row (a table cell cannot be shorter than its content in CSS); every cell of a row takes the row's largest top and largest bottom margin, in text position and row height alike (probed both formats: one cell's 200tw top margin lowers its neighbours' text by 3.53mm), carried as `--row-pad-t`/`--row-pad-b` on the `<tr>`; heights keep two decimals of a px (337tw is 22.47px, not 22). These rules are LibreOffice's `MinRowHeightInclBorder=true`, which it sets for every Word import; the ODT export writes it whenever a row has a height. Under the flag a minimum row also adds its top border (0.5pt: +0.18mm per row, 3pt +1.06mm; exact rows none, probed), drawn from the row's widest cell top border (`--row-border-t`). Without it (a native ODT) LibreOffice counts margins and border into the height (min: max(h, content + margins), exact: h), so the ODT import takes them off a row it reads from a file without the flag; `cantSplit` (Word's `w:cantSplit`, ODF's row `fo:keep-together`) marks a row that may not break: it moves whole, and one taller than a page starts on a fresh one before it breaks there (`pageBreaks.ts`, as LibreOffice lays it out); any other row breaks across pages line by line (`docs/architecture/pagination.md`, Tables across page breaks). The Table Layout tab and the floating toolbar toggle it for the selected rows (`rowBreak`, lit while the row may break). `Table` (unlike `TableKit`) does NOT auto-add child extensions, so `ResizableTableRow` must be listed explicitly. An exact row clips content taller than itself from the top, as LibreOffice does (probed); a CSS cell grows instead, so the row's `exactRowClip` plugin measures each overflowing cell and takes the excess off its `::after` (`--exact-over`), with `overflow: hidden`.
- **`tableColumnResize.ts`** (`TableColumnResize`) — Word-style column drag: dragging an *inner* border trades width between two columns only (their sum stays constant, table width fixed). Live feedback pokes the `<col>` elements; release writes new weights into `colwidth`. The table's **outer left/right edges** are draggable too (Word/LibreOffice): they move that edge alone — the pure `edgeResize` helper shifts the global `marginLeft`/`marginRight` attrs it adds on `table` (cm; the drag stops at the text area, but an imported value may be **negative** — see below) and resizes only the adjacent column, so every other gridline stays put; the minimum is `CELL_MIN_PX`. `borderAt` classifies a hovered border as `inner`/`left`/`right`, the handle decoration mirrors to the cell's left side (`.column-resize-handle.left`), and the commit writes `colwidth` + the table attrs in one transaction. `TableView` renders the margins on the wrapper; the attrs' own `renderHTML` emits them (plus a matching `width: calc(...)`) for the static HTML paths (PDF export, clipboard). They round-trip as ODF `fo:margin-left`/`-right` + `style:width` (`applyTableMargins`) and DOCX `w:tblInd` + the narrower `w:tblGrid`. In **Word 2010 and earlier** (`w:compatSetting` `compatibilityMode` ≤ 14, or none at all) **`w:tblInd` is measured to the cell's text**, not to the table's edge, so import subtracts the left cell margin from it (`tblIndIsToText`, `import/docx.ts`): a `w:tblInd="0"` table there has `marginLeft` **−0.19cm** and hangs that much into the page margin, which is where LibreOffice draws it and what puts the first column's text on the body's left margin. Word 2013 (mode 15) redefined it as the table's own edge — probed both ways against `soffice` — and that is what our own export writes, so `w:tblInd` goes out as `marginLeft` unchanged. ODF's `fo:margin-left` is the table edge too, and both may be negative.
- **In a columns section** a table fills its column: import measures it against the column's width (`columnWidthCm` in `import/docx.ts`, `sectionCols` in `import/odt.ts`), ODT export gives it that width (`odtWidthCm`) and DOCX export sizes the section's tables to it. At a page boundary `columnsFlow.ts` cuts it between rows; see `docs/architecture/pagination.md`.
- **Repeat header row** (`repeatHeader`, a global attr on `table` in `pageBreak.ts`, beside `keepRows`) — the structural header, as against the *styling* one in `tableHeaderRow.ts`. `pageBreaks.ts` grows the between-rows spacer by the first row's height and draws a copy of that row — table, `<colgroup>` and all, so the columns line up — absolutely at the foot of the gap, which is the top of the continuation; the same number reaches `cumulativeShift`, so every row below really starts that much lower. The header row never stays alone at a page foot: `rowSpanGroups` keeps it with the row after it, as LibreOffice does, so its copy cannot open the next page above that same row. Round-trips as ODF `<table:table-header-rows>` around the first row (`applyTableHeaderRows`) and Word's `w:trPr/w:tblHeader` on the first row only.
- **`tableRowResize.ts`** (`TableRowResize`) — Word-style row-height drag (changes the row *above* the grid line; min-height semantics). Yields to column resize at a corner. **`tableDistribute.ts`** (`TableDistribute`) — Distribute Columns / Rows Evenly over the selected cells' columns or rows, the whole table from a caret: the columns share their own total width (`evenColumns`, the other columns keep theirs), the rows all take the tallest one's rendered height as their minimum, which is what LibreOffice does.
- **`tableInsert.ts`** (`inheritingInsert`) — row and column inserts copy the cell fill, borders and padding, the first paragraph's attrs and the row's height from the line they were inserted next to, as LibreOffice does; prosemirror-tables creates bare cells. Below a header row (or right of a header column) they copy the first body line instead.
- **`tableSplit.ts`** (`TableSplit`) — Word/LibreOffice "Split Cells…": adds `splitCellInto(cols, rows)` (prosemirror-tables only ships `splitCell` = un-merge). Reads the grid via `TableMap`, expands it (duplicating the cell region's right-edge column / bottom-edge row so every other cell crossing a new grid line grows its span — the bridging Word does), partitions the region into `cols`×`rows` sub-cells (first keeps the original content), recomputes `colwidth` weights, and rebuilds the table node in one step. **Merge** uses extension-table's built-in `mergeCells` (drag/shift-click `CellSelection` via the always-on `tableEditing` plugin). Both are surfaced by `TableToolbar.svelte` (Merge button + Split button → `TableSplitDialog.svelte`). A Writer table has **no column grid**, only rows of cells: a grid line no cell edge meets (a merge every row repeats) is gone once LibreOffice re-saves the table, from ODT or DOCX, and the span across it comes back one column less at the same width (probed). That is LibreOffice's loss, so both exports keep the editor's grid; `lo-fuzz.test.ts` compares grids with such lines taken out (`canonicalGrid`).
- **`tableCellBackground.ts`** (`TableCellBackground`) — adds a `backgroundColor` attr to `tableCell`/`tableHeader` (rendered as the cell's CSS background), set via extension-table's built-in `setCellAttribute` (so it applies to a whole `CellSelection` or the cursor's cell). `TableToolbar.svelte` exposes it via a reused `ColorPicker` (cell shading); round-trips to ODF `fo:background-color` (export/import below). Survives split/merge (attrs are carried through).
- **`tableCellBorders.ts`** (`TableCellBorders`) — Word/LibreOffice border control: per-side attrs `borderTop/Right/Bottom/Left` on `tableCell`/`tableHeader` (`null` = the table default 0.5pt black, `'none'`, or canonical `'<W>pt <line> #RRGGBB'`, line `solid`/`double`/`dotted`/`dashed` and W the total width as in `fo:border`; rendered as per-side inline CSS — pt→px, min 1px, 3px for a double line — plus `data-border-*` for HTML parse). `setTableBorders(preset, spec)` applies a preset (`all`/`outer`/`inner`/`innerH`/`innerV`/`top`/`bottom`/`left`/`right`; spec `null` = no border, the default 0.5pt-black spec normalizes to `null`) to the selected cell region (`selectedRect`), writing **both sides of every affected boundary** — including the facing side of neighbour cells *outside* the region — so collapsed borders never disagree between adjacent cells. Surfaced by `TableBorderPicker.svelte` (dropdown in `TableToolbar.svelte`: preset grid + line width + line color; presets apply with the picker's current pen settings). **Word-like button states**: `activeBorderPresets(state, pen)` marks a preset active when every boundary it targets renders exactly the pen border — width *and* color, where a boundary's effective border is the collapse winner of its two facing cell sides and attr `null` counts as the 0.5pt-black default — so a fresh table lights the presets up under the default pen and a thicker pen turns them off; `'none'` is active when the region is borderless. Clicking an **active** preset toggles those borders off; an inactive one applies the pen. The panel stays open on preset clicks so the states visibly update. Round-trips to ODF `fo:border-*` (export → odf-kit `CellOptions.border*`, `null` falls back to the table's default border; import via `StyleResolver.cellBorders` + `borderAttrFromOdf` — an undeclared side ⇒ `'none'`, the 0.5pt-black default ⇒ `null` with unit tolerance, dash variants read as dashed, the 3D styles as solid) and DOCX `w:tcBorders` (`docxBorderLine`: `w:sz` is one stroke, so `double`/`triple` are 3× wide and the thick-thin kinds double lines as LibreOffice sizes them (probed); export writes a double's third back; import also resolves table-level `w:tblBorders` by cell position — a row's first and last cell take the outer sides even beside `w:gridBefore`/`w:gridAfter`, as LibreOffice draws them; sides nothing declares stay `null` = default). Facing sides collapse as in LibreOffice (probed): the wider wins and `nil` loses to any line; at equal width LibreOffice keeps the right or lower cell's line, CSS the left or upper one. **Row edges** space as LibreOffice's do in both formats (probed): every cell of a row sits below the widest collapsed line along its top edge and above the widest along its bottom (one cell's 3pt top lowers its neighbours' text 0.88mm and the row grows by it); a collapsed CSS cell takes half its own line, so a decoration plugin pads the rest (`--edge-pad-t`/`-b`, not on exact rows). Its set and the column-weight repair (`tableColumnResize.ts`) depend on the grid and the cells' attrs alone, so an edit inside one textblock (`inlineEdit`, `editor/changedRanges.ts`) maps the set and skips the repair: typing in a 500×8 table cost 34 ms a key, 8 ms without the two walks.
- **`tableCellPadding.ts`** (`TableCellPadding`) — **cell margins**, a global `cellPadding` attr `[top, right, bottom, left]` in cm on `table` *and* on `tableCell`/`tableHeader`. `null` = inherit: a table's from the default `[0, 0.19, 0, 0.19]` (Word's own, and `editor.css`'s fallback), a cell's from its table — so `cellPaddingAttr(sides, base)` takes the baseline it is measured against, and only a real disagreement carries an attr. A side within `SAME_CM` (0.005cm) of that baseline *is* the baseline, or Word's 108 twips (0.1905cm) and LibreOffice's 0.191cm would tag every table. Rendered as one `--cell-pad` custom property (the attr's `renderHTML` for the static paths, `TableView` for the node view, since it bypasses `renderHTML`) that `td/th { padding: var(--cell-pad, 0 0.19cm) }` reads — the property inherits, so a cell's own declaration wins for its own `td`. **DOCX**: `w:tblPr/w:tblCellMar` direct, else the table style's (`DocxStyles.tableCellMar` walks `w:basedOn`), and `w:tcPr/w:tcMar` per cell (`cellMarginsCm` reads either, `w:type="nil"` being an explicit zero); export writes `Table.margins` + `TableCell.margins`. **ODF** has no table-level cell margin — it sits on each cell's style, so import takes the first cell's `fo:padding*` for the table and measures the rest against it. `fo:padding` defaults to **0** there, so an undeclared side is imported as a real zero rather than left open to the Word default (probed: LibreOffice puts an unstyled cell's text flush against the column edge, and the Math Guide's figure tables carry no cell style at all). Export rides each cell's value on it as a CSS-style TRBL shorthand that `expandCellPadding` splits per side (odf-kit only writes the `fo:padding` shorthand, and ODF allows it only one length). The value affects layout: a 0.71cm bibliography marker column lost 0.38cm to the old constant and wrapped `"[2] "` onto three lines.
- **`tableHeaderRow.ts`** (`TableHeaderRow`) — "header row" as a **styling preset** (not the structural ODF header that repeats per page, by design): `toggleHeaderRowStyle` sets/clears a **light-grey fill (`HEADER_SHADE` `#F2F2F2`)** on the first row's cells; `isHeaderStyled(state, axis)` drives the toolbar toggle's active state. **A table carrying a table style owns these two areas through its Table Style Options instead**: there `toggleHeaderStyle`/`isHeaderStyled` read and write `headerRow`/`firstColumn` in the table's `tableLook` (delegating to `setTableLook`), so the toolbar button and the gallery's checkbox are one state and can't disagree. Both also read their label from the same key (`styles.regions.*`), so they can't drift apart in wording either — the button used to say "header column" where the checkbox said "first column". The fill is the *marker* and **round-trips natively** as `fo:background-color`, so the toggle state survives reopen with no `table:table-header-rows` (⇒ Word/LibreOffice don't repeat it). **Bold is presentational, exactly like a heading**: `tableCellBackground.ts` tags a header-shaded cell with `class="cell-header"` and `editor.css` renders `.cell-header` bold — so *all* its text is bold (existing, typed, pasted, IME) without storing marks, and it stays **editable** via the `fontWeight:'normal'` override (the `Toolbar.svelte` Bold button treats `isInHeaderCell` like a heading: toggles `setFontWeight('normal')`/`unsetFontWeight`). Export (`export/odt.ts`) **bakes** bold onto header-shaded cells' runs (`applyRuns(..., forceBold)`, skipping `fontWeight:'normal'` runs) so Word/LibreOffice match; import (`import/odt.ts`) converts those cells' runs with `boldByDefault` (bold run → no mark, normal run → `fontWeight:'normal'`), mirroring headings. `TableToolbar.svelte` exposes the toggle button.

- **`tableFormula.ts`** (`TableFormula`) — a cell's **formula**, on the cell itself, which is where ODF puts it. The stored language is **Word's** (`SUM(ABOVE)`, `A1*2`, no leading `=`), the wider of the two; `utils/tableFormula.ts` holds the whole pure half — the tokenizer, the recursive-descent evaluator (`SUM PRODUCT AVERAGE MIN MAX COUNT ABS INT SIGN MOD ROUND`, ranges, Word's four directions, `+ - * / %` and parentheses) and the two translations. A **direction stops at the first cell holding no number**, a range does not. `evaluateTable` fills every formula cell in one pass, resolving a formula that reads another recursively behind a visited set, so a chain settles at once and a cycle yields 0 rather than looping. The `appendTransaction` recomputes on any doc change and writes the result as the cell's own text (keeping the first run's marks), **off the undo stack**; `editor.css` shades `td[data-formula]` the way both word processors shade a field, since typing over a result does not last. **ODF**: `applyCellFormulas` writes `table:formula="ooow:sum <A1:A3>"` (ABOVE resolved to the range it stands for — LibreOffice has no word for it) plus `office:value-type="float"`/`office:value`. The `ooow:` in that value is a **namespace prefix**: undeclared, LibreOffice reads it as part of the formula and prints "Expression is faulty", so `ensureOoowNamespace` declares it (probed both ways). **DOCX**: the cell's first paragraph becomes one `SimpleField` `=SUM(ABOVE)` with the result cached; import reads the instruction back off the cell. LibreOffice's own formula engine parses a cell's **text** in its locale regardless of number recognition (probed), which is why the editor formats a result in the document language.
  A formula cell can print its result in a **number format** of its own (`utils/cellFormat.ts`: the general one, whole numbers, two decimals, grouped, the two percentages, the currency and the short date). ODF keeps it on the cell's **style**, as a `style:data-style-name` reference to a minted `<number:number-style>`/`<number:percentage-style>`/`<number:currency-style>`/`<number:date-style>`; odf-kit shares one cell style across every cell, so `applyCellFormulas` mints a copy of it per format used. LibreOffice writes all four back out unchanged (probed) — including from our `.docx`, which it does *not* read the format from: Word's `\#` field switch is where the DOCX leg keeps it, and LibreOffice's filter neither reads nor writes that switch.
  The **currency and date are the document language's own**, read off `Intl` rather than a table of locales: `currencyParts` says which side of the number the symbol sits and what separates them, `datePattern` gives the short date's order, padding and separators. Each minted data style carries `number:language`/`number:country` — without them LibreOffice prints its *own* locale's separators and symbol instead of the editor's (probed, and the reason a German document's `1.234,00 €` came out `$1,234.00`). A date is a serial day count from **1899-12-30**, LibreOffice's own day 0 (probed: 45000 is 15 March 2023); a number no calendar reaches stays a number. Word's formula dialog offers no date format at all, so the DOCX leg writes the field's date picture switch (`\@ "dd.MM.yy"`) for us to read back — Word keeps showing the cached result. A **foreign** document's currency symbol and date order are read as "currency"/"date" and re-spelled in the document's language, which is all this closed set of formats can carry.
- **`tableSort.ts`** (`TableSort`) — LibreOffice's Table ▸ Sort / Word's Layout ▸ Sort with the three keys both offer, each with its own direction and sort type; a later key decides only where the ones before it tie, and column `-1` is the key that is off. `sortedRows` is pure (rows in, rows out) and stable, so rows alike in every key keep the order they were typed in. The type is `auto` (numeric where both cells parse as numbers, else the collation), `number` — where a cell that is no number sorts last either way, as an empty cell does in a spreadsheet — or `text`, which is the **plain** collation: "10" before "2" is the reason to choose it, so `sortCollators` builds one collator with `numeric: true` and one without. `canSortTable` refuses a table with a vertically merged cell — such a cell belongs to more than one row, so there are no rows to reorder. The command rebuilds the table node in one transaction.
- **Number recognition** (`storage/tableOptions.svelte.ts`) — LibreOffice's Table ▸ Number Recognition, **off** by default there (its `Writer/Table/Input/NumberRecognition` schema default) and so here. On, a cell whose text reads as a number is rewritten in the document language's general number format when the **cursor leaves it**, which is where LibreOffice applies it. It is an app option, not part of the file — LibreOffice keeps it in its own registry too — so only its effect travels. `setTableLanguage` is pushed from `App.svelte`'s language effect; the exporters take the same locale from the `language` argument instead, staying store-free.
- **`tableCellAlign.ts`** (`TableCellAlign`) — `verticalAlign` (`middle`/`bottom`, null = top, the ODF and Word default) on `tableCell`/`tableHeader`, rendered as the cell's CSS `vertical-align`. A callout table's label sits mid-cell with it, at the row's top without. Round-trips to ODF `style:vertical-align` (import via `StyleResolver.cellVerticalAlign`, export via odf-kit's `CellOptions.verticalAlign` — it mints one cell style per property set, so a differing cell gets its own) and DOCX `w:vAlign` (Word's `center` is our `middle`; `top`/`both` stay the default). Set from `TableToolbar.svelte`'s three buttons via `setCellAttribute`, which covers a whole `CellSelection`. Beside it `textFlow` turns a cell's text a quarter: `btLr` reads bottom to top (Word's `w:textDirection`, LibreOffice's own `loext:writing-mode="bt-lr"`), `tbRl` top to bottom (`style:writing-mode="tb-rl"`), both formats both ways. It renders as the cell's `writing-mode` (`sideways-lr`/`vertical-rl`); the lines run as long as the row's content height (`--row-text` on the `<tr>`), the text never grows the row and what does not fit is cut off, and `vertical-align` then places the text across the cell — all as LibreOffice draws it (probed, both directions). LibreOffice keeps a paragraph's indents along the turned line but puts its space above on the cell's right and its space below on the left in **both** directions (probed), which `editor.css` copies with physical margins. Limitations: a turned cell in a row without a height grows the row, where LibreOffice keeps it one line tall and breaks the text letter by letter; a turned line that overflows the cell's width is drawn whole, where LibreOffice cuts it off; WebKit without `sideways-lr` reads `btLr` top down.
- **`tableStyle.ts`** (`TableStyle`) — the **table style** family's editor half (model in `styles/tableStyles.ts`, see below): global attrs `tableStyle` on `table` (⇄ `data-table-style`) and `region` on `tableCell`/`tableHeader` (⇄ `data-region`, a space-separated region list). `setTableStyle(name|null)` writes the attr and **materializes** the style into the cells in one transaction — `paintTable` walks the `TableMap`, resolves each cell via `resolveTableCell` (merged cells by their top-left `findCell` box) and writes `backgroundColor`/the four border attrs/`region`, so **export, PDF and clipboard need no new code**. It only writes cells that differ, which makes it idempotent — the condition the re-band plugin depends on. That plugin (`appendTransaction`) repaints a styled table when its row/column **shape** changes (Word's re-banding); deliberately *not* on every transaction, or a manually shaded cell would be repainted away immediately. `refreshTableStyles()` repaints every styled table and is called from `Editor.svelte`'s document-stylesheet `$effect` — the choke point every registry change (edit, rename, reset, import) passes through. `activeTableStyle`/`cellRegionText` feed the gallery and the Bold button (a style's bold region behaves like a heading, see `tableHeaderRow.ts`). `TableView` sets `data-table-style` itself, since the node view bypasses `renderHTML`.

We deliberately keep TipTap's `resizable: false` (so its own columnResizing plugin isn't loaded) and supply the custom view + drag plugins instead.

## Nested tables and tables in lists

A cell holds a table as it holds any block (`CELL_CONTENT`, `extensions.ts`), to any depth.
Each table measures its column weights, margins and cell margins against its own box: the
CSS `--cell-pad-*` properties are reset on every table, a table style's text rules reach
its own cells only (child combinators, `tableStyleCss`), and a header cell's bold stops at
a table nested in it, as export bakes that bold onto the cell's own runs only.

- **Import:** both importers convert a table in a cell instead of flattening it, measured
  against the cell's text width (`ctx.cellWidthCm`: the span's share of the grid less the
  cell's side margins). A table beside text in a text box is measured the same way, against
  the box's text width (`boxTextWidthCm`, `textBox.ts`). LibreOffice writes one in a drawing
  shape as `loext:table`, read as the `table:table` it stands for (`asOdfTable`).
- **ODF export:** odf-kit's cell builder holds no table, so `replaceNestedTables` leaves a
  `NTB P{i}` marker paragraph in the cell and stages the table at top level between
  `NTB S{i}`/`E{i}` markers, with the cell's width as `odtWidthCm`. There it rides every
  ordinal table pass (`Table{n}` styles, row heights, cell blocks, formulas) in the order
  odf-kit emits it; `applyNestedTables` moves it back, innermost first. A table beside text
  in a box only takes the box's width there; `replaceTextBoxes` stages the box's blocks.
- **DOCX export:** `cellBlocksToDocx` writes the table into the `w:tc`, measured against the
  cell, and ends the cell with a paragraph, without which Word reports the file damaged.
  A box's `w:txbxContent` is hand-written, so its table is staged at the body's end between
  `TBT S{i}`/`E{i}` markers (`docBoxTables`) and `applyTextBoxesDocx` moves it into the box.

Neither format keeps a table in a list item. As in both word processors, **Insert Table in
a list cuts the list** behind the caret's text up to the outermost list (`splitListAt`,
`listStyle.ts`) and puts the table between the parts. The second outer list carries
`continueNumbering` and counts on from the ordered list before it in the same parent; a
plugin keeps its `start` in step as that list grows. A cut below the first level leaves the
second part opening with an **item without a label** (a listItem whose first child is a
list): it counts nothing, and its sub-list counts the level on, as nothing numbered reset
it — derived in `listStarts`, never stored. Probed in LibreOffice: it writes the same
structure (`text:continue-list`, a `text:list-item` holding only a `text:list`), and the
DOCX equivalent is one shared numId with a level-2 paragraph right after the table. The
ODT importer cuts a list whose item holds a table the same way (`liftListTables`).

## Table styles (third style family)

- **Table styles** are the third family (`sheet.table`, model in **`styles/tableStyles.ts`** —
  its own shape, and **no inheritance**, because LibreOffice's table AutoFormats have none, so
  `resolveStyle`/`styleOrder` stay untouched). A style holds an outer `border`, an `innerBorder`
  (optionally split into `innerBorderH`/`innerBorderV`, which is what "row lines only" needs)
  and per-**region** props (`fill`, `text`, per-side `borders`): `TABLE_REGIONS` lists the
  conditional areas in **Word's ascending precedence** (`bandedColumn` < `bandedRow` <
  `lastColumn` < `firstColumn` < `lastRow` < `headerRow`), with `wholeTable` as the base.
  `resolveTableCell(style, coords, look)` is the single source of truth for **all four**
  consumers (apply, CSS, export bake, preview tiles): it layers the matching regions, counts
  banding over *body* rows — a header row doesn't shift the stripes, and the **first** body
  row is the first stripe (probed: LibreOffice shades the row under the header, and row 0
  where the style paints no header) — and decides each border
  **per grid line** from both sides, so two facing cells never disagree once collapsed.
  **Table Style Options** are Word's per-table `w:tblLook`: a `TableLook` (one flag per region)
  stored space-separated in the table's `tableLook` attr, absent ⇒ `DEFAULT_TABLE_LOOK` (Word's
  header row + first column + banded rows). A region paints only when the style defines it
  **and** the look enables it — which also decides whether banding skips the header row/first
  column, so toggling the header shifts every stripe. `setTableLook(region, on)` flips one and
  repaints; the look is part of `shapeOf`, so the re-band plugin sees it change. Every built-in
  defines all six areas, so each toggle visibly does something; the gallery's checkboxes grey
  out the ones the current style doesn't paint, and its tiles preview the table's own look.
  The colourful families (the four box lists, both accent tables) **fill** first/last column
  and the total row with a mid tint between header and band, so switching one on reads as
  clearly as the header row; the grey `Simple *` families and Academic/Financial keep those
  areas text-only, as Word's plain and rule-based styles do. The built-ins mirror the
  families Word and LibreOffice ship: Simple Grid (+ Rows / Columns), Simple List Shaded /
  Columns, Plain Table, Box List Blue/Green/Red/Yellow, Grid Table Accent, List Table Accent,
  Academic, Financial. A style may declare its own `look` — the options it is *about*, applied
  over the table's on assignment (`styleLook`): the list/grid Columns variants switch the bands
  to columns, Academic drops them (it is a booktabs table) and Financial turns the total row on.
  Without it the two banding variants would be indistinguishable, since every style defines all
  six areas. `tests/unit/table-style.test.ts` asserts no two built-ins render identically — the
  invariant that catches exactly that. The registry is versioned (`STYLE_SHEET_VERSION`), so
  adding or changing one needs a bump.
  **Split of responsibilities:** fill and borders are *materialized* into cell attrs (they already
  round-trip); **text** formatting is presentational, rendered by `tableStyleCss` from the cell's
  `region` attr — the same call the repo already makes for header-row bold, so typed/pasted/IME
  text inherits it. The rules must also target the cell's blocks
  (`… :is(td,th)[data-region~="X"] :is(p,h1,…,li)`), or the `Standard` paragraph rule outranks
  them on font/size/color. The `region` attr is stored rather than derived in CSS because
  `pageBreaks.ts` injects spacer `<tr>`s that would break any `nth-child` banding.
  **ODF/DOCX**: the definition lives in the app registry, not the file — ODF has **no banding
  concept** (`style:family="table"` carries width/align/margins only) and LibreOffice Writer bakes
  its AutoFormats as direct cell formatting too. So only the **name and the look** travel: the
  look rides on ODF's own per-area `table:use-first-row-styles`/`-last-row-`/`-first-column-`/
  `-last-column-`/`-banding-rows-`/`-banding-columns-styles` attributes on `<table:table>`
  (`ODF_LOOK_ATTRS`, shared by both sides) and on DOCX's native `w:tblLook` (its band flags are
  inverted). Without it a reopened file would repaint under the default look, since
  `refreshTableStyles` runs on every load. `applyTableStyleNames` walks the table elements with
  a lookahead, not `\b` — a hyphen is a word boundary, so `\b` would also match
  `<table:table-cell>` and misalign the per-table counter. Export mints an
  empty named `style:family="table"` in styles.xml (`applyNamedStyles`) and points the table's
  automatic `Table{n}` style at it via `style:parent-style-name` (`applyTableStyleNames`, mirroring
  `applyTableMargins`); DOCX writes `w:tblStyle` plus a name-only `w:style w:type="table"` through
  the docx lib's `importedStyles` (it has no `tableStyles` option, and `w:tblStylePr` is not
  emitted). The region's text is **baked** onto the runs on both exports (the `forceBold` channel
  widened to `TextProps`) — except onto a non-plain **link's** color: the editor's a-rule and
  LibreOffice's Internet Link style outrank the region CSS, so the link keeps its own paint.
  Import reads the name back (`namedAncestor(…, 'table')` / `w:tblStyle` →
  `DocxStyles.tableStyleName`) and, for a style in the registry (`builtinTableStyles`),
  re-derives each cell's regions itself from name + look + grid position through the same
  `resolveTableCell`: the `region` attr comes back, a bold region's runs convert like headings
  (the `boldByDefault` path `HEADER_SHADE` cells already use) and a run matching the region's
  color loses that mark (`unbakeRegionColor`) — the baked region text is the style's own
  again, not direct formatting. `refreshTableStyles` still repaints on load, and `App.svelte`
  keeps `sheet.table` across an import because the file never carried the definitions; a
  name the registry doesn't know keeps its bake as direct formatting.
  A **Word** file's own table style does carry its areas (`w:tblStylePr`), and the registry has
  no entry to re-derive them from, so the DOCX importer bakes those into the cells instead —
  fill, borders and run marks alike (`src/lib/import/CLAUDE.md` for the area rules). What is
  re-exported is that bake, which is why the round trip is stable: our `w:tblStyle` is
  name-only, so a reimport finds no areas to apply over it. Probed: the style's `w:tcPr/w:shd` lies under
  the areas, `w:tblPr/w:shd` is not drawn, firstCol/lastCol are grid columns even beside `w:gridBefore`;
  an ODF transparent cell takes its row's `fo:background-color`, a row without one the table's (baked too).

- **Table-style gallery**: `TableStylePicker.svelte` in the floating `TableToolbar` — tiles drawn
  by `previewCellCss` (the same resolver), so a preview can't disagree with what applying does,
  plus the six Table Style Options as checkboxes beside them. Each preview cell also carries a
  schematic text line (`previewTextCss`: thickness = bold, slant = italic, colour = the region's):
  without it an emphasis-only area such as first/last column or the total row is **invisible** in
  a tile, since the tiles hold no real text — only fills and borders would show.

- **A table's own space above/below** (`marginTop`/`marginBottom`, cm, beside the two horizontal
  ones) — ODF `fo:margin-top`/`-bottom` on the table style, which LibreOffice honours like a
  paragraph's. Rendered on the `.tableWrapper` (`TableView`, plus the inline style for the static
  paths). Word has no table-level spacing, so it round-trips through ODF only. the Math Guide's callout
  tables carry 0.109/0.409cm and lost half a line each without it. The space **above** rides
  `--space-before`, so the document's spacing model adds it to the block above instead of
  collapsing against it, exactly as a paragraph's does.

## Cell metrics measured against LibreOffice

- **No space above a cell's first block.** LibreOffice adds none there (its
  `AddParaTableSpacingAtStart`); Word does, so `editor.css` drops it for the `add` spacing
  model only. Measured on the Math Guide: the table row grew 1mm per row without it. `pageBreaks.ts`
  excludes cell leaves from its page-top-drop detection, or that missing padding would read
  as a decoration to add back.
- **A cell paragraph that names no style has no space below it.** Neither word processor passes
  the default style's spacing into a cell: LibreOffice puts cell text in its Table Contents style
  (probed — an auto-height row stays exactly as tall as its lines, and a bottom-aligned cell
  reaches the row bottom), Word's table styles carry `w:spacing w:after="0"`. The **space above**
  is LibreOffice's alone, so the `add` model zeroes that too. `editor.css` renders it, and both
  exporters write the zeros onto the paragraph (`cellParaStyle`/`cellSpacingOf`) — only when the
  default style has spacing at all, so files without it export unchanged. Without this the space
  fills the cell and vertical alignment (`tableCellAlign.ts`) has no slack left to move text in,
  so the alignment has no visible effect.
- **A painted border is always a whole pixel**, whatever width the file declares — Chromium
  floors it, LibreOffice reserves the declared width (the Math Guide's cells ask for a 0.05pt hairline).
  The excess comes off the cell's `padding-bottom` (`--border-over`, `tableCellBorders.ts`;
  the bottom side only, since `border-collapse` draws one line per boundary), which is why the
  cell padding rides four custom properties rather than one shorthand. 0.25mm a row, a page
  over the Math Guide's length. A default line (0.5pt, painted 1px) has its excess too — the
  CSS fallback of `--border-over`, so an explicit bottom border always sets the variable — and
  what the paddings cannot take (Word's cells have none above or below) a negative margin on
  the cell's `::after` does: measured, a 20pt row is 20.5pt in both word processors, not 20.75.
- **In a Word document the cell margin is measured from the grid line.** Word's PDF centres a
  line in exactly cell width − left − right margin, the border taking nothing; LibreOffice
  reserves one declared border width per cell, and Chromium's collapsed 1px line half a pixel
  per side. `.paper[data-spacing-model='max']` takes that half pixel back off the side paddings,
  which is what fits a cell line that fills its cell to within half a point (measured: 144pt of
  text in a 144.5pt cell, one line in both word processors, two before).
  **Here the geometry follows Word, not LibreOffice**, even though LibreOffice is the reference
  elsewhere: its author laid the document out in Word, and LibreOffice reserves the border
  even when it opens the DOCX. No file setting decides between the two, and switching on the
  source format would re-lay a document saved as ODT and reopened. The cost is a cell line
  filled to within the border width: it wraps in LibreOffice and not here (measured: one cell
  in the corpus, 4 → 12 reports, against 40 → 17 and two pages for a Word-authored form).
- **Facing cell borders are one line, and the ODT says so.** The editor draws a table with CSS `border-collapse`; LibreOffice does the same only for a table whose style, or the table default style, carries `table:border-model="collapsing"` — its own files do. A table that does not say so gets a line per cell: each row is one border width taller and the text sits half a width further in (probed: 70 one-line rows at 0.5pt pitch 14.8pt against 14.3pt, 48 rows on the first page for the editor's 49). LibreOffice ignores the default style of a file it did not write, so the export sets the attribute on every table's own style (`collapseTableBorders`, `export/odt.ts`). The import does not read it: a `separating` table is still drawn collapsed.
- **`<th>` carries no UA defaults.** A repeating ODF header row (`table:table-header-rows`)
  becomes a `tableHeader`, and the browser centres and bolds it — neither Word nor LibreOffice
  does. `editor.css` resets both, so the cell follows its own style (the "header row" preset's
  bold still comes from `.cell-header`).
