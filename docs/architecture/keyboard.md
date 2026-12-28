# Keyboard: regions, repeat, overview, browser limits

The shortcut table is `editor/shortcuts.ts` (`src/lib/editor/CLAUDE.md`). This file covers
what sits around it.

## Regions (`components/regions.ts`)

- **F6 / Shift+F6** cycle document → ribbon (the island's toolbar in the modern chrome) →
  every open side pane (`.editor-row > aside`, in DOM order) → status bar → document. A
  region with nothing focusable is skipped. Not while a modal `<dialog>` is open.
- **F10** focuses the ribbon's active tab. A **lone Alt** (pressed and released with no
  other key, no click between) does the same off the Mac and returns to the text when the
  focus is already in the chrome; Alt combinations are untouched, since another key disarms
  it. On a Mac Option is a typing modifier, so it does nothing there.
- **Escape** in the ribbon, a pane or the status bar puts the keys back into the active
  editor at its old selection (`focusInPlace`). It is read in the capture phase, so an open
  menu (`openMenu()`, a trigger with `aria-haspopup` and `aria-expanded="true"`) closes
  first and only the next Escape leaves.
- **A click that takes its own button away** (the X of a pane, the find bar or a window) and
  leaves nothing focused does the same; a tap does not, it would raise the on-screen keyboard.
- The ribbon's tab strip is a `tablist` with a roving `tabindex` (`Ribbon.svelte`,
  `tabKeys`): left/right (mirrored right to left) open the neighbouring tab, Home/End the
  ends, Tab or Down enters the first enabled control of the open tab (`#ribbon-panel`,
  a `tabpanel`), from where Tab walks the controls in order.

## Repeat last action (`editor/repeat.ts`)

