# OpenType font features

A run's (and a named style's) OpenType features: ligatures, contextual alternates, the
font's own small capitals, number style and width, stylistic sets. Linked from
`formatting.md`.

## Model and drawing

`fontFeatures` on the TextStyle mark (`textEffects.ts`) and `TextProps.fontFeatures` on a
style hold one string in LibreOffice's spelling, the part of its font name after the
colon: `-liga&dlig&onum&ss03`, `tag` on, `-tag` off, `tag=n` a choice (`salt=2`).
`utils/fontFeatures.ts` normalizes any spelling (`+tag`, `tag=1`, `tag=0`) to one stored
form in a fixed order, so two equal sets compare equal. Tokens that are not a four-letter
tag (LibreOffice's `lang=xx`) are dropped. Pair kerning stays the separate `kerning` attr,
as both formats keep it apart; a `kern`/`-kern` token is read into it.

The editor draws the set as `font-feature-settings` on the run's span (the style sheet
for a style). Pagination and hyphenation measure the rendered DOM, so a feature that
changes a width (tabular figures, ligatures) moves the line breaks the same way on screen,
in print and in the page count. `font-feature-settings` replaces the inherited value
whole, as LibreOffice's font name does: a run's set is complete, not a change to its
style's.

## Dialog

The Character dialog's Font features tab (`CharacterDialog.svelte`) shows each feature as
the selection's runs show it, a style's set included (`shownFeatures`, `shownFormat.ts`),
indeterminate where they differ. A change waits in the dialog's draft and goes through `setShownFeatures`: every run starts
from the set it shows and keeps its other tags, a set equal to its styles' drops the run's
own, and clearing a tag only a style sets writes it off. Reset drops the runs' own sets.

The Styles dialog shows the same fields (`FontFeaturesFields.svelte`) for a paragraph or
character style: a change starts from the set the style shows, a set equal to its parent's
drops the style's own (`changedFeatures`), and Reset inherits the parent's. New from
selection takes the run's set into the style and drops it from the run.

Find & Replace's formatting row (`FindReplaceBar.svelte`) offers one feature at a time
(`FormatSpec.features`, `searchReplace.ts`): a run matches where its own set gives the tag
that value, a tag it does not name counting as the font's default (`liga`, `clig`, `calt`
on, the rest off). A replacement adds the tag to each run's own set, a number style or
width replacing its rival (`onum` drops `lnum`), as the Character dialog's choice does.

It offers only what the drawn font has (`fonts/fontFeatureSupport.ts`): the GSUB/GPOS
feature lists of a document's embedded face, else of the bundled `@font-face` file. Where a
face names `local()` fonts before its file, an installed one may be drawn instead; those are
metric-compatible, so the probe loads the file under a name of its own and compares glyph
ink boxes (`measureText`), not widths. An installed font with no file in reach offers every
feature. A tag a run already sets is always shown, so it can be taken off. Bundled fonts
(probed): Liberation has `dlig`; Carlito `liga`, `calt`, `dlig`, `frac`, `lnum`/`onum`,
`pnum`/`tnum`, `ss01`–`ss04`; Gelasio `liga`, `frac`, `zero` and the figure pairs; Caladea
`frac`, `tnum`. None has `smcp`: the Case box's small capitals are synthesized.

## PDF and print

Print, the print preview and the vector PDF draw the page's own CSS. The raster PDF draws
text with html2canvas's canvas, which has no feature property: `bakeFeatures` (`pdf.ts`)
puts a face with the run's settings built in (`featureFace`: a FontFace from the same bytes
or `src`, `featureSettings` descriptor) before the run's family; the copy's layout keeps
the property, so the text sits where the page puts it. html2canvas writes families
unquoted into the canvas font, so the alias names have no digits. The family goes on in
html2canvas's copy only (`onclone`): Chromium's canvas draws a face without its built-in
features once the page has laid that face out with the same `font-feature-settings`
(probed with Chromium 159); the copy's frame lacks the face and lays out with the family
behind it. The dom pass checks the raster in all three engines.

