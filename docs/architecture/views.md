# View modes

View ▸ Views (both chromes, the command search): **Print Layout**, **Web Layout**, **Draft**,
**Outline**, plus **Focus** and its **Dim Other Paragraphs** option. The mode is the app's,
not the document's (`edentext-view-mode`, `storage/theme.ts`); nothing about it reaches a file.
No shortcut: Word's Ctrl+Alt+P/N/O sit beside Ctrl+Alt+digit, the headings here, and Ctrl+Alt
plus a letter is AltGr typing on Windows (`editor/CLAUDE.md`).

## Without pages (`isPageless`, `pageBreaks.ts`)

Web, draft and outline view set `data-pageless` (and `data-view`) on `.paper`
(`Editor.svelte`). The page flow is suspended, not rebuilt:

- **`pageBreaks.ts`** — a pass on web or outline view drops every spacer and page rule
  (`suspendLayout`: decorations empty, `min-height` cleared) and forgets the layout it knew
  (`lastAnnounced`, `seenLayouts`), so the pass that brings the pages back measures from scratch
  and announces what it finds. Leaving or entering a pageless mode dispatches
  `FORCE_PAGE_RECALC` (`Editor.svelte`), and so does any other change of view, as draft
  view keeps a pass of its own (below).
- **Field rounds** (`scheduleFieldRound`) do not run while pageless: an index's page numbers,
  a page-number field and a page cross-reference would read the stale grid, and their cached
  results are saved. The jobs wait; the first pass with pages runs them. An index made or
  renewed asks for that pass at once (`PAGES_WANTED`): the app lays the pages out for a moment.
- **Files** (`fileBytes`, `handleExportText`): a document with an index, a reference, a page
  count, a wrapped picture or a text box (`readsPages`) is laid out as pages before it is read,
  or its numbers go out empty and its frames with offsets and heights of the view's lines. So is
  one whose footnotes count per page.
- **`columnsFlow.ts`** cuts no section into page fragments in web or outline view; the cuts it
  made stay as they are (they are joined on export either way). Draft view cuts (below).
- **Frames**: Picture ▸ Anchor ▸ To page is refused (`setFrameAnchor`), as there is no page to
  count from. A frame already anchored to a page keeps its last place. One counted from its
  anchor's page (`wrapFromPage`) keeps its distance from its line (`pagePlace`); one no page has
  placed yet, as in a file opened there, stands at its line, on the first page by its offset.
- **PDF and print** lay the pages out first (`withPrintLayout`, `App.svelte`, which also
  turns the formatting marks off), then return to the chosen mode.
  The PDF dialog checks a typed page range against the pages so laid out (`pageCount`),
  since the last count is stale here. That dialog, the print preview, the properties and the
  word count lay them out as they open (`countPages`), which also tells the page being read.
  Every such layout gives the scroller its place back (`backAt`).

**Footnotes** have no page foot to stand at: in every view without pages they rejoin the flow,
listed with the endnotes below the text, in the order of their anchors, behind one line
(`editor.css`); outline view shows the list while the caret is in it. Draft's pass still counts them
at their pages' feet (`--page-foot`, `atPageFoot`) and takes the list's height off the endnotes
below it (`pushedByFootnotes`), so its page starts stay print layout's. A review view that hides a
note's deleted anchor hides the note; the line goes to the first one shown.

What the layers do: `PageSheetLayer`, `PageDecorLayer`, `FoldMarkLayer`, `LineNumberLayer`,
the table break bands and the page labels are not rendered; the header/footer layer stays
mounted (its zones are still measured, so returning to pages costs no new measure) but is
`display: none`, and an open zone closes. `ChangeBarLayer` (`flat`) draws its bars beside the
text's own left edge, and `ReviewMarginLayer` gets one page box as tall as the text
(`flatBox`), so balloons stack beside it. The vertical ruler is hidden; the horizontal one
stays in draft and outline view, where the page's width and margins hold. The sheet's height is
read from the paper itself (a `ResizeObserver` in pageless mode) instead of the pass's
`docHeight`, and is at least as tall as the scroller less its padding (`pagelessFill`,
`--pageless-min-height`), so a short text sits on a white sheet reaching the window's foot. The
pageless rules in `editor.css` reach the body's `.tiptap` only (`.tiptap-host > .tiptap`): the
header/footer zones are `.tiptap`s too and are still measured while the pages are away. The split view works.

