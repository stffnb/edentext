# Style text properties on runs

How a paragraph or character style's text properties (`TextProps`, `styles/styleSheet.ts`) reach
its runs, and how a run switches one off again in both formats. The style model itself is in
`styles.md`, a run's own effects in `formatting.md`. Rule for every property here: a run's own
value is absolute, both importers keep on a run only what differs from its resolved style (an
off only where the style draws the property), and both exports write the off back.

## Drawn on the text, not on the block

CSS cannot take away what an ancestor draws: a text decoration propagates into every child, and
a box or a raise on the style's element would compound with the run's own. So these properties
are not in `styleCss` for paragraph and character styles (`textDeclarations(…, lines = false)`,
the list item rule too) but drawn by `runBox.ts`: one inline decoration per piece of text holds
the run's value, else its character style's, else its paragraph style's.

- Glyph width, raised text, super-/subscript, box and highlight (`textScale`, `textPosition`,
  `vertAlign`, `textBorder`/`-Padding`, `highlight`; ODF `style:text-scale`, `-position` in percent
  of the size or `super`/`sub`, `loext:border`, `fo:background-color`; DOCX `w:w`, `w:position`,
  `w:vertAlign`, `w:bdr`, `w:shd`/`w:highlight`). The run's own CSS stands down under a decoration
  (`editor.css`); a scaled piece is cut per word so lines still break; adjacent boxes merge.
  LibreOffice's ODT rendering of a run's absolute value is probed.
- Underline and strikethrough (`underline`, `strike`: `true` or a `StyleLine` of shape, colour,
  thick and words only; ODF `style:text-underline-style`/`-type`/`-width`/`-mode`/`-color` and
  `-line-through-style`/`-type`, DOCX `w:u` with its value and colour, `w:strike`/`w:dstrike`),
  drawn as `text-decoration-*` on the piece, by default in the run's own colour, as both word
  processors colour an automatic line. Thick is `0.1em`; words only cuts the text at its spaces,
  which keep everything but the underline; a strike of another shape than the underline gets a
  span of its own. A child stating a line replaces the parent's whole line. A run's own underline
  or strike mark draws itself with the same four kinds (a words-only mark's pieces come from
  here too); in ODF a run's line and a child style's state every attribute (style, type, width,
  mode, colour), so nothing of the line below reaches them.
- Inline nodes that show text (fields, cross-references, note anchors, ruby, content controls;
  `TEXT_ATOMS`) take the same box on their own element, as both word processors draw a style's
  line, box and highlight through a field; a note anchor is not raised again. Pictures,
  formulas and index markers stay out.

## A run switching a style's property off

| Property | Run model | DOCX | ODF |
|---|---|---|---|
| width, raise | `textScale: 100`, `textPosition: 0` (on the line in a raised style) | `w:w 100`, `w:position 0`, `w:vertAlign baseline` | `100%`, `0% 100%` |
| box | `textBorder: 'none'` | `w:bdr w:val="nil"` | `loext:border="none"` |
| highlight | highlight mark `transparent` | `w:shd w:fill="auto"` (`w:highlight none` drops only a highlight) | `fo:background-color="transparent"` |
| underline | `noUnderline: true` | `w:u w:val="none"` | `style:text-underline-style="none"` |
| strikethrough | `noStrike: true` | `w:strike` and `w:dstrike` `w:val="0"` | `style:text-line-through-style="none"` |
| letter case | `caps: false` | `w:caps`, `w:smallCaps` `w:val="0"` | `fo:text-transform="none"`, `fo:font-variant="normal"` |
| outline, shadow, relief | `false`, `'none'` | toggles `w:val="0"` | `style:text-outline="false"`, `fo:text-shadow="none"`, `style:font-relief="none"` |
| w14 glow, shadow, outline | `textGlow`/`textShadow`/`textOutline: false` | see below | shadow `fo:text-shadow="none"`; glow and outline have no ODF form and are not written at all |
| colour, italic, bold | `color: 'auto'`, `fontStyle`/`fontWeight: 'normal'` | `w:color auto`, `w:i`/`w:b 0` | `use-window-font-color`, `normal` |
| hidden text | `hidden: false` | `w:vanish w:val="0"` | `text:display="true"` |
| spacing, kerning | `letterSpacing: 0`, `kerning` | `w:spacing 0`, `w:kern 0` | `normal`, `style:letter-kerning` |
| emphasis, East Asian layout | `false`, `0`, `'none'` | `formatting.md` | `formatting.md` |

