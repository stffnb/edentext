# PDF/A and tagged PDF

## PDF/A-2b (raster PDF)

File ▸ Export… ▸ PDF offers "PDF/A-2b for archiving" for the raster PDF only
(`PdfExportDialog.svelte`, `pdfa` in `PdfChoice`). After the navigation update
(`pdfNav.ts`), `makePdfA` (`export/pdfa.ts`) appends one more incremental update:

- an sRGB **OutputIntent** (`/S /GTS_PDFA1`) whose ICC profile `srgbIccProfile` builds in
  code: a v2 display profile with the D50-adapted sRGB colorants and a 1024-entry sRGB tone
  curve shared by the three channels (no vendored profile, no licence question; macOS
  ColorSync accepts it and maps mid-grey to itself);
- an unfiltered **XMP metadata** stream on the catalog: `pdfaid:part` 2, `conformance` B,
  `dc:title`, `dc:creator`, `dc:description`, `pdf:Keywords`, `pdf:Producer`,
  `xmp:CreatorTool` and the dates;
- an **info dictionary** rewritten to hold exactly those values (a validator compares
  each entry with the XMP), both dates in UTC;
- the trailer's **file ID** (jsPDF writes one; a file without gets one);
- `/Version /1.7` on the catalog, since output intents and metadata postdate the 1.3 header.

The pages need nothing: page pictures are DeviceRGB JPEG (covered by the output intent),
there is no transparency, and the text layer is invisible (render mode 3), which PDF/A
exempts from font embedding. Link annotations carry the print flag (`/F 4`) always.
PDF export has no password, so nothing conflicts with PDF/A's ban on encryption.

`tests/unit/pdf-navigation.test.ts` reads the bytes back through the newest xref
(output intent, ICC header, metadata stream with `pdfaid`, info, ID).

veraPDF 1.30 (Docker image `verapdf/cli`, `--flavour 2b`) passes the kitchen sink (pictures,
links, tables, zones, comments, formulas), a document of all 18 UI languages (RTL, CJK,
emoji) and a picture-heavy one (2026-12-15).

**Limits:** level B only (a raster page has no real text structure, so no level A or U);
the vector path makes no PDF/A, as the print engine's output (transparency groups, its own
metadata) is beyond our control.

## Tagged PDF (vector)

The desktop app's `printToPDF` always passes `generateTaggedPDF` (Electron 45; outline
only with bookmarks on, `desktop/main.mjs`). Chromium tags from the accessibility tree, so
the print page (`printHtml` in `pdf.ts`) is plain semantic HTML: `h1`–`h6`, levels 7–10
as `role="heading"` with `aria-level`, `ul`/`ol`/`li`, `th` for header cells, `alt` on
pictures (empty alt marks a picture without description as decoration), and `lang` on
`<html>` from the document language. Headers and footers are page margin boxes, which
the engine writes as artifacts.

**Limits:** a browser's print dialog decides tagging itself (Chromium's "Save as PDF"
tags; others may not), and the raster PDF is untagged.
