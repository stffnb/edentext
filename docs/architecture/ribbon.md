# The ribbon

A second chrome above the document, laid out like Word's ribbon. It does not replace the
floating command island — `chromeMode` picks which of the two mounts, so both can be used and
compared. Everything the ribbon drives is the same editor, through the same commands.

## The mode switch

`chromeMode: 'modern' | 'ribbon'` lives in `storage/theme.ts` beside the other UI-chrome prefs
(`edentext-chrome`, default `'ribbon'`). `App.svelte` forks on it: the ribbon docks as a plain
flex child, the island keeps its absolute overlay. The choice sits in *Settings ▸ General*
(`SettingsDialog.svelte`), reachable from both chromes, and only behind `import.meta.env.DEV`
while the island is a beta — a production build offers no way in, but a stored `'modern'` pref
still loads it. The island reaches every ribbon command too; see `docs/architecture/island.md`.

`--toolbar-overlay-h` is written **only** in modern mode (`editor.css` reads it with a 0px
fallback). Logic a tab holds beyond a one-line command lives in a framework-free module both
chromes import (`components/sectionSetup.ts`, `referenceState.ts`, `frameCommands.ts`,
`tableCells.ts`, `formatCommands.ts`, `reviewItems.ts`, `ribbon/contextTabs.ts`).

## Palette

Word's greys live in `--w-*` in `global.css` — its own token set, not the app's, so the two
chromes can look nothing alike while sharing a theme. The accent is **not** Word's blue but the
logo's slate, `--brand-slate` (`#4c6c8a`, 5.1:1 on the chrome and carries white); the tab's
active underline is 2.5px **inset 13px from each side**, not a full-width border.

The logo's other colour, `--brand-clay`, marks the **contextual tabs** — the ones that exist only
for the selected object — as their 2px bar, over a `--w-contextual` label darkened to stay
readable (the clay itself is 3.3:1 on white). Both brand tokens are defined once, from
`favicon.svg`; the modern chrome's island hairline already gradients between the same pair.

`.ribbon` remaps the app's own tokens onto that palette (`--color-surface`, `--color-primary`, `--toolbar-btn-size`, …), so every reused picker adopts the ribbon's look with no edit of its own; the **status bar** takes the same remap while the ribbon is mounted (`.statusbar.w-chrome`).

**Dark** flips only the colours: Word's dark neutrals (chrome `#1f1f1f`, surface `#292929`), both brand tones lightened (`#8fb3cd` / `#e2916f`); AllBlack takes Word's Black theme (`#0f0f0f`).

That lightened accent cannot also carry white text, so a **second** pair exists for the one place
the accent is a surface rather than a line: `--w-accent-fill` / `-fill-open`, on the File pill and
on `--color-primary` for the pickers (both equal the accent pair in light mode).

**Glyph accents.** Glyphs stay line icons; as in Office, about 50 give one part a colour
(`TINTS` in `icons.ts`, by path index: an outline, a solid part, or a 30 % wash under an outline),
named per kind of object once for both chromes (`TINT_OF`). Blue is the common accent and the
other three carry a meaning, so the band stays calm:

| Colour | Light / dark | Kinds |
|---|---|---|
| blue | `#2b7cd3` / `#4aa0e6` | shapes, text boxes, pictures, tables, charts, links, references, fields, review tools, breaks, the scissors |
| green | `#107c10` / `#6bc46d` | add, accept, the proofing tick |
| red | `#c42b1c` / `#f1707b` | delete, reject |
| orange | `#c55a11` / `#f2a15c` | the arranged object (wrap, layer order), header/footer band, the lock, the clipboard and the format brush |

`--w-icon-*` (`global.css`) clear 3:1 on chrome, hover and pressed in both themes; inline glyphs
(table toolbar, pickers) take the same `tint-s|f|w tint-<colour>` classes. A state colour (font
colour, highlight) is no accent; disabled or pressed island buttons and forced colours keep
`currentColor`. Settings ▸ General ▸ Icon colours puts `data-icon-colors` on `<html>`
(`storage/iconColors.svelte.ts`): `monochrome` drops every accent, `accent` draws all in `--w-accent`.

