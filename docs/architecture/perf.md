# Editor performance baselines

Measured costs of editing long documents and how they were taken, so a later change can be
compared with them. Session (collaboration) timings live in `collab-perf.md`; the keystroke
probe is `tests/perf/keystroke.mjs`.

## Method

Production build (`npm run build`, `dist/` served statically), headless Chromium through
`playwright-core`, the document opened through the file input and left to settle
(`settle()` in `tests/browser.mjs`). Other processes load the machine, so wall-clock is the
weak number: style cost is read from a CDP trace (`devtools.timeline`), summing
`UpdateLayoutTree` events — `args.elementCount` (restyled elements, highlight pseudo styles
counted with them) and their duration. Before and after builds run alternately, medians of
three actions per run and two runs each.

## Highlight rules on `:root`

A `::highlight(name)` rule without a subject matches every element, and Chromium computes
each matching element's highlight style anew whenever an ancestor is restyled. A zoom step
writes the scale onto `.paper-scaler`/`.paper`, and a pagination pass that changes the
document's height writes `.tiptap`'s `min-height`; each restyles the whole document, and
with six highlight names in `editor.css` every element was computed about five times over.

Chromium lets an element's highlight inherit from its parent's (highlight inheritance), so
`editor.css` puts the rules on `:root::highlight(name)`. The one value that must be the
element's own is the colour a highlight repaints text effects in (`var(--fx-fill)`, see
`formatting.md`): that rule matches only what can set `--fx-*` — the effect attributes
(`data-outline`, `data-relief`, `data-text-outline`, `data-shadow`, `data-text-shadow`,
`data-text-glow`) and named styles (`data-style`, `data-char-style`); its descendants inherit
the value. Firefox does not inherit highlights (probed: a `:root` rule painted nothing on the
text below it), so under `:root[data-highlight-shadows]` — the flag `highlights.ts` sets for
every engine but Chromium — the rules still match every element, exactly as before. The
collaboration selections (`collab/carets.ts`) write their rules in the same two forms.

