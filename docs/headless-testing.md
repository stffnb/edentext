# Headless browser testing

Rendering, layout and interaction are verified by driving the live app in a headless browser: pagination, list-marker/float layout, table sizing, header/footer, theme colors, image drag/resize, ODF round trips and PDF export. **The container is linux arm64 (`uname -m` → `aarch64`).**

- **Don't** use `puppeteer` / `npx @puppeteer/browsers install chrome-headless-shell`: they fetch an x86-64 Chrome that can't run here (`rosetta error: failed to open elf at /lib64/ld-linux-x86-64.so.2`). No arm64 chrome-headless-shell build exists.
- **Use Playwright's Chromium** (native arm64): `npm install --no-save playwright-core && npx playwright-core install chromium` → binary at `~/.cache/ms-playwright/chromium-*/chrome-linux/chrome`. Playwright's `install-deps` host check errors out, but the libs install via apt: `apt-get install -y libdbus-1-3 libnss3 libnspr4 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2 libatspi2.0-0 libpango-1.0-0 libcairo2`. Launch with playwright-core, `executablePath` at that binary, `args: ['--no-sandbox']`.

Then load `npm run dev`, inject a document into `localStorage['edentext-doc']`, reload, and read live DOM geometry (`getBoundingClientRect`, `Range.getClientRects`) or screenshot. This is the only way to exercise the editor's live ProseMirror NodeViews (e.g. the image node), which `generateHTML` can't reproduce. The `debug/pagebreak-debug-*.json` snapshots carry the live `doc` JSON and can be injected as they are.

For PDF-export repros specifically: replicate `pdf.ts`'s clone + `html2canvas(...)` inside `page.evaluate` and read the canvas back as a PNG — capturing the real jsPDF `doc.save()` download tends to hang in headless. Inspect output PDFs with poppler-utils (`apt-get install -y poppler-utils`: `pdftoppm`, `pdfimages`, `pdftotext`).

## The four committed browser runs

CI skips these and the other editor legs when nothing else changed since the last green push
to `main` than the website (`site/`, `scripts/site/`, `scripts/add-site.mjs`), the README, the
changelog, `docs/**/*.md` or our own version number, as in a release commit
(`scripts/ci-changes.sh`).
A run started by hand (`workflow_dispatch`) always runs them all.

`npm run test:smoke` and `npm run test:dom` automate these probes: both boot
`dist/` headless through `tests/browser.mjs` (preview server, checklist, `pageerror`
collector) and fail on any uncaught page error. The DOM run keeps the pagination
invariants of pass 4 below — one page count through a settle, a reload, a zoom, a page
break and its undo — which is the only test `src/lib/components/**` has. Last, it opens
every ribbon menu in the dark theme and fails on a glyph or label within 2:1 of the colour
behind it — a colour a control fixed instead of taking the theme's. `tests/dom/floatingContrast.mjs` (alone: `DOM_PORT=n node tests/dom/floatingContrast.mjs`, on a dev server at `DOM_PORT+2`) opens the hover hints over a link and a change, the balloons (one author per palette colour), context menu, a ribbon menu, the search, the find bar, the link window, a form control's arrow and list, the table toolbar and the header zone's tag and bar in light, dark and all black, and fails on text under 4.5:1 (a glyph under 3:1) against its composited backdrop. `openApp` gives
`browser.close` a 10 s deadline: Chromium can leave it unanswered after the page grid.
`tests/dom/phoneScreens.mjs` (alone, `SWEEP_LOG=1` names each) opens every window and menu at 360x640 and 640x360 and fails on a control no scroll brings to a finger.
It ends with the **chrome sweep** (`tests/dom/chrome.mjs`, alone: `DOM_PORT=n node
tests/dom/chrome.mjs [context|features|windows]`, `SWEEP_LOG=1|2` for detail), on a dev
server at `DOM_PORT+1` so the page imports the command index: with the hidden features off
none of their commands is in the ribbon, its menus, the context menu or the search, and on
the search offers each; every dialog, pane and menu of its list, each tab of it, in en/dark,
de/light and ar/dark has nothing cut off by its box, no scrolling part that also scrolls
sideways, no unfilled label and nothing under 2:1;
and in eight selection contexts every visible control, each menu entry the search reaches
(`via`), each context menu entry and each entry of a frame's floating toolbar menus runs
with no page or console error, closes on Escape with the keys not on the body, leaves a
document the schema accepts and undoes back to it. Its skip list is what leaves the page.

