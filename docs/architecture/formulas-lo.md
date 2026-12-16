# Formulas from LibreOffice

How an ODF formula object written by LibreOffice is read (`math/mathml.ts`,
`math/starmathHints.ts`) and what our export writes so LibreOffice draws it alike. The model and
the other faces: `formulas.md`.

## MathML and StarMath

LibreOffice builds its formula from the StarMath annotation and reads MathML alone poorly (26.8
dropped every accent and `\underline`, wrote `\binom` as a plain fraction). It strips our LaTeX,
so after a re-save its MathML is parsed back (`mtable` in round brackets = binomial, `mfenced`,
`mmultiscripts` as scripts on an empty base, a bare `<mi>sin</mi>` or several-letter `<mi>`
upright, U+2212/U+2217 as `-`/`*`), and every construct comes back exactly
(`tests/lo-roundtrip.test.ts`, also via its OMML writer, which itself loses `⋃`, turns `\bar`
into a bar and sets `csub`/`csup` on the last token only).

**The MathML stays the source; StarMath settles what it writes alike** (`starmathHints.ts`):
`hat`/`widehat` (tilde, vec) share one mark, `%GAMMA`/`%iGAMMA` one `<mo>`, `binom` and `stack`
one bare table, and `left( binom 100 7 right)` loses its second operand (a LibreOffice bug).
The annotation's words are matched to the tree in order, only where the counts agree; a full
StarMath parser was not needed, since the MathML is otherwise complete.

- **Stacks.** A bare one-column table (`stack`, `newline`, `binom`) is drawn by LibreOffice with
  every row at full size, so it is a `matrix`: as a bar-less fraction a fraction inside a row
  was set at script size. Only a `binom` (the StarMath says so) is a bar-less fraction, which is
  what our `\genfrac{}{}{0pt}{}` exports as, so that round-trips.
- **Scripts over a letter** (`a csup b`: `<mover>` on a non-operator) are `\overset`/`\underset`,
  OMML `m:limUpp`/`m:limLow`, StarMath `csup`/`csub`.
- **Letter styles.** An `mstyle`'s `mathvariant` (`bold`, `ital`) reaches its tokens as the
  Unicode mathematical letters, a lone letter bold italic; a lone `<mi>Γ</mi>` is italic, as
  MathML sets it. LibreOffice writes `nbold` as an `mstyle` `normal` and draws its letters italic,
  so in a file with StarMath and none of our LaTeX that `normal` only undoes bold (`nitalic`
  marks the `mi` itself). Its `overstrike` was written as the bare operand before 26.8 (now
  `menclose`); the operand's text is found in the tree and struck.
