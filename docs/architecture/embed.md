# Embed mode

Another web application can show EdenText in an iframe and keep the document itself;
`?embed=1` (`src/lib/embed/mode.ts`) opens the normal app with these changes:

- **No document is stored.** `embedded` makes `docScope.ts`'s `volatile` true, so the document, its pictures, snapshots, embedded fonts and recent files stay in memory. `main.ts` starts no tab presence, prune or service worker, and `resolve()` claims no `sessionStorage` slot. What the host sets in `init`/`configure` and the AI settings typed inside the frame (provider, endpoint, key) last for the page only, so a page framing the editor leaves no name or key behind. Settings ▸ Storage, whose choices are about the browser copy, is hidden.
- **Preferences of their own.** What the reader picks (theme, accent, language, user name, zoom, ruler, views, ribbon, recent fonts and characters, personal dictionary, AutoCorrect, shortcuts, panes) stays in `localStorage` between visits under `embed:<key>` (`storage/prefs.ts`, the only module that touches preference storage; `prefs.test.ts` fails on any other). A browser partitions storage per embedding site, but a host on the editor's own origin shares it with the full editor: the prefix keeps the two apart both ways, with no fallback to the bare keys (settings stored there before the prefix are not carried over), and a `storage` event only counts in its own namespace. index.html's head script reads theme and language the same way. AutoText entries are in an IndexedDB database of their own, its name prefixed the same way (`storage/autoText.ts`). The frame lists none of the full editor's documents, versions or recent files. Host options still win and are never stored.
- **The host owns the file.** Both chromes and the command search drop New, Open, Browser
  documents, Save As (with its template formats) and, without a `templates` option, From template
  (`HOST_FILE_COMMANDS`, `templateOffer`). Save, its button and Ctrl+S send
  `saveRequest` to the host. The name field is read-only, and there is no unload warning
  and no `launchQueue`. Print, PDF, protection and document properties stay.