`DOM_PART=1..5` runs one of the DOM run's five parts from a fresh app, a list such as `4,5`
several in turn (CI runs them as parallel jobs, WebKit in three, smoke and monkey with part 2):
the inline checks up to the page grid, then `pageFill` and `tableBreak`; the rest of them from the dark theme on with the PDF and column modules; caret, views and the
UI modules from `frameUi` to `tableCaret`, which go on from the views' page; the chrome and
values sweeps and the modules from `floatingContrast` to `webSizes`, each on a browser or
page of its own; and `endnotes` to `pageCopies` with `layoutConsistency`. Unset, it runs all.
`npm run test:dom:parallel` runs the five side by side on one machine (same `BROWSER`):
Vite 8 refuses a second preview server for a project — each `vite preview` and `vite`
writes a lock to `<cacheDir>/lock/` and fails on a live one of the same command — so
`tests/dom/parallel.mjs` builds (`--no-build` serves the `dist/` there is), starts one
preview past the lock on the first free port pair from 4185 (or `DOM_PORT`) and hands it to every part;
part 4's dev server at `DOM_PORT+1` has a cache of its own (`devServer`) and so a lock of its
own; the offline check's preview there passes the lock by (`previewServer(port, true)`). Each part logs to a file (`DOM_LOG_DIR`, else the OS temp dir); the run prints each
part's ✓/✗ and its ✗ lines and fails on a red or crashed part. Past `DOM_PARALLEL_MIN`
(40) minutes it stops: it signals only the processes it started and their descendants,
noted by pid and start time while it ran. It takes as long as part 4, which runs as long
alone (on a laptop 10 min in Chromium, 7 in Firefox, 12 in WebKit; the read gate's
control-by-control walk is 2 × 140 s of it), against about 30 for the parts one after another.
`BROWSER=all` builds once and runs the three engines at the same time (ports `DOM_PORT`, +10,
+20): 29 minutes instead of 75 in turn on 18 cores, at a load of about 18. Use it for a final
run on a machine with that many cores; on a smaller one the time limits may run out.

**On a phone.** `phoneInput.mjs` (writing with the keyboard on the screen) and
`phoneSafety.mjs` (a hidden tab the system ends) run in the DOM run as a Pixel 7 in Chromium
and an iPhone 14 in WebKit, about 15 s together; Firefox skips them. Alone: `DOM_PORT=n
[BROWSER=webkit] node tests/dom/phoneInput.mjs`. Their helpers are in `tests/dom/phone.mjs`:
`openPhone`, `phoneKeyboard`, `hide`, `killAndRestore`. Android's compositions come over CDP and
are the browser's own; the hidden state is a dispatched `visibilitychange` and the kill a reload
whose leaving events nobody hears. On iOS keys and inserted text stand in for the keyboard.