- **Greek.** LibreOffice writes a Greek letter as `<mo>` and sets it by the object's
  `GreekCharStyle` (`fonts.greek`): 0 upright, 1 italic, 2 small letters italic; `%i…` is always
  italic. Without the item it is 0 (probed: an old guide's `%alpha` upright), so our export
  always writes it (2, as we draw TeX's Greek). Older files hold some letters as OpenSymbol
  private-use glyphs (`%sigma` U+E0C8); the StarMath name gives the letter back. The StarMath
  export names them (`%ialpha`, `%GAMMA`, `%iGAMMA`).
- **Lost in its MathML**, put back from the StarMath: a cell's `alignl`/`alignr` in a `stack` or
  `matrix` (the matrix's `align`: LaTeX `array` with `\multicolumn`, MathML `columnalign` plus
  `text-align` for Gecko/WebKit and `justify-items` for Chromium, OMML per column), `oper Op`'s name
  (only "O" is written; `\operatorname{Op}\limits`), and `a wideslash b` (an empty `<mrow/>`; drawn
  as a raised a, a large slash, a lowered b). OMML writes a word operator as a function name under
  and over its limits, read back as the operator.
- **Text mode** (`IsTextMode`): limits beside the sign, fractions small, so it imports as not display
  style; an inline formula spaced `lo` that is not display style writes it back.
- **Older files** prefix every attribute (`math:stretchy`, `math:encoding`): each is read plain
  or in the MathML namespace, or a whole guide's StarMath hints went unread.

## Display style, limits, signs

- **Display style.** LibreOffice draws every formula object at full size, inline ones too (probed:
  `a over b` beside text is as tall as alone), so a frame whose MathML states no `displaystyle`
  imports with `displayStyle` true; the export always states it. LibreOffice ignores the
  attribute, so an inline formula of ours stays small here and is drawn large there.
- **Limits** as the file has them: `munder`/`mover` (StarMath `from`/`to`, `csub`) put them
  under and over any operator, `msub`/`msup` (`_`/`^`) beside an n-ary sign; the StarMath
  export writes `_`/`^` for limits beside, or LibreOffice set our `\int_0^1` under the sign.
- **Brackets.** A plain `( )` is `<mo stretchy="false">` and stays at the text's size, as
  LibreOffice draws it (`left( right)` is an `mfenced` or a stretchy pair): it imports as plain
  brackets, not `\left( \right)`. Chromium boxed a stretchy bracket at its widest variant,
  which read as a gap in `ln (x)`. Its `〈 〉` (U+3008) are read as `⟨ ⟩`: STIX has those, the
  CJK ones came from a fallback face as wide as a CJK character, and differently per engine.
  Every stretchy pair is a fence, `⟦ ⟧` too, and a stretchy bracket alone at one end of its row
  a one-sided one (`left lbrace … right none`). The StarMath export names brackets and `∣ ∤ ∥`
  by their words (`\langle`, `left ldbracket`, `divides`), writes a number's digits as one and
  quotes a sign alone in a group (`^{"+"}`): LibreOffice spaced `1 2` and drew `¿` for `^{+}`.
- **A sign alone in a script** (`NH_4^+`) has no operator space; WebKit gave it one, and spaced
  'lo' every sign is set with none (WebKit spaced a formula of one sign, `∞`, as an operator).
- **A sign typed as text** (`"="` → `<mtext>=</mtext>`) is read as the sign: LibreOffice draws
  both alike (probed), so it gets the operator's spacing here too.

## Spacing

LibreOffice sets every neighbour in a formula row a tenth of the font apart (its 10 %
horizontal distance), relations and binary operators included; TeX, MathML and Word set
`=` a quarter em off each side and letters tight. Probed at 12pt (ink gaps, LibreOffice
26.8 PDF against Chromium): `a=b` 2.3pt against our 4.3, `a+b` 2.1 against 3.6, `ab` 2.5
against 0.9; after a function name both leave ~2.5. So an ODF formula LibreOffice wrote
(no LaTeX of ours) imports with `spacing: 'lo'`, and `rowMathml` then puts a 0.1em `mspace`
between neighbours and no operator spacing (a thin space after a function name): the same
probes land within 0.4pt. Only the screen draws it (node view, dialog preview, page
pictures); our ODF object names it (`<math data-spacing="lo">`, which LibreOffice ignores),
so it round-trips, and DOCX drops it: Word draws its TeX-like spacing. The RTF picture
(`latexPicture`) takes it too. Firefox and WebKit measure as Chromium (within 0.1pt).
An integral spaced so (with limits or bare) is the text-size sign at 140 % with a 0.25em space after it: LibreOffice
draws `int x` 16.3pt tall at 12pt, STIX's display sign is 28pt and overran a stored box,
clipping its upper limit (now 16.0pt; gap to `x` 5.0 against 4.9). Sums and products matched.
Beside quoted text (`x "for" x`) it leaves ~0.22em (its PDF: 2.0 and 2.9pt at 11pt), so a word
of two letters or more that names no function gets that gap. A gap typed as `` ` `` or `~` is an
empty `<mi/>` in its MathML; the StarMath's runs of them become `\;` (grave, ~0.3em more in
its PDF) or `\;\;` (tilde, ~0.65em). The engines ignore `mathvariant="italic"`, so an italic
name of several letters is set in Liberation Serif's italic (as LibreOffice's default face and TeX's
`\mathit` draw it), its letters plain: math italic letters failed text search and copying.
An italic identifier of several letters (`<mi>pdf</mi>`, StarMath `pdf`) is `\mathit{pdf}` and
one StarMath identifier: as loose letters it re-parsed as a product the spacing set apart.
Older LibreOffice writes it as a bare `<mi>df</mi>`, the same as `func df`; the StarMath tells
them apart (`starmathHints.ts` `identifiers`: italic unless after `func`/`nitalic` or a function word).

A formula made here keeps TeX spacing, in an ODF document too, though LibreOffice draws it its
own way: its source is TeX, a document is not bound to one format (Save As, PDF, RTF and HTML
draw our layout, Word TeX's), and spacing by format would redraw it on every Save As. The
spacing belongs to the formula's origin, as its stored box does.

## The object's fonts

An ODF formula object names its own fonts in its `settings.xml` (`FontNameVariables`,
`…Functions`, `…Numbers`, `…Text`; LibreOffice's Format ▸ Fonts). `math/formulaFonts.ts` reads
them into the node's `fonts` (LibreOffice's default Liberation Serif left out, as every default),
writes them back as the object's own `settings.xml` (it declares the `ooo` namespace, or LibreOffice
ignores every item, and names a face's italic/bold switches with it, since a named face starts upright),
and `renderFormula` sets each token in its
face: a variable as the face's italic (`mathvariant="normal"` and `font-style`, a text face has no
mathematical letters), a name with `&#x2061;` after it as a function, other upright names as text;
signs, brackets and Greek stay in STIX. The page picture embeds those faces from the page's own
`@font-face` rules. Gecko pads a slanted `mi` by its overhang (~0.08em), C/W set the face's advance.
The settings also hold the object's base size (`BaseFontHeight`; LibreOffice draws the object
at it whatever the paragraph's size, 11pt in a measured guide; absent, 12pt, so an object of
spacing `lo` is drawn at 12pt in a 9pt paragraph too, the default left unstored) and each face's italic and bold
switches (`Font…IsItalic`/`IsBold`, variables italic by default): both are read into `fonts`
(`size`, `italic`, `bold`, only what differs from the defaults), drawn (the `<math>` at that
size, which `boxFit` scales from; a switched token as `font-style`/`font-weight`) and written
back. **Scale all brackets** (`IsScaleAllBrackets`, `fonts.scaleAll`) makes LibreOffice scale a plain
pair as `left( right)`: drawn so on screen (`pairBrackets`), written back with the pair as StarMath's
own `( … )` (a lone bracket stays `\(`); its MathML keeps `stretchy="false"`, as LibreOffice's.
A headless re-save resets the object's settings (probed in 26.8: base size and this alike, a LibreOffice bug).
WebKit then drew a stretched or large sign in another face (⇌ blank, ∫ text-sized), so
there every `mo` names STIX itself; in Gecko that broke the integral, so only there. Gecko sets
a script whose own element names a face at full size (`ϕ_top` 13.6 px against 9.5), so there such
a token gets an `mrow` around it; and it draws ⊕ ⊖ ⊗ ⊙ as large operators in display style
(`largeop="false"`). The RTF picture is drawn with the object's base size and faces as the page.
Word has no per-formula font: OMML's `m:mathFont` is one math font for the document, so DOCX drops it.

## The stored box

**A box narrower than the formula** (`engineFit.ts` `boxFit`): centred in it, ours reached over
the space before it. LibreOffice scales the object into its frame; ours runs up to a quarter
wider (operator spacing, STIX), and that small read as a smaller font. So it is set at most 15 %
smaller and the box widens by what still overflows (`min-width`). Measured on the formula
documents: growing alone 465 causes, neither 459, both 454 (from 458).

**A wide accent over one character** is drawn with the narrow mark: the engines stretch
`\widehat` to the font's next size, wider than the letter, and LibreOffice draws it narrow too.