A style holds the same offs as `false` (a child style over its parent, a character style over its
paragraph's) and writes them in the same form. Letter case and colour are inherited CSS, so a
run's `caps: false` draws `text-transform: none`; the lines are drawn by `runBox.ts`, which leaves
a piece undrawn where the run says off. A style's dstrike is kept as a single strike; a DOCX run's
`w:dstrike w:val="0"` under a double-struck level is read as the strike's off (`mergeRunProps`).

**w14 effects.** The three drawn effects have an off; `effectCss` sets `--fx-glow`/`--fx-shadow`/
`--fx-outline` to nothing, so the run's text shadow is rebuilt without the style's. DOCX writes
them in the forms Word documents carry, not probed in Word: a glow of radius 0 (the schema's
default) `<w14:glow w14:rad="0">`, a shadow scaled to nothing (`w14:sx="0" w14:sy="0"
w14:algn="none"`), an outline without fill (`<w14:noFill/>`); the reader also takes a fully
transparent glow or shadow as off (`utils/w14Effects.ts`). Reflection, 3D and a gradient fill are
not drawn and ride `textFxRaw` as the file had them, so a Word run's own off of those round-trips
in DOCX unchanged. The menu shows an off effect as none (`TextEffectsMenu.svelte`).

**Toggles** (`editor/styleToggle.ts`): bold, italic, underline, strikethrough, super- and
subscript (the marks' own toggle commands, so keys, ribbon, dialog and command search alike)
and all caps and small caps (their keys) judge each run by what it shows: its mark, its off,
else its character style, paragraph style and table region (a heading and a header-shaded cell
are bold). Where the whole selection shows it, the toggle switches it off, with the off above
where a style draws it and by dropping the mark elsewhere; else on, by dropping the off where a
style draws it and adding the mark elsewhere, as both word processors do. One transaction, so
one undo; the buttons' active state is `formatActive`. A caret does the same to its stored marks.
Repeat (F4) after a toggle runs the toggle again on the new selection (`repeatWith`), judged
there, rather than replaying its marks. The font colour and highlight pickers show the colour
the text shows likewise (`shownColor`: the run's own, an automatic or cleared one as none, else
its styles').

**Fields** (`editor/shownFormat.ts`): the underline menu and the Character dialog show the line,
case, hidden text, raise, spacing, width, box and kerning, the effects button and menu the
effects, and the font, size and language boxes their values, as the text shows them: the run's
own or its off, else its character style's, paragraph style's (a block's own font and size
between the two) or table region's; a blank field, a dash or an indeterminate box where the
runs differ. Setting one writes the run's own value, drops it where the styles draw that very
value and writes the run's off where they draw something else; one transaction. A line change
starts from the line the run shows, so thick off over a style's thick red dotted line gives the
run a red dotted line of its own (a run's line replaces the style's whole line in both formats).
In ODF text transform and small caps are one property, LibreOffice's case: a layer stating
either replaces both (`layerTextProps`); a DOCX run in small caps writes `w:caps w:val="0"` too.

**The style's name on a run** is kept in ODF where the style draws nothing (`Page Number`): the
export ends such a run with an empty sentinel pair, so `applyCharacterStyles` can give it a span,
and writes the style although it says nothing. Fields, breaks and controls name the style of the
run they stand in on import (`atomMarks`), as text does.

## Kerning

Kerning is inherited and both enabled and disabled states must survive I/O. The two formats
encode it differently, so never infer a missing explicit state from browser rendering alone.
A run that switches it against its paragraph keeps a `kerning` mark attribute (ODF
`style:letter-kerning`, DOCX `w:kern`, 0 for off); LibreOffice honours it per run (probed).
A DOCX run naming its own starting size (`w:kern` 28: from 14pt) keeps it as `kernFromPt`:
the run kerns at or above it (`runKerns`, also when its size changes later) and writes it back.
ODF has only on or off, so the state drawn at the run's size goes there; LibreOffice turns any
non-zero `w:kern` on and writes 2 back (probed), which Word, the reference, does not draw.

## East Asian layout, emphasis and raw run properties

Two lines in one, rotated and animated text (`textCombine`, `textRotation`/`textRotationFit`,
`textAnimation`, `utils/eastAsianLayout.ts`) are `TextProps` keys of both style families too
(ODF `style:text-combine`, `-rotation-angle`, `-blinking`; DOCX `w:eastAsianLayout`, `w:effect`);
`eastAsianLayout.ts` resolves run, character style and paragraph style for drawing them. So are
emphasis marks (`emphasis`, drawn by `textDeclarations`) and the DOCX run properties nobody draws
(`docxRunRaw`, `utils/docxRunRaw.ts`: `w:noProof`, a font hint, a shading pattern, the unread
complex-script language; written back to DOCX only, the pattern only over its own fill). Both
it and `textFxRaw` are held to a list of names and values on paste, render and export.

### Fitted and rotated text as Word draws them

Probed against Word on a test document (fitText at 3in, 2in, 1in, 0.5in and 0.25in; in a
1in fixed cell; `w:vert` with and without `w:vertCompress`, Latin, CJK and arrows):
- `w:fitText` wider than the text spaces the letters, none after the last (`fitText.ts` spaces
  them all and takes the last one's back with a margin on the group's last piece). Narrower,
  Word condenses the glyphs as a glyph width does, never overlapping them: the group is zoomed
  to the width (`.fit-scale`), at line height 0 with its height stretched back about the
  baseline, so the line keeps its height.
- The group never wraps, also in a cell narrower than it: the cell clips it at its edge. In
  body text (Word for Mac, 25cm in a 16.4cm line) it starts a line of its own at the margin
  and runs past the right edge; the text after it starts the next line, its space hanging at
  the end of the fitted one (its paragraph is `overflow-wrap: normal` for that). A `w:br`
  inside a group splits it: each part is fitted to the full width, as the editor's groups end
  at a hard break.
- `w:vert` turns the run 90° counter-clockwise (bottom to top), CJK glyphs too, as ODF's
  `style:text-rotation-angle="90"` does. Word centres it on the line, which grows above and
  below; LibreOffice stands it on the line, so the centring is the Word layout's only.
- In horizontal text Word draws a `w:vertCompress` run exactly as an uncompressed one; the flag
  is kept and written back, and ODT's `text-rotation-scale="line-height"` still squeezes the run
  into one em outside the Word layout, as LibreOffice draws it.

## Line height of a taller run

**A run in a taller face does raise the line.** A run whose own font or character style
sets a `--natural-line` takes the paragraph's line-height expression with that value
(`editor.css`), so the tallest run sizes the line as in both word processors, and a
fixed spacing stays fixed. The reverse stays: the paragraph's font is the CSS strut, so
a paragraph whose runs are all in a shorter face than its own keeps its own line height.
One run mixing scripts takes the western face's line even where the asian one is taller.
LibreOffice on Linux sets a line at max(ascent + line gap) + max(descent) over its fonts and
as-character frames, the spacing's extra on top; CSS splits each face's gap above and below.
The bundled Liberation Serif and Sans (and the Times New Roman and Arial faces they stand in
for) fold the gap into their ascent (`*-override` in `global.css`). Probed at 12pt on Linux:
a Liberation Mono run makes the line 14.80pt (gap below would give 14.30), a 1cm frame on
the baseline 30.95pt (frame + descent), one hanging from it 39.55pt (ascent + gap + frame),
and a text line's glyphs start the gap below its top.
The gap's side is LibreOffice's per platform, not per version or font file: 26.2 and
26.8.1.1 on macOS put it below the descent (14.30, 31.45, 39.05pt, glyphs at the line top),
26.8.1.1 on Linux above with Ubuntu's Liberation fonts and with its bundled ones alike.
Linux, which CI runs, is the reference; `LAYOUT_LO=docker` gives other platforms its counts.
A face loaded from the system without an `@font-face` of ours keeps the split.
