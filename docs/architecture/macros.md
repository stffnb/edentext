# Macros and master documents

## Macros: kept, never run

A browser has no runtime for VBA or LibreOffice Basic, and running a document's code would be
a hole anyway, so macros are **carried, never executed** (`export/macros.ts`).

- **Reading** (`readMacros`, after the importer, on the decrypted bytes): a DOCX package's
  main-part relationships of type `vbaProject`, `keyMapCustomizations` and `attachedToolbars`,
  each part with its own `_rels` and everything those point to inside the package
  (`vbaProject.bin` → `vbaData.xml`), with each part's content type (its `Override`, else the
  `Default` for its extension). An ODT's `Basic/`, `Dialogs/` and `Scripts/` entries with
  their manifest lines (directories included) and the `<office:scripts>` element of
  `content.xml`/`styles.xml` when it holds a script or an event binding, together with the
  namespace declarations its prefixes need. `META-INF/macrosignatures.xml` is not kept: a
  signature over a package we rewrote would be false.
- **Storage**: `MacroPayload` in App state and the per-document `edentext-macros` IndexedDB
  database (`storage/macroStore.ts`; a VBA project runs to megabytes). Dropped with the
  document (`docScope.dropDocument`) and reset by New.
- **Writing** (`withMacros`, after the exporter, before password protection): the parts go back
  in, `withDocxMacros` adds `Override`s and `rIdMacro<n>` relationships and switches the main
  content type to `…document.macroEnabled.main+xml` (`…template.macroEnabledTemplate.main+xml`
  for `.dotm`); `withOdtMacros` adds the manifest entries, puts `<office:scripts>` first in the
  root (in place of an empty one), declares missing namespaces and keeps `mimetype` first and
  stored.
- **Which file keeps them** (`keepsMacros`, Word's rule): VBA only in `.docm`/`.dotm`, ODF
  macros only in `.odt`/`.ott`. Save on a document with VBA writes a `.docm` (`ownKind` in
  `App.svelte`), Save as Template a `.dotm`; Save As offers `.docm` (export menu, ribbon File
  menu, the format dialog) only while the document has VBA. Saving as a kind that cannot hold
  them shows `macros.leftOut`; Save As then drops them from the document too, since the file
  saved is what the document is now, while Save a Copy keeps them.
- Opening a file with macros adds `importWarn.macrosKept` to the open message. `.docm`/`.dotm`
  open everywhere `.docx` does (picker, file input, drop, `file_handlers`, desktop
  associations); `.dotm` opens like a template, unbound, and keeps its macros.

Limits: a shared session does not hand macros to the others, and a `keepAsNewDocument` copy
goes without them. Macro buttons in the text (`MACROBUTTON`) only show their text
(`src/lib/import/CLAUDE.md`). A converted `.doc`'s VBA never arrives here.
