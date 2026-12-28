# AutoText and templates pane

`TextLibraryPane.svelte` keeps the AutoText entries and the templates in view beside the page. It is
a view only: entries live in `storage/autoText.svelte.ts`, templates in `storage/ownTemplates.svelte.ts`
and `hostConfig.svelte.ts`, and saving goes through the dialogs the menus use. It docks as the
clipboard pane does (`panes.svelte.ts`); whether it is open and what is folded lasts
(`storage/textLibrary.svelte.ts`).

## What it lists

- **AutoText** by folder, subfolders before entries; entries in none are the group No folder, or
  stand directly below AutoText while there is no folder at all.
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

## Folders

A folder is a path, a list of names from the outermost in (`storage/folders.ts`), never one joined
string: a name may hold `/`, ` › ` or any other character. At most 5 levels, 500 folders, 120
characters a name. Names that differ only by case count as one where a folder is typed or moved, and
the reader is asked before two are merged; those already stored so stay two.

- A folder stays until it is deleted, also when its last entry leaves. Deleting one, after a
  question, moves what it holds one level up.
- `relocation()` maps every path for a rename, move, merge or deletion; entries, kept folders, bar
  ids and folded groups all go through it, the entries and the kept folders in one transaction.
- Moving is one function in the pane (`move`), reached by a drag, by Move to in the row's menu and by
  Ctrl+X on a row and Ctrl+V on another. `moveProblem()` refuses a folder in itself and a sixth level.
- The drag runs on pointer events, for mouse and pen, not on the browser's drag and drop: there is no
  data to drop, so the page never takes a row's text. A folder unfolds under a waiting pointer, the
  edges scroll, Escape cancels, and the click that ends a drag is swallowed.
- The built-in and the installation's templates have no folders.

## What is stored

Every name goes through `prefKey`, so an embedded editor has its own.

| Where | Key | Value |
| --- | --- | --- |
| IndexedDB `edentext-autotext`, store `entries` | entry id | `{id, name, shortcut, category, sub?, content}`: `category` the outermost folder (`''` none), `sub` the names below it, `content` nodes or an older entry's HTML |
| same | `:folders` | `{folders: string[][]}`, the folders kept on their own, empty ones included |
| localStorage `edentext-autotext` | | only without a database: an array of the same entries, and one element `{folders}` |
| IndexedDB `edentext-own-templates`, store `templates` | `m:<id>` | `{id, name, fileName, created, changed, size, preview, folder?}`: `preview` a picture's `{type, bytes}` or null, `folder` a path |
| same | `b:<id>` | the file's bytes (`Uint8Array`) |
| same | `folders` | `{folders: string[][]}` |
| localStorage `edentext-text-library` | | `{open, folded}`; folded folders are `c:<name>`, below that `p:<JSON path>`, of templates `f:<JSON path>` |

All folders are the kept ones, those the entries name and their ancestors (`allFolders`). A button on
the bar is `autoTextIn-<name>`, for a subfolder `autoTextAt-<JSON path>`.

0.19.0 reads the same database: it shows an entry under its outermost folder and leaves `sub` and
`:folders` in place, also when it changes the entry. From the localStorage list it takes over the
entries without their subfolders. The exported file is still `version: 1`, with `sub` and `folders`
added, which 0.19.0 skips. An imported file is bounded alike (`autoTextFile.ts`): what lies too deep
goes into the folder above, and the import says for how many.

`tests/unit/library-folders.test.ts` covers the model, `tests/dom/textLibraryUi.mjs` and
`libraryFoldersUi.mjs` the pane, 5,000 entries included.