Highlights registered: `spell-error`, `grammar-error`, `search-match`, `search-match-current`,
`search-match-thumb` (the navigator's copies), `comment-draft`, and one per remote selection
in a shared session (`carets.ts`).

| Action | 50-page DOCX (6 800 elements) | 112-page DOCX, 67 tables (32 400 elements) |
|---|---|---|
| Zoom step | 36 010 → 9 232 el, 76 → 33 ms | 117 201 → 40 851 el, 250 → 133 ms |
| Enter near the top, page count unchanged | 1 360 → 412 el, 4.4 → 2.2 ms | 11 169 → 2 091 el, 20 → 9 ms |
| Enter that adds a page | 69 899 → 17 819 el, 135 → 50 ms | 134 108 → 45 926 el, 337 → 178 ms |
| `showModal()` / `close()` | — | 117 853 → 41 335 el, 265 → 158 ms each |

Rendering check: a page using the built stylesheet paints every highlight kind over plain,
coloured, bold, struck, hollow (with nested italic), shadowed, embossed and named-style
(effect) text; screenshots of each row from the old and new rules are pixel-identical in
Chromium and Firefox, light and dark theme. Without the `--fx-*` rule Chromium differs
(1 400 px a row: hollow text filled in), so the check sees it. **WebKit is unverified**; it
gets the flagged every-element rules, the same selectors as before.

What still restyles everything: a zoom step and a page-count change touch every element even
with no highlight rules at all (the remaining 9 200 / 40 900); a modal dialog does too —
`showModal()` makes the rest of the document inert, which Chromium keeps in each element's
computed style, so a bare `<dialog>` with no app rules costs the same. No selector causes it.

## The reader's place while scrolling

`scrollAnchor.ts` finds the first line in view by hit tests and caret lookups (about 12
calls). On `05-breaks` ×100 (177 pages), Chromium, a scroll of 37 px a frame for 400
frames: taking the place on every scroll event cost 2.1 ms a frame in median (3.0 ms p95),
all of it in those lookups. Taken once the scroller has rested 100 ms, the scroll handlers
cost 0.1 ms (0.4 ms p95); a change landing during the pause finds the scroller moved and
takes the place after it instead of holding it.

## Typing at 211 pages

A 211-page DOCX with 843 shrunk lines (16 400 elements), production build, headless Chromium,
20 keys 120 ms apart, main-thread time per key (four runs each, builds alternating).

| Place | Before | After |
|---|---|---|
| Justified paragraph with shrunk lines | 247–284 ms | 50–52 ms |
| Paragraph with tabs | 157–164 ms | 40–43 ms |
| Table cell | 86–90 ms | 40–42 ms |

- A bare tag after `:has()` (`.row:has(input:disabled) > span`) had Chromium restyle the whole
  document for each `span` inserted anywhere: 100 ms for one put in and taken out, 2 ms without.
  Let the element with `:has()` set a custom property its child reads.
- A page pass per key, for shrunk lines or tab advances set anew (`ANSWERED_BLOCK`, `pagination.md`).
- `view.nodeDOM(pos)` for each block adds up all blocks before it: 31 ms. `nodeElements.ts`
  gives them all in one walk.
- The search for East Asian runs read the whole document: 7 ms; kept per top-level block.

Left per key: keystroke dispatch ~15 ms (plugin states ~10), the tab stop pass ~8, contextual
spacing ~5, the table handles' hit test in a cell ~5.

## Other edits at 211 pages

The same document, main-thread time per action, builds alternating, three runs each.

| Action | Before | After |
|---|---|---|
| Key in a header (longest frame) | 4 365–5 393 ms (7.8–12.8 s) | 37–47 ms (none over 50 ms) |
| Enter that makes the header grow (longest frame) | 4 334–5 180 ms (9.7–11.8 s) | 1 062–1 118 ms (0.4 s) |
| Key while a search stands, 7 003 matches | 144–176 ms | 60–68 ms |

- An effect that lists an array runs whenever the array is a new one, equal or not: each header
  key had the body laid out anew. List a joined string of its values (`sectionLayout`, `Editor.svelte`).
- A live `Range` is updated at each DOM change until it is collected: one per measured word made
  every `removeChild` slow (4 s a pass). Keep one for a loop (`rectOf`, `justifyShrink.ts`).
- `view.domAtPos` starts at the document's first block; `placesIn` (`nodeElements.ts`) asks the block.
- The search read every block at each key; a block keeps its matches (`searchReplace.ts`).

Not over the mark, one run: Backspace 53 ms a key, footnote 49, text box 62, navigator open 56,
30 comments beside the page or in their pane 53, arrow down 15, click 26, undo 79, bold 150. Still open: Enter and a pasted paragraph
~300 ms (longest frame ~100), spread over the page pass (`layoutPass` ~125) and the dispatch (~70);
recorded typing ~90, its first change restyling the page once (~190).

## Typing in a table of 200 rows
Nothing else in the document; 20 keys 120 ms apart in the middle row, ms per key, median (worst) of 5–7 runs, builds
alternating: plain 19 (21) → 15 (18), rows set 14 (17) → 11 (13), exact 18 (19) → 15 (18), a cell over three rows
21 (22) → 17 (19), formulas 17 (25) → 12 (19); 300 paragraphs without a table 8 (12) → 9 (12).
- Hidden text and emphasis marks kept decorations per top-level block, and a table is one: each key resolved 800 cells'
  styles, 3.1 of a dispatch's 5 ms. `nestedDecorations` (`blockDecorations.ts`) keeps them per row and cell too.
- Left: exact rows and spans are all measured again a frame later (~2.9 ms, `measureIn`, `tableRow.ts`), the ribbon ~2.
  The page pass once keys pause: 45 ms with its key, 113 with 120 pages of text around the table (one run each).

## Changes to the whole document

The same document and the showcase book (104 pages), production build, headless Chromium, one
action each, three runs of each build in turn. "Longest" is the longest task, during which the
page answers nothing. The replaced words: 6 388 in the long document, 2 304 in the book.

| Action | 211 pages, all | Longest | Book, all | Longest |
|---|---|---|---|---|
| Replace All | 7 305–7 333 → 2 166–2 215 ms | 6 243–6 289 → 1 148–1 190 | 1 327–1 342 → 689–697 | 902–916 → 268–272 |
| Undo it | 3 071–3 131 → 1 220–1 278 | 2 190–2 241 → 365–400 | 772–796 → 489–546 | 343–363 → 146–153 |
| Select all | 414–423 → 147–157 | 353–361 → 84–100 | 112–121 → 65–75 | 79–88 → under 50 |
| Then Bold | 4 959–5 024 → 2 866–2 904 | 1 168–1 178 → 726–770 | 1 169–1 184 → 772–817 | 214–217 → 149–158 |
| Undo it | 4 165–4 204 → 2 133–2 172 | 942–949 → 609–625 | 766–794 → 539–564 | 216–219 → 157–172 |

- A position goes through every step's map in turn, and links, decorations and the search map one
  or more per step: quadratic. `longMapping.ts` joins runs of maps into tables and looks up.
- With the Home tab open each button read every run of the selection: its style resolved anew, its
  place looked up from the first block on. Both are kept (`styleIn`, `placeIn`). Can-indent
  prepared the change of every paragraph to say yes; it now stops at the first.

Others, one run at 211 pages, all (longest): open 4.7 s (0.9), save as DOCX
1.9 (1.07) and ODT 1.3 (0.9), a style's size 1.5 (0.7), print view from web view 1.8 (0.7) and
back 1.4 (0.5), accepting 201 changes 0.9 (0.3), a row added to 200 rows 0.4 (0.1), a key in it
98 ms with the page pass after it, a zoom step 0.2, a picture dragged 0.1 a move, scrolling 17 ms a wheel step.
Still open: Replace All's longest task (TipTap's `getChangedRanges` compares all ranges with
each other, ~0.4 s, and the spelling of all changed blocks, ~0.25).
Later, medians over 5–6 runs, all (longest): narrow margins 2 473 → 1 066 ms (677 → 373), page size
2 268 → 1 626 (827 → 507), a style's size 3 529 → 1 874 (709 → 452). Each pass styled all 31 000 elements twice:
- A rule on `[style*=…]` that draws an element under it restyles everything below any inline style
  written: use a class or attribute (`tests/unit/style-attribute-rules.test.ts`).
