# A frame's look: outline, levels, transparency, shadow

Covers `utils/pictureLook.ts` and the look controls of the Picture Format and Shape Format
tabs (`ribbon/tabs/FrameTabs.svelte`). Placement, wrap and the node views are in `frames.md`.

## Pictures

`image.ts` carries five attrs beside `colorMode`, each null for none:

| Attr | Model | DOCX | ODF |
|---|---|---|---|
| `border` | `{ widthPt, color, dash }` | `pic:spPr/a:ln` (width, `a:solidFill`, `a:prstDash`; 0.75pt where `w` is absent) | `fo:border` on the graphic style |
| `opacity` | 0…1, the share that shows | `a:blip/a:alphaModFix amt` | `draw:image-opacity` |
| `brightness`, `contrast` | whole percent, −100…100 | `a:blip/a:lum bright/contrast` (read also from Word 2010's `a14:brightnessContrast`) | `draw:luminance`, `draw:contrast` |
| `shadow` | a `ShapeShadow` (offset px, blur, colour, opacity) | `pic:spPr/a:effectLst/a:outerShdw` | the frame's `style:shadow` (colour and offset) |

A washout is the colour mode `watermark`, which owns `a:lum bright=70000 contrast=−70000`;
any other `a:lum` reads as levels, and levels on a washout are not written to DOCX. The DOCX
writer hands the look to the package as a base64 JSON sentinel (`LOOK`, ``) in the
picture's name, beside the crop and colour mode ones, and `applyPictureMarksDocx` writes it
into the blip and `pic:spPr`; a picture in a text box gets it directly (`txbxImageXml`).
Both importers read a picture in a group too (DOCX `convertGroup`).

**Drawing.** The levels follow LibreOffice's adjustment (vcl `Bitmap::Adjust`): contrast is
a slope about mid grey, luminance an offset of 2.55 per percent. CSS has no offset, so
`pictureFilter` writes the same line as `contrast(s/(s+2o)) brightness(s+2o)`; the colour
mode follows (`grayscale`, `contrast(100)`, the washout's `brightness(2)` at 15% opacity).
The outline is centred on the frame's edge, as DrawingML draws a line: in the node view a
`.image-border` span over the crop box, in the static HTML (vector PDF, print) an `outline`
with half its width as negative offset. The shadow is a rectangular `box-shadow` on the crop
box, its offset turned back against the rotation so it stays on the page's axes.

**PDF.** The vector path builds HTML from `renderHTML`, which carries all of it inline.
The raster path's html2canvas draws no CSS `filter`, so `renderPages` bakes every filtered
picture of its copy into a canvas with `ctx.filter` first (`bakeFilter`); an engine without
`ctx.filter` prints the picture unfiltered. Border, opacity and `box-shadow` it draws itself.

**Limits.** ODF's frame shadow has neither blur nor opacity, so both are lost there; the
Shadow button casts LibreOffice's default (0.18cm, grey), which both formats keep whole.
A VML picture's `gain`/`blacklevel` beyond the washout and its `v:stroke` are not read.
A shadow follows the frame's rectangle, not a see-through picture's outline.

**UI.** Picture Format ▸ Adjust (brightness, contrast, transparency in percent, colour mode)
and Picture style (outline colour through `ColorPicker`, width, dash, a shadow toggle).

**A DOCX's own look** (`docxDrawing`, `import-media.md`) is drawn from the slots a node still
has (`drawnLook`): a picture's outline, soft edge and glow by one wrapper round the `<img>`
(`dressPicture`, `pictureOutline.ts`; `dressPictures` puts the same into the vector PDF,
`bakePicture` bakes it for the raster one), a shape's picture fill as background or SVG
pattern, its soft edge as an SVG filter, its glow as further shadows; a drawn shape's both are LibreOffice's
`loext:glow-*` and `loext:softedge-radius` in an ODT (`drawingOfEffects` reads them back), a picture
fill a named `<draw:fill-image>`, stretched or tiled (`odfFillImage`, `drawingOfPicture`). An edit that drops the
slot drops the drawing, undo brings both back; `resetPicture` drops them. A frame the file
hides (`docPr hidden`) takes no place on the page. The wrap stays rectangular.
A duotone is an SVG filter from the first colour to the second by the sRGB luminance
(`duotoneCss`, `duotoneDefs`; `bakeFilter` by pixels); another colour mode or picture drops
it, and ODF has none, so an ODT shows the picture's own colours.

## Text boxes and shapes

The box's model already carried what both formats write (`frames.md`, Shapes); Shape
Format now reaches it: Shape Styles gains Gradient (the box's colour down to white, a white
box down to light grey, top to bottom; off keeps the colour), Transparency (`fillOpacity`,
percent) and Shadow (`PICTURE_SHADOW`), Text gains the inner margin (`paddingCm` on all
sides, clearing a file's own top and bottom) and Grow with text (`fixedHeight` off; on, the
box keeps its height and clips). A box drawn by its own background casts a `box-shadow`, so
its text and handles cast none and the raster PDF keeps it; a drawn outline (polygon,
path, line) casts the CSS `drop-shadow` filter, which html2canvas does not draw, so the
raster path bakes each outline SVG with its shadow into a picture first (`bakeShapeShadow`,
`pictureLook.ts`, in the box's own axes at twice the resolution); its text casts none there.

## Drawing a shape

Insert ▸ Shapes (and the island's Insert tools) opens the shape gallery (`ShapePicker`); a
pick arms `startShapeDraw` (`components/shapeDraw.ts`): a crosshair over the page, a hint at
the window's top, Esc or a click off the page cancels. The drag's start picks the anchor
(the paragraph under it, `posAtCoords`) and its rectangle the size; a click without a drag
puts a 2.5cm shape (a 3cm line) there. The shape is inserted in front of the text
(`wrap: 'through'`, `inFront`) and selected whole (`insertTextBox(attrs)`), then its offsets
are shifted by what its drawn place misses the drag by, two frames later; both steps fall
into one undo step. A line keeps the drag's direction: `flipH` when it runs leftwards,
`flipV` when it runs upwards, so its head lands where the drag ended. The model has no
callout kind, so the gallery offers none (callouts and connectors still come only from files).

## A picture's file, scale and properties

A picture file is read through `readPicture` (`utils/pictureData.ts`) on every insert (file,
paste, drop, replace, web address, watermark): a JPEG, PNG, WebP or BMP longer than 3000 px on a side
(`PICTURE_MAX_SIDE`, 300 dpi over 25 cm) is resampled to that, ratio kept, as the same type
(BMP as PNG), and kept only where the result is shorter; GIF and SVG stay as they are. A
PNG, BMP or TIFF so resampled becomes a JPEG where it is an opaque photo: fewer than 40 % of
its pixels equal their left neighbour (photos up to 27 %, screenshots from 51 %) and the JPEG
is under a third of the PNG. A
picture in pasted foreign HTML is read the same way, behind its grey square (`fetchPicture`).
Insert ▸ Picture from web address (`insertPictureFromUrl`, `components/pictureFile.ts`)
fetches once as a pasted web picture is (`fetchPictureBlob`); a site that withholds it from
other pages (CORS) or an address that is no picture gets a message. Save Picture As (Picture
Format tab, size menu, context menu) downloads the picture's own data, named after its alt
text where that is a file name. Copying a picture alone writes, after the event's own copy,
the same HTML plus a PNG through the async clipboard (`copyPictureBitmap`); a paste whose
HTML is our own (`data-pm-slice`) takes the HTML, not the bitmap, so every attribute stays.
**Scale** is the width against the kept part's own pixels at 96 dpi (`pictureScale`) and sets
both sides from it; **Reset picture** drops crop, turn, mirror, colour mode and every effect
and sets the original size (`resetPicture`, `frameCommands.ts`). A double-click on a
selected frame (`openFrameProperties`) brings its Format tab to the front, or without the
ribbon opens the frame toolbar's size (picture) or position (shape) menu.

## A link on a frame

A picture or box carries a link as any inline node does, the link mark on the node (the link
window, Ctrl+K or the frame's context menu, with the frame selected: no text replaces it).
ODF writes it as `draw:a` around the frame, DrawingML as `a:hlinkClick` on its `wp:docPr`
(`frameLink`, a picture's through the name sentinel `HREF`); both importers put the mark back.
DrawingML names no bookmark there, so a link to one stays out of a `.docx`. LibreOffice reads
a picture's `a:hlinkClick` but not a text box's (probed; Word reads both).

## Mirroring a line, arrow heads

The Shape Format tab's Size group mirrors a **line** (`flipH`/`flipV`, which is all the model
can mirror: every other kind draws from its outline, and the buttons say so), and picks its
arrow heads (`setShapeHeads`, `frameCommands.ts`): a line's are its kind (none, at the end,
both; mirroring moves the end), an open outline's (a connector, a curve) its `arrowHeads`,
at either end. Gradient, transparency and shadow sit in the same tab's Fill group.

## Pressing and leaving a box

A press on a box's ring selects it and may go straight on into a drag (a box in the text
moves natively, one out of the flow by its offsets); a press that drags nothing leaves it
selected (`keepPicked`). Up from a box's first line and down from its last go on to the
text it is anchored in, as does an arrow on a box in the line selected whole; one out of
the line moves by the arrows instead (`nudgeFrame`). A frame's floating toolbar sits above
it, moved down over its top where the ribbon or the sticky ruler would cover it
(`belowChrome`, `toolbar/island.ts`), and back as the pane scrolls up. Moved down, the
table's bar leaves the caret's cell free and a text box's the caret's line (`offCaret`): it
goes under it, or above it where there is no room under. On a later page the table's bar
sits in that page's top margin; web and draft view have no pages, so there it stays at the
table's own top or foot.
