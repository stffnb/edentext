# Print and print preview

**Browser.** File ▸ Print, the printer button, the search and Ctrl/Cmd+P print at once:
every page with the kept settings (markup mode, Print markup) goes to the raster print
(`printRaster` in `export/pdf.ts`), whose browser dialog picks printer, copies, pages, pages
per sheet and duplex, as an online office suite does. A web page cannot print without that
dialog, so a window of our own before it would only ask twice.
File ▸ Print preview opens `PrintPreviewDialog.svelte`: the sheets as they will print and
the desktop window's options, less what a web page cannot reach. Its Print… button (and
Ctrl/Cmd+P while it is open) prints with them, through the same dialog, which then asks
for printer, copies and two-sided printing.

**Desktop app.** Electron has no browser dialog to lean on, so Ctrl/Cmd+P and File ▸ Print
open the same window as the one print dialog, as a word processor's: printer (the system's
default chosen), copies and two-sided printing on top, then every option below. Print sends
the raster print page to `desktop:print` (`desktop/main.mjs`), which loads it in a hidden
window and calls `webContents.print({ silent: true, deviceName, copies, duplexMode, color })`.
The handler takes only a printer the system listed, 1–999 copies and the three duplex modes;
a failure (printer gone, job refused) comes back as the Could not print message.

## Which options where

The browser preview offers what the desktop window does, so range, odd or even, pages per
sheet and reverse order combine the same way in both (`printedPages`, then `sheetGroups`).
Only what a web page cannot reach stays desktop-only: the printer list and two-sided
printing, and copies, which the browser's dialog asks for (asking here too would multiply them).

| Option | Chrome | Firefox | Safari (macOS panel) | Browser preview | Desktop |
|---|---|---|---|---|---|
| Printer, copies, two-sided | yes | yes | yes | no | yes |
| Page range | yes | yes | yes | yes | yes |
| Pages per sheet | yes | yes | yes (Layout) | yes | yes |
| Grayscale | only where the printer reports it | Color mode, black and white ignored on some CUPS printers | only where the printer driver offers it | yes | yes |
| Odd/even pages | no | no | yes (Paper Handling) | yes | yes |
| Reverse order | no | no | yes (Paper Handling) | yes | yes |
| Markup, Print markup, hidden text | no | no | no | yes | yes |

The raster print holds only the chosen sheets, already several pages to one where asked, so
a range or pages per sheet set again in the browser's dialog counts and groups those sheets.

## Why the raster path

The raster print copies the editor's own pages, so page numbers in the preview, in a range
and on paper are the same pages. The vector print (`printPdf`) lets the engine paginate
again: a range there would count the engine's pages, and its dialog asks for them itself.
So the preview's options feed the raster print only; File ▸ Export… ▸ PDF keeps both kinds,
and the desktop app's direct vector PDF (`desktopPrintToPdf`) is untouched by the preview.

A page's copy (the preview, a thumbnail, a raster strip) holds the blocks reaching into it, and beside
them what stands elsewhere in the document but shows on that page: its footnotes, whose section is at the
document's end, and a frame a file holds to it (`data-anchor-page`), at its start (`keepPlaced`,
`utils/pageStrip.ts`; `tests/dom/pageCopies.mjs`).

## Options

`export/printLayout.ts` holds the pure part, covered by `tests/unit/print-layout.test.ts`:

- **Pages**: all, the current page, or a typed range (`parsePageRange`, "1-3, 5, 8-"), then
  odd or even only (both), by page number from 1 (`printedPages`). A range or filter that leaves no
  page disables Print and says why; a range that is no range marks its field (`aria-invalid`).
- **Pages per sheet** 1, 2 or 4 (`sheetLayout`, `fitInCell`): two pages go side by side on
  the first printed page's paper turned, four in a 2×2 grid on it as it is; each page is
  scaled to fit its cell whole and centred. Mixed paper sizes share the first page's sheet.
- **Reverse order** reverses the sheets, not the pages on a sheet, so the stack comes out
  in reading order (`sheetGroups`).
- **Grayscale** is a CSS `grayscale(1)` filter on the page images and on the preview sheet;
  the desktop app also asks the printer for black and white (`color: false`).
- **Markup** sets the review display mode (`storage/markup.svelte.ts`), the same switch as
  Review ▸ Display for review: what the page shows is what prints. It sits indented under
  **Print markup**, its master, and is disabled while that is off. **Print markup**
  (`storage/printMarkup.svelte.ts`, set only here) on prints the changes and comments as
  the mode shows them, the margin bar and the comment list; the comment list follows only
  a print of every page, as in the PDF export. See *Print markup off* below.
