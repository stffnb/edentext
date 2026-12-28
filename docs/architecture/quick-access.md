# Quick access bar and Favorites tab

A row of the user's own commands above the tabs or below the ribbon. **Off by default**; a right
click on a ribbon command (Add to Quick Access Toolbar), Settings ▸ General or the command search
switch it on. Only the ribbon has it, not the island. It is a preference of the browser
(`edentext-quick-access`), not of the document, and a host application cannot set it; an embedded
editor keeps its own list.

The **Favorites tab** stands after View while it holds a command on offer; when it empties while open,
Home opens. Its commands stand with icon and name, three to a column, in up to 12 groups the user names
and orders (a group without a name shows a default one), 60 commands in all, each once. It fills the
same ways as the bar, in the same dialog, and is stored alike (`edentext-favorites`).

## How a command runs without its tab

The ribbon's own control `[data-cmd=id]` stays the one source; there is no second table of actions.
`runPinned` (`Ribbon.svelte`) clicks it, `commandStates` reads disabled, pressed and title from it
once a frame at most.

- A tab that is not open, or the whole band while it is collapsed, is rendered in `.backstage`, laid
  out but unseen and unreachable, only while a command on the bar or in the open Favorites tab needs it. It follows the editor 120 ms
  after the last transaction and is brought up to date before a command runs, so typing does not
  wait for it. With the bar off nothing is rendered and nothing observed.
- A contextual tab that is not shown has no control: the button is greyed (`ABSENT`) and its
  tooltip says so.
- An entry of a menu (`via`) opens the menu and clicks the entry before a paint. A greyed or missing
  entry leaves the menu open at the bar, which shows why.
- **Panels** open at the bar's button: `lendAnchor(button)` holds until the next press or key, and a
  panel mounting meanwhile takes that button. `anchored` and `pinPanels` do it by themselves; a picker
  that places its own panel asks `pickerAnchor` and shows it with `topLayer`, or with `borrowAnchor`
  where it is no popover. The run waits for the bar's own click to end, since pickers close on any
  click that is not theirs.
- The link, bookmark and cross-reference **windows** open at the button too (`windowPlace`); a second
  press closes them (`closePanel`).
- A press on the bar leaves the focus where it is, so the panel must close on Escape anywhere
  (`popover`). By keyboard the focus goes into the panel and back to the button.

- An **AutoText folder** (`autoTextIn-<name>`, a subfolder `autoTextAt-<JSON path>`,
  `storage/autoTextCategories.ts`) has no control: its button, with icon and name, opens
  `AutoTextCategoryMenu.svelte`, where its subfolders unfold in place. It is on offer while the folder
  is there; renaming, moving or deleting one goes into both lists. The command search leaves it out.

## Pieces

| File | Role |
| --- | --- |
| `ribbon/commandLists.ts` | What a button can stand for (`canPin`, no fields and no switches inside a menu), and the steps on a list: add, remove, move, at most 60; the same for groups |
| `ribbon/pinEntries.ts` | The menu entry putting a command on the bar or taking it off, for the ribbon and the AutoText pane |
| `ribbon/commandStates.svelte.ts` | A command's state, read from its control |
| `ribbon/commandIcons.ts`, `CommandFace.svelte` | Its icon or letter where the control is not there to look at; without one, its name |
| `ribbon/CommandButton.svelte` | One button standing in for a command, on any surface |
| `ribbon/CommandListEditor.svelte` | Everything on offer beside the chosen ones; knows nothing of where the list is used |
| `ribbon/QuickAccessBar.svelte`, `CustomizeCommandsDialog.svelte` | The bar and the frame of its dialog |
| `ribbon/tabs/FavoritesTab.svelte` | The Favorites tab's groups |
| `storage/quickAccess.svelte.ts`, `favorites.svelte.ts` | What is stored; follows another tab's change |

A new ribbon command is on offer by its entry in `commands.ts`; give it an icon in `commandIcons.ts`.
`tests/dom/quickAccess.mjs` fails when an offered command finds no control in the shown tabs; `tests/dom/favorites.mjs` covers the tab.