F4, and Ctrl+Y where there is nothing to redo (`stateHistory.ts`), as Word has it.
The plugin reads each transaction's steps: one made only of mark and node-attribute steps
(`AddMarkStep`, `RemoveMarkStep`, `AttrStep`, a `ReplaceAroundStep` that keeps type and
content) becomes the recipe, as the *difference* each step made, so the first run's other
attributes (its size or font) do not travel. Repeating applies it through `setMark`,
`unsetMark` and `updateAttributes` on the current selection. Any other edit (typing, a
paste) clears it; undo, redo, remote edits, appended transactions and off-history ones
leave it alone. A command whose steps are no formatting (a table row) hands in its own
action with `setRepeatAction`. Relative steps repeat as the absolute value they set
(an indent step sets the first paragraph's new indent). Typing is not repeated.

## Keys added for Word habits

Ctrl+Shift+A/K (all caps, small caps, a toggle on the first run's `caps`), Ctrl+Shift+D
(double underline), Ctrl+] / Ctrl+[ (1 pt, 1–400), Ctrl+Q (paragraph's direct
formatting: `clearParagraphFormatting`, Control+Q on a Mac where Cmd+Q quits), Ctrl+Space (Control+Space on a Mac, where Cmd+Space is Spotlight)
(the runs' alone: `clearCharacterFormatting`; Ctrl+M clears both; a selection its own text), F12 (Save
As in the document's format), Ctrl+Alt+N (new document), Ctrl+G (go to page: a number or
+n/−n, also a click on the status bar's page; Cmd+Option+G on a Mac, whose Cmd+G is find
next), F7 (next misspelt word: selected, its suggestions in the context menu with Ignore
All, Add to Dictionary, Next and Turn Off Spell Check; replacing or ignoring walks on, wrapping
at the end; with checking off it asks to turn it on, or says why it cannot),
Ctrl+/ (the overview). Shift+Tab outside a list already steps the indent back.
Insert switches overwrite mode (`extensions/overwrite.ts`, one switch for the app in
`editor/overwrite.svelte.ts`): a typed character first deletes as many characters after the
caret as it has, within that text node (never a line break, field or the paragraph's end),
then runs as typing does, AutoCorrect included. The status bar says so while it is on, and
a click there switches it off. A Mac keyboard has no Insert key, so there it stays off.
Text without a key press (emoji picker, dictation) over a selection across blocks is replaced
by `extensions/typeOver.ts`, as ProseMirror does for a key: the browser's own replacement
would rebuild the joined line from its HTML.

Ctrl+click (Cmd+click on a Mac) selects the sentence, its trailing spaces included
(`extensions/sentenceSelect.ts`, `Intl.Segmenter` in the block's language), where ProseMirror
would node-select the paragraph; a link, a cross-reference or an object keeps its own click.

Alt+drag (Option+drag on a Mac) selects a block (`extensions/blockSelect.ts`): on every
rendered line the rectangle reaches, the text between its two edges, found from the lines'
client rects, `posAtCoords` where the line is on screen and the characters' own rects where
it is not, so it follows the real line breaks, zoom included. The drag's start is kept in the
view's own coordinates, so a wheel leaves it on its line; held past the scroller's edge (any
side) the page scrolls on, across pages, a release settling the block at once. It is a
`BlockSelection` (a `MultiRangeSelection`, painted as `search-selected`), so formatting acts
on each slice; copy and cut give plain text, a line per slice; Delete or Backspace removes
each slice and typing replaces each with the text typed, the caret after the last. The keys
after it type and Backspace on every line until the caret moves (`blockCarets`), each other
line showing a `block-caret` widget; each edit starts where the last one ended, so undo takes
the word back in one step; undo puts the block back as one. An IME composes in the last slice
or at the caret and its text goes to the others when it commits, typing going on after it.
Escape ends the block or the carets, the text untouched. Recording marks each slice. In a
text box being edited the column stays in its paragraphs. A view that cannot be edited (read
only, reading along) takes no focus: Alt+drag still selects, and the window's `beforecopy`,
`copy` and Escape serve the block, Backspace doing nothing (WebKit's Back). In a session the
slices and carets are kept as Yjs relative positions across another client's change, which
y-tiptap rebuilds keeping only a selection's two ends, and the undo step's meta puts the block
back. A press on a picture, a box not being edited or a field keeps its own Alt drag (a copy
on a Mac); a table's selection strips leave an Alt press to it. A lone Alt that toggles the
ribbon is disarmed by the press (`regions.ts`; a held Alt's repeated keydown does not arm it
again) and the drag's Alt keyup is cancelled, so Firefox shows no menu bar.

## Overview (`ShortcutsList.svelte`, `components/shortcutList.ts`)

Every id of `DEFAULT_SHORTCUTS` sits in one group beside TipTap's own keys (bold, undo,
lists, highlight); `tests/unit/shortcuts.test.ts` fails when an id is missing or two rows
share a key. It is Settings' Keyboard shortcuts section, opened there by Ctrl+/ and by the
command search's entry (`direct`: it has no ribbon control and runs as its key does);
above the keys it names the command search, the context menu and (not embedded) the issue tracker. Ribbon
controls that stand for a window key fire `RUN_SHORTCUT_EVENT` with the id, and
`App.svelte` runs the same entry of its key table.

## Own keys (`storage/shortcuts.svelte.ts`)

The overview's Change keys button puts it in edit mode: a click on a row waits for a key
press (captured on the section before any other handler, so Ctrl+S saves nothing), which
`comboFromEvent` turns into keymap syntax (Mod is Cmd on a Mac, a Mac's Control stays
`Ctrl`; letters by `event.key`, digits by code, punctuation under Shift by its unshifted
key). It refuses a modifier alone (it waits), a plain key that types (a modifier or a
function key is needed; Insert is the one plain key allowed), the browser's Ctrl+N/T/W and
their Shift forms plus a Mac's Cmd+Q/Space/Tab, and Ctrl+Alt typing another character
(AltGr). `shortcutConflict` then checks it against every other id and the editor's own keys
(`RESERVED_COMBOS`: clipboard, undo, TipTap's marks, lists and alignment) on **both**
platforms, so a key stored on one never shadows a default of the other: another id's key is
offered as a swap, an own key is refused with its name. Escape ends the capture. Each changed
row has a reset; Reset all keys clears them. Ctrl+Shift with one Shift key (text direction)
cannot be pressed as one key and stays fixed (`FIXED_SHORTCUTS`).

The overrides (`edentext-shortcuts`, id → combo, only where it differs from the default; the
key goes when none is left, another tab's change is read on its `storage` event) are
reactive: `shortcut(id)` reads them, so `shortcutHint`, every tooltip and context-menu hint
and the overview follow at once. The editor's ids are bound through `shortcutKeymap`, which
rebuilds its `keydownHandler` on the next key after a change (body and zones alike, no
editor rebuild); the window table (`App.svelte`) and the region keys (`regions.ts`) match
`shortcut(id)` on each key. `matchesEvent` takes a Mac's literal Control and a shifted
punctuation key by its code.

## Limits

- The browser keeps Ctrl+N, Ctrl+T, Ctrl+W (and their Shift forms) for itself: no new
  document on Ctrl+N (Ctrl+Alt+N instead) and **no hanging-indent key** (Word's Ctrl+T /
  Ctrl+Shift+T), and Ctrl+Tab (a tab character in a cell) reaches only the desktop app.
  Firefox on Linux quits on Ctrl+Q before the page sees it.
- Ctrl+0 stays the zoom reset, so Word's space-before toggle has no key. Ctrl+- stays the
  zoom out, so the soft hyphen (Ctrl+- in both word processors) is Ctrl+Alt+- (Cmd+Option+-);
  their no-break hyphen key, Ctrl+Shift+-, is the same here.
- Word's dash keys, Ctrl+Num- and Ctrl+Alt+Num-, are the zoom out and the soft hyphen here,
  and need a number pad. The en dash is **Alt+-** and the em dash **Alt+Shift+-** on every
  platform (Option+- on a Mac, which types the same dashes by itself).
- Paste special (Ctrl+Alt+V) has no key: a page can read only the clipboard's text and
  HTML after a permission prompt, which the paste menu already offers.
- No key for inserting a table or a row (Word has none either; LibreOffice's Ctrl+F12
  opens its dialog); table commands are the table tabs' and the context menu's.
- A Mac's Chrome takes Cmd+Shift+A (tab search) before the page in some versions.
- Own keys: TipTap's keys (bold, undo, lists), AutoText's F3, the Alt drag, the lone Alt and
  Ctrl+Alt+0 cannot be changed; a punctuation key under Shift is stored by its US position;
  the desktop app refuses Ctrl+N/T/W too although it would get them. The keys are per
  browser, not in a document or a shared session.
- Block selection (Alt+drag) has no keyboard form (Word's Ctrl+Shift+F8, LibreOffice's
  block mode). Many Linux desktops take Alt+drag to move the window before the page sees it.

## Zoom fit (`utils/zoom.ts`, `Editor.svelte`)

Page width and whole page (View ▸ Zoom and the status bar's zoom menu, which also holds a
percent field) set `zoomFit`; while it is on, a `ResizeObserver` on the pane area re-fits
the zoom from the scroller's inner width (the vertical ruler's room is its padding) and the
first page's height. Any other zoom (buttons, keys, slider, wheel, the page grid's own fit)
turns it off. It is kept per browser. A first start in a window narrower than the page
starts in page width; otherwise a page wider than the window scrolls sideways.

## Reaching a picture or a box

A frame out of the text has no caret position to arrow to. **Shift+F4** (LibreOffice's key)
selects the next picture or box after the caret, round the document's end, and while one is
selected **Tab** and **Shift+Tab** go on to the next or previous one (`editor/frameSelect.ts`),
where they would otherwise put a tab in its place. The navigator's Objects tab selects a
picture or box it lists rather than putting the caret beside it, so its Format tab and the
arrow keys (`nudgeFrame`) act on it at once.