**What needs pages brings them back.** The navigator's pages tab, opened while pageless,
switches to print layout; a pageless view chosen while it shows turns the navigator to its
headings (`App.svelte`, whichever changed last wins). Multiple Pages picked while pageless
switches to print layout too; the grid's choice is kept but shows as off while pageless.

## Web view

`.paper[data-view='web']` is as wide as the scroller (`--web-width`: its client width less
padding and the balloon strip, divided by the zoom), the text 24px from each side, and the
scroller takes the page colour, so the window is the page. Lines break at the window's width; a new width forces a recalc, so the tab stops
(`tabStops.ts`) measure their advances again.

A size that goes into the document is the page's: whatever reads a width off the screen to
store it (AutoFit, table widths, a picture's room) goes through `extensions/webColumn.ts`.

A change of view keeps the reader's place (`Editor.svelte`, `viewPlace`): the first line shown
stays first, a caret in sight stays in sight, and a turn back without a scroll or an edit returns
to the very line left from. A zone, a command that moves the caret and the page grid place themselves.

Opening a header or footer zone from any view without pages brings print
layout (`App.svelte`).

## On a phone

A phone (`isPhone`, `utils/phone.ts`: touch as the main pointer and a screen whose short side is
under 600px, so neither a tablet nor a narrow window, and the same phone turned on its side)
starts in web view at 100 %, where print layout fits the page's width and shows 12 pt at 7px.
`PHONE_VIEW` is that outside an embed; a host's frame starts in print layout as before.

- The status bar's first button (`phoneView`) turns to the pages and back; the page count, which
  no pass keeps up there, stands beside it in print layout only.
- Only a view the user turns to is stored, as `edentext-phone-view`; `edentext-view-mode` is
  another device's (a restored backup) or was written by a start, so a `print` there is no choice.
  Web view's zoom is its own, `edentext-phone-zoom`; the page keeps `edentext-zoom` and its fit.
  A fit chosen in web view brings the pages.
- Neither the default nor the choice reaches a file, and a file's own view (`w:view`, the ODF
  view settings) is neither read nor written.
- After a header or footer, a print or a PDF the phone is back in its view.
- `.paper[data-phone-flow]` (`editor.css`): the text reaches both edges less 16px; a frame wider
  than the text, its offset counted (`--frame-w`), is scaled down as a whole by CSS `zoom`; a table
  of more than about three columns keeps them legible and scrolls in its wrapper.
- The find bar stands in the flow under the text, over the keyboard, instead of floating over it
  (`.find-bar-anchor`, `App.svelte`); on its side with the keyboard up, the ribbon's body and the
  status bar go for as long as the bar is open.
- No margin for balloons (`setNoMargin`, `storage/markup.svelte.ts`): a tap on commented text opens
  the comments pane, a new comment is written there, Review's places open either list.

## Draft view

The page's own width and side margins, so every line breaks where it does on the page; top and
bottom margins shrink to a strip. Pictures show where they stand.

**The pass keeps running** (`isDraft`) and places nothing: no spacer, page-top rule, shift or
`min-height`, so what it measures is the document itself, the same input a pass in print layout
reconstructs from its own decorations. Its page starts by the flow (the `NEXT_PAGE` breaks: a
block or a row pushed on, a line split, keep-with-next) go to the plugin state as
`draftBreaks`, mapped through every edit until the next pass, and `DraftBreakLayer.svelte`
draws a dotted line across the sheet at each, over the text, so no line moves. `.tiptap` keeps
the page's top margin as its padding, pulled up under `.paper`'s clip to show the strip
(`.tiptap-host` is a `flow-root` so the pull does not move the sheet), so every offset the pass
reads is the one print layout has. Page-placed frames are left as the last print layout placed
them; notes numbered per page count by the pass's own pages.