- A custom property on the root is inherited by all: what a pass changes is an attribute (`data-pb-page-runs`).

## Saving

Each pass over a DOCX deflated the part it changed, and the library packed what the first pass
unpacked. Between passes an archive now only names its parts (`passOn`); the last step (`zip`)
deflates in a worker, or on the main thread where none starts, and the writers give way between
their steps (`breathe`). The arguments are copies and a format writes one file at a time, so an
export holds the document as it was asked for (`tests/unit/export-in-turn.test.ts`).
Production build, headless Chromium, medians of five saves, two runs, builds alternating.

| Longest task while saving | Before | After |
|---|---|---|
| 250 pages of text, notes, tables, DOCX | 200 ms | 54 ms |
| 50 pages, 7 MB of pictures, DOCX | 490–517 ms | 86–91 ms |
| 7 pages, 11 MB of pictures, DOCX | 325–327 ms | 133–142 ms |

Left: a picture's hash in the library, and encrypting a file with a password, both on the main thread.

## Dropping highlight ranges in WebKit

WebKit's `Highlight.delete` scans the whole highlight: in the page grid (15 cells over a
300-paragraph text, 26 500 spelling ranges) a layout change made every cell drop its ranges,
27 s of deletes, 23 s before a typed key landed. `highlights.ts` builds the highlight anew
when it drops more than 64 ranges at once in WebKit: the dom pass's page-grid block went
from 55 s to 23 s (Chromium 13 s).

## Earlier round

A 112-page DOCX with 67 tables, production build, headless Chromium, medians.

| Measure | Before → after |
|---|---|
| Keystroke CPU | 33 → 12 ms per key |
| Enter CPU | 617 → 255 ms |
| Keystroke to next frame, in a paragraph | 53 → 30 ms |
| Keystroke to next frame, in a table | 50 → 37 ms |
| Style per Enter (list-label selector, `<col>` reuse) | 265 → 27 ms |
| DOCX export, 7 MB document | 2.7 → 1.2 s |
| DOCX export, 50 MB document | 13.9 → 5.1 s |
| ODT export, 50 MB document | 8.3 → 3.7 s |

The exports gained from repacking only the zip parts a pass changed (`export/zipParts.ts`).
Per-block node decorations (`editor/blockDecorations.ts`) and the bisecting decoration lookup
(`editor/decorationLookup.ts`) belong to the same round.

Hotspots named then and still open: the pagination pass after Enter (~130 ms of script at
112 pages); whole-document walks per keystroke (tab stops, spell paint, comment decorations,
bibliography relabelling, citation style, formulas); recorded changes on (12–17 forced
layouts per key); raster PDF export (4.6–12.5 s).