The screen draws the font's standard ligatures, as print, the PDFs and LibreOffice do:
`editor.css` lifts ProseMirror's `font-variant-ligatures: none` and `"liga" 0` from the
editor root. That rule kept carets out of ligatures; Chromium, Firefox and WebKit now give
each letter of one its own caret place, arrow-key step and click target (probed, and in
the dom pass). Words now measure as LibreOffice draws them: render parity over 91 documents
went from 879 causes and 3129 issues to 867 and 3088, five documents changed, one worse by
a line that fits by 0.05 mm, which LibreOffice breaks with 0.15 mm to spare.

## ODT

LibreOffice keeps features in the font name (`Liberation Serif:dlig&onum&-liga`).
Probed with LibreOffice 26.2: a run's automatic style gets
`fo:font-family="'Liberation Serif:dlig&onum&-liga'"` without a font face; a paragraph
whose runs all share the set gets it on its automatic paragraph style instead. The
importer splits the name wherever it resolves a font (`StyleResolver.fontOf`), so a family
never carries the suffix, and `fontFeaturesOf` gives the features. A run keeps only a set
other than its block's style's (`BlockDefaults.features`), which also covers the
paragraph-level form.

The export writes `style:font-name` and `fo:font-family` with the suffix on the run's
automatic style (`markTextEffects`) and on a named style (`ownStyleAttrs`). The name needs
a family, so a run without its own font names the one it inherits (its character style's,
its block's, its paragraph style's, the default), as LibreOffice itself does; reading it
back drops a family equal to the block's. `declareReferencedFonts` declares the face and
classifies it by the bare family.

## DOCX

Word 2010's `w14` run properties, written in schema order after the text effects
(`utils/w14Effects.ts`, `W14_ORDER`) with `w14` declared ignorable:

| Feature | DOCX |
|---|---|
| `liga`, `clig`, `hlig`, `dlig` | `w14:ligatures`: standard, contextual, historical, discretional and their combinations, `none`, `all` |
| `lnum` / `onum` | `w14:numForm` lining / oldStyle |
| `pnum` / `tnum` | `w14:numSpacing` proportional / tabular |
| `ss01`–`ss20` | `w14:stylisticSets` with one `w14:styleSet w14:id="n"` each |
| `calt` | `w14:cntxtAlts` (val 0 for off) |
| `smcp` | `w:smallCaps` (Word's own small capitals) |

The ligature element names the full set, so it states the standard and contextual
ligatures the font draws by default (`-liga&dlig` goes out as contextualDiscretional and
reads back as `-liga&clig&dlig`). Word merges a style's w14 elements with its parent's
element by element; the importer merges them the same way (`mergeRunProps`), so an
imported style carries its complete set.

## Limits

- Word draws no ligatures and no contextual alternates unless the run says so; the
  browser and LibreOffice draw the standard ones by default. A DOCX run without
  `w14:ligatures` is read as the font's default, so the editor shows ligatures Word leaves
  out. Writing `-liga` onto every run would turn a rendering default into direct
  formatting.
- DOCX has no element for any other feature (`salt`, `cvNN`, `frac`, `zero`, `c2sc`):
  they are left out of a DOCX save, which says so once (`formatLosses.ts`, `fontFeatures`).
  `smcp` becomes Word's small capitals, which Word synthesizes.
- A style the editor gives a partial set inherits the elements it leaves out from its
  parent in Word, while the editor and LibreOffice replace the parent's set whole.
- A character style with features but no font of its own goes to ODT with the default
  family in its name, so in LibreOffice it sets that font on runs in another one.
- The paragraph mark (`blockFontSize.ts`) has no features.
- The Font features tab offers the common features only (no `salt`, `cvNN`, `c2sc`); others
  a file brings are kept and drawn, and Reset clears them with the rest.
