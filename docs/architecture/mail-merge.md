# Mail merge

References ▸ Mail Merge (`components/ribbon/tabs/MailMergeGroup.svelte`): a letter whose
merge fields are filled from a data source, one copy per record. Everything runs in the
browser; no database connection is involved.

## Data source

`utils/mailMerge.ts`'s `readMergeSource` reads a file picked with Data Source:

- **CSV / text**: encoding from the byte order mark (UTF-8, UTF-16 LE/BE), else UTF-8 where
  it decodes cleanly, else Windows-1252 (what a spreadsheet saves as "CSV" on Windows).
  The delimiter is the one of `, ; Tab |` the header line holds most outside quotes;
  fields follow RFC 4180 (quotes, doubled quotes, line breaks inside quotes).
- **XLSX**: the workbook's first sheet (through `workbook.xml` and its relationships),
  shared and inline strings, numbers and booleans as written. A date is its serial number
  and a formula its cached value: no number formats are applied.
- **ODS**: the first `table:table`, each cell's paragraphs as lines; column and row repeats
  are unrolled only up to the limits, so a sheet's million-row filler costs nothing.

The first row names the columns (a blank name becomes `Column N`, a repeated one gets its
number); blank rows go. At most 10 000 records and 256 columns are read.

The source is app state of the open document (`storage/mailMerge.svelte.ts`, the scoped key
`edentext-mail-merge`): it survives a reload, goes with New or an opened file, and is never
written into the saved file — a file carries only its field names, as in both word
processors, whose data source is a separate file too. One too large for localStorage stays
for the session.

## Merge field

`editor/extensions/mergeField.ts`: an inline atom naming one column (`name`), drawn on the
field shade as `«Name»`. Insert from Merge Field's menu (the source's columns, or Other
Field… for a typed name, so a template can be prepared before any source exists).

| Format | Element | Kept beside the name |
|---|---|---|
| DOCX | `MERGEFIELD "First Name" \* MERGEFORMAT` (complex or simple field) | `switches`: the instruction after the name (`\b`, `\f`, `\m`, …), written back as they came |
| ODF | `text:database-display text:column-name="First Name"` | `table` (`text:table-name`), `tableType` (`text:table-type`, when not `table`), `database` (`text:database-name`) |

Each export writes the field as its format's own (`mergeFieldAsForeign`, the same route as
`docInfoField`), the result text `«Name»`, which is what both word processors show for a
field without data. LibreOffice converts a DOCX MERGEFIELD to `database-display` with an
empty `table-name` and no `database-name` (probed), which is what our ODT export writes for
a field that came without a source. Columns match by name ignoring case. An ODF field's
`form:connection-resource` child is not kept. `w:mailMerge` in `settings.xml` is neither
read nor written: it names a data source by path or connection string, which has no meaning
here, and Word opens the document without it as a plain one with merge fields.

## Preview

Preview Results shows the fields with the values of one record; the arrows and the record
number step through them. `setMergeRecord` rewrites every field span on the page (zone
copies included) and asks for a layout pass, as `refreshDocInfo` does; no document change,
no undo step. The preview is never stored and goes with the source. Printing or the raster
PDF while the preview is on gives that record's letter; a saved file still has the fields.
Conditional text and hidden paragraphs reading a column (fields.md) follow the record too.

## Finish & Merge

Merge to New Document (`mergeDocument`): the body once per record, each copy after the first
starting on a new page (`breakBefore: 'page'` on its first paragraph or heading, else an
empty paragraph carrying it). Fields become their value as text in the field's marks, a
value of several lines gets line breaks, an empty value leaves nothing. Conditional
text over a column becomes its outcome, and a paragraph such a condition hides goes; one over
variables alone stays a field. Comments are left
out; each copy's bookmarks get a `_2`, `_3`, … suffix and its notes their own ids in the one
note section. The result is stored as a closed document of this browser with this one's page
setup, styles and zones (`keepMergedCopy`, `collab/leave.ts`), named "<name> (merged)", and
the tab switches to it, as Version history's Open as new document does.

## Empty lines

A paragraph holding only merge fields, conditional text over a column (and spaces) that are all
empty is dropped, as is such
a line between line breaks, with one of the breaks (`emptyMergeLines`; typing beside a hidden break is taken over from
the browser, as Firefox would remove it). A list item goes with
its paragraph; a cell or text box keeps one empty paragraph, and a paragraph starting a page,
column or section stays, emptied. The merge and the raster PDF drop them from the JSON, the
preview hides them by decoration (`pm-merge-gone`, also under the formatting marks). Word
suppresses blank lines and LibreOffice hides paragraphs of empty database fields by default;
neither was checked for a line ended by a line break or for the space between two fields.

## Labels

Labels… (`mailMergeLabels`, `components/LabelsDialog.svelte`, `utils/labels.ts`) makes a new
document of address labels: the typed text on every label of one sheet, or one label per
record, `«Column»` standing for its value (the column buttons set it at the caret). The sheet
is a preset (A4, Letter) or typed measures; the first free label lets a partly used sheet
start further on. Unsaved work is asked about as before New, the data source stays, and what
the dialog was given stays for its next opening. An embedded editor has no such command.

`labelDocument` builds one borderless table of exact rows (`rowHeight`, `fixedHeight`), a gap
between columns or rows as empty cells or rows, and the page margins as what the sheet leaves
around the grid, so a label's place is in the file itself and needs no repeat per page:

- A page margin holds at most 10 cm (`MAX_LABEL_MARGIN`): past that the table's own
  `marginRight` and a filler row between the sheets take the rest.
- The page's end keeps `TAIL` (0.8 mm) free for the 1pt paragraph after the table; a sheet
  filled to its edge takes it from its last row.
- Cells have no top or bottom margin: LibreOffice adds the bottom one to an exact row.
- Fields are filled and empty lines dropped as in a merged letter; the result is plain text.
- An exact row clips. The text takes the largest size from 12pt to 7pt that fits every label by
  an estimate (`sizeFor`: words broken by average letter widths); where none does, the dialog says so
  (`labelsTooFull`), but makes the labels all the same.

Measured (our PDFs, both files in LibreOffice 26.2): every label within 0.5 mm. One case is
off: on a right-to-left page with more than 10 cm free to the right of the grid, LibreOffice
puts the DOCX table at the left margin plus `w:tblInd`. ECMA-376 counts that indent from the
leading edge, the right one of a `w:bidiVisual` table, so the file is right and stays.

## Limits

- No merge to PDF or e-mail: merge to a new document, then export that as PDF.
- Fields in a header or footer are not filled in the merged document: zones belong to the
  document, not to one copy; they show `«Name»` there (the preview fills them).
- Sections: a section break inside the letter repeats per copy, and a copy starts with a page
  break, not a section break, so a letter of several sections keeps only the first's zones in
  later copies.
- No record filter or sort, no merge field inside a conditional text's outcome and no NEXT/SKIPIF fields: one record per copy.
- A cross-reference in a later copy still points at the first copy's bookmark.
- Labels hold text alone: no pictures, no sheet of several designs, and no fields that stay fields.
- The assistant reads a field as `{merge "Name"}` but cannot insert one.
