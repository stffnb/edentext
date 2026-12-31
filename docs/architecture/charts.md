# Charts

A chart is an `image` node: the picture is what the page shows, prints and copies. Two
attributes make it a chart. `object` (`utils/embeddedObject.ts`) holds the parts of a chart
imported from a file, kept as they came so a save in that format writes them back. `chart`
(`utils/chartData.ts`) holds the chart's table: kind (column, bar, line, area, pie), stacked,
title, legend, what a file fixes on the value axis (`axis`), categories and series (name, colour, values, `null` a gap; `points` the colour of a slice or bar
that has its own, kept through the dialog with its row). A chart the editor
made has only `chart`; one imported has `object`, and `chart` too where its data can be read.

## Insert and edit

- Insert ▸ Chart (ribbon, island, command search) opens `ChartDialog.svelte` (mounted by
  `EventDialogs.svelte`, `OPEN_CHART_DIALOG_EVENT`, `editor/chart.ts`): type, title, legend,
  stacked, a grid of categories (rows) by series (columns) with add/remove, a colour per
  series through `ColorPicker`, and a live preview. A new chart starts from a sample table
  (`sampleChart`), 12 × 7.5 cm, in the line at the selection.
- A double-click on the picture (`ImageView`) or Edit Chart… in its context menu reopens the
  dialog on it. Applying redraws the picture at the frame's size from the table and drops
  `object`: the file's parts no longer match, so the export builds the chart afresh.
- The dialog shows no axis settings: `axis` is kept through an edit, except a bound the new
  values pass and the old ones did not (`axisAfterEdit`), which nothing in the editor could move.
- A value is read with a comma or a point as decimal mark; anything else is a gap. A pie
  draws and keeps the first series only (the dialog says so; applying drops the others, as
  saving would), its slices in the accent cycle.
- The table travels in the clipboard HTML (`data-chart`), so a pasted chart stays editable.

## Import

- **Picture.** DOCX `c:chart` and ODF chart objects are drawn as SVG (`import/chart.ts`:
  columns, bars on their side, lines, areas, pies, the file's colours (a series' and a point's, theme shades by luminance) and axis bounds). One
  it cannot draw is a placeholder (DOCX, `chartsReplaced`) or the object's replacement
  picture (ODT). A pie's legend names its slices, any other chart's its series.
- **Parts.** DOCX: the chart part and every part its relationships reach (embedded
  workbook, `chartStyle`/`colors`, a `userShapes` drawing), each with its `.rels` and its
  content type, base64, chart part first. ODT: every file of the object's directory
  (`Object 1/content.xml`, `styles.xml`, …) with its manifest media type, recognised as a
  chart by `<office:chart` in its content.
- **Table.** `docxChartData` reads the series' caches (`c:strCache`/`c:numCache`; a series
  name from its `c:tx` cache too), `odfChartData` the local table through the series'
  cell ranges. Only a chart of one plot of the five kinds gives a table; a scatter, a
  combination (`mixed`), a surface or any other stays a kept picture without `chart`.
- A chart kept so raises no import warning. `chartsAsPictures` stays for one whose parts
  could not be read.

## Value axis

`axis` holds what the file fixes: `min`, `max` and, for a logarithmic axis, its base (`log`,
2 to 1000), where the category axis meets it (`cross`: a value, `min` or `max`; none is at 1)
and whether minor gridlines stand between the powers. `asChartAxis` drops what no logarithm has.

- A logarithmic axis runs over whole powers around the data and 1; a bound of the file stands as
  it is, and the powers count from it. Bars and areas start at the crossing, so one below 1 hangs
  down; zero and less is a gap. No tick is labelled past a fixed maximum.
- **DOCX**: `c:logBase`, `c:max`, `c:min` in the value axis' `c:scaling`, the crossing as
  `c:crosses`/`c:crossesAt` on the category axis (`autoZero` is 1 on a logarithm).
- **ODF**: `chart:logarithmic`, `chart:minimum`, `chart:maximum` on the y axis' style, the crossing
  as `chart:axis-position` (`start`, `end` or a value) on the x axis'. LibreOffice writes `0` for
  an unset one and starts the bars at the low end, so `0` or none reads as `min`, and we write 1.
