# Footnotes and endnotes

Covers `editor/extensions/notes.ts`, the reservation loop in `pageBreaks.ts`, the `storage/noteSettings.ts` model, and the ODF/DOCX halves in `export/` and `import/`.

## Model

Three nodes. The anchor rides the text, the note text is a **block**, and every note lives in the one `noteSection` at the document end (`Document` is `'(block | textBox | columns)+ noteSection?'`).

| Node | Content | Attrs |
|---|---|---|
| `noteRef` | inline atom | `id`, `kind`, `text` (the resolved label, cached like a Word field's result) |
| `note` | `inline*` | `id`, `kind`, `label` (a mark the file set by hand), `text`, `styleName`, `markerTab`, its own paragraph format (`utils/noteParagraph.ts`) |
| `noteSection` | `note+` | — |

**Why the note text is a top-level block and not inline content of its anchor.** Only then does its DOM hang directly under `.tiptap` (`position: relative`), the document-px space `pageBreaks.ts` and `.band-layer` compute in; inline, the paragraph's own line-height shift
would need an `!important` override. Endnotes also stay simply in the flow at the end.

**A note of several paragraphs is a run of `note` blocks sharing one id** (`noteParagraphs`):
the first carries the marker (`text`, `label`), the later ones an empty `text`. The node and
its attrs are unchanged, so stored documents, snapshots and a shared session's Yjs doc load as
they are; a client older than this reads the later blocks as doubles and drops them, so a
session wants every client on one version. Enter splits the block (`splitNote`), Shift+Enter
sets a line break, Backspace at the start and Delete at the end of a later paragraph join it
with its neighbour; the stock commands refuse all four in an isolating block. Both importers
write one block per paragraph with its own style, both exporters one paragraph per block.
Limits: a note paragraph has no `revMark`, so Enter and a join inside a note are not recorded (the text is); a paste of several blocks into a note still becomes line breaks.

**Ways around a note** (`noteAt`: the note the caret is in, or the anchor selected or beside
it): a click on the note's marker or `toggleNoteFocus` (Ctrl+Alt+Shift+G) goes to the anchor and
back; `convertNote` swaps the class of one note (anchor and every paragraph) or of all of a
class, `deleteNote` deletes the anchor. The context menu offers all four on an anchor and
inside a note.

**The note's own marker is a widget decoration, not generated content.** A CSS `::before`
draws no text node, so it reaches neither the PDF (the vector one writes it anew, `export/printNotes.ts`), the clipboard nor a `Range`
measurement — the index draws its leader dots as real characters for the same reason. It
is not document content either: there is nothing to edit, delete or serialize.

**A note carries the file's own paragraph style** as `styleName` → `data-style`, so the
document stylesheet gives it that file's font, size and colour; `editor.css` supplies
LibreOffice's 10pt only for a note that names none. The style's **indent** replaces the stock
hang too: `styleCss` gives `.note` a rule of its own for a style that names one, the mark as wide
as its hang. A style naming none keeps the stock hang, unless the importer states a 0; both exports state that hang on the note (`drawnNoteHang`), as a reader would set it at the margin. The **DOCX** export writes that style as the note
paragraph's `w:pStyle` and defines it under Word's id (`NOTE_STYLE_IDS`), the library's style of
that name dropped (`dropDoubledStyles`); a new note takes it too (`documentNoteStyle`). Only without one is it the stock `FootnoteText`/`EndnoteText`, whose 10pt the importer suppresses again. A DOCX note
paragraph naming no `w:pStyle` is in the default paragraph style, as anywhere else (probed:
LibreOffice sets it at Normal's 12pt).

**A note paragraph's own format** (`NOTE_PARA_ATTRS`) is read, drawn and written as a body paragraph's; its indent is always a pair, so a 0 overrides the stock hang. Where the mark does not hang, the tab after it stays in the text; `markerTab: false` records that a DOCX had none, and the text then follows the mark at once. The space between two notes follows the document's spacing model: the larger one for a DOCX (LibreOffice adds them, in notes only), the sum for an ODT.

**The sync plugin** (`appendTransaction`) keeps one note section, last, one note per anchor,
in anchor order, and renumbers each class. Its passes run one after another — structure
first, numbering after — each on the document the last one left, until nothing changes, in
one appended transaction (ProseMirror never hands a plugin its own appended transaction).
Two sections, or one not last, come from two clients editing at once; the passes move as few notes as they can (`collab-conflicts.md`, Repairs). An anchor there twice gets a fresh id and a clone of its
note (its parse rule outranks the superscript mark's `sup`); a copied anchor carries its note's text as `body` (later paragraphs as its `more`) (`transformCopied` through `withNoteBodies`, `data-note-body`; a drag, an AutoText entry when it is saved, and Text from File through `insertableBlocks`, take the same way), so a cut or a paste into another document brings the note along: that text is its note's whatever this document holds under the id (every DOCX counts alike), an id in use gives way to a fresh one, which the note references that came in with it (text and notes, `addedRanges`) name too, and the pass clears `body` once the note stands. `pastedNotes` drops the note blocks a slice holds beside such anchors and makes any other note's text paragraphs; an anchor that ends up *inside* a note is dropped, and inserting
one there is refused (LibreOffice and Word refuse it too). A list or table a file has in a note is read as its paragraphs, with the `structureRepaired` warning; an item's label and tab become its text and the list's place its indent (`import/noteLists.ts`, all three formats), DOCX and RTF counting through the notes of a kind, ODT without a label where the item opens the note, as LibreOffice shows it. A settings change is no
document change, so the dialog's path carries the `RESYNC_NOTES` meta.
A document known to hold no anchor and no notes' section keeps that through every step that
brings neither in (`noteless`, `bringsNotes`), so a keystroke there skips the pass's four walks;
`collectNoteRefs` is kept per doc for the pass and the cross-references.
A note body holds inline content, so a paste of several blocks is flattened to text with a
line break per block (`flattenToInline`, `editor/paste.ts`); unflattened, ProseMirror
wrapped them in a text box, which breaks the ODT's XML, or dropped all but the first.

**Formats**: five numbering ones plus `*`, symbols *, †, ‡, §, **, … (Word `chicago`, ODF `*, †, ‡, §, **, ††, ...`, probed). A note's own mark (`label`; context menu Custom Mark…, `setNoteLabel`) replaces its number on both sides and takes none from the count.

**Where the endnotes stand** (`endnote.runOn`, ODF's `ContinuousEndnotes` in settings.xml): absent, on a page of their own, as LibreOffice's new documents (it writes `false`) and an ODT without the flag; set, below the text. DOCX and RTF have no such setting and always run on, so a list on its own page comes back from them below the text. The first endnote then holds the separator, a line of the default paragraph style with a two-inch rule (`--endnote-band`, `--run-on` in `editor.css`; LibreOffice 26.8 measures the same, whatever `footnote-sep` says but its side, which both take: `--endnote-rule-side`, physical, whatever way the text runs). Collected footnotes after it open their page; an endnote anchored after such a footnote stands with them there.
Each further page of the list opens with the same line (`noteBand`, `noteRule` in `pageBreaks.ts`), its rule over the full width where a note goes on from the page before, two inches where one begins (measured in LibreOffice, DOCX and ODT; ECMA-376 17.11.1: `continuationSeparator` is for notes going on). A list on its own page has none. With mirrored margins it stands at the sides of its own page. LibreOffice sets a full page's notes against its foot, so its band starts up to a line lower; ours stands at the top. In the vector PDF the notes in the flow are parted as text (`flowNotes` in `printNotes.ts`), each page's footnotes at its foot below them; `tests/dom/endnotes.mjs`.

**The affixes stay in the note area.** A configured prefix/suffix wraps the number in the note's own `text` only — the anchor keeps the bare number, which is where
LibreOffice draws its Before/After text too (probed; Word has no such setting, so the
DOCX carries none anywhere).

**Restarting the count.** `noteLabels` counts within a bucket: the class alone (document-wide),
its chapter (`collectNoteRefs` counts the level-1 headings above each anchor), its section
(the section openers above it; Word's `eachSect`, which ODF lacks, so an ODT says `chapter` as
LibreOffice does for Word's value), or its page —
footnotes only, as in LibreOffice, since the endnote list has no page of its own. The page is
the one thing numbering cannot see, so `pageBreaks.ts` publishes its `anchorPages` through
`setNoteAnchorPages` and fires `RESYNC_NOTES` when the map moves; the renumber may rewrap, so
it costs one more pass off the same `MAX_CONVERGE_PASSES` budget. The dialog shows counting on
the footnote tab only; an endnote's position there is `runOn`.

## Placement (`pageBreaks.ts`)

A footnote is out of the flow (`position: absolute`) and `pageBreaks.ts` gives it its `top` and its page's
side margins (`--note-inset-*`: the section at the page's top, a left page mirrored). A **collected** note stays in flow and the first one
carries `forceBreakBefore`, because LibreOffice opens a new page for the list (probed); endnotes with `runOn` do not.
Which of the two a footnote is comes from `position: 'document'` → the `data-collect-footnotes`
attribute (`applyNoteVars`) → `editor.css`, and pagination reads it back off the note's own
computed `position` rather than the setting, since the box is authoritative.

The reservation runs **inside** one pagination pass — reading it back across passes would
break the file's own rule that a pass must not read its own last answer:

1. `collectLeaves` skips the notes that are out of flow and walks the section for the rest.
2. Each footnote's height is measured once a pass, at the width it has; one moved to a
   section of another width takes its new height in the next pass.
3. `placeLeaves` takes the notes off each leaf's `contentEnd` as it goes: those the leaves
   above it on the page have claimed, plus the leaf's own while anchor and note both fit.
   The first anchor that does not ends the page at its line, so a row or a line moves on
   with its note. Reserving a page's notes up front and re-placing until both agree never
   settles where a row fits without its note but not with it (`26-notes-rows`).
4. The anchor's page comes from the leaf that holds it plus the breaks above it: every
   break carries the leaf offset it applies from (`naturalY`), so an anchor below a line
   split follows its half of the paragraph onto the next page.
5. The placements key includes each note's **doc position and top**: without the top a
   frozen layout leaves every footnote on the page it used to belong to, without the
   position an edit above the section leaves the decorations on a stale one.

Each paragraph of a note is a box of its own under the note's id: the anchor claims their summed height, and they stack in order like notes of their own.

**A note longer than a page of its anchor's section goes on** at the foot of the next ones (`noteParts.ts`; LibreOffice's rule, measured): its anchor's line stays where two lines of the note fit below it, the body ends there, and the rest opens the next pages' notes, up to 80 % of the page (95 % in a DOCX; unproven for Word), under a line over the full width. `noteHeights` holds such a note at its first lines alone; `partOut` claims the rest ahead on pages whose leaves are still to come, so one run settles it. A section on other paper parts the claims ahead anew (`partAnew`). One box has one width: where the rest reaches narrower paper the whole note takes that (`--note-cut-*`, LibreOffice wraps each page's part to its own), while its pages are told by its own section's width (`atOwnWidth`), so no pass reads its last answer. Another note without room there waits for the rest. The paragraph stays one box: `[data-note-gap]` in it spans the way to the next foot, `clip-path` keeps the box off the text there; `partedCopy` in `printNotes.ts` cuts the copy at the gap, found by the text shown (a hidden deletion prints nowhere), and `partNotes` in `pdf.ts` cuts the raster's, as html2canvas ignores the clip.

**Deliberate ceilings:** a note that fits a page moves on whole with its anchor's line, where LibreOffice splits it too; notes that only together outgrow a page overflow. Collected notes take **one** page in anchor order;
LibreOffice gives each class a page of its own, which needs a section order that is not the
anchor order the exports read.

## LibreOffice's defaults, as probed

Read out of a document `soffice` saved from a two-note source. These are the editor's
defaults — an editor-only default would land in every imported file as direct formatting.

| | value |
|---|---|
| Footnote numbering | `1, 2, 3`, start 1, **restart: document-wide** (not per page), position: bottom of page |
| Endnote numbering | `i, ii, iii`, start 1 |
| `Footnote` / `Endnote` style | parent `Standard`, 10pt, `fo:margin-left` 0.6cm with `fo:text-indent` −0.6cm (hanging) |
| `Footnote anchor` / `Endnote anchor` | `style:text-position="super 58%"` |
| `Footnote Symbol` / `Endnote Symbol` | empty — the note's own marker is plain text on the baseline, only the anchor is raised |
| `style:footnote-sep` | width 0.5pt, `rel-width` 25%, `adjustment` left, solid, `#000000`, 0.1cm above and below |

Rendered geometry from the same probe: the footnote area is carved out of the **bottom of
the content area**, above the bottom margin; the endnote list starts at the content top of
a fresh page. **Word appends the list to the last page instead** (`runOn`, above).

**The note area ends where its page's body ends**: above that page's own footer reach,
which a later section or a first page may set apart from the document's. Every leaf
reports its anchors, a table row's and a column section's included.
A column section's flow (`columnsFlow.ts`) fills its page down to the notes too, counted from
the marks in its own text (`noteRoom`): the notes the last pass found on the page follow the
cut that the flow is about to make, and the two waited for each other, text over the notes.
A line whose note no longer fits ends the fragment above it. Only the rest of a long note, anchored in the text before the fragment, comes from the last pass (`noteRestsOf`): it follows from the pages before alone, so the cuts settle page after page. The fragment with a long note's anchor ends with that line, or where the note has its share. In a row that parts, the cells laid out before the anchor’s learn from the run before what the note takes on each page (`RowNote.parts`); a row with no room beside a rest parts there or goes on to a page that has it (`nextFor`).

**The separator is drawn a pixel wider than it measures.** 0.5pt is 0.66px, which Chromium
rounds away to nothing, so `editor.css` paints it at `max(1px, …)`. The reservation still
uses the true weight — the same thing a hairline border does.

The three separator lengths are registered with `@property … syntax: '<length>'`, so
`getComputedStyle` resolves them to px for the reservation; an unregistered custom
property reads back as the literal `"0.1cm"`. The dialog writes all six onto `:root`.

## ODF (`export/odt.ts`, `import/odt.ts`)

Export follows the text-box hoist: the anchor becomes an `FNT A{i}` sentinel run
(U+E017) and each note paragraph is re-emitted as a top-level paragraph opening with
`FNT B{i}` (`FNT C{i}` from the note's second on), so its runs ride **every** existing pass — marks, character styles, links,
bookmarks, fields and formulas included. `applyNotes` runs last of the content.xml passes
and cuts each region back out into

```xml
<text:note text:id="ftn1" text:note-class="footnote">
  <text:note-citation>1</text:note-citation>
  <text:note-body><text:p text:style-name="Footnote">…</text:p></text:note-body>
</text:note>
```

The hoisted paragraph is cut to its own `</text:p>` by nesting depth: a comment's body or a
text box inside the note brings paragraphs of its own (`closingParagraph`).

`rewriteStylesXml` writes the six named styles, a `<text:notes-configuration>` per class,
and `<style:footnote-sep>` into the page layout. ODF counts `text:start-value` from 0, so
the first note carries `startAt - 1`. Import mirrors all of it;
`StyleResolver.noteSettings()` reads the configuration back.

## DOCX (`export/docx.ts`, `import/docx.ts`)

The `docx` package carries both parts natively (`footnotes`/`endnotes` maps plus
`FootnoteReferenceRun`/`EndnoteReferenceRun`), so no post-pack pass is needed for the
notes themselves — each class counts from 1, because each has its own part. Import parses
`word/footnotes.xml` and `word/endnotes.xml`, **skipping the entries that carry a
`w:type`**: those are Word's separator and continuation-separator notes, referenced from
nowhere. Word opens a note with its own marker run and a tab; the leading tab of a hanging mark is stripped,
since the editor draws the marker and the indent from the note's own style. An empty
paragraph stays one wherever it stands in the note, as in Word and LibreOffice.

Limitation: a comment inside a note is written as Word writes it (the range and the
`w:commentReference` run in the note's part). Word and the editor read it; LibreOffice refuses
the whole file ("source file could not be loaded", probed). The markup stays Word's: a
LibreOffice bug is not copied.

A separator entry left empty draws no rule, its line stays: `bareSeparator`, `bareContinuation` (a footnote's own: `relWidthPercent` 0), as in Word; LibreOffice draws them all the same, and an ODT cannot say it. A footnote's empty continuation is carried only: the line is drawn where one goes on.
The numbering settings ride `<w:footnotePr>`/`<w:endnotePr>` in `word/settings.xml` — a
post-pack pass beside `applyMirrorMarginsDocx`, as the package exposes neither. Word's
`eachSect` is ODF's `chapter`; Word draws a fixed separator, so it keeps the editor's look but
for its side, its paragraph's own (`separatorSide`; by `w:bidi` and `w:jc`, else the default style's).

A note's lines stand in their line spacing as a paragraph's do (`--line-shift`, `editor.css`): a
footnote, placed by `top`, is moved by `translate`, which `printNotes.ts` takes off what it measures. An endnote's lines part at a page end as its paragraph and its style say (`widowControl`, `keepLines`; `paragraphStyle.ts` lends the style's): LibreOffice moves a note whose first two lines miss the page, but leaves 2+1 of a three-line one, against `fo:widows="2"` and its own body text (probed); ours moves whole.
