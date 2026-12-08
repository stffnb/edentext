# Accessibility check and readability

## Accessibility check

Review ▸ Check Accessibility (the island's review tools, the command search: `accessibilityCheck`) toggles `AccessibilityPane.svelte`, docked as the reviewing panes with its own width, side and size (`accessibility` in `storage/panes.svelte.ts`); its open state is `components/accessibilityCheck.svelte.ts`. The pane rechecks 400 ms after the document, the title, the document language or the styles change.

`utils/accessibility.ts` is the pure check: `checkAccessibility(doc, { title, language, sheet })` returns findings with a kind, a severity (error, warning, hint), the range to select and what the row shows. It walks the body only:

| Kind | Severity | Finds | Fix |
|---|---|---|---|
| `noTitle` | warning | empty title in the document properties | opens the properties dialog |
| `noLanguage` | warning | document language `none` | — (status bar) |
| `altText` | error | picture, chart, group, drawn shape or empty text box without alt text | opens the alt text pane on it (`openAltText`, `AltTextPane.svelte`) |
| `floating` | hint | a frame with text wrap (anything but in line) | — |
| `headingSkip` | warning | a heading more than one level below the last, a first heading below 1 | — |
| `emptyHeading` | warning | a heading without text | makes it a body paragraph |
| `noHeadings` | warning | no heading in 500 words or more | — |
| `tableNoHeader` | warning | a table of two rows or more with no repeated header row and no header cells | sets `repeatHeader`, the structural header both formats keep |
| `mergedCells` | warning | any cell spanning rows or columns, once per table | — |
| `lowContrast` | error | text below WCAG 4.5:1 (3:1 at 18 pt, or 14 pt bold) | — |
| `urlLinkText` | warning | a link whose text is a bare address | — |
| `smallText` | warning | text below 9 pt, once per paragraph | — |
| `blankParagraphs` | hint | three or more empty top-level paragraphs in a row | deletes all but one, keeping any that carry a break |

Contrast compares the run's colour (direct, else its paragraph style's; automatic text is black or white by the background) with its highlight, else the paragraph's shading, else the cell's, else white; only text where someone chose a colour is measured, so the theme's own text never counts. Sub- and superscript and struck text are skipped for size and contrast.

Limits: headers, footers and notes are not checked; colours from character styles and table styles are not resolved; a picture cannot be marked decorative (neither format's alt text has a flag the editor keeps); the page colour is taken as white. The fixes are ordinary edits, so recording changes records them where it records such edits.

## Readability

Every statistics panel (status bar word count, the Review tab's and the island's Statistics menus) adds a Readability block under the document's counts, worked out only while the panel is open (`components/readabilityRows.ts`, `utils/readability.ts`, cached per document and language): sentences, words per sentence, syllables per word, and the reading ease where the document language has a formula: Flesch (206.835 − 1.015 · words per sentence − 84.6 · syllables per word) for English, Amstad's German adaptation (180 − words per sentence − 58.5 · syllables per word) for German, clamped to 0–100. Other languages show no score.

A sentence ends at `. ! ? …` (and the CJK stops) before a space or the paragraph's end, and every non-empty paragraph ends one, so a heading or list item counts as a sentence. Syllables are vowel groups (English drops a silent final e), an estimate close for English and German; abbreviations count as sentence ends. Syllables are left out where most words are in a script without vowel letters (CJK, Arabic). Hidden and struck text count as text.