- ODF has no base: ours goes as `edentext:log-base`, which LibreOffice keeps through a save but
  draws, like `c:logBase` in DOCX, as 10 (and writes 10 to DOCX).

## Export

- `chartObjectFor` (both exports) picks what a picture writes as its chart: the kept
  `object` while it is of the target format, else one built from `chart`, else none.
- **DOCX.** `imageRun` marks the picture's name (`CHART` sentinel) and `applyChartsDocx`
  writes the parts under free names (a copied chart gets `_2`), rewrites the chart's
  relationship targets, adds content type overrides and a `chart` relationship from the
  part holding the frame (body, header, footer, note), and swaps the frame's `pic:pic` for
  `c:chart`. The picture stays in the package unreferenced. A chart whose picture cannot be
  drawn to PNG (an SVG without canvas) still goes out, over a spacer picture. In a text box
  or a group (`txbxImageXml`, `groupPicXml`) the frame is a chart from the start, only its
  reference is open. A group holds no embedded object: the save notice says so.
- **Built DOCX chart.** `c:chartSpace` with one plot (`barChart` with `barDir` col/bar,
  `lineChart` without markers, `areaChart`, `pieChart` with a `c:dPt` per slice), each series
  with `c:tx`/`c:cat` string caches and a `c:val` number cache whose formulas point at
  `Sheet1`, explicit `srgbClr` fills, both axes, gridlines in the colours we draw, title or `autoTitleDeleted`,
  a bottom legend. An embedded one-sheet workbook (`Microsoft_Excel_Worksheet.xlsx`,
  inline strings, written with `fflate`) holds the same table, so Edit Data finds it.
- **ODT.** `applyImages` writes the directory as a free `Object N` with its manifest entries
  and puts `draw:object` before the frame's `draw:image`, which becomes the replacement
  picture LibreOffice shows until it renders the chart.
- **Built ODF chart.** `content.xml` with `chart:chart` of the class (`bar`, `line`, `area`,
  `circle`), the plot area's `chart:vertical`/`chart:stacked`, a style per series (fill and
  stroke colour), per slice for a pie, axes whose style shows their labels (without
  `chart:display-label` LibreOffice draws none), a borderless wall, the title, a bottom
  legend, and the `local-table` (header row of series names, a row per category, `float`
  cells). `styles.xml` is an empty `office:document-styles`.
- `formatLosses` reports `charts` only for a kept chart without a table going to the other
  format (it gets the picture, `dialogs.chartsSavedAsPictures`). With a table it is a real
  chart in both formats, and reading it back gives the table again (`tests/unit/chart.test.ts`).
- Frame size, wrap, place, rotation and alt text are the picture's and go out as for any
  picture; resizing the picture resizes the chart.

Any other embedded object (a spreadsheet, an old equation, a linked file) rides its preview
picture in the same attribute as `kind: 'ole'`. DOCX goes back as `w:object` with a VML shape
(`export/docxOle.ts`), ODF as `draw:object`. A crop changed by the user, and in DOCX a border,
shadow or level, drops it (`oleObjectFor`); macros, web links and data above 16 MB never come in.

## Probed

- LibreOffice 26.2 opens both built forms as charts (headless PDF of each kind checked):
  DOCX with axis labels, legend and slice colours; ODT the same once the axis style asks
  for labels.

## Limits

- The table has no axis titles, tick step, data labels, markers, 3-D or per-point
  colours (a pie's slices without a colour of their own take the accent cycle). An imported chart that had them keeps
  them while unedited in its own format; an edit, or a save to the other format, builds the
  chart from the table and drops them.
- Resizing a chart scales its picture; it is redrawn at the new size only on the next edit
  or import.
- LibreOffice turns a pie from an ODF file counter-clockwise (its ODF default), where the
  picture and DOCX run clockwise.
- An imported chart without a readable table cannot be edited; its picture is not redrawn
  from the kept data, and a change made in the other product shows only after the next import.
- The assistant does not build or edit charts (`ai-coverage.test.ts`: `image.chart` todo);
  a chart it rewrites keeps only what its HTML carries.
- Other embedded objects (an ODF spreadsheet, a DOCX `w:object`) keep only their picture,
  under `objectsAsPictures` (`import.md`); the same carrier would hold them.
- In a shared session the parts travel in the node's attribute, not through the picture
  lane: a chart with a large workbook makes the shared document that much larger.