`npm run test:layout` and `npm run test:monkey` run against the dev server (Vite serves
TypeScript, so a page imports `src/` and `tests/` modules directly). A dev server `devServer`
starts itself is first warmed: it requests the whole module graph, lazy chunks included,
and its dependencies are bundled before the first page loads; a cold first load took long
enough under load to time out a test's first click or `live` wait. Its pages take no hot
update: a source edited or merged mid-run remounted the editor away from a collab leg's
bound Yjs doc, so nothing typed reached the other client. The **layout run**
opens every corpus and showcase document plus `LAYOUT_SEEDS` fuzz seeds, holds the editor's
page count against LibreOffice's PDF (`soffice` + `pdfinfo`, a page or a tenth of slack)
and checks the rendered lines: none overlap, none sit in the page gap or past the sheet,
none cross a single-section document's margins, no heading ends a page or column, nothing
is wider than the page. A tab's box, a frame, a formula and the decor are not lines.
It then holds the document against `tests/layout/baseline.json`, which records where each
page starts, where the pictures and boxes of the first four pages' headers and footers stand
(`frames`, no line of text moves with one; `22-hf-frames` holds the shapes) and what the load
cost: a page starting elsewhere or a frame over 2px off is a layout change the run prints,
and a load is judged after the run against its median slowdown (records under 0.5s count
as 0.5s): a load over three times its record plus a second and over three times that
median is a regression, while a run slow as a whole only prints its median. The
baseline is keyed by engine and platform (line breaking is theirs) and `LAYOUT_UPDATE=1`
records it again — the answer to a deliberate change, never to a surprise. A `[regex]`
argument limits the run to the documents whose name matches. LibreOffice's counts are
cached by the document's hash in `node_modules/.cache/layout-pages.json`: a count is the
file's and never our code's, so a run after an editor change has nothing to convert —
`--no-cache` after installing or removing a font, which does change what it renders.
LibreOffice places a font's line gap per platform (`docs/architecture/styles.md`), so off
Linux `LAYOUT_LO=docker` converts with CI's build in a container (`tests/layout/lo.Dockerfile`,
the version read from `ci.yml`, the image built once); its counts are cached apart.
On macOS a headless soffice sees only the fonts it ships, so the run hands it
`tests/layout/mac-fonts.conf`: the system's folders (Georgia and others), and Liberation Serif
for a family nobody has, as in the editor. Homebrew's own `fonts.conf` puts a wide Japanese
face there, which nearly doubles such a document's pages. A set `FONTCONFIG_FILE` wins.
**Local documents**, real-world files that may not be committed, lie in `edentext-testdocs/`
beside the main checkout (`tests/localDocs.mjs`, `EDENTEXT_TESTDOCS`), with their own
`layout-baseline.json` and the page-count cache, so no name reaches the repository. So that
the folder can grow without the run growing with it, each recorded document keeps its
traits (node and mark types by format, in body and zones, sections, mixed page sizes,
header/footer frames and tables, over 20 and 100 pages) and a run takes only the **core set**: the
fewest documents, cheapest load first, that between them still show every trait, plus any
not yet recorded, which are recorded on that first run, findings included: a local
document fails only with more findings than it was recorded with. A document adding no trait costs
the everyday run nothing. Documents in `long_documents/` (recorded as `local/long/<file>`)
never join it, recorded or not: only `LAYOUT_LOCAL=all` or a pattern naming them runs them,
with five times the load and settle limits. A byte-identical copy runs once and is named as
removable. `--plan` prints the choice; `LAYOUT_LOCAL=all` runs the whole
folder (before a release, after a change to pagination or an importer), `LAYOUT_LOCAL=0` none.
The **monkey run** replays `MONKEY_OPS` random keys and commands per seed
(`MONKEY_SEED`, `MONKEY_RUNS`, `MONKEY_DOC`; the whole run fails past `MONKEY_DEADLINE_MIN`, 45) on a corpus document — typing, formatting,
lists, tables, notes, frames, columns, sorting, AutoText entries saved and put in, copies
pasted from the clipboard's history one by one or all together — and checks after each:
no uncaught error, a document its own schema accepts; at the end undo back to the opened
file and redo forward, then Save As both formats, xmllint each against the schemas and read
it back through the app's importer. `MONKEY_STORES` (1) multiplies the weight of the sorting,
AutoText and clipboard ops; each seed starts with both stores empty. A failing seed prints its last ops and keeps the file
and both documents under the OS temp dir. Found so far: a note inserted in a text box or a
text box in a note breaks the ODT's XML, and a table in a cell is dropped on save — both
commands now refuse there; a page break inside a columns section was
shown nowhere and written by DOCX alone; an `.odt` dropped
every block of a list item after the first, and a header row that the table did not ask to
repeat came back as ordinary cells. Then: setting one of a heading's two vertical margins
zeroed the other in the `.odt` (LibreOffice pairs them); a page break before a list item
reached neither file; a list item's further blocks lost their own alignment, spacing and
line height in the `.odt`; a run could be subscript and superscript at once; and typing
over a selection that spans two blocks let the contenteditable's own span land a whole CSS
font stack, and a weight already saying `bold`, in the document. A list in a table cell
shifted every body list item's own style by as many items as the cell held; and a heading
inside a list item came back from the `.odt` as a paragraph. In a note's own text the
`.docx` lost a formula, a ruby and a leading tab, and a heading in a table cell lost the
margin it did not set; a list toggle could pull a note anchor into a text box, where the
`.docx` silently dropped anchor and note. A running-head or date field in a zone
lost its own formatting in the `.docx`: the library's simple field writes a bare run.
Typing over a selection spanning two header cells left a half-header first row, which no
file keeps. One finding was the checker's own: libxml2's RelaxNG cannot match an element
the ODF schema declares by name class inside a `<text:span>` (the statistic fields), so a
formatted page count in a zone read as invalid — LibreOffice writes the same span.
The run's own `focus(pos)` is snapped to the next text position: TipTap makes the selection
wherever it is told, and Enter on a caret between two list items throws out of prosemirror —
a place the view itself never puts one.
In Firefox: a page break set inside a text box, which neither format keeps, so the same
plugin now sweeps it from a table cell and a note body too; and the run's 1x1 PNG had a
truncated IDAT, which only Firefox reports — the same broken bytes were in eleven fixtures.
WebKit raises `ResizeObserver loop completed with undelivered notifications` as a page
error — the text box refits the wrapper it observes, so the browser defers the rest of the
round. That converging loop is one message `collectErrors` drops; the other is WebKit's
`Fetch API cannot load … due to access control checks` while the page navigates: WebKit
refuses every fetch a page starts after a reload or `goto` began (a dictionary's wasm data
URL, or the HEAD request of `utils/loadFailure.ts` after a chunk the navigation cut off), and
Playwright reports that log line as a page error even when the fetch's rejection is caught.
Outside a navigation it still fails the run.
A comment over a line break also marks the `hardBreak`, which no file carries and the
comment's own text runs keep — `normalize` skips the marks of an inline atom, the picture
and the formula with it.
Then the table run: promoting a cell to a header dropped every attr it had; a replace
reaching into a table left the cell it landed in without its column weight, so redo (which
replays the recorded step) restored one the edit itself had lost; a list toggle wrapped a
table into a list item, where the `.odt` drops it; and a heading in a cell came back from
the `.docx` carrying its size as direct formatting. A list's `listStyleName` is no longer
compared: direct formatting on a marker makes the file keep the resolved automatic clone
instead, and `corpus.test.ts` holds the plain round trip. Its marker char goes the same
way — a list that lost its name carries the char the style drew, so both sides compare the
drawn one, as the kind already did.
Text effects come from a stream of their own (`MONKEY_FX`, the share of extra ops, 0.25 by
default): outline, shadow and glow with random colours and sizes over their whole ranges
(a file's 150 pt glow included), the plain ones, relief, the gallery, clearing, colour and
size marks, and a copy or cut pasted elsewhere through ProseMirror's clipboard events. After
each op every run whose mark holds an effect has to draw it, with no NaN or undefined in the
style and a `text-shadow` the browser computes; the `.odt` is compared through
`odtEffectFallback`. Found: a command held a lowercase colour or a value off the 0.01 grid
that the `.docx` read back normalized, and a pasted span's colour stayed `rgb()`, which the
`.odt` wrote as an invalid `fo:color`.
A list nested past the ninth level wrote a `w:ilvl` the schema refuses, and the `.odt` read every level past the sixth as the top list's kind, its list styles having six; the editor now indents to the ninth and both files clamp a deeper one.
A table the columns flow cut at a page kept its second part's `joinPrev` after an edit gave that fragment another gap, so the editor held one table where both files wrote two; such a part is now a table of its own.
Recording: a paragraph that Delete pulled into a list joined the list after it too, whose own `start` and continued numbering rejecting never gave back.
Still open: a run set to the body's own font, in a columns section, kept its family on the
held side once in four runs of the same seed chain — the flow rewrites such a document
between frames, which is why that leg leaves the history unchecked too.
Both header/footer zones go first, before the body ops can cut the document to one page.
The run draws the two variant flags and the zone distances from the ribbon's Insert tab
(Options) — with them on, a double-click on pages 1 to 3 in turn is one session per
variant — and edits each with `MONKEY_HF_OPS` ops of the zone's own schema: runs, breaks,
the insert bar's three fields, inline images, left by Done. `16-hf-variants` brings the
same six zones in through the import path instead. Then one flag is flipped **while a
zone is open**, which ends the edit (`App.svelte` drops `hfActive` with it): the text
typed before the flip has to be in the zones all the same. A zone is no part of the
document, so the saved file is the only thing that reports on it: the round trip holds
the zones the app's storage keeps against the ones the importer gives back, per section
and per variant in play. Undo is not among the zone's keys — a pass falls into one
history group, so a single Mod+Z would empty the zone and the round trip would compare
nothing. Every run opens its document through `input.file-input[accept*=".odt"]`: the
Insert tab carries a second `.file-input` for pictures, and a bare class selector picks
whichever the ribbon happens to be showing.

`BROWSER=chromium|firefox|webkit` picks the engine (Chromium by default; the others via
`npx playwright-core install firefox webkit`). CI runs both on all three, one per matrix
leg, WebKit on macOS because only there its text shaping is Safari's. The engines are
the ones behind `build.target` in `vite.config.ts`; a browser older than that target
fails to parse the bundle and no run reaches it. Playwright's WebKit is the engine, not
Safari: storage eviction, the install prompt and iOS input are outside the matrix.

## Finding bugs outside the test suite

`npm run test:coverage` says where to look: the logic modules are dense with tests,
`src/lib/components/**` and `App.svelte` are at **0%** — every bug found this way so far
lived there. Give each probe a `pageerror` + `console.error` collector; that alone reports
faults nobody predicted (two of six were found by clicking controls and reading the console).

Four passes, in order of cost:

1. **Edges** — junk in every `edentext-*` key, truncated/renamed/empty archives, a full localStorage, no IndexedDB, page-tall images, 400-section documents.
2. **Breadth** — click every control of every tab, watch only for uncaught errors.
3. **Semantics** — not "does it crash" but "is the answer right": reject a tracked change and compare against the original, TOC page numbers against the measured page of each heading, a numeric sort against 3/10/25. The worst bug found (a reject that ate the original text) crashes nothing.
4. **Invariants** — snapshot → act → undo → compare; page count stable over reloads; save → reopen; `.docx` and `.odt` of one corpus fixture giving identical counts.

**A hunt for layout that differs after edits.** `tests/dom/layoutConsistency.mjs` runs its
seeded edit series once per document in the DOM run; for a hunt widen it, not for CI:
`CONSISTENCY_SEEDS=1,2,3,4,5 CONSISTENCY_STEPS=50 CONSISTENCY_DUMP=<dir> DOM_PORT=4185
BROWSER=chromium node tests/dom/layoutConsistency.mjs` (about an hour per engine; add
`CONSISTENCY_ONLY=<document>` to narrow it). Each finding names its seed, step and edit, and
whether the document opened afresh breaks the page's rule too (then the rule is off, not the
edit); the dump directory keeps the document the step left, to open by hand. The second tab gets
the document as a file holds it (`whole`: the column flow's page cuts joined again), so it cuts
its sections itself — handed the cuts the edits left, it agreed with them and saw no stale cut. It must keep the
page's rule too (its debug problems), since a fresh cut can break it where the edited one does not. A fixed finding
becomes a document, an edit kind or a part of the standard run.

Then repro minimally and take a stack trace off the **dev** server (sourcemaps) with
`Error.stackTraceLimit = 300` — the default ten frames stop above the cause.

**False alarms.** Three of four conspicuous signals were caused by the probe itself:
`Range.getClientRects` also returns container rects (a layout checker built on it is noise),
a stale button index reads as a dead control, and clicking `.tiptap > p` by index hits a
different block once an edit has reflowed the document. Two more from the DOM run: TipTap's
`focus()` lands on the next animation frame, so a key sent right after it is lost unless
`document.activeElement` is awaited; and a page break before the empty last paragraph yields
no page. Reproduce deterministically before touching any code.

**DOCX coverage** (`tests/unit/docx-coverage.test.ts`, generator `tests/docxAudit.ts`): every WordprocessingML element and attribute of the vendored schema goes once through open and save; the table lists what is lost and why, so a loss fixed must leave it and a new one fails.
