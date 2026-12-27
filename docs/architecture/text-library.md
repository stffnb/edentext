# AutoText and templates pane

`TextLibraryPane.svelte` keeps the AutoText entries and the templates in view beside the page. It is
a view only: entries live in `storage/autoText.svelte.ts`, templates in `storage/ownTemplates.svelte.ts`
and `hostConfig.svelte.ts`, and saving goes through the dialogs the menus use. It docks as the
clipboard pane does (`panes.svelte.ts`); whether it is open and what is folded lasts
(`storage/textLibrary.svelte.ts`).

## What it lists

- **AutoText** by category (`groupEntries`); without any category the entries stand directly below.
- **Templates** as New from Template offers them: the reader's own (`ownTemplateOffer().shown`), then
  the installation's and the built-in ones (`templateOffer`). Where an installation or a host offers
  none, the section is gone; where nothing may be saved, so are its + and Duplicate.
- A click or Enter inserts an entry with `insertAutoTextEntry` into the active editor (body, header,
  note, text box) or runs the gallery's own handler, which asks about unsaved changes. A read-only
  text and Restrict Editing in any mode grey the entries, as the ribbon's groups are; with the host's `readOnly` the pane is not shown at all.
- A duplicate gets the first free `name (2)` and no shortcut, since a shortcut names one entry.

## The tree

One flat list of rows under `role="tree"`, with level, position and set size on each, so rows can be
left out: past 200 rows only those in view and a few around them are drawn, the tree's paddings
standing for the rest. The place is read as a share of `scrollHeight`, which holds at any interface
zoom. A hint is taller than a row, so it may stand only where all rows are drawn or at the end.

- One stop for Tab. Up/Down/Home/End walk the rows, the arrow towards the end unfolds, enters a
  group or goes to a row's buttons, the other one folds or goes to the group. F2 renames, Delete
  deletes after a question, Escape leaves a row's buttons.
- When the row with the keys scrolls out of the drawn part, the tree element holds the focus and the
  next arrow goes on from that row.
- A search shows its hits unfolded; folding meanwhile holds for that search only.

`tests/dom/textLibraryUi.mjs` covers it, 5,000 entries included.