- **Print hidden text**: hidden text takes room only where the formatting marks show it,
  so while the preview is open the page is laid out with the marks on or off to match
  (`onLayout` → `App.svelte`'s `previewLayout`, put back on close) and the print runs under
  `withMarks`. The copy then drops the marks but keeps the hidden runs: `keepHiddenText`
  removes the `pm-hidden*` classes and gives a hiding style's element a shown run, which the
  style's rule (`styleSheet.ts`, `hiddenRules`) spares.

## Colours in the vector print

`printCss` sets `print-color-adjust: exact` on the whole print page, so fills, shading, highlights and light text print whatever the browser's "Background graphics" option says (off by default in Chromium). The page colour and the page's pictures are an SVG behind the text and print either way.

## Page numbers in the vector print

A header or footer is drawn into its page's picture; only what a page field stands in is a margin box
(`fieldBox`, `printZones.ts`), which holds text and counters of one look. A run of several looks takes two
boxes (`mixedBoxes`): one prints the number between clear pictures as wide as the text, the other the text as
pictures, each in its own look, between the same numbers. Both lay out alike, so the text keeps its distance
on every page. Pictures stand on the baseline, which would cut their descenders off, so they are a sheet taller
than the text and the second box's own numbers fall past the sheet's foot (clear ones stay in the PDF's text
and read twice). A highlight behind the number is an underline of its height in that box. A page count of
another look is a picture too; a second page number in the same run takes the first one's look.

A page has 15 margin boxes and a zone 7 of them: where its runs leave none over, further mixed ones print in
the number's look. `mixedZoneLooks` in `tests/dom/pageFill.mjs` compares every run with the page.

## Print markup off

Off, every printout is the text as No markup shows it, whatever the mode:
insertions plain, deletions gone, no format-change line or tint, no comment highlight,
balloon, margin bar or comment list. The rule is `printView()` (`storage/markup.svelte.ts`):
the mode's view with Print markup on, the No markup view with it off. It holds for the
preview, the direct print (raster), the raster and the vector PDF export alike.

The raster paths copy the live page, so the page is laid out in that view while they copy:
`setPrintingLayout(true)` makes `markupView()` answer `printView()`, for the open preview
(`previewLayout`, put back however the window closes, Escape too) and around a print or
export (`withPrintLayout`), as the hidden-text layout is. The page behind the preview
shows it meanwhile; the stored mode, the kinds and the reviewer filter stay untouched,
and an open comment draft is not dropped for it. The vector page is built from the
document, so it gets the document settled the way the view reads (`settledDoc`) and that
view's attributes (`markupAttrs(view)`). `pdfSections.mjs` (`checkPrintMarkup`) checks
all four paths.

## Preview

Only the sheet in view is drawn: each of its pages is a copy of the live page made by
`components/pageCopy.ts` (shared with the navigator's thumbnails, `utils/pageStrip.ts`),
scaled into its cell, the formatting marks and field shading taken off as the raster copy
does. Copies are redone once the layout settles after an edit or an option that changes it.
The first sheet's copies are made before the window opens, when nothing in it has a box yet:
`alignStrip` sizes their stand-in once they get one, or the text would sit a whole page top
lower than on the page and run under the footer (`previewDrift` in `tests/smoke/pdfSections.mjs`).
Arrow keys, Page Up/Down, Home and End step through the sheets; zoom is Fit or a percentage.

## Limits

- The comment list's own pages are not previewed; a note says they follow.
- Vector PDF: what a frame shows in the top or bottom margin is part of the page's picture, which the
  engine neither tags nor links. A frame wholly there leaves its alt text, or its words, and its links on
  a clear pixel at its anchor (`spoken`, `printPlaces.ts`): read and followed from the keyboard, but a
  click on the frame itself does nothing. One partly in the text keeps both for that part.
- Vector PDF: a frame in columns that text does not wrap round keeps the editor's transform (`sink`,
  `printPlaces.ts`). One that text wraps round, far below its columns, still draws them as tall as it is.
- Firefox and Safari have no page margin boxes, so the vector print there has no header or footer, and
  such a frame is moved to the edge of the text.
- In a browser, copies, collation, duplex and the printer stay the browser's dialog's.
- The desktop print leaves paper size to the printer: Chromium fits each sheet's `@page` size
  onto the paper in the tray. A real printer's output is checked by hand only.
- A header outside the header/footer layer's 75-page window is missing from a preview copy,
  as in the thumbnails; the print itself draws every page.
- `tests/smoke/pdfSections.mjs` checks the direct print, the browser preview's options and,
  with the bridge stood in for, the desktop window's; `desktop/smoke.mjs` the bridge itself
  (printer list, refused printer and settings), never a real print.