- **Attribution.** The status bar shows `PoweredBy.svelte`, a link to `https://edentext.app/?from=embed`, the address and query [`NOTICE.md`](../../NOTICE.md) names. edentext.app forwards that address (and the About window's `?from=app`) to its product page before the editor loads; the destination is `ATTRIBUTION_LANDING` in the deploy job (`.github/workflows/ci.yml`, `attributionLanding` in `vite.config.ts`), and no other build forwards. NOTICE.md
  makes keeping it, the chrome's logo and the name on the start screen additional terms under AGPL §7; no build
  setting leaves them out. The start screen stands 1.4 s in the frame on each load (fonts loading behind it, 3 s at most, no wait for `init`), with "Powered by" above the wordmark (`html.sp-embed`, from index.html's head script), taking no user input meanwhile; the helper's frame is lazy, so one further down loads, and shows it, as the reader scrolls there; an eager frame below the fold keeps it until its wordmark, as far as the frame can show it, is in the host page's viewport (an `IntersectionObserver`), or until a click in the frame where the host never shows all of it, then plays it from the top for 1.4 s, input held as always, so the attribution is seen once. No runtime switch.
- **What the start screen needs comes with the address.** It paints before `init` arrives, so `embed.js` puts the constructor's `theme` and `locale` into the frame's URL (`?embed=1&theme=dark&locale=de`, `hostStart` in `embed/mode.ts`): index.html's head script paints the screen and the page background in that theme and preloads that catalog, and `loadTheme`/`loadAppLanguage` start in them, over the reader's stored choice and never stored, as `init` does a moment later. An unknown value is ignored there too. A theme set outright (not `auto`) stays when the system's scheme changes. `configure` changes both as before.
- **The host's first document.** A host that calls `load` right after `ready` passes `awaitLoad: true` to the constructor (`&awaitLoad=1` in the address): the start screen, input held, then stays until that `load` (or a `new`) has been laid out and painted, so the reader never sees an empty document first. It must never hang: a `load` that has not arrived 10 s after the editor is up (`FIRST_LOAD_MS`, `App.svelte`) no longer counts, and one that has is waited for 30 s at most (`LOADING_MS`), as a slow line still brings the reader's chunks and fonts then (measured at 1.5 Mbit/s and 300 ms: the editor up at 22 s, the product page's sample painted at 46 s). `ready` still resolves as soon as the editor has taken `init`. Without it the screen goes as before.

## Protocol (`src/lib/embed/bridge.ts`)

Every message is an object `{ edentext: 1, type, id?, … }`. The editor accepts messages only from `window.parent`, pins the host's origin at the first `init`, then accepts messages only from that origin and sends everything, document data included, to it alone. `ready` goes out to `*` before `init`, since it carries no document data. An opaque host origin (`null`) is answered with `*`.

Within protocol 1, messages and fields are only ever added; an existing one keeps its
name and meaning. A change that breaks this raises the protocol number in `ready`.

| Host → editor | Fields | Reply (`response`, same `id`) |
|---|---|---|
| `init` | `user?`, `locale?`, `theme?`, `chrome?`, `ruler?`, `name?`, `accent?`, `ai?`, `dictation?`, `grammar?`, `spelling?`, `templates?`, `defaults?`, `readOnly?` | `ok` |
| `configure` | the same, at any later time | `ok` |
| `load` | `bytes` (ArrayBuffer), `name` | `ok: false` if the reader backed out (password) |
| `new` | `name?` | `ok` |
| `export` | `format`: `odt`, `docx` or `pdf` | `bytes` (transferred), `mime`, `name`, `revision` |
| `markSaved` | `revision?` | `ok` |

A failure is answered with `error: message`.

- **`load`** goes through `applyImport` with a `host` argument. It replaces the document
  without asking, sends import warnings as a `warning` event (`warnings: string[]`) and
  throws instead of alerting. The name's extension picks the reader, as a file's does.
- **`export`** builds the same bytes as Save (`buildBytes`), encrypted when the document
  has a password. The PDF is the raster PDF (`exportPdf` with `toBytes`).
- **Clean state.** Exporting does not make the document clean; the host calls `markSaved` once it has stored the file, and `dirty` then compares with the state that export was written from (`markStored`, `App.svelte`), so typing during the upload stays unsaved. `revision` names the export. Without it the latest `odt`/`docx` export of the open document is meant, so an extra PDF does not count; the latest `pdf` where there is no other; the current state for a host that never exported. A host whose saves overlap passes it, as the bare call cannot tell two exports apart. An export of a document replaced since, or older than the last 20, changes nothing. A failed upload needs no call.
- **`dirty`** goes out with the change that makes the document differ, and always before a `saveRequest`; the way back to clean (an undo) follows within 0.3 s.
- **`name`** in `init`/`configure` is the host's file name. It does not count as an edit.
- **`accent`** is one of the presets in Settings ▸ General (`ACCENTS` in `storage/theme.ts`) or a `#rrggbb` colour. Like `user`, `locale`, `theme`, `chrome` and `ruler` it holds for the page and is not stored, so the host sends it with every `init`.
- **`ai: false`** switches the assistant off above the user's own setting: every AI
  surface, the context menu's AI submenu and the Settings ▸ AI section go (`setEmbedHostConfig`, `storage/hostConfig.svelte.ts`). It is
  never stored, so the host sends it with every `init`; `ai: true` hands the choice back.
  An object presets the provider with the fields of `edentext.config.json` (`ai.md`) and
  overrides that file field by field. **`dictation`** works alike (`false` or `{ server,
  model, locked, webSpeech }`, `dictation-local.md`); the iframe gets `allow="microphone"` unless the
  constructor's options say `dictation: false`. **`grammar`** `{ server, locked }` presets the grammar check's LanguageTool server (`grammar.md`).
  **`spelling: false`** (or `{ enabled: false }`) switches the spell check off above the reader's switch (`spell/spelling.svelte.ts`): the controller fetches no dictionary before the first `init` (3 s at most) nor while off.
  The assistant is **on by default**, and a reader can enter any provider in the frame,
  which then receives document text: a host that must keep documents in-house sends
  `ai: false`.
- **`defaults`** start the reader's own settings where they have chosen nothing (`hostDefaults()`, over the file's; fields in `docs/self-hosting.md`); a choice is stored under `embed:` and wins, the preset never is. An outright option (`theme`, `locale`, `ruler`) beats a default.
- **`readOnly: true`** shows the document and lets nothing of the reader's change it, `false` hands it back, both at any time and across `load`. It is the read-along mode of a shared session with a second reason (`collab/reading.svelte.ts`: `reading()` holds for either, `viewOnly()` for the host's alone, and each outlasts the other): greyed controls, no zone opens, no squiggles, assistant off. In addition `modeInForce()` holds `EditRestriction`'s filter at `readOnly` above the document's own mode, which refuses every step whatever made it (the host's `load` carries the bypass, the layout's own steps pass), and `holdStates` (`stateHistory.ts`) puts page setup, styles, note settings and language back if a control wrote them. Save, password, properties and templates are off, the ribbon starts folded and the status bar says so. Switching it on lands what is being typed first (an open header), which stays unsaved: `dirty` is then `true` until `markSaved`, otherwise it stays `false`, and no `saveRequest` goes out. `tests/smoke/readOnly.mjs` tries every key, command, menu and control. It locks the interface and is **no access control**: whoever holds the frame holds the file, so the host checks the right to change it when it stores one.
- **`templates`** offers New from Template (`docs/self-hosting.md`); a pick sends `template`.
- **`new`** replaces the document with an empty, unchanged one without asking, as New
  does; `name` is the host's file name for it.

| Editor → host | Fields |
|---|---|
| `ready` | `protocol`, `version` |
| `refused` | – (an `init` from a page `embed.config.json` does not name; sent to `*`) |
| `dirty` | `dirty` |
| `saveRequest` | – |
| `warning` | `warnings` |
| `template` | `template` (the entry's `id`), `name`: a template opened as a new, unchanged document in place of the host's file |

## Host side (`public/embed.js`)

Every instance serves the helper next to the app:

```html
<div id="editor" style="height: 80vh"></div>
<script type="module">
  import { EdenTextFrame } from 'https://edentext.example.org/embed.js';
  const ed = new EdenTextFrame(document.getElementById('editor'), {
    user: 'Jane Doe', locale: 'de', accent: '#0b6e4f', ai: false,
  });
  await ed.ready;
  await ed.load(await (await fetch('/files/42')).blob(), 'letter.docx');
  ed.on('saveRequest', async () => {
    const file = await ed.export('docx'); // a File with name and type
    const stored = await fetch('/files/42', { method: 'PUT', body: file });
    if (stored.ok) await ed.markSaved(file); // what was typed meanwhile stays unsaved
  });
</script>
```

`embed.d.ts` beside it carries the TypeScript types: a project that copies both files
gets them without further setup.

| Option (constructor and `configure`) | Values |
|---|---|
| `url` | the EdenText instance (constructor only); by default the one serving `embed.js`, `/edentext/` in `@edentext/embed`. Beside it `loading`: `'lazy'` (default) loads the frame as it nears the viewport, so `ready` waits until then; `'eager'` with the page |
| `awaitLoad` | constructor only: `true` keeps the start screen up until the first `load` after `ready` is in: the load is to come within 10 s of `ready`, and is waited for 30 s at most |
| `user` | the name on comments and recorded changes |
| `locale` | a UI language: `id`, `de`, `en`, `es`, `fr`, `it`, `nl`, `pl`, `pt`, `el`, `ru`, `uk`, `ar`, `fa`, `ja`, `ko`, `zh-Hans` or `zh-Hant` |
| `theme` | `light`, `dark`, `allBlack` or `auto` (follows the system); given to the constructor, the start screen is in it from its first frame (as the UI is in `locale`) |
| `chrome` | `ribbon`; `modern` (the floating toolbar) is unfinished and ignored outside a development build |
| `ruler` | `false` hides the horizontal and vertical ruler, `true` shows them; the reader's View ▸ Ruler still toggles them and stores only that choice |
| `name` | the host's file name, shown in the title field |
| `accent` | `slate`, `blue`, `teal`, `green`, `violet`, `berry`, `graphite` or a `#rrggbb` colour |
| `ai` | `false` removes the AI assistant and its settings; `true` leaves it to the reader; `{ provider, endpoint, model, contextTokens, locked }` presets it, never with a key |
| `dictation` | `false` removes dictation; `{ server, model, locked, webSpeech }` presets its speech server and whether the browser's recognition stays on offer; `grammar` `{ server, locked }` presets the grammar check's LanguageTool server |
| `spelling` | `false` switches the spell check off (no waves, no suggestions, no dictionary fetched); `true` leaves it to the reader |
| `defaults` | starting values the reader's own choice overrides: `{ spelling, grammar, autoCorrect, ruler, floatingToolbars, unit, zoom, theme, locale }` (`unit` `cm`/`mm`/`in`/`pt`/`pc`, `zoom` 20–300 or `pageWidth`/`wholePage`) |
| `readOnly` | `true` shows the document without letting the reader change it: they scroll, zoom, search, select, copy, follow links and print; `false` (default) hands it back. A lock of the interface, no access control |
| `templates` | `{ builtIn, items }` offers New from Template: `builtIn: true` the built-in templates, `items` up to 50 of yours, each `{ id, name, description, preview }` with `url` or `bytes` + `fileName`; `false` removes it |

An unknown value is ignored, so the setting keeps what it had.

| Method | Does |
|---|---|
| `ready` | a promise that resolves once the editor has taken the options; `version` is then set. It rejects when the editor turns the page away or speaks another protocol |
| `configure(options)` | changes any option above at a later time |
| `load(data, name?)` | opens a `Blob`, `ArrayBuffer` or `Uint8Array`; the name's extension (`.odt`, `.ott`, `.docx`, `.dotx`) picks the reader. Resolves `false` if the reader cancelled a password prompt |
| `newDocument(name?)` | starts an empty document |
| `export(format)` | the document as a `File`: `odt`, `docx` or `pdf` |
| `markSaved(file?)` | tells the editor that this exported file is stored, which clears `dirty` unless the reader changed something since the export; without `file`, the latest export |
| `on(event, fn)` | `dirty` (`{ dirty }`), `saveRequest` (the reader pressed Save or Ctrl+S), `warning` (`{ warnings }`, what an import could not keep), `template` (`{ template, name }`); returns an unsubscribe function |
| `destroy()` | removes the iframe |

## npm packages

`scripts/pack-npm.mjs` assembles `dist-npm/` from `dist/`, `public/embed.*` and
`packages/`; all three packages carry the app's version, `npm run test:npm` installs
them into a fresh Vite project, and the release workflow publishes them once the
repository variable `NPM_PUBLISH` is `true`.

- **`@edentext/app`** is `dist/` without the pages only edentext.app needs (sitemap,
  robots, preview image, verification file, counter). Every build puts `LICENSE` and
  `NOTICE.md` beside `index.html` (`licenseFiles`, `vite.config.ts`), so every served copy carries them. `edentext-copy` (`copy.mjs`, Node built-ins
  only) copies it to `public/edentext`, drops dictionaries and thesauri of languages
  `--languages` leaves out (`en`'s thesaurus serves `en-GB` too), always writes
  `embed.config.json` (`["self"]` without `--origins`) and replaces only a folder holding
  `index.html`, `embed.js` and `licenses.txt`. The Vite plugin (`@edentext/app/vite`)
  serves them under `/edentext/` in the dev server, with a 404 rather than the host's
  SPA fallback past them, and copies them into the client build. A copy without a language
  works: a dictionary or thesaurus answered with a 404 or HTML counts as not shipped
  (`NotServed`, `utils/loadFailure.ts`) and goes unchecked quietly.
- **`@edentext/embed`** is `public/embed.js` with `defaultUrl` set to `/edentext/`, so
  the entry has no `import.meta.url` (checked with Vite, webpack and esbuild);
  `element.js` defines `<eden-text>`, `react.js` `<EdenText>`, both importable without a
  DOM for server-side rendering. **`edentext`** re-exports it under the plain name.

**Licenses.** What runs in a host's page or build (helper, element, React component,
copy tool, Vite plugin) is MIT (`packages/LICENSE`), so a host under any license can
import it. The editor stays AGPL with the additional terms; `NOTICE.md` states that
showing and driving it over messages leaves the host's code outside the AGPL. Each
helper file opens with a `/*!` notice, which esbuild and terser keep and Vite 8 drops,
so a host shipping third-party notices lists the helper with its MIT dependencies.
`@edentext/app` declares AGPL-3.0-only and carries the MIT text as `LICENSE.MIT`.

**Same origin.** Under the host's `/edentext/` the editor shares its storage with the host and with the full editor on that origin (keys begin with `edentext-`; embed mode writes only preferences, under `embed:edentext-…`, and the AutoText entries, in an IndexedDB database with the same prefix). A host service worker scoped to `/` must pass the editor's requests through
(measured: the editor starts). A host CSP header for `/edentext/` applies on top of the
editor's `<meta>` policy, so it must allow `'wasm-unsafe-eval'`, the inline script
hashes, `style-src 'unsafe-inline'` and `blob:` workers. Same origin means no isolation:
an editor flaw would reach the host's cookies and storage, so for strict cases the
package README recommends a subdomain with the application in `--origins`.

## Hosting notes

- **iframe `sandbox`** needs `allow-scripts allow-same-origin allow-modals allow-popups`,
  plus `allow-downloads` for the print fallbacks; without same-origin there is no storage.
- **No file pickers:** a cross-origin iframe has no File System Access; embed mode needs none.
- **Local network:** Chromium blocks a public page from framing a loopback or private
  address: host and EdenText share a kind of network (the smoke leg's is a second server).
- **Host `frame-src`:** a host page whose policy names `frame-src` lists `blob:` beside the
  editor's origin: Firefox and WebKit check the PDF export's download from the frame as a frame.
- **iframe `allow`:** `embed.js` grants `clipboard-read` (Paste), `clipboard-write` and
  `local-fonts`; a host that drops one loses only that feature.

## Security

- **Content-Security-Policy.** The build writes a `<meta>` policy into `index.html`
  (`contentSecurityPolicy()` in `vite.config.ts`): scripts only from the app itself, the
  inline ones by hash, plus wasm; no plugins, no `<base>`, no form posts. A document, a
  paste or a model answer therefore cannot run script even past a sanitizer bug.
  `connect-src` stays open: the AI endpoint is the reader's choice, and a paste fetches a web
  page's pictures once (`editor/paste.ts`); `img-src` shows no other origin. The browser legs fail on any violation.
- **Who may frame it.** A `<meta>` policy cannot carry `frame-ancestors`, so the
  serving side sends it: the Helm chart's `frameAncestors` value, the Docker image's
  `EDENTEXT_FRAME_ANCESTORS`, or the same header from any other server. Without it any page may frame the instance.
- **Who may drive it.** `embed.config.json` beside `index.html`, `{ "origins": [...] }`
  with `"self"` for the editor's own origin, pins the host to one of those; any other
  page's `init` is ignored. The bridge reads it before `ready`, past the service
  worker's cache. A build with `VITE_EMBED_ORIGINS` (origins separated by spaces or
  commas) takes precedence and skips the file. With neither, or when the file does not
  arrive (the 404 for it on an instance without one is expected), the first page to send `init` is the host; a file that arrives malformed
  admits none. A host should run its own instance on its own origin, with both settings.
- **`embed.js`** loaded from another origin makes the host trust that origin; copying `embed.js` and `embed.d.ts` into its own assets, or Subresource Integrity, avoids it. What the host gets is pinned as in Protocol above.