**Columns sections** are cut into page fragments as in print layout: the pass records where
each fragment lands on its page (`draftFragmentTop`, part of its layout key, so a moved one
dispatches), and `columnsFlow.ts` measures against that instead of the fragment's own top,
which in draft view lacks the spacers above it. A continuation fragment then opens a page by
the flow and gets the dotted line; the cuts are the ones print layout makes, so switching view
changes no document.

**Go to Page and the page number** read the starts and the page each opens (`draftStarts`,
`draftPages`, so a blank page an odd or even section start inserts keeps the numbers): the
status bar counts the caret's page from them, and Go to Page puts the caret at the page's
start and scrolls its line (or the labelled break before it) to the window's top.

**Breaks the document asks for** (page, column, section, before a top-level paragraph, heading,
table or index, or a list or columns section whose first block carries one)
show as the formatting marks' dotted line with its name, in the flow since no page gap gives it
room: a widget the draft pass places before the block (`pb-draft-mark`, `draftMarks`), which
the pass measures as a spacer, so the label's height moves no page start. It stands between
top-level blocks only, never inside a section's columns, where it would stop the balancing.

## Outline view (`extensions/outlineView.ts`)

Draft's sheet, showing only the body's headings (`outline()` from `outline.ts`, the
navigator's chapters: top-level ones and those of a multi-column section, which shows in one
column while any of its headings does, `pm-outline-columns`), indented 0.75cm a level. Each heading carries a toggle widget:
▾ open, ▸ folded, • no subheadings. A click (`mousedown`, so the caret stays) folds the chapter:
every block up to its end is hidden. Everything else is a `pm-outline-hidden` node
decoration (`display: none`). The folds are heading positions in plugin state, mapped through
every edit and dropped where no heading is left; they are not kept across reloads. The
decorations are built in `apply`, once per document change or toggle.

**Moving a chapter** (navigator, `moveChapter`/`moveChapterTo`; its page setup goes along, `components.md`) takes whole blocks of one
container: the body, or one columns block. A chapter starting a columns section's first block
stands for the whole section (and every chapter in it); one inside a section moves among its
siblings there. A chapter whose start or end would split a section does not move; delete
takes its range as it is, and takes a section it covers whole (`from`/`to` in `OutlineEntry`).

## Focus mode

`main.focus-mode` (`App.svelte`) hides the ribbon or island, the status bar and every pane;
the find bar (below the exit button) and windows still open over the page. Escape leaves it, unless a window, a menu,
the context menu or a header zone is open (those take the key first), and so does the faint
"Leave focus mode" button in the top corner. Focus mode itself is never kept; it works over
every view. **Dim Other Paragraphs** (`edentext-focus-dim`): `focusDim.ts` puts
`pm-focus-current` on the textblock holding the caret, and `editor.css` fades every other
paragraph and heading to 35% while `.paper` has `data-focus-dim`. A class only: no line moves.

## Limits

- In web and outline view the status bar's page number and Go to Page read the last page
  layout, not the flow.
- The AI's page numbers (`ai/doc.ts`) keep the last layout.
- Outline view shows headings only; there is no body-text level, no promote or demote by
  drag in the view itself (the navigator has both), and arrow keys can move the caret into a
  hidden block, which then shows while the caret is in it.
- Focus mode has no typewriter scrolling (the caret line kept centred).

## Screen keyboard and long press

Firefox and Chrome (`interactive-widget=resizes-content` in `index.html`) shorten the window for a screen keyboard; iOS shortens only the visual viewport, so `utils/visibleHeight.ts` cuts the app to it (`--visible-h`, `data-keyboard` on `<html>`). Menus fit into its `viewHeight()`, never `innerHeight`. A step that takes height scrolls the caret back into view (`showCaret`). A long press on plain text is left to the system, which selects the word (`leavesPressToSystem` in `Editor.svelte`); on a selection, a misspelt word or an object it opens the context menu. `tests/dom/touch.mjs` covers both.
