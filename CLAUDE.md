# CLAUDE.md

Serverless, fully client-side rich-text editor that saves `.odt` and `.docx`; state lives in browser localStorage.
**Stack:** Svelte 5 (runes), TypeScript, Vite, TipTap 3 (ProseMirror), `odf-kit` and `fflate` for ODF export.

## Commands

```bash
npm run dev      # Vite dev server (hot-reload, --host); npm run relay beside it for collaboration
npm run build    # production build -> dist/; npm run preview serves it
npm run check; npm test  # type-check and license headers (node scripts/license-headers.mjs adds them); Vitest once
npm run test:lo      # LibreOffice round trip, fuzz re-read, ODT/DOCX consistency (needs soffice)
npm run test:smoke   # headless dist boot; BROWSER=firefox|webkit
npm run test:dom     # browser pagination and editing; same BROWSER, DOM_PART=1..5 for one part (4,5 for several); test:dom:parallel runs all five at once
npm run test:layout  # LibreOffice page counts, layout invariants and page starts; off Linux LAYOUT_LO=docker
npm run test:monkey  # random editing, undo/redo and save-read invariants
npm run test:tabs; npm run test:npm; npm run test:collab  # two documents across reloads; npm packages in a fresh Vite project; shared sessions (undo per client, concurrent edits, relay)
npm run test:coverage  # Vitest V8 coverage -> coverage/index.html; npm run bench:bigjoin times a big shared document (docs/architecture/collab-perf.md)
npm run test:parity  # render parity; see tests/render-parity/README.md
node scripts/make-thesaurus.mjs; node scripts/make-shape-presets.mjs; node scripts/collect-licenses.mjs  # re-vendor thesaurus, shape presets, licenses
node scripts/showcase/run.mjs  # rebuild docs/showcase/; optional [regex] limits it
```

Tests are jsdom Vitest files outside `src/`; `npm test` covers round trips, corpus/fuzz exports, schemas and unit helpers. Browser legs share `tests/browser.mjs`; test tooling stays a `devDependency`, and CI runs `check` plus `test`.

## Rules

**Workflow**

- Read the existing code and relevant local `CLAUDE.md` before changing files.
- Follow the established architecture, naming and surrounding code style.
- Prefer the smallest correct change; do not rewrite unrelated code or add dependencies without need.
- Fix root causes rather than symptoms: when a document renders, imports or exports wrongly, fix the general rule it exposes so any document is handled correctly, never that one document's shape at the risk of others. Then look for related bugs: the same rule in the other format, direction (import/export) or per-section/per-page variant.
- Preserve persisted or externally consumed behaviour; add compatibility code only for a concrete need.
- Run the test legs that the final change can affect.
- Do not push unless requested.

**Comments**

- Never exceed three lines or describe/compare to an older implementation; explain only current behaviour and why.
- Do not use Word as a placeholder for a word processor; name products only for a format or product-specific quirk.

**Commit messages** — subject plus at most about eight lines. Include a short, precise bullet-point body that describes the change; put probes, measurements and rationale in architecture docs or the nearest `CLAUDE.md`. Name an issue only as `Refs #N`: never `Closes`, `Fixes` or `Resolves`, in commit messages or PR bodies, since the maintainer closes issues.

**Document names** — never put a real-world document name in the repository or a commit message; describe the fix and measurement instead. See `tests/render-parity/README.md`.

**Defaults** — never introduce one only this editor has: importers suppress default values, so it would become direct formatting. Follow LibreOffice defaults:

- Paragraph spacing **0**; blank lines come from empty document paragraphs.
- Body **Liberation Serif 12pt**, single spacing, **2cm** margins and **1.25cm** tab/indent step.
- Headings use Arial/Liberation Sans and `HEADING_STYLE_OVERRIDES` in `styles/headings.ts`; see `docs/architecture/export.md`.
- Bundled Liberation Serif matches Times New Roman metrics; `utils/fontDetect.ts` filters picker fonts by installation.

**Layout constants** — keep `pageBreaks.ts`, `Editor.svelte` and `editor.css` aligned (`PAGE_HEIGHT` 1123px, `PAGE_GAP` 20px and `--user-page-*`/`--user-margin-*`); see `docs/architecture/pagination.md`.

