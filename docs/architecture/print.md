# Print preview

File ▸ Print, the printer button and Ctrl/Cmd+P open `PrintPreviewDialog.svelte`, as Word's
backstage print does; its Print button (and Ctrl/Cmd+P again while it is open) hands the
settings to the raster print (`printRaster` in `export/pdf.ts`), whose browser dialog then
picks the printer, copies and duplex. Nothing is printed without that second step.

## Why the raster path

The raster print copies the editor's own pages, so page numbers in the preview, in a range
and on paper are the same pages. The vector print (`printPdf`) lets the engine paginate
again: a range there would count the engine's pages, and its dialog asks for them itself.
So the preview's options feed the raster print only; File ▸ Export as PDF keeps both kinds,
and the desktop app's direct vector PDF (`desktopPrintToPdf`) is untouched by the preview.

## Options

`export/printLayout.ts` holds the pure part, covered by `tests/unit/print-layout.test.ts`:

- **Pages**: all, the current page, or a typed range (`parsePageRange`, "1-3, 5, 8-"), then
  odd or even only, by page number from 1 (`printedPages`). A range or filter that leaves no
  page disables Print and says why.
- **Pages per sheet** 1, 2 or 4 (`sheetLayout`, `fitInCell`): two pages go side by side on
  the first printed page's paper turned, four in a 2×2 grid on it as it is; each page is
  scaled to fit its cell whole and centred. Mixed paper sizes share the first page's sheet.
- **Reverse order** reverses the sheets, not the pages on a sheet, so the stack comes out
  in reading order (`sheetGroups`).
- **Grayscale** is a CSS `grayscale(1)` filter on the page images and on the preview sheet.
- **Markup** sets the review display mode (`storage/markup.svelte.ts`), the same switch as
  Review ▸ Display for review: what the page shows is what prints. **Print markup**
  (`storage/printMarkup.svelte.ts`, set only here; the PDF export follows it): the margin bar
  and the comment list.
  The comment list follows only a print of every page, as in the PDF export.
- **Print hidden text**: hidden text takes room only where the formatting marks show it,
  so while the preview is open the page is laid out with the marks on or off to match
  (`onLayout` → `App.svelte`'s `previewLayout`, put back on close) and the print runs under
  `withMarks`. The copy then drops the marks but keeps the hidden runs: `keepHiddenText`
  removes the `pm-hidden*` classes and gives a hiding style's element a shown run, which the
  style's rule (`styleSheet.ts`, `hiddenRules`) spares.

## Preview

Only the sheet in view is drawn: each of its pages is a copy of the live page made by
`components/pageCopy.ts` (shared with the navigator's thumbnails, `utils/pageStrip.ts`),
scaled into its cell, the formatting marks and field shading taken off as the raster copy
does. Copies are redone once the layout settles after an edit or an option that changes it.
Arrow keys, Page Up/Down, Home and End step through the sheets; zoom is Fit or a percentage.

## Limits

- The comment list's own pages are not previewed; a note says they follow.
- Copies, collation, duplex and the printer stay the browser's dialog's.
- A header outside the header/footer layer's 75-page window is missing from a preview copy,
  as in the thumbnails; the print itself draws every page.