## Layout

```
Ribbon.svelte
├─ .ribbon-tabs     File pill · quick access (save, undo, redo) · tabs · Favorites (`quick-access.md`) · contextual tabs
│                   · spacer · command search · document name · appearance · settings · UI language
│                   one row that scrolls sideways; its menus are pinned fixed
└─ .ribbon-body     the active tab's groups, a fixed --w-ribbon-h (84px) band
```

The band's height never changes: it scrolls horizontally with a hidden scrollbar instead of
collapsing groups into popovers the way Word does when the window narrows (the main
simplification here, and the reason for the two things below). 84px is the tallest control in any tab — Table Layout's two-line `Insert above`, 65px — plus the
group footer and the band's padding, so no tab carries dead space above its buttons. Every metric
feeding that sum is pinned in px, line-heights included: a ratio hands the band's height to
whatever font resolves, and the group footers then hang out of the band.

**Reaching the hidden ends** (`RibbonScroll.svelte`, on the band's `.ribbon-band` and the strip's `.strip-scroll`, neither of which scrolls): a chevron with a fade on each side that has more, gone at that end so it never covers the last launcher; a click pages smoothly, held it glides on. A vertical wheel turns the row sideways unless a menu is open or the wheel is over a panel, dialog, scrolling list or focused number field; a sideways one stays native. `scrollLeft` runs negative towards the end of a right-to-left row in every engine, so edges read `Math.abs` and steps take the direction's sign. The chevrons are out of the tab order: a keyboard-focused control is scrolled clear of them (WebKit's Tab reaches buttons only with Option). A `display: contents` child (the tab list) is watched through its own children, so a contextual tab coming or going updates the chevrons. Checked by `tests/dom/bandScroll.mjs`.

**Wheel smoothing** (`wheelGlide.ts`). Every vertical wheel step, a mouse's or a trackpad's alike, moves a target (clamped, the direction's sign) and the scroller follows it as a critically damped spring by frame time (ω 40/s, 4 ms substeps, so alike at 60 and 120 Hz): a lone notch settles in about 120 ms, spinning keeps an even speed, a trackpad's stream trails by about 50 ms, and it never swings past the target. Telling a mouse from a trackpad was dropped: on macOS Chromium and WebKit deliver a notched wheel as accelerated pixel steps (4, 8, 12 … 120 px, 16–60 ms apart), which a size or timing rule moved at once, so the row stood still and then jumped up to 120 px in a frame (probe: a frame's step up to 12× its neighbours', 120× in Firefox; now at most about 1.5× in all three engines). The scroller's position is kept as a float, as engines round `scrollLeft` (WebKit dropped half-pixel steps, 28 px of a 359 px trackpad fling); only a `scrollLeft` more than 1 px from where the glide last put it (a chevron, `reveal`, the keyboard) stops the glide. A sideways scroller inside the row under the pointer (the style gallery) takes the step first and hands what its end leaves over to the row, in the same event. Reduced motion moves at once. A held chevron glides at 840 px/s by frame time on its own fractional position. Headless Chromium applies a native horizontal wheel at once, so it gave no reference curve. Smoothness is unit-tested on a fake clock and fake frames (`tests/unit/wheel-glide.test.ts`: a fast macOS mouse, notches and a trackpad stream at even 16.7 ms and jittered 8–25 ms frames, on a whole-pixel scroller): no step back, no frame leaving less than a fifth of a 40 px or larger step ahead, no still frame short of the target, the clamped sum as the end. A browser cannot judge it frame by frame: on a loaded CI runner frame times and the test's own input timers jitter (10 vs 23 ms), so an even glide read as a 3× spike. `tests/dom/bandScroll.mjs` replays the three kinds in the engines and asserts only the end and that a notch shows frames between landings. It runs under `reducedMotion: 'no-preference'` and resets to it after its reduced-motion check: `null` means the system's setting, and GitHub's macOS runner image turns Reduce motion on (`configure-system.sh`), so every later glide moved at once there.

The **tab strip** (File, quick access, tabs, search, name, theme, settings, language, logo) scrolls as one row; without it, a 700 px window cut it off after the first contextual tab, past the reach of a mouse. Only the collapse chevron is pinned at its end, outside the scroller, so the band can always be dropped or brought back; the search stays in the row, since pinning its 12rem would leave a phone no tabs, and Alt+Q brings it into view anyway. Whenever the open tab changes (a click on one half under a chevron, the arrows, a command from the search, a contextual tab opening itself), `reveal` scrolls it clear of the chevrons.

A chevron at the strip's end drops the band, leaving the strip (`edentext-ribbon-collapsed`); any tab brings it back (Word floats it over the document until the next click, not built); in the band's corner it covered the launcher at the scrolling edge. A column of small buttons (`.rb-col`) wraps into a second one past the band's three rows (`RibbonGroup.svelte`), so no group pushes its label off the band; it is a grid flowing into columns, since Safari sizes a wrapping column flexbox to its first column and the second painted over the next buttons.

- **A menu must leave the flow.** `.ribbon-body` clips its own overflow, so the `anchored` action
  (`ribbon/menu.svelte.ts`) switches a panel to `position: fixed` and pins it under its wrapper,
  clamped inside the window, from the anchor's start edge (the right one in a right-to-left
  interface, `pinInline`). Panels drop below the **whole band**, not below their own button —
  inside it they would cover the controls and group labels underneath. A panel has to be out of
  the flow (`position: absolute`) *before* it mounts: in it, it stretches the wrapper `anchored`
  measures and lands its own height too low.
