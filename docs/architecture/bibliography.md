# Bibliography: sources, the source library and imports

A citation is the `bibliographyEntry` atom (`src/lib/editor/extensions/bibliographyEntry.ts`,
its `CLAUDE.md` entry): it carries the whole source record — `identifier` (the short name),
`type` (an ODF `text:bibliography-type`) and `fields`, every other field under its ODF
attribute name. ODF writes the record on each `text:bibliography-mark`; Word keeps it in the
`b:Sources` custom-XML part (`DOCX_BIB_FIELD`, `DOCX_SOURCE_TYPE`). A source the document
does not cite has no place in either file, so it lives in the **source library**.

## Source library

`storage/sourceLibrary.ts` (pure) and `sourceLibrary.svelte.ts` (the reactive singleton):
records in `localStorage` under `edentext-source-library`, app-wide and not per document, as
AutoText is — LibreOffice keeps its sources in a bibliography database, Word in its master
source list, both beside the documents. Nothing reaches a saved file until a source is cited;
citing copies the record into the citation, which is where both formats keep it.

- Loading keeps only fields named in `ODF_BIB_FIELDS`: the ODT export writes every key of
  `fields` as a `text:` attribute, so a foreign name would make invalid XML.
- `mergeSources` (every import): a record the library holds under its name (or under the
  lettered name an earlier import gave it) with the same content is skipped, so importing a
  file twice adds nothing; a different record under a taken name becomes `name` + `b`, `c`, …
  An import never overwrites.
- `searchSources`: every word of the query in the short name or any field, case-insensitive.

## Manage Sources (`components/ManageSourcesDialog.svelte`)

Two tabs, *In this document* and *Library*, one search box over both. The document tab is the
old dialog: edit a source (every citation of it changes), add one by citing it at the caret,
delete one with all its citations; *Add to library* copies the picked source there. The
library tab edits and removes library records and **Cite**s one at the caret; a short name the
document already cites is cited with the document's own record, so its citations stay alike.
*Import…* (`data-cmd="importSources"`, also in the command search through Manage Sources)
reads any number of `.bib`, `.ris` or CSL-JSON files into the library; *Export library as
.bib* downloads the whole library (`toBibtex`). Insert Citation (`BibliographyDialog.svelte`)
lists the library's uncited sources under the document's own.

A paste into any field of the form that `parseSourcePaste` reads fills it: a whole BibTeX,
RIS or CSL-JSON entry replaces the form, a bare DOI (`10.x/…`, `doi:…`, a doi.org address)
only sets the URL. Nothing is fetched: resolving a DOI's metadata needs a network service
the app does not depend on.

## Import formats (`utils/bibImport.ts`, `utils/bibtex.ts`, `utils/bibRecord.ts`)

All three readers are pure (text in, `BibSource[]` out); `parseSources(text, name)` picks
the format by content first (`[`/`{` CSL-JSON, a `TY  -` line RIS, an `@type{` BibTeX),
then by extension, and returns null for anything else. Shared rules:

- **Authors and editors** become `Last, First; Last, First` — the list form the DOCX export
  splits into `b:Person`s and the citation styles' `surname` reads.
- **Page ranges** (`12--34`, `12-34`) become `12–34`.
- **DOI**: ODF has no field for one, so it becomes the record's `https://doi.org/…` URL, or
  a `doi:…` note when the record already has a URL. The .bib export writes a doi.org URL back
  as `doi`.
- **Short name**: the file's key (BibTeX key, RIS `ID`, CSL `citation-key`, a name-like `id`),
  else the first author's surname plus the year, made unique within the file (`uniqueKeys`).
  Zotero's CSL ids are addresses or numbers and are not used.

**BibTeX/BibLaTeX** — `@string` macros and `#` concatenation, the month macros, `@comment`
and `@preamble` skipped, `{…}`/`"…"` values with nested braces, entries in braces or
parentheses. Names split at a top-level `and` (braces protect `{Barnes and Noble}`, kept as
one corporate name); `First von Last` turns into `von Last, First`; `others` is `et al.`.
`latexToText` resolves accents in every spelling (`\"{a}`, `{\"a}`, `\"a`, `\c{c}`, `\v s`,
`\"{\i}` → ï), letter commands (`\ss`, `\o`, `\aa`, `\l`, …), escapes (`\&`, `\%`, `\_`),
`--`/`---` dashes, `~` as a no-break space, formatting commands down to their argument, and
the grouping braces. BibLaTeX names map onto ODF's (`journaltitle` → `journal`, `location` →
`address`, `date` → `year`, `organization` → `organizations`, `type` → `report-type`);
`@online` is `www`, `@report` `techreport`, `@thesis` a doctoral or master's thesis by its
`type`. `abstract`, `keywords`, `file` and the like are dropped.

**RIS** — `TY` … `ER` records, continuation lines appended; `AU`/`A1` authors, `ED` (and `A2`
for a chapter or paper) editors, `T2` the journal of an article or the book of a chapter
(a chapter with editors is `incollection`), `SP`/`EP` one range, `SN` an ISSN for a journal
type and an ISBN otherwise, `DO` the DOI.

**CSL-JSON** — an array of items or one item; names from `family`/`given`/particles or
`literal`, `issued` from `date-parts` or a literal year, `container-title` as journal or
book title by type, a thesis's `publisher` as its school and its `genre` deciding master's.

## Limits

- Library records carry only the ODF fields; a reference manager's abstract, keywords,
  attachments and access dates are not kept.
- No DOI lookup: a pasted DOI fills only the URL.
- The library lives in one browser profile; moving it means exporting and importing a .bib.
- A citation from the library and the library record are not linked afterwards: editing one
  does not change the other, as in LibreOffice once a source is in the document.
- Word's `b:Source` has no slot for several ODF fields (`DOCX_BIB_FIELD`); they survive the
  ODT leg only, as for any citation.
