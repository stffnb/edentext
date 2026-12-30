# WordArt and SmartArt

WordArt is a text box; SmartArt opens as a group of frames. Neither is a node of its own.

## WordArt

**Insert ▸ WordArt** (`WordArtPicker.svelte`, ribbon and island; `editor/wordArt.ts`)
inserts, beside the caret's paragraph as a new text box (`frames.md`), a borderless, unfilled box holding one centred paragraph of 36pt bold sample
text, selected so typing replaces it, in one of eight looks (`WORDART_STYLES`): a fill
colour with a `textOutline`, `textShadow` or `textGlow` on the run, the effects
`textEffects.ts` draws and DOCX keeps as w14 (`formatting.md`). The look stays on the
runs, so the text effects menu edits it afterwards.

The WordArt dropdown is the gallery plus that menu's pages (outline, shadow, glow, relief,
clear; `TextEffectsMenu` with `gallery={false}`, no presets or hidden text), so a WordArt's
look is set where it came from. With text selected in a box a tile restyles that text
(`pickWordArt`) instead of inserting a box; the fill is the font colour (Home).

The **warp** is the box's `textWarp`, a DrawingML `a:prstTxWarp` name
(`utils/textWarp.ts`, all 40; `textNoShape` is none). Shape Format ▸ Text ▸ Transform
sets it; an arch or a circle grows a flat box to half (a circle to all) its width.

- **Drawn:** eight warps (`DRAWN_WARPS`: arches, circle, wave, slants, curves). The node
  view draws the box's text along `warpPath` as an SVG `textPath` over the box
  (`drawWarp`), in its first run's computed font, colour and `text-shadow` (which
  carries outline, shadow and glow). The editable text stays under it at opacity 0 and
  shows plain, the SVG hidden, while the caret is in the box (the box decoration drops
  `contenteditable="false"`, `editor.css`). A path warp is stretched along its whole
  curve (`textLength`); an arch or a circle keeps the font size, capped at a quarter of
  the box height — LibreOffice's `text-path-scale="shape"`, as Word sets them.
- **Kept:** any other warp shows the plain text and goes out again unchanged.
- **DOCX:** `wps:bodyPr` with `fromWordArt="1"` and `<a:prstTxWarp prst>` before the
  autofit element, both ways.
- **ODT:** LibreOffice's fontwork, a `draw:custom-shape` whose `draw:enhanced-geometry`
  has `draw:text-path="true"` and the fontwork `draw:type` LibreOffice gives each
  DrawingML warp (probed: LibreOffice 26.2 converted one DOCX holding all 40; 14 of them
  are `mso-sptNNN`). The export writes type, scale and LibreOffice's modifiers for the
  warp's default adjust values (`FONTWORK_MODIFIERS`); for the four `shape`-scaled ones
  also LibreOffice's own path and equations, without which it set their text along a
  short arc (probed in its PDF). Fontwork paints the letters with the **shape's** fill and
  line, so the export writes the first run's colour as `draw:fill-color` and its
  `textOutline` as the stroke; the import turns a fontwork shape into a plain fixed box
  (no outline drawn, no box fill or line) and gives each run that states no colour or
  outline the shape's (`fontworkRuns`). Re-saved by LibreOffice as DOCX, the warp comes
  back as `prstTxWarp` (probed).

Limits: Word's adjust values (`a:avLst`) are not kept; the warp is drawn from the first
run's look only; the vector print path (static HTML) and html2canvas show the plain text;
LibreOffice draws an arch or circle of ours in black (its own writes the fill into the
paragraph's `loext:graphic-properties` too, which the export does not); the assistant has
no token for the warp (ai-coverage `todo`).

## SmartArt (DOCX)

There is no SmartArt editor. A `wp:inline`/`wp:anchor` whose `a:graphicData` is the
diagram URI names its data, layout, style and colour parts in `dgm:relIds`; the data
part's `dsp:dataModelExt relId` names the **drawing part** Word saves beside them
(`diagrams/drawingN.xml`, `dsp:drawing`), the shapes as last laid out. `convertSmartArt`
(`import/docx.ts`) reads each `dsp:sp` as the `wps:wsp` it would be (`wspFromDsp`: its
`spPr`, `style` and `bodyPr` as they are, its DrawingML paragraphs as `w:p` with
alignment, size, bold, italic, colour — the run's fill, else the style's `fontRef` — and
font) through `convertWpsShape`, placed in the diagram's frame, and stacks them as one
`frameGroup` (`frame-groups.md`) — so it shows, prints and exports as shapes everywhere.
Without a drawing part it is a placeholder picture of its size with the import warning
`smartArtReplaced`.

The group's `object` keeps the diagram (`SmartArtObject`, `utils/embeddedObject.ts`):
every part the five roots reach, with their content types, and `sig`, a hash of what the
members showed (text, and place and size on a coarse grid, `smartArtSig`). The DOCX
export writes the diagram back in the group's place (`keptSmartArt`: the object while the
members still match the hash) — parts under free names with their content types,
relationships of the part holding it, the data part's `relId` pointed at the new drawing
relationship (`writeDocxDiagram`). Edited members, ODT and every other path get the
shapes; saving as ODT says so once (`formatLosses`, `smartArt`).

Limits: a diagram without a drawing part is not kept; LibreOffice's reading of the written
diagram is not yet probed; a nested `dsp:grpSp` is read as its shapes without its own transform.

Tests: `tests/unit/wordart.test.ts` (warp table, round trips through both formats and
across, Word's and LibreOffice's markup), `tests/unit/smartart.test.ts` (import, DOCX
parts written back, ODT shapes, edited group, missing drawing).
