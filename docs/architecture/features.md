# Hidden features

Features that ship but are not tested enough for a release keep their code and lose only
their way in: `src/lib/features.ts` lists them, and `featureOn(id)` gates each entry point.
Import, rendering and export stay as they are, so a document holding such content opens,
renders and saves losslessly, and an object already in it is selected, moved and deleted
through the same generic controls as before.

## Turning them on

- `localStorage['edentext-features']`: `all`, or a comma list of ids. Read on every check,
  so a reload is enough. Development and manual testing use this.
- `edentext.config.json`: `"features": "all"` or a list (`docs/self-hosting.md`), read
  before the app mounts (`setHostFeatures`).
- Tests: `tests/setup.ts` turns all on for Vitest; `tests/browser.mjs` stores `all` before
  every page unless the key is already set (an empty value keeps the defaults).
  `tests/unit/features.test.ts` checks that by default the command search and the
  assistant offer none of them.

## Flags

| Id | Hidden |
|---|---|
| `charts` | Insert ▸ Chart (both chromes), Edit Chart in the context menu and a chart's double-click |
| `shapes` | Insert ▸ Shapes (drawing by drag), the shape picker on Shape Format and the text box toolbar; the assistant's `border-radius`/`shape:` |
| `wordArt` | Insert ▸ WordArt, Shape Format ▸ Transform and the text box toolbar's warp list |
| `multiFrame` | Layout ▸ Arrange (Align, Group), Shift+click adding frames, the several-frames and Ungroup context entries |
| `mailMerge` | References ▸ Mail Merge and the island's merge tools |
| `masterDocs` | Insert Text from File's *Link* option, Update Link, `.odm` in the open dialogs and drop |
| `variables` | Variables, Conditional Text and Hidden Paragraph in both Field menus and the Header & Footer tab |
| `restrictEditing` | Review ▸ Restrict Editing (both chromes); shown while an opened document's restriction holds, so it can be lifted |
| `sourceLibrary` | Manage Sources' library tab, Add to Library, BibTeX/RIS/CSL-JSON import and paste, library entries in the citation dialog |
| `drawTable` | Draw Table and Eraser in the table picker |
| `fontFeatures` | The character dialog's Font Features tab; the assistant's `font-feature-settings` |
| `exportFormats` | RTF and EPUB in both File menus, PDF/A in the PDF dialog |
| `coverPage` | Insert ▸ Cover Page (both chromes); a cover page in a document stays |
| `versionHistory` | Version History in both File menus; the versions are still kept |
| `signatures` | The signature check on open: no status, notice or save warning |
| `macros` | Keeping macros: a file's macros are not read, so every save drops them as before the feature; `.docm`/`.dotm` leave the open dialogs |
| `languageTool` | The LanguageTool server (Settings rows and its use, `grammarServer()` is null); English grammar stays Harper's |
| `blockSelect` | Alt+drag block selection and its overview row; Alt+drag on a frame keeps its own drag |
| `printOptions` | The print preview's page choice, pages per sheet, hidden text, grayscale and reverse; the preview itself, the only print path, stays and prints every page as laid out |
| `textFiles` | Export as text, Markdown and HTML in both File menus; `.txt`/`.md`/`.markdown`/`.html`/`.htm` leave the open dialogs and drop, and such a file opened anyway (All files, a file association, Insert Text from File, Compare) says the editor cannot open it yet (`textFormatOf`, `importError.unsupportedText`); the drop notice then names only .odt and .docx. RTF opening and the clipboard's text and HTML stay |
| `iconAccents` | The glyphs' coloured accent parts (`TINTS`, the orange palette dot, the table style and WordArt/text effects letters) and Settings ▸ Icon colours: `iconColors()` answers `monochrome` whatever is stored, so `data-icon-colors` keeps every glyph in the text colour as before the accents |

Command ids per flag are `FEATURE_COMMANDS`, which `searchableCommands` drops; CSS per flag
is `FEATURE_CSS`, which `normalizeAiHtml` strips from the model's HTML and CSS and
`offeredTools` from the tool descriptions. A ribbon group left empty is not rendered, nor
its separator.
