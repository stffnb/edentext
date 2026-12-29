# User variables and conditional text

`src/lib/editor/extensions/userFields.ts`, `src/lib/utils/fieldCondition.ts`. Fields the
editor computes from the document's own variables, as LibreOffice's user fields and Word's
document variables do. Any other field of a file stays a `foreignField` (cached result,
written back to its own format only; `src/lib/editor/extensions/CLAUDE.md`).

## Model

- **Variables** are document properties: `DocProperties.variables` (`storage/docProperties.ts`),
  a list of `{ name, value }`, the value always text. They travel with the other properties
  (localStorage, import result, both exporters' `props`). Absent when there are none.
  Each may have a `description`, one line of at most 300 characters (`cleanVariables` cuts
  and cleans what a file holds), shown as the tooltip of its fields.
- **`variableField`** (`name`, `text`): shows the variable's value; `text` is the result the
  file cached, shown only where the variable is not defined.
- **`conditionalText`** (`condition`, `then`, `else`, `text`): shows `then` while the
  condition holds, else `else`. Either text may name columns of the mail merge as
  «Column», those `columns` lists (other words in such quotes are words): the source's, the
  condition's and, with no source open, any such name beside a condition over a column
  (`namedColumns`). They show the record's value, else their name. A variable the document does not declare reads as empty,
  which is what a save declares it as (below), so reopening shows the same.
- **`hiddenParagraph`** (`condition`): an empty atom at a paragraph's start; while its
  condition holds the paragraph collapses as hidden text does (`pm-hidden-block`, shown
  under the formatting marks, never printed). One per paragraph (`setHiddenParagraph`).

The values on screen come from `setVariables` (module state, `App.svelte`'s effect over
`docProps.variables`): a change rewrites every field span on the page, zone copies too,
asks for a layout pass and makes the hidden-paragraph plugin read its conditions again
(`refreshUserFields`, also on F9). The node attrs are not rewritten, so a change is no
document edit and no undo step; exports compute the result from the variables they are
given (`userFieldAsForeign`).

## Conditions

`parseCondition` reads comparisons `==`, `!=`, `<`, `<=`, `>`, `>=` between a variable
name, a quoted string and a number, joined by `and`, `or`, `not` and parentheses. It also
takes LibreOffice's spellings: an `ooow:` prefix, `AND`/`OR`/`NOT`, `&&`/`||`/`!`,
`EQ`/`NEQ`/`LT`/`L`/`GT`/`G`/`LEQ`/`GEQ`, `<>`, a lone `=`. Two values that both read as
numbers compare as numbers (`"10" > "9"`), anything else as text. A bare operand
(`count`, truthiness) is not read: such a field stays foreign.

A column of the mail merge's data source is `«First Name»` (`[First Name]` is read too), any
case; its value is that of the record shown (`shownRecord`, mail-merge.md), else empty. A
bare name is the document's variable, else a column of the open source (`bindColumns`): a
bare name is a variable in LibreOffice, which spells a column database.table.column. An
empty variable gives way to a column, since a save declares one for a name it does not know.

The editor stores the condition in its own spelling (`formatCondition(c)`); ODF gets
`ooow:` with upper-case keywords (`formatCondition(c, 'odf')`).

## ODF

- Variables: `text:user-field-decls/text:user-field-decl` at the start of `office:text`;
  a number as `office:value-type="float"`, anything else as a string. Every variable is
  declared, read by a field or not (`buildOdt` seeds the foreign-field declarations).
  Import reads string, float, percentage, currency, date, time and boolean values as text.
- A description is `edentext:description` on the declaration; LibreOffice drops it on saving.
- `text:user-field-get` of a declared user field → `variableField`; `text:conditional-text`
  whose condition reads only declared user fields (at least one) → `conditionalText`;
  `text:hidden-paragraph` likewise → `hiddenParagraph` (its runs are then not hidden text).
- A variable a condition reads but the document does not declare is declared on save as
  an empty string user field (`undeclaredConditionVars`), so the field comes back the
  editor's (LibreOffice keeps the declaration, lo-roundtrip). Never one of LibreOffice's
  own names (`page`, `word`, `char`, `user_*`, the default sequences, …: `LO_BUILTIN`).
  DOCX does the same with an empty `w:docVar` (Word then reads empty, not an error).
- A column is `database.table.column`, in brackets where the name needs them. The table is
  the field's own (`source` attr, from the file), else that of the document's first merge
  field naming one, else the placeholder `Database.Table`. LibreOffice keeps all of these
  (probed); a dotted name that is no declared user field reads back as a column.
- A text there is all words or one column, `database.table.column` (LibreOffice's rule), so
  a mixed one is written as conditional texts in a row under the same condition, the i-th
  parts of both texts in each; the import joins such a row again where a column is in it
  (`joinConditionalTexts`). LibreOffice's own merge fills them (probed: `Dear Dr. Ada`). It takes the
  quotes around a whole text off, so a text with its own gets a pair. A column is read only under
  the condition's table, the placeholder or that of a merge field: `www.example.com` is text.
- A condition on anything else — `text:variable-set` variables, page or statistics names,
  a constant — keeps the element as a foreignField, as before.
- LibreOffice does not re-evaluate conditional text on load (probed: a converted file
  keeps the cached text and `text:current-value`), so the export writes both from the
  current variables.

## DOCX

- Variables: `w:settings/w:docVars/w:docVar` (`applyDocVarsDocx`; `orderDocxSettings` puts
  it in schema order). LibreOffice maps its user fields to the same (probed). Its DOCX
  import drops the variable from an IF's condition (`ooow:> 2`, probed with 26.2), so via
  LibreOffice conditional text comes back foreign; its bug, lo-fuzz leaves it out.
- Descriptions: a custom XML part of the editor's own (`variableNotesDocx`), matched by name;
  a variable another program renamed loses its own.
- `DOCVARIABLE name` (quoted where the name holds a space or quote) ↔ `variableField`.
- Conditional text ↔ Word's `IF` field with nested fields:
  one comparison as `IF { DOCVARIABLE a } = "x" "A" "B"` (`!=` is `<>`), several as
  `IF { = AND({ COMPARE { DOCVARIABLE a } = "x" }, { COMPARE … }) } = 1 "A" "B"`
  (`OR`, `NOT` alike). Every nested field carries its result, so the file reads right
  before Word updates it. The export writes the instruction with private-use sentinels
  (`NEST_OPEN`/`NEST_SEP`/`NEST_CLOSE`) into a `w:fldSimple`, and `applyNestedFieldsDocx`
  turns it into a complex field with nested `w:fldChar` runs (before the revision pass, so
  a recorded field is wrapped whole).
- A column is a nested `MERGEFIELD`, both ways; the saved result is that of empty columns.
  One in a text is a MERGEFIELD inside the quotes (`"Dear {MERGEFIELD Title}"`), both ways.
  An IF whose texts hold any other field, or a MERGEFIELD with switches of its own (`\b`, `\f`),
  keeps its result as text. LibreOffice loses
  the column of such an IF on import (`FORMULA Herr`, probed) and those in its texts; its fault.
- Import keeps each complex field's instruction with its nested fields in braces
  (`FieldFrame.code`) beside the flattened one; `conditionFromWordIf` reads an IF whose
  operands are DOCVARIABLE fields or literals, `= AND/OR/NOT(…)` over COMPARE fields
  compared with 1 (or 0), and LibreOffice's own export (`IF a == "x" "T" "F"`, bare names
  and its operators — Word itself would compare the literal text there).
- An IF over anything else stays as before: a foreignField without nested fields
  (`IF 1 = 1 …`), else, like any field with nested fields, its result as text (import.md).

## Cross-format and limits

- ODF ↔ DOCX both ways: variables, variable fields and conditional text (round-trip
  tests: `tests/unit/user-fields.test.ts`).
- **Hidden paragraph in DOCX**: Word has no paragraph a condition hides. The DOCX export
  drops the condition and the paragraph shows; the save notice says so
  (`formatLosses.ts`, `hiddenParagraphs`).
- Variable types: values are text. A float written back keeps its number; a date or
  boolean user field from ODF comes back as a string field.
- A shared session does not sync the variables (document properties are per client);
  the fields themselves sync as nodes.
- A variable field or conditional text has no lock (`fieldLock.ts`); Word's `w:fldLock`
  on one is not read.
- Word's IF compares text with `=` as a wildcard pattern (`*`, `?`); the editor compares
  exactly.

## UI

Insert ▸ Field (both chromes, the header/footer tab's field menu): Variables…
(`VariablesDialog.svelte`: rows of name, value and description, Insert puts a field for that row at the
caret), Conditional Text… and Hidden Paragraph… (`ConditionalTextDialog.svelte`, the
second in its `hidden` mode: condition only, empty removes it). The dialog checks the
condition as it is typed and says whether it holds now, for a column only while the preview
shows a record; it lists the source's columns as buttons that insert one into the field last typed in. Double-click and Edit Field on a
variable field open the variables, on conditional text its dialog filled in
(`App.svelte`, `openConditional`). Field codes (Alt+F9) show the DOCX instruction.