- **A reused picker anchors its panel itself**, and no prop says when it opened. `pinPanels`,
  one action on the band, watches for a mounted absolutely-positioned node and pins that; the
  ColorPicker places its own and only needs the band-aware top. Reading that position computes
  the style of the whole document, and the band rebuilds its galleries whenever a document is
  opened — 300 ms there, for 40 buttons and no panel — so records are classified at once only
  within a second of a click or key in the band, and a task later otherwise.
- **Insert caption sits in three tabs**: References, as in both products, and the picture/shape
  and Table Layout tabs, open anyway when you caption something. Each mounts its own
  `CaptionDialog`, which reads the caret for its category, so the copies need no props.
- **No unlabelled one-off buttons.** As in Word, the horizontal line is an entry of Home ▸
  Borders (`ParagraphBorderPicker`, both chromes) and the page's vertical alignment the end of the
  Margins menu (Word: Page Setup ▸ Layout); the search reaches both `via` those menus.
- **Heading Numbering sits in the table-of-contents group** (LibreOffice: Tools): it opens the
  style manager's Chapters tab, the numbering being part of the document's style sheet.
- **Each wrapper names the menu it owns.** One shared open-menu id means every `clickOutside`
  sees every mousedown; without the id each wrapper would close a sibling's open menu, and the
  click on one of its rows would never land. Where the ribbon and a floating toolbar both
  mount a menu of one id, a mousedown inside any wrapper of that id counts as inside, so
  neither closes the panel its twin just opened.
- **The header/footer switches ride the Insert tab's Options menu.** Different first page,
  different odd/even and the two zone distances used to be in `ToolbarExpanded` alone, so the
  default chrome could reach the first-page and even-page variants only through an import.
- **Two inputs carry `.file-input`**: the document one in `App.svelte` and the Insert tab's
  picture one. The ribbon's comes first in the DOM, so a bare class selector opens a picture
  chooser whenever that tab is showing — the browser runs qualify theirs by `accept`.

## Pieces

