# Emphasis marks on the page

East Asian emphasis marks (着重号, `emphasis` on TextStyle, `docs/architecture/formatting.md`) are not
drawn by the engine's `text-emphasis`: that grows a 12pt line by 4.5pt (Chromium) to 6.9pt (WebKit),
where LibreOffice grows it by 0.275em and Word by 0.27em above and 0.02em below (0.29em under marks
below). `emphasisMarks.ts` puts spans of its own round the marked text, and `editor.css` grows each
line by the word processor's share and draws the marks.

## Two shapes of the same growth

- **Far from the viewport** each marked run is two nested `em-run` spans of the text's own line
  height: the outer raised by the growth above (`vertical-align`), the inner lowered from it by both,
  `top` taking each back from the glyphs. A shift grows a line exactly; a taller box would not, as
  Chromium floors its half-leading to whole pixels (up to 0.7px a line more).
- **Near the viewport** (the top-level blocks from a screen above to two below, widened by a scroll
  in strides, as the squiggles) a run is only an `em-ch` span per marked character and an `em-gap`
  per stretch of spaces and punctuation between. Each grows its line on its own, by an empty inline
  `::before` raised by the growth above and an `::after` lowered by the growth below: boxes of the
  text's own line height, so the growth is the `em-run`s' exactly, and the glyphs never move.
  The two `em-run`s are left out there: ProseMirror splits a decoration at every character of
  another, so each character carried both of them.
- An inline atom (a field) keeps its two `em-run`s, and near the viewport `em-atom`, whose node view
  text `fillEmphasis` wraps.

`emphasisReach` tells pagination and the columns how far a text node's line box starts above its
glyphs: the `::before`'s `vertical-align` of its `em-ch`, else the outer `em-run`'s `top`.

## The mark

An `em-ch` draws its mark as its own background: padding half an em high over (under) the glyph
box, which paints without moving anything, holding a radial gradient in `currentColor` from
`--em-img`, which `emphasisCss` points at the shape's picture (`--em-img-dot`, `-circle`, `-disc`,
`-accent` on `.paper`). The pictures are CSS's mark characters (• ◦ ● ﹅) at half size as Liberation
Serif draws them, measured at 72pt: dot 0.125em across, its centre 0.26em from the strip's edge
away from the glyph; circle 0.125em, ring inner 0.09em; disc 0.22em. The sesame dot, which Liberation
has not, is a tapering chain of circles after the CJK fallback's glyph. `print-color-adjust: exact`
keeps them in the vector print.
html2canvas, which draws the raster PDF, takes a radial gradient's stops as parts of its diameter
and reads a `calc()` centre as the other coordinate: `plainEmphasis` (`export/pdf.ts`) doubles each
mark's stops and resolves its centre against the span's width in html2canvas's copy. In the vector
print the runs sit inside a phonetic guide's base, so its reading takes the marks' room from there.

## Cost

No box is positioned: a relative `em-ch` with an absolute `::after` mark, inside two relative
`em-run`s split per character, made each character a paint layer of its own in Chromium. A document
of 34 026 marked characters (136 paragraphs, Liberation Serif 12pt), Chromium on an M-series Mac,
median of the runs, `emphperf` in the scratchpad of R79 (open = file chosen to text shown):

| | open | key to frame | scroll frame p95 |
|---|---|---|---|
| plain | 85 ms | 21 ms | 17 ms |
| positioned spans | 377 ms | 112 ms | 138 ms |
| now | 95 ms | 54 ms | 85 ms |

What is left is not the spans' paint: hiding every `em-ch` (`display: contents`) and un-positioning
the far `em-run`s still takes a key 37 ms, and halving the window changes nothing. A trace of a key
spends it in pre-paint, compositing inputs and paint walking the near blocks' fragment items
(per character a box and its text where plain text is one item), and in a hit test.
A scroll frame p95 is the window moving: the decorations of the blocks coming in are drawn anew.

WebKit took a key 6 s (p95 13 s) on that document, from two costs of the page's size in boxes, not
of the marks themselves: deleting a highlight range (`highlights.ts`) one end of which the redraw
took away walks the rest of the document (seconds a range), so such a highlight is built anew; and
a `wheel` listener coming or going lays out the page again (0.45 s), so `revealCaret.ts` keeps one
for good. Now (`emphperf`, R119): WebKit 107 ms (plain 36), Chromium 56 ms, Firefox 92 ms (plain 13).
