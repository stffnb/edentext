# Cover page

Insert ▸ Cover Page (both chromes, `components/toolbar/CoverPageGallery.svelte`) offers six
designs of our own: Classic, Banner, Sidebar, Minimal, Framed and Photo
(`templates/coverPages.ts`). Each is built from nodes the document already has, so
nothing new has to survive a file:

- paragraphs with alignment, space before, indents, a left or bottom rule and run
  formatting (font, size, colour, bold);
- page-placed rectangles behind the text (`textBox` with `wrap: 'through'`,
  `wrapFromPage`), filled (Banner, Sidebar) or outlined (Framed), sized from the
  document's own page size and margins, so they reach the page edge on any format;
- an in-line grey box holding a ‹Picture› placeholder (Photo);
- title, subtitle and author as `docInfoField`s (title, subject, author) where File ▸
  Properties has a value, else as `placeholderField`s to type over: an empty field
  would leave the cover blank;
- the date as a date form control (`contentControl`, `kind: 'date'`) holding today: a
  fixed date field reaches DOCX only as its text, a date control both formats keep;
- placeholders for the organisation and a summary.

Vertical space is in pt, scaled down where the body is shorter than A4 portrait's, so a
cover keeps to one page in landscape too.

## Finding and replacing a cover

A cover is the run of top-level blocks before the first page break or section start,
one of them carrying the hidden bookmark `_CoverPage` (on the title). Both formats keep
bookmarks and breaks, so a cover read back from ODT or DOCX is found again
(`editor/coverPage.ts`, `coverEnd`). Inserting a design drops an earlier cover first and
gives the block it stood before a page break (a list or columns section gets an empty
paragraph carrying it); Remove Cover Page deletes the blocks and that break. The whole
change is one undo step, and the title's placeholder ends up selected.
The suggested file name reads the title through the same bookmark (`deriveFilename`).

Typing over a selected placeholder keeps all of its marks (`placeholderField.ts`), the
bookmark too: ProseMirror carries a non-inclusive mark only when the text beyond has it,
so the title would otherwise lose the marker. Text pasted over it, or a title retyped
after deleting the placeholder, does lose it; the cover is then ordinary text, and a new
insert goes in front of it.

## Previews

The gallery's thumbnails are drawn from the same blocks the insert uses
(`components/coverPreview.ts`): shapes where they are placed, each paragraph's runs as
bars of their size, colour and estimated width, rules and shading. Built in the UI
language on the document's page, so they follow its size, orientation and margins.

## Limits

- The Photo design's picture is a placeholder in a fixed-height box: a picture inserted
  there is fitted to the box's width, and a taller one is clipped.
- LibreOffice prints no `text:placeholder`, so an ODT cover printed or exported to PDF
  there shows only what has been filled in.
- The AI assistant has no tool for the gallery (`ai-coverage.test.ts`, `todo`); it can
  write a title page with its paragraph tools.