| File | Role |
| --- | --- |
| `Ribbon.svelte` | Shell, tab state, the File menu, which contextual tabs are shown |
| `CommandSearch.svelte`, `commands.ts` | The search box and its command index; see *Command search* |
| `RibbonGroup.svelte` | A group: its controls, its visible label, Word's ↘ dialog launcher |
| `RibbonButton.svelte` | `big` / `small` / `icon`, plus the split button. Hover paints the **icon box**, not the whole button. A big label wraps onto two lines at a 78px cap and its caret rides beside the icon, so a three-word label costs width instead of a third row; a one- or two-word label takes the width it wraps at instead of the cap, and a German compound wider than the cap therefore widens its button rather than painting over the neighbour |
| `RibbonMenu.svelte` | The dropdown panel; its look is global CSS, since its rows come from a caller's snippet |
| `Icon.svelte`, `icons.ts` | Path data on a 16-unit canvas. `pinnedStroke(size)` holds the painted stroke at ~1.5px on large glyphs and ~1.1px on small ones, so 14px and 28px icons read as one family |
| `menu.svelte.ts` | The one open-menu id, `anchored`, `pinPanels`, `clickOutside`; `lendAnchor` for the quick access bar, see `quick-access.md` |
| `selection.ts` | `saveRange` / `withRange` — a popover steals focus, so the range is replayed before the command |
| `fontList.svelte.ts` | Recent, web-safe and detected fonts, shared by every font picker |
| `controls/` | Font family box (Enter takes a name in no list as typed, as the island's does), font size box, style gallery, the sort menu (`SortMenu.svelte`: paragraphs, a list, a table's rows). A style in a gallery or menu carries `data-style` (and `data-family`, unless a paragraph style's): the right click (`styleItems`, `Ribbon.svelte`) then offers Modify…, the style manager on it, and for text styles Update from selection (`styleFromSelection.ts`, shared with the manager) before the entries for its button. |
| `.rb-captioned` (global.css) | Wraps a reused picker standing alone in a group: its trigger grows to the big button's 32px box and 28px glyph, so a group of pickers and a group of buttons are the same size |
| `tabs/` | One file per tab |

Reading what the selection formats is **not** here: `utils/selectionFormat.ts` answers it framework-free (`uniformFont`, `uniformFontSize`, `shownPara`, `shownIndent`), each returning the shared value or `''` (a paragraph property: `undefined`) when the selection mixes two. A paragraph property is the one in force, its style's where the block has none; its fields commit through `utils/fieldCommit.ts`, which leaves the document alone unless something else was typed.

## Tabs

Fixed: **File** (a menu, not a backstage) · **Home** · **Insert** · **Layout** · **References** ·
**Review** · **View**. Contextual, shown while the caret is in the object: **Table Design**,
**Table Layout**, **Picture Format**, **Shape Format**, **Header & Footer** — a tab that
disappears hands the strip back to Home. Picture and Shape Format keep the wrap modes in one Wrap Text menu, its icon the current mode's, with the space to text below the modes; Crop is a split button, its menu the four sides, and so is Rotate: it turns right a quarter, its menu either way. Bring Forward and Send Backward are splits as Word's (one step; the menu adds the layer's end and in front of or behind the text, the wrap's `inFront`), their main half disabled where the step cannot run while the menu stays open (`caretDisabled`); their glyphs' moved square, like the Wrap Text glyphs' frame, takes the arranged object's orange. The floating toolbar keeps its four-entry order menu. Beside them the Position button (anchor icon) drops the anchor, the reference, both offsets and a text box's alignment across its band (top and bottom wrap only) in one aligned grid (`positionFields`, `toolbar/MenuFields.svelte`, which also draws a list), shared with the frame toolbars' Position menu; a field applies on Enter, blur or choice and leaves the menu open, and a greyed one says why in its title (in the line: no position). Picture Format keeps Word's narrow groups: Size shows width over height and keeps the scale and the ratio lock in a *Size options* menu; Adjust is three dropdowns, Corrections (brightness, contrast), Color (the colour modes, the current one checked) and Transparency (presets and a field); Picture border is the colour split whose palette ends in the weight and the dashes (ColorPicker's `extra`, `captionClicks` ignoring a click in it). Shape Format follows Word's too: Fill color keeps the transparency and the gradient under its palette and Shape outline the weight and dashes; Text stacks three dropdowns, Text direction, Align text (with the inner margin and Grow with text) and Transform; Size shows width over height and keeps the angle, a line's mirroring and its arrows in *Size options*. The search reaches each field `via` its menu; where the text box toolbar shows one as a control of its own, `ISLAND_PLACE` drops the ribbon's `via`.

Home's Text Direction button shows only where the interface, the document's language, a page or a
block (`hasRtlBlock`, in a text box too) runs right to left. Elsewhere it is out of sight but still rendered, so the
command search and pinned buttons work it; the Paragraph dialog and the keys set the direction too.

**Review**'s Spelling button goes to the next error; its arrow (with checking off, the button too) opens
the check's switch, the grammar switch and the languages (`components/spellLanguage.svelte.ts`, shared with the
status bar's picker). `App.svelte`'s `checksSpelling`/`setSpelling` is the one switch it shares with Settings: off is the
app's setting or the document's "No spell check", and on again restores the language the document had before.

**Header & Footer** is the one that opens itself: a zone is entered to work on the zone, so
`hfActive` both shows the tab and selects it. It carries what a zone can do — the jump between
header and footer, the page-number/page-count/chapter/date fields, different first page / different odd & even as
checkboxes and the two edge distances as fields **in the band** rather than in the Insert tab's
menu (which zone one is editing depends on them, so they are read as often as set), the Tabs
dialog the running head's stops ride on, Link to previous (a toggle for the open zone's
section and kind, greyed in the first section, from `hfLink.svelte.ts`) and Close. Its commands
need no editor of their own: `App.svelte` hands the ribbon `activeEditor`, which is the zone's
editor while one is open.

## Command search

Word's search box (Alt+Q) sits in the tab strip after the spacer. `ribbon/commands.ts` is its
index: an id, the tab it lives on (`null` for the File menu) and a label read from the existing
catalog keys. A hit switches to that tab, or opens the File menu, and clicks the control marked
`data-cmd="<id>"` (`RibbonButton`'s `cmd` prop; a reused picker's wrapper carries it, a
`display: contents` `.rb-cmd` span where it has none). The control therefore stays the only place a
command is defined, a disabled one stays disabled, and the user sees where it lives.
A control whose command the selection refuses is disabled by its `can()`, never lit to do nothing.

A menu entry names its opener in `via`: the opener is clicked first, then the entry. A text field or
select is focused instead of clicked, and a colour split opens its palette through the chevron. The
gallery's paragraph styles join the index at run time as `style-<name>`. A command shared by the
picture and shape tabs lists both and runs in whichever is shown. Export's formats (`pdfOptions`, …)
have `via: 'export'`: the dialog opens with the hit's format picked (`dialog[open]` counts as ribbon).

Matching folds case and diacritics and ranks a label prefix over a word start over a substring. The
English label always matches too, so "table" works under every UI language. An empty query lists the
last five commands used (`edentext-recent-commands`). Contextual-tab commands are offered only while
their tab is shown. `tests/unit/command-search.test.ts` fails when an indexed id has no control,
in the ribbon or in the island.

## Dialogs

`ParagraphDialog` opens from Word's ↘ launcher in a group's corner; it is chrome-agnostic, and the island opens it from its own launcher. It writes on OK or Apply only, through `editor/draft.ts`, as the Character and Table Properties dialogs do (`DraftDialog.svelte`). `TabsDialog` is one of the event-opened dialogs below.

Every dialog opened by an **event** — link (Ctrl+K, the context menu), bookmark, cross-reference,
formula (a double-click on one), tabs (a double-click on a ruler stop, the paragraph dialog's and the header/footer Tabs buttons) — is mounted once by `EventDialogs.svelte` in `App.svelte`,
outside both chromes, not in the Insert tab or category whose buttons also open it: only the open
one is mounted, so a listener there would hear nothing while another is up. The tab's buttons fire the same
events; a formula event without a position starts an empty dialog. The bookmark and
cross-reference windows are modeless and movable, and both are top-layer popovers: a fixed one
resolves against the modern chrome's transformed toolbar stack (`docs/architecture/formatting.md`).

The Font launcher opens `CharacterDialog` (Ctrl+D), which also sets spacing, kerning and width.

## What retiring the modern chrome would free

Not a plan: `Toolbar.svelte`, `ToolbarExpanded.svelte`, `toolbar/`, the overlay island, `--toolbar-overlay-h`, the `pointer-events` opt-ins and the toolbar prefs; shared modules and `EventDialogs.svelte` stay.
