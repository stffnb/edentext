# Import: pictures, metafiles and fonts

Part of the import contract in `import.md`.

Images are accepted only when the browser can render them. Identify their type by extension and
signature; use a supported alternate embedded representation where one exists. Client-decodable
formats may be converted before synchronous import, while unsupported images retain a warning
instead of a broken node. Embedded fonts load before document content and persist with the
document so subsequent layout and font availability agree.

TIFF becomes a PNG; EMF (`emf.ts`) and WMF (`wmf.ts`, placeable or plain) become SVG, loaded
lazily, in DOCX and ODT pictures, VML previews and `ObjectReplacements/` alike. WMF draws
lines, shapes, arcs, polygons, text, bitmaps (DIB and monochrome or true-colour device
bitmaps) and solid, hatched and bitmap brushes over the window mapped onto the placeable box
(else the first window, else what it draws). Text decodes by the font's charset, the Symbol
font's letters to the Unicode they stand for (in EMF too). Limits: clip regions, ROP modes, an
opaque text background and embedded EMF comments are skipped; other symbol fonts (`MT Extra`,
Wingdings) keep their bytes, which shows right only where that font is installed.
LibreOffice's SVM (StarView metafile, `ObjectReplacements/` of older files) is not decoded
and keeps the placeholder. A picture inserted or pasted by the user is taken as the browser
reads it; a metafile is not converted there.

**Pixels per document.** Only TIFF pixels are unpacked while a file opens, all of them before the
import. `convertedTotalPixels` (2 billion) bounds them together: about 230 A4 scans at 300 dpi, or
50 pictures of the largest size taken. Photos cannot reach it, since the archive limits end a file
at some 250 million TIFF photo pixels; it is black-and-white scans that pack this small. Unpacking
costs up to 0.13 s per million pixels (Chromium on a laptop) and runs in `tiffWorker.ts`, one
picture after the other, on the page itself where no worker starts. A picture beyond the total comes in as the placeholder with the import notice.
JPEG, PNG and the other formats the browser reads are handed over packed and decoded when painted,
so hundreds of phone photos count nothing here, and metafiles become SVG text.

A picture shown converted or as a placeholder keeps the file's own bytes on its node
(`original`, `keptPictureOf`): WMF and EMF always; TIFF, EPS, PCX, PICT, SVM, HD Photo, PDF,
HEIC, JPEG XL and unknown kinds (`image/x-<extension>`) where only the placeholder shows. A TIFF
turned into a PNG is not kept, as the PNG loses nothing that shows. A placeholder has the
picture's size, position, crop, alt text and link, and `imageSizeCm` reads a refused TIFF's size
from its header alone. Each export writes the bytes back wherever the picture sits (body, header, footer, note, text box, group) in
a format that reads them, and in either format when the alternative is the placeholder
(`keptPictureFor`); DOCX swaps them under the stand-in's blip after
packing (`applyKeptPicturesDocx`). Replacing the picture drops them. The editor's own
clipboard carries them, and a chart's `object`, as `data-original`/`data-object` (a bullet's as
`data-bullet-original`, `withKeptPictures`, session keys resolved); no other HTML has them.
Autosave and a session store a large one as they store `src`, and so a chart's large parts
(`ObjectPart.data`, as a `data:application/octet-stream` URI) and a bullet's or watermark's
pictures: `mapSrcs` in `storage/imageStore.ts` reaches each at any depth. An object with a
part still a key (a session's start file) is not written; its picture goes alone. A group
member that cannot be drawn is a placeholder keeping them. A picture bullet (`PictureBullet.original`) and a picture
watermark (`PictureMark.original`) keep them the same way and go out as `w:numPicBullet` /
`text:list-level-style-image` and the watermark's picture; an undrawable one shows as a
placeholder. A DOCX export draws an SVG bullet or watermark without kept bytes to PNG,
as it does a picture, and a WebP, AVIF or ICO picture too, a photo of a megapixel or more to JPEG (its own bytes where no canvas can);
ODT writes them as they are. Not kept: a picture whose part is missing, the address of a linked
picture bullet, watermark or shape fill, RTF's Macintosh pictures and bare bitmaps, and an ODT shape's
bitmap fill the browser cannot show. The editor has no picture page, paragraph,
cell or shape fill, so no other place holds a picture.

**Linked pictures.** A picture the file only links to (`r:link` or VML's `r:href` with an external
relationship, an ODF `xlink:href` outside the package) shows as the placeholder and is never
loaded; its address rides the node as text (`linked`, `utils/linkedPicture.ts`) and goes out as the
same relationship or href, with no media. `linkedPicture` takes http, https, file and relative
addresses up to 4096 characters, on reading, on paste and again on every write, since a session's
peer can set the attribute. A relative address counts from the document's folder; ODF writes it a
level deeper (`../`), as LibreOffice reads both. A DOCX blip with an embedded copy beside its link
shows the copy and keeps both; an ODF frame holds one picture, so an ODT gets the copy only. The
editor's clipboard has the address as `data-linked`, read back only with the placeholder, so a
pasted page cannot hide one behind a picture. HTML, RTF, EPUB and both PDFs do not name it
(`tests/dom/linkedPicture.mjs` watches that nothing asks for it).

## DrawingML carried across a DOCX save

`utils/docxDrawing.ts` keeps what no attribute of an `image` or `textBox` holds in one `docxDrawing` attribute, by slot (`blip`, `geom`, `fill`, `effect`, `body@numCol` and so on). Each slot notes a hash of the attributes that overrule it, taken when the import is done (`keyDrawings`), and is written only while they still say the same, so an edit wins and undo brings the slot back. Media travel as `ObjectPart`s, which the picture store and shared sessions already handle, and get fresh relationships on export (`applyRawPartsDocx`). A theme colour is kept by value with its slot's name beside it (`themeLink`), and `docxTheme.ts` writes it as `a:schemeClr` where the saved theme has that value there. The colours plain attributes show are linked apart from their other properties (`fillClr`, `lineClr`, `castClr`), so a new line width keeps the line's link. The references of a `wps:style` go back as a whole (`refs`), or not at all with another theme; its `fontRef` colours the shape's text, ranked like a table style's. The `wrap` slot is ODF's `style:wrap-contour` with its contour too (`drawingOfContour`, `contourOf`), so tight and through wrapping pass both formats.
