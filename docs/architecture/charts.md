# Charts

The editor has no chart model. An imported chart is an `image` node: the picture is what
the page shows, prints and copies, and the chart itself rides the node's `object`
attribute (`utils/embeddedObject.ts`) so a save in its own format writes it back.

## Import

- **Picture.** DOCX `c:chart` and ODF chart objects are drawn as SVG (`import/chart.ts`:
  bars, lines, pies, the file's colours and axis bounds). One it cannot draw is a placeholder
  (DOCX, `chartsReplaced`) or the object's replacement picture (ODT).
- **Parts.** DOCX: the chart part and every part its relationships reach (embedded
  workbook, `chartStyle`/`colors`, a `userShapes` drawing), each with its `.rels` and its
  content type, base64, chart part first. ODT: every file of the object's directory
  (`Object 1/content.xml`, `styles.xml`, …) with its manifest media type, recognised as a
  chart by `<office:chart` in its content. Nothing is parsed beyond that; the bytes are
  kept as they came.
- A chart kept so raises no import warning: nothing is lost in its own format.
  `chartsAsPictures` stays for one whose parts could not be read.

## Export

- **Same format.** DOCX: `imageRun` marks the picture's name (`CHART` sentinel) and
  `applyChartsDocx` writes the parts afresh under free names (a copied chart gets `_2`),
  rewrites the chart's relationship targets, adds content type overrides and a `chart`
  relationship from the part holding the frame (body, header, footer, note), and swaps
  the frame's `pic:pic` for `c:chart`. The picture stays in the package unreferenced. A
  chart whose picture cannot be drawn to PNG (an SVG without canvas) still goes out, over a
  spacer picture. ODT: `applyImages` writes the directory as a free `Object N` with its
  manifest entries and puts `draw:object` before the frame's `draw:image`, which becomes
  the replacement picture LibreOffice shows until it renders the chart.
- **Other format.** DOCX ↔ ODT writes the picture only. `formatLosses` reports `charts`, so
  the app says once per document, after the save, that charts become pictures there
  (`dialogs.chartsSavedAsPictures`).
- Frame size, wrap, place, rotation and alt text are the picture's and go out as for any
  picture; resizing the picture resizes the chart.

## Limits

- The chart cannot be edited; its picture is not redrawn from the kept data, and a change
  made in the other product shows only after the next import.
- The clipboard carries the picture only (`object` has no HTML form), so a chart pasted, or
  rewritten by the assistant, is a picture from then on. A drag within the document keeps it.
- A chart inside a text box goes out as its picture (the box writes its own drawings).
- Other embedded objects (an ODF spreadsheet, a DOCX `w:object`) keep only their picture,
  under `objectsAsPictures` (`import.md`); the same carrier would hold them.
- In a shared session the parts travel in the node's attribute, not through the picture
  lane: a chart with a large workbook makes the shared document that much larger.

## A later stage: inserting a chart

Not started. A simple insert (bar, line, pie from a small data table) would need: a dialog
with a grid of categories × series and a type; a writer for both formats from that table
(`c:chartSpace` with `c:strCache`/`c:numCache` and an embedded workbook Word can open, and
an ODF chart object with its `local-table`); and the same SVG renderer for the picture, fed
from the table instead of a file. Editing would keep the table on the node and rebuild both.
