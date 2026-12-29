# The Back button on phones and tablets

`src/lib/utils/backButton.svelte.ts`, on devices whose main pointer is touch (`isTouch`), never in
embed mode, where the host owns the history. Back closes what is open first; with nothing open it
leaves the app as on any page.

## Layers

A layer is anything Back closes, kept in the order it opened:

- **Dialogs** register themselves: an observer on the `open` attribute sees each `<dialog>`. One
  taken out of the page without closing tells nobody, so while a dialog is open the list is read
  again every 400 ms. Back dispatches `cancel` and closes the dialog unless a handler prevents it,
  as Escape does, so a backup being written stays open.
- **Everything else** calls `backCloses(open, close)` as its component starts, or `backLayer(close)`
  outside a component (the content control's list): the ribbon's menus through `openMenu()`, panes
  lying over the document (`paneCovers`), the search bar, header and footer editing, pickers,
  context menus, modeless windows (Link, Bookmark, Cross-reference). **A new menu or window with an
  `open` state of its own needs this line.** A docked pane needs only its place in `dockedPanes`.

Focus mode, cropping, a frame's selection and the drawing modes are none: they are ways of working,
not something lying over the page.

## History entries

Each layer owns one entry with its depth in `history.state.edentextLayers`, all at one address.
`settle` compares that depth with the number of layers 80 ms after the last change: too few entries
are pushed, too many are left by one `history.go`. So a menu giving way to its dialog keeps its
entry, and one closed by a tap, Escape or its command takes it back. After the user's Back the
layers above the new depth close from the top; one that refuses gets an entry again.

- An entry is pushed when the layer opens, right after the tap: Chrome skips entries a page added
  without one.
- A reload keeps the entry and its depth but no layer, so the start goes back over what is left.
- The address belongs to the page: change it with `replaceAddress`, or an entry below brings back
  the session link that `reloadAlone` or leaving a session removed.
- A forward entry stays behind after going back; going there finds no layer and returns.
- Chrome on Android gives Back to an open modal dialog itself, before the history. The dialog then
  closes like by Escape and its entry goes the same way.

`tests/dom/phoneApp.mjs` drives it with real history navigation in Chromium and WebKit.
