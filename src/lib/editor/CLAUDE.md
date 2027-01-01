# `src/lib/editor/`

The TipTap extension registry (`extensions.ts`), the shortcut table, the context-menu
builder, and `paste.ts` — how foreign HTML is fitted into this schema, which ProseMirror's
own fitting gets wrong (`unwrapPastedBoxes`, `flattenToInline`; called from the body
editor's `transformPasted` in `Editor.svelte`, the first also from the zone's in
`HeaderFooterLayer.svelte`). Both also run `plainPastedSpaces`: a block pasted with
no-break spaces and no ordinary one (a web editor's copy) gets plain spaces back. Per-extension notes live in `extensions/CLAUDE.md`. Plain text goes in as the lines typed at the caret (`plainPaste.ts`, all editors): the format chosen there, the paragraph's own, a blank line an empty paragraph, in a list each an item.

A picture is in the document only as data (`data:`, a session's `idb:`); `image.ts` parses no other `src`, and no address ever reaches an `img`, the document or another client. `localPastedHtml` (both editors' `transformPastedHTML`, so paste and drop) swaps each `http(s)` picture of pasted HTML, and foreign `data:` of over 1 MB, for a grey data square carrying an id, and the pasting client fetches it once (`fetchPicture`: no cookies, no referrer, 20 s, 32 MB, `image/*` only, which needs the host's CORS consent). `fillPastedPictures` then sets the picture as data at its stated or fitted size, off the undo stack, so undoing the paste takes it along and a redo gets it back. The square carries only its id, led by the client's `pasteOwner`, and the alt text. One nobody present will fill is settled as a failed fetch (`dropOrphanPictures`): on loading (the body's restore, `loadContent`, a zone opened, `repairZones`) and, in a session, by the repairer once its owner's awareness `paster` is gone. A file never holds one (`withoutPictureSquares` in `buildBytes`), nor a copy (`copiedWithoutSquares`); saving, printing and PDF first wait up to 25 s for the squares to fill (`picturesHere`). A failed fetch, a relative address without `<base>` or a `blob:` leaves the alt text, else nothing and no wrapper it emptied (never a table cell), and counts into `PASTE_NOTICE_EVENT`, which `App.svelte` shows in `SaveNotice.svelte`. A block's `align` attribute is read as its alignment, LibreOffice's `<font>` tags as font, colour and size, a web page's highlight (a bare `<mark>` yellow), indents (up to `INDENT_MAX_CM`), quotes and code as such, a run's `font-weight: 400`/`font-style: normal` as nothing unless something around it is bold or italic (`plainWeights`), and the editor's own copy gets its styles back from `data-pm-style` (`docs/architecture/text-formats.md`).

`wordPaste.ts` puts Microsoft Word's clipboard HTML in a browser's shape first (from `localPastedHtml`). Its list paragraphs (`mso-list:l0 level1 lfo1`, the typed marker in an `mso-list:Ignore` span or `<!--[if !supportLists]-->`) become nested `ul`/`ol`: kind, numbering and start per level from the style block's `@list l0:levelN` (no `mso-level-number-format` is decimal), else read off the marker; a level an item skips opens with an item without a label; a list id met again after other blocks counts on (`start`). Its pictures are `file:` addresses on the copying machine; the bytes are in the clipboard's RTF (`\pict` groups with `\pngblip`/`\jpegblip`, the `\nonshppict` metafile copies skipped), which a window `paste` listener keeps for the transform, as ProseMirror hands it the HTML alone. They are matched to the `file:` pictures in order, only where the counts agree; else the alt text stays. `clipboardData.files` is no source: there Word puts one picture of the whole selection.

`package.json` pins `prosemirror-transform` to 1.12.2 via `overrides`: from 1.12.3 `removeMark` skips inline nodes with content (`textBox`, notes) that `addMark` still marks, so accepting a recorded box left its insertion mark.

`authorColors.ts` hands each reviewer one colour of LibreOffice's author palette, in order of first appearance over revisions, comments and their answers alike, as LibreOffice shares one author table between them; every review view and the print path colour by it; as interface text it goes through `authorInk` (mixed 55:45 with the theme's text colour), which the palette alone does not make readable on light and dark surfaces.

`zoneReview.ts` gives the review the header and footer docs, open or not; `compare.ts` records what separates this document from a file (both in `docs/architecture/review.md`).

`undo.ts` is the body's undo behind one interface (run, depths, `isUndoRedo`, `closeGroup`): ProseMirror's history, or Yjs's undo manager in a shared session (`undoYjs.ts`, `docs/architecture/collab.md`); nothing else imports `@tiptap/pm/history`. An undo or redo scrolls to its caret, in both backends and from the chrome (`historySteps`), only where it changed the text (a character, a mark, a block's own attrs) or moved the caret (`shownChange.ts`'s `changesText`, by block and offset, so a columns section put around the caret is no move); one changing only the layout (a side store's page setup, columns, a section's start) keeps the reader's view, as both word processors do.

`yjsRepair.ts` keeps the plugins' repairs after another client's update out of the shared doc (an overlay, rebased past local edits) except on the one client that writes them, and turns a caret y-tiptap cannot restore into a checked redraw; `yjsRescue.ts` moves this client's text that another client's rebuild of its block left behind or took away (`docs/architecture/collab-conflicts.md`). `yjsMarks.ts` writes a node's marks, which y-tiptap leaves out, as its attribute `_marks` and reads them back in `yjsRepair.ts`'s `schema.node`. The first two read y-tiptap's binding internals (`_observeFunction`, `_prosemirrorChanged`, `mux`, `mapping`).

`undoYjs.ts` overrides the undo manager's `destroy`, `stopCapturing` and `lastChange` and reads `Y.Item` internals (`_start`, `right`, `deleted`, `id.client`), and `yjsRedo.ts` wraps `Y.Item.prototype.integrate` for an undo's restored items (yjs#823) and gives `Y.GC.prototype` the fields its neighbour traces read, so `package.json` pins `yjs`, `y-protocols` and `@tiptap/y-tiptap`; update them only with `npm run test:collab` and `UNDO=yjs npm run test:monkey` green.

`formatPainter.svelte.ts` is the format painter's one brush for the app (picked format, kept on or not, Escape, the page's brush cursor); `utils/formatPainter.ts` picks and paints, `extensions/formatPainter.ts` paints on mouse-up in the body and a zone (`docs/architecture/formatting.md`, Format painter).

`deleteRange.ts` keeps a deletion from one block's start to another's inside the cell, item or frame holding both; the library's replaces that container by a copy. `blockDecorations.ts` builds node decorations per top-level block, cached per block node, so an edit walks only the blocks it replaced (`paragraphBox.ts`, `tableCellBorders.ts`). `decorationLookup.ts`, imported first by `extensions.ts`, answers `DecorationSet.forChild` by bisection for a set without inline decorations of its own, where ProseMirror scans the whole child table per block; any other set keeps the stock method (`docs/architecture/perf.md`).

`selectedCells.ts` has the list commands reach every selected cell: a cell selection's `$from`/`$to` span one cell, so each cell's text is taken in turn (`withListsOverCells`, readers through `everyCell`/`someCell`), and the numbered ones count on from the first as one numbering (`continueNumbering`, `numberingId`; `docs/architecture/tables.md`). A command over whole blocks loops over `selectedBlocks` or `selection.ranges` instead. `styleToggle.ts` is every format toggle's one rule (bold, italic, underline, strike, super-/subscript, caps): on text a style draws it, it switches the run's off instead of adding a mark, and `formatActive` gives the buttons what the text shows; `shownFormat.ts` does the same for the Character dialog's and the menus' fields (`docs/architecture/style-runs.md`, Toggles).

`clickCaret.ts` (`readClickCaret`, the body's and the zone's `mousedown`): a click that focuses a view reads its caret in at once, since ProseMirror puts its old selection back 20 ms after a focus that no `selectionchange` has followed yet, which a busy page in Firefox delays past that. A page's last line end and the next one's start are one position with a spacer between: `relaxedSide` (`spacerDeco`) leaves the caret where End put it, `revealLineEnd` scrolls to it there (in WebKit ProseMirror still sets it on the next page). `revealCaret.ts` (`revealCaretAfterLayout`): every body transaction that scrolls to the selection (`pageBreaks.ts` counts them as `shown`) shows the caret again once the pagination passes it set going are done, if it then lies outside the scroller, centring it through `scrollPosIntoView`: a new note, a page or section break, the way to a note and back land where only the pass places them, and an empty note has a caret rect on its marker's side alone (`coordsAt` tries both). A caret moved, a wheel, a press or the page grid's own follow cancel it; a header or footer opened from the ribbon uses it to come into view. Keys handed back to the text with the caret left alone (a closed dialog, a cancelled box, a command on the whole document) go through `focusInPlace` (`extensions/overlay.ts`): `commands.focus()` scrolls to the caret, and in WebKit so does `view.focus()`. `caretFormat.ts`: every inline atom an insert command puts in goes through `inCaretFormat`, so it takes the format chosen at the caret as typed text does. Objects that hold no run format (footnote reference, picture, frame, index entry, hidden paragraph) stay without; a caret right behind one gets the format before it as stored marks (`typingMarks`, `pastObjects` in `emptyMark.ts`).

## Keyboard shortcuts (`shortcuts.ts`, `extensions/shortcuts.ts`)

Word/LibreOffice key bindings. **`editor/shortcuts.ts` is the single source of truth**:
`DEFAULT_SHORTCUTS` maps a stable id to a combo in ProseMirror keymap syntax, and every
binding site reads it (the `Shortcuts` extension, `App.svelte`'s window handler, and the
`Mod-k`/`Mod-Enter`/`Mod-m`/`Tab` bindings still owned by `link.ts`/`pageBreak.ts`/
`paragraphStyle.ts`/`indent.ts`/`notes.ts`/`tableJoin.ts`). The user's own keys override that map alone
(`docs/architecture/keyboard.md`): every site reads `shortcut(id)`, and an extension binds its ids
through `shortcutKeymap` (first of its `addProseMirrorPlugins`, rebuilt on a change), never `addKeyboardShortcuts`.
TipTap's own defaults (`Mod-b/i/u`, `Mod-Shift-s/h`, `Mod-z`, `Mod-Shift-7/8`,
`Mod-Shift-l/e/r/j`) are **not** in the table; they aren't ours to bind.
`matchesEvent(e, combo)` serves the window handler (no keymap there), `shortcutHint(id)`
the tooltips (via `withShortcut`, which localizes Ctrl/Shift/Alt and swaps in ⌘/⇧/⌥ on Mac).

- **`Shortcuts` extension** — `priority: 1000` so `Mod-Alt-N` beats Heading's
  `toggleHeading` (headings are applied as *named styles*) and `Mod-Shift-b` beats Bold's
  `Mod-B` alias. The body and the header/footer zones register the same bindings.
- **`Mod-Alt-<digit>` can't go through the keymap**: Windows reads Ctrl+Alt as AltGr, so
  `event.key` is layout-dependent (German AltGr+2 = `²`) and prosemirror-keymap skips its
  keyCode fallback for exactly that modifier pair. `shortcutKeymap` matches any id on Alt+digit
  by `event.code` (`matchesEvent`), Ctrl+Alt+0 (Standard, no id) is the Shortcuts plugin's — and
  **Heading's own `Mod-Alt-N` is dropped** (`extensions.ts`): `toggleHeading` sets the level
  without the heading's named style.
- **Text direction** is Word's chord: Ctrl with the right (left) Shift key, pressed and released alone, runs the paragraph right to left (left to right). No keymap binds a modifier, so `handleDOMEvents.keydown` arms it (it sees every key, keymaps included) and a modifier's keyup fires it; another key, a click or blur disarms it.
- **F3 is shared**: AutoText expands a shortcut at the caret (both word processors' key), and the app's find-next runs only where it did not — the window handler bails on `defaultPrevented`, which the editor's keymap sets when a binding took the key.
- Deliberate resolutions: `Mod-m` stays LibreOffice's *clear formatting* (Word's
  increase-indent is Tab); `Ctrl+1/2/5` are Word's **line spacing**, so headings are
  Ctrl+Alt+N only; `Mod-Shift-s` stays strikethrough;
  sub/superscript follow LO (`Mod-Shift-b`/`Mod-Shift-p`) because Word's `Ctrl+=` pair
  collides with zoom; formatting marks use LO's `Ctrl+F10` (Word's `Ctrl+Shift+8` is
  TipTap's bullet list). Save As is Word's F12. What the browser keeps (`Ctrl+N/T/W`), the
  overview, repeat (F4), F6/F10 and F7 are in `docs/architecture/keyboard.md`.
- Undo/redo with the focus on the chrome (ribbon, toolbar, menu): `chromeHistoryKey` lets the window handler run them on the active editor; text fields and editors keep their own.
- `updateFields` is F9 in both word processors: every index, cross-reference and automatic date/time (`extensions/updateFields.ts`); `fieldCodes` is Word's Alt+F9 (`extensions/fieldCodes.ts`).
- `changeCase` is Word's Shift+F3 (`changeCase.ts`), so find previous is Ctrl/Cmd+Shift+G, beside Shift+Enter in the find bar.
- `recordChanges` is LibreOffice's Ctrl+Shift+C; Word's Ctrl+Shift+E is TipTap's centring.
- `newComment` is Word's Ctrl+Alt+M, in `App.svelte`'s window handler. `matchesEvent` refuses Ctrl+Alt+letter (no Cmd) whose `event.key` is another character: that is AltGr typing one (German µ, Polish ś).
- `moveBlockUp/Down` and `outlinePromote/Demote` are Word's Alt+Shift+arrows, Ctrl+Shift+arrows on a Mac (`OUTLINE`), where Option+Shift+arrows select by word and paragraph; `shortcutHint` shows a Mac's literal Ctrl as ⌃ and arrows as ↑↓←→.
- `dictate` is Word's Alt+`, matched by `event.code` (`Backquote`): on a Mac Option+` is a dead key.
- `tests/unit/shortcuts.test.ts` asserts the table has no duplicate combo on either platform
  (`shortcutConflict`, the overview's own check) and covers `matchesEvent` and the own keys.

## Right-click context menu (`contextMenuItems.ts`, `components/ContextMenu.svelte`)

Word's text context menu: clipboard, link, Character… and Paragraph… (`OPEN_PARAGRAPH_DIALOG_EVENT`, both dialogs in `EventDialogs.svelte`), clear formatting — with the spelling
suggestions merged in as the first section (the old `SpellContextMenu.svelte`).
One level of submenu (`sub`, used for AI), opening on hover or →, flipping left/up at the
window edge; a disabled `sub` keeps its `title` tooltip via `aria-disabled`. An item with `checked` is a `menuitemcheckbox`; its panel keeps a tick column (the navigator's options).
`buildContextMenu(editor, { spell })` returns a `MenuEntry[]`
(item/sep/sub) whose `run` closures call the same commands the toolbars use;
`ContextMenu.svelte` only renders it, positioned as a sibling of the zoomed `.paper` so
it stays constant-size. `Editor.svelte`'s `openContextMenu` (one `oncontextmenu` on
`.editor`) picks the caret (keeping a selection the click lands in, as Word does), reads
`spellErrorAt`, and builds the list. It bails on **Shift+right-click** (the browser menu,
whose Paste needs no clipboard permission — Firefox does this for page handlers anyway).
In an open header/footer it serves that zone's editor, without the comment, caption and AI
entries (the zone schema has no comment mark). Cut/copy go through `document.execCommand` so ProseMirror's own
copy handler builds the clipboard payload; paste (`readClipboard.ts`, also the
plain-paste key) reads `navigator.clipboard`, tells a refusal (its own text on a touch device) from
another fault, and inserts a picture alone even without formatting. Paste on a selected frame replaces it, as Ctrl+V does. The menu clamps itself into the viewport
via transforms, measured from layout offsets so the correction can't feed back into the
next measurement.
On a change (the caret in it, or a selection touching it) the menu starts with Accept and Reject.
In an ordered list it adds Continue/Restart Numbering on the outermost list (`outerOrderedListAt`,
`listStyle.ts`): `continueNumbering` counts on from the ordered list before it in the same parent, a cell's first list from that of its look in a cell before. Set Numbering Value… (`numberingValue.ts`, also in both numbering menus) restarts the list at a number on its first item, and on a later one starts a new list there (`setNumberingValue`).
On a note's anchor or inside a note: go to the note or back, convert it or all of its class, delete it (`noteEntries`). A click on a picture or a text box itself (not its `.textbox-content`), an index, a formula, a note anchor, an index entry or a field (date, cross-reference, citation, title/author/file name) node-selects it (`MENU_OBJECTS`, `nodePosOf` in `Editor.svelte`): a frame gets only its object menu (clipboard, delete, wrap, arrange, caption, alt text via `openAltText`), the atoms their entries above the text menu (index options, updates and delete, the formula dialog, Edit Field…, updating a fixed date). Edit Field and a double-click on those atoms (`extensions/fieldEdit.ts`) open the field's dialog filled from it: `DateFieldDialog`, `CrossRefDialog` with `editPos` (Apply puts a new reference in its place), `BibliographyDialog` with `editPos`, `IndexDialog` (title, levels, page numbers, leader, for the index at that position), the document properties for a `docInfoField`, `IndexEntryDialog` for an index entry (which also gets Delete Entry). In a table (`tableSelection.ts`'s `isInTable`, so a table selected whole too) Insert/Delete/Select/Move submenus (a move that cannot act greyed with its reason as `title`, kept hoverable by `aria-disabled`), merge, split of a merged cell (the grid split is the ribbon's dialog), Split Table, Convert to Text, a caption and Table properties… (`TablePropertiesDialog.svelte`); in a shown comment reply, resolve/reopen and delete. New Comment at a bare caret comments the word there (`startCommentDraft`, `wordRangeAt`).
Screen coordinates of a document position go through `coordsAt` (`extensions/overlay.ts`), never `view.coordsAtPos`: WebKit answers 0,0 at the end of a text node of right-to-left text in a right-to-left block, and `coordsAt` takes the caret's place from the character beside it (`caretBeside`).