**Browser testing** — use `playwright-core`, never `puppeteer`; see `docs/headless-testing.md`. Only the live app verifies rendering and NodeViews. **Test selection** — run each relevant leg once after its input is final: unit/Vitest for logic, LibreOffice for I/O, browser legs for rendering, parity for layout. **Unit tests** — keep Vitest tests few and generic: test behaviour through public entry points (round trip, export/import result, command outcome), not internal helpers, call order or exact XML/DOM strings. Assert the invariant a change must keep, so refactors and extensions do not break the test; extend an existing test or table-driven case before adding a file, and never add one that only pins a single bug's document shape.

**Naming** — components are `PascalCase.svelte`; `.ts` modules are `camelCase`; extensions are feature names such as `image.ts`.

**Documentation** — document behavioural features where they load: one line in the nearest directory `CLAUDE.md` or a section in `docs/architecture/`. This file only gains commands, hard rules and top-level directories. A `README.md` change goes into every `docs/readme/README.<lang>.md` in the same commit.

## Source layout

```
src/
  App.svelte                - app shell and app-level state
  lib/components/           - UI, including ribbon/
  lib/editor/               - registry and extensions/
  lib/{utils,math}/         - framework-free helpers and formula AST
  lib/{export,import,i18n,spell,storage,styles,crypto,templates,embed}/ - I/O, localization, persistence, styles, protection, templates, embed mode (docs/architecture/embed.md)
  lib/{ai,dictation}/       - AI assistant client, serialization and tools; speech input engines and session
  styles/                   - global and editor CSS
packages/                   - npm package sources; scripts/pack-npm.mjs, docs/architecture/embed.md
charts/edentext/            - community-maintained Helm chart; test with bash scripts/test-helm-chart.sh
desktop/, relay/, site/     - Electron shell around dist/; collaboration relay (own npm projects, see their CLAUDE.md); pages only edentext.app serves, added to dist/ at deploy by scripts/add-site.mjs
```

## Where the detail lives

Read directory-level `CLAUDE.md` files when touching that directory; read architecture docs on demand.

| Topic | File |
|---|---|
| Components, data flow, zoom, header/footer, debug dump | `src/lib/components/CLAUDE.md`, `docs/architecture/components.md` |
| Extensions, shortcuts, context menu, recorded changes | `src/lib/editor/CLAUDE.md`, `src/lib/editor/extensions/CLAUDE.md`, `docs/architecture/review.md` |
| ODF/DOCX export and sentinels | `src/lib/export/CLAUDE.md`, `docs/architecture/export.md` |
| ODF/DOCX import and images | `src/lib/import/CLAUDE.md`, `docs/architecture/import.md`, `docs/architecture/import-media.md` |
| Styles; style text on runs and a run's offs | `src/lib/styles/CLAUDE.md`, `docs/architecture/styles.md`, `docs/architecture/style-runs.md` |
| localStorage, margins, themes | `src/lib/storage/CLAUDE.md` |
| UI languages and catalogs | `src/lib/i18n/CLAUDE.md` |
| Ribbon, quick access bar, AutoText and templates pane, floating island | `docs/architecture/ribbon.md`, `docs/architecture/quick-access.md`, `docs/architecture/text-library.md`, `docs/architecture/island.md` |
| Storage keys, backing up and restoring settings, AutoText and templates | `docs/architecture/backup.md` |
| AI assistant, kill switch, tracked tool edits; dictation | `docs/architecture/ai.md`, `docs/architecture/dictation.md`, `docs/architecture/dictation-local.md` |
| Pagination, columns; web, draft, outline and focus views | `docs/architecture/pagination.md`, `docs/architecture/layout-consistency.md`, `docs/architecture/views.md` |
| Images, text boxes, wrap; several frames, Align | `docs/architecture/frames.md`, `docs/architecture/frame-groups.md` |
| Tables and table styles; split, join, convert; a row span across pages | `docs/architecture/tables.md`, `docs/architecture/table-editing.md`, `docs/architecture/row-spans.md` |
| Formatting; emphasis marks; variables and conditional text | `docs/architecture/formatting.md`, `docs/architecture/emphasis-marks.md`, `docs/architecture/fields.md` |
| Formulas; formulas from LibreOffice | `docs/architecture/formulas.md`, `docs/architecture/formulas-lo.md` |
| Footnotes and endnotes | `docs/architecture/notes.md` |
| Password protection, Restrict Editing, shared sessions | `docs/architecture/encryption.md`, `docs/architecture/protection.md`, `docs/architecture/collab.md`, `docs/architecture/collab-relay.md` |
| Headless testing, performance baselines | `docs/headless-testing.md`, `docs/architecture/perf.md` |
