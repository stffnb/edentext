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
  `App.svelte`); the Save As dialog offers `.docm` and `.dotm` only while the document has
  VBA (and the `macros` feature is on). Saving as a kind that cannot hold them shows
  `macros.leftOut`; a document format then drops them from the document too, since the file
  saved is what the document is now, while a template leaves the document alone.
- Opening a file with macros adds `importWarn.macrosKept` to the open message. `.docm`/`.dotm`
  open everywhere `.docx` does (picker, file input, drop, `file_handlers`, desktop
  associations); `.dotm` opens like a template, unbound, and keeps its macros.

Limits: a shared session does not hand macros to the others, and a `keepAsNewDocument` copy
goes without them. Macro buttons in the text (`MACROBUTTON`) only show their text
(`src/lib/import/CLAUDE.md`). A converted `.doc`'s VBA never arrives here.

## Master documents: Insert ▸ Text from File

`InsertFileDialog.svelte` (Insert tab, the island's Insert tools, command search) takes a file
(any format File ▸ Open reads) or one of the documents this browser keeps
(`docScope.storedDocument`, pictures back from the image store), and `App.svelte` puts its
body in at the caret (`utils/insertDocument.ts`): section marks and the note section are
dropped (the marks index the target's header/footer sets), and the source's styles are merged
by name as Word does, a name both have keeping this document's (`mergeStylesByName`).

- **As a link** the inserted top-level blocks carry `linkSource` (`extensions/linkedSection.ts`,
  `utils/linkedSections.ts`): a run of blocks naming one source is one linked section, shown by
  a thin bar in the left margin, which takes no room. Inside a table or list the text goes in
  as a copy. A file is linked by its name, a stored document as `<its name>.odt`.
- **Update Link** (context menu, in a linked section) looks the source up by its name without
  folder or extension (`linkDocName`): a file of that name in the recent list (its handle),
  else a stored document of that name; it replaces the run in one undo step, else says the
  source is not among the documents.
- **ODT**: a `<text:section text:name="Link<n>">` with `<text:section-source xlink:href>`
  first (`replaceLinkedSections`/`applyLinkedSections`, sentinel U+E05A, after the columns
  pass); the importer reads any section with a source onto its blocks (`sectionSource`).
  An ODF master document (`.odm`, its subdocuments as such sections) opens with their cached
  text, unbound like a template; Save asks for a format and an `.odt` keeps the links.
- **DOCX**: an INCLUDETEXT field opening before the run's first paragraph's text and closing
  after its last one's (`markLinkedSections`/`applyLinkedSectionsDocx`); the importer finds
  outermost INCLUDETEXT fields across body elements (`includeTextSpans`) and converts each run
  apart. One inside a single paragraph arrives as a foreign field, whose result goes back in
  as plain text (`unwrapIncludeText`).

Limits: the cached text is all the editor shows; nothing is reloaded on open. A link whose
run starts or ends with a table or a list has its DOCX field around the paragraphs only, and
one without any paragraph has none. Notes of an inserted document are not carried over.
