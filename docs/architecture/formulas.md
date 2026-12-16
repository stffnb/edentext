# Formulas

Insert/edit a mathematical formula (`editor/extensions/formula.ts`, `components/FormulaDialog.svelte`),
round-tripping to an embedded ODF formula object and to Word's OMML.

A formula is a **leaf** atom, so `updateFormula` builds its transaction with `atomAttrTr`
(`image.ts`, shared with the frames): `setNodeMarkup` replaces a leaf outright, and without
putting the node selection back the dialog deselects the formula it just edited.
It is `draggable`, as a picture is: a press on it starts ProseMirror's node drag, which moves
it to the drop position (a recorded move with changes on); its view's own `selectNode` never
sets the draggable flag ProseMirror gives a selected node otherwise.

## One LaTeX string is the model

The `formula` node stores **`latex`**, a `display` flag and `displayStyle` (fractions and limits
at full size or small; null: as `display`, MathML's rule) — nothing else. Everything is derived:

```
latex ──parse──▶ AST ──▶ MathML   (screen + .odt)
                     └──▶ OMML     (.docx)
OMML  ──parse──▶ AST ──▶ latex     (.docx import)
MathML──parse──▶ AST ──▶ latex     (.odt import)
```

Foreign markup is parsed into the AST and re-serialized, never passed through. That is why the
node view may set `innerHTML` — the MathML it renders is always our own output, so a foreign
`annotation-xml` can't smuggle in HTML. It also means an imported formula is always editable;
there is no read-only state to fall back to.

Limitation: a construct outside the AST degrades. Unknown OMML/MathML elements recurse into
their `m:e`/child rows, so content survives even where structure doesn't — the same compromise
LibreOffice makes routing OMML through StarMath.

`src/lib/math/`: `latex.ts` (AST types, parser, serializer, symbol and accent tables), `mathml.ts`,
`omml.ts`, `starmath.ts` (export only), `engineFit.ts` (per-engine layout fixes). AST kinds: `row`, `txt` (`i`/`n`/`o`/`f` = identifier/number/operator/upright name),
`frac`, `script`, `sqrt`, `fence`, `nary`, `acc`, `matrix`, `space`, `color`.

## The LaTeX subset

`\frac`, `\binom`, `\genfrac` (bar-less only), `_`/`^`, `\sqrt[n]{}`, `\left…\right`, the n-ary
operators with limits, the accents by name (`acc.name`; `\overline`/`\underline` among them),
`\mathbb`/`\mathcal`/`\mathfrak`/`\mathbf`/`\mathsf`/`\mathtt` (as the Unicode letters), `matrix`/`pmatrix`/`bmatrix`/`Bmatrix`/`vmatrix`/`cases`, the upright function names, `\text{}`
/`\mathrm{}`, greek + the common operators and relations, `{}` grouping, `&` / `\\`, and the
spacing macros, `\limits`/`\nolimits` (written only where they differ from the operator's
default), `\textcolor{name}{…}`/`\textcolor[HTML]{RRGGBB}{…}` and `\color` (a CSS/MathML colour
name — `green` is #008000 — or hex; a hex one of the table reads as its name; OMML stores hex,
StarMath `color hex`). **Not** supported, deliberately: `align` environments, `\substack`, user macros. An unknown macro degrades to `\text{name}` rather than vanishing. `\text{…}` is read verbatim
(its `^`, `_` and spaces are characters, a `\{` the brace) and set as `mtext` with no-break spaces.

Two invariants the tests pin (`tests/unit/math.test.ts`, `tests/unit/docx-formula.test.ts`):

- `astToLatex(parseLatex(x)) === x` for every stored source. Without it, opening an imported
  formula in the dialog and pressing Apply would silently rewrite it.
- A literal `^` or `_` in an imported run's **text** is escaped on the way out (Word documents
  contain typed-in code like `corr.^2`), or re-parsing would read it as a script marker.
- Whitespace inside an OMML run is dropped (`omml.ts` `tokenize`): math layout ignores it, and
  keeping it breaks the invariant above.

## STIX Two Math is required

MathML is typeset by the browser natively — no KaTeX/MathJax. But Chromium needs a font with
an **OpenType MATH table**: measured in this container with only the bundled Liberation/Carlito
faces installed, `∑` and `ϕ` render as *nothing* and `(` `)` stay glyph-height beside a
fraction. `src/assets/fonts/STIXTwoMath-Regular.woff2` (OFL, the Fontsource latin subset —
the MATH table and the operators survive it) is bundled and wired in `global.css`;
`editor.css` puts it first in the `math` font stack. Word uses Cambria Math for the same job.

**Accents.** A narrow accent is a spacing mark with `stretchy="false"` (`ˆ ˜ ¯ ˙ ¨ ˇ ˘ ´ \` ˚`,
`\vec` an arrow, `\dddot` a `⋯`, both at `mathsize="70%"`): a combining mark sat left of the letter in Chromium and
`\vec`'s U+20D7 ran into the next word; only the wide ones (`\widehat`, `\widetilde`, `\overline`,
`\underline`) stretch, both lines as `_` (WebKit drew a stretched U+203E a line too high). Every
mark has `lspace`/`rspace` 0, or WebKit spaces the arrow inside the accent like a relation.
OMML keeps Word's combining marks (`m:acc`), lines are `m:bar`. WebKit sets a narrow
mark whose glyph has no wide variants ~0.53em above the base (probed; the small arrow and dots are fine), so
`lowerAccents` pulls it down inline there, detected by `@supports` features only WebKit has. Only
Firefox sets an accent over an italic letter at the font's attachment point; Chromium and WebKit
centre it on the box, so `lowerAccents` moves it right by the italic slant at half the letter's height.

**Function names** are `<mrow><mi mathvariant="normal">sin</mi><mo>&#x2061;</mo></mrow>` and a
0.1667em `mspace` before an operand that is not a bracket (C/F/W measured alike; without the
`mrow` Firefox doubles it), in OMML `m:func`. A bare `<mi>sin</mi>` or run reads as the name.

**Radicals in Chromium.** Chromium sizes `msqrt`/`mroot` by the widest radical sign the font
has (its min-max pass takes every variant and the glyph assembly: STIX U+221A 794…1212 units)
but draws the chosen one, leaving up to 0.42em blank after the radicand. `fitRadicals` measures
that blank once laid out (node view microtask, font load, dialog preview, picture) and takes it
back with a negative `margin-right`, kept per source (the last 500) so the print page typeset off
screen gets it too; `formulaPicture`'s ink box subtracts it. Firefox and WebKit measure no blank.
Every trim is in em of the unscaled font: client rects are divided by the page zoom's transform
and the interface size's CSS zoom (`scaleAt`), or a formula laid out at 200 % overlapped by 0.42em.

The global reset (`global.css`) leaves MathML's own padding alone (`math * { padding: revert }`):
a matrix spaces its cells and a fraction its bar by padding, and without it `1 2` read as `12`.

**As a picture** (`export/formulaPicture.ts`): the `<math>` copied into an SVG `foreignObject`
with STIX Two Math as data (a picture loads nothing from outside), drawn to a canvas, which a
`data:` SVG taints in no engine (probed in Chromium, Firefox, WebKit); scaled by a CSS transform,
as WebKit draws a foreignObject's HTML 1:1 whatever the viewBox. Its box is the union of every
part's (an inline `<math>`'s own box is only its line's in Firefox). The raster PDF and print lay
it over the formula (html2canvas draws MathML blank in Chromium, as loose text elsewhere).

## ODF

Export (`export/odt.ts`, sentinel `MTH` U+E012, pass `applyFormulas` right after `applyImages`):
a `<draw:frame text:anchor-type="as-char" draw:style-name="MthFr">` holding
`<draw:object xlink:href="./Formula{n}"/>`, plus `Formula{n}/content.xml` — an ODF formula
sub-document whose root *is* the MathML — and two manifest entries (`Formula{n}/` as
`application/vnd.oasis.opendocument.formula`, its `content.xml` as `text/xml`).

- **The frame's box is kept, never minted.** LibreOffice lays a line out with the stored
  `svg:width`/`svg:height` and never re-typesets a formula on load, so the import keeps them as
  `width`/`height` (cm) plus `drop`, the box's bottom below the baseline (`from-top`: `svg:y` +
  height; none: centred on the character area), and the node view reserves that box with the
  formula centred in it (`formula-sized`). Measured on a 63-page guide: a fraction's frame is
  35px where the browser's inline fraction is 23px, a 2×2 matrix 35px against 20px, and the pages
  after such tables started up to three lines late. Centred, the box is one empty line padded by
  half of what it is taller, so a box within the line leaves it alone (`23-formula-rows`). The
  export writes the box back (`MthFrY` for a drop); editing the source drops it. A formula
  without one gets none: LibreOffice scales the object to a frame's size (one measured at the
  dialog's preview font magnified it ~1.5×) and typesets it at its natural size without.
- `MthFr` carries `style:vertical-pos="middle" style:vertical-rel="text"`, what LibreOffice
  writes for its own formula frames. `bottom`/`baseline` was tried and drops the formula below
  the line.
- The LaTeX rides in `<annotation encoding="application/x-tex">` so our own files re-import
  exactly, and **StarMath** (`starmath.ts`) in a second annotation: LibreOffice builds its formula
  from that and reads MathML alone poorly (26.8 dropped every accent and `\underline`, wrote
  `\binom` as a plain fraction). It strips our LaTeX, so after a re-save its MathML is parsed back
  (`mtable` in round brackets = binomial, a bare two-row one or OMML `m:eqArr` = bar-less fraction,
  `mfenced`, `mmultiscripts` as scripts on an empty base, a bare `<mi>sin</mi>` or several-letter
  `<mi>` upright, U+2212/U+2217 as `-`/`*`), and
  every construct comes back exactly (`tests/lo-roundtrip.test.ts`, also via its OMML writer,
  which itself loses `⋃` and turns `\bar` into a bar).
- **Display style.** LibreOffice draws every formula object at full size, inline ones too (probed:
  `a over b` beside text is as tall as alone), so a frame whose MathML states no `displaystyle`
  imports with `displayStyle` true; the export always states it. LibreOffice ignores the
  attribute, so an inline formula of ours stays small here and is drawn large there.
- **Limits** as the file has them: `munder`/`mover` (StarMath `from`/`to`, `csub`) put them
  under and over any operator, `msub`/`msup` (`_`/`^`) beside an n-ary sign; the StarMath
  export writes `_`/`^` for limits beside, or LibreOffice set our `\int_0^1` under the sign.
- **A sign typed as text** (`"="` → `<mtext>=</mtext>`) is read as the sign: LibreOffice draws
  both alike (probed), so it gets the operator's spacing here too.
- **A box narrower than the formula** (`engineFit.ts` `boxFit`): centred in it, ours reached over
  the space before it. LibreOffice scales the object into its frame; ours runs up to a quarter
  wider (operator spacing, STIX), and that small read as a smaller font. So it is set at most 15 %
  smaller and the box widens by what still overflows (`min-width`). Measured on the formula
  documents: growing alone 465 causes, neither 459, both 454 (from 458).
- **`display` is read off the paragraph, not the object** (`import/odt.ts` `aloneInParagraph`):
  ODF has no inline/display flag, and LibreOffice writes `display="block"` on every formula it
  re-saves, so trusting the attribute turned every inline formula into a displayed one.

## DOCX

Export (`export/docx.ts`, sentinel `MTH`, post-pack pass `applyFormulasDocx` beside
`applyTextBoxesDocx`): the run holding the sentinel is replaced by `<m:oMath>`, or by
`<m:oMathPara>` when `display`, its `m:jc` the paragraph's resolved alignment (`alignDisplayFormulas`):
Word places a math paragraph by that alone, ignoring `w:jc`. The namespace is
declared inline on the `m:` element, like the `wps`/`a` namespaces in the text-box XML.

Import: `m:oMath`/`m:oMathPara` sit **beside** the `w:r` runs in their own namespace, so
`convertInline` picks them up before its `namespaceURI !== W` guard — that guard is why every
formula in a Word document was silently dropped before this feature. `m:oMathPara` →
`display: true`, and its `m:jc` (else `settings.xml` `m:defJc`, else centered) becomes the
paragraph's alignment, over its `w:jc` — as LibreOffice converts it (probed; LibreOffice itself
ignores `m:defJc`). A display formula **renders at its paragraph's alignment** (`editor.css`),
which is also where LibreOffice puts a formula alone in an ODF paragraph; inserting one into an
empty paragraph, or switching one alone in its paragraph to display, centers the paragraph.
Word stores no size for a formula, and neither do we. An `m:nary` without `m:limLoc` takes
`settings.xml` `m:intLim`/`m:naryLim` (integrals beside, others under by default); a run's
`w:rPr/w:color` is its colour. LibreOffice's OMML writer drops both (a LibreOffice bug).

The caret shim ProseMirror puts after a paragraph-ending atom opens a line of its own below
a formula that fills its line: a display one, a block, or one whose stored box is wider than its
cell. `editor.css` takes the shim after every formula out of the flow, as for an image alone on
its line. Measured without it: a table row holding only a formula 37.5px against LibreOffice's
19.1px (`23-formula-rows` holds it), rows of one inline formula per cell 44px against 27px.

**Numbered equations** (`numberEquation` in `caption.ts`, the formula's context menu): a
paragraph holding one formula alone becomes tab, formula, tab, `(`equation sequence field`)`
on a centre stop at half the column and a right stop at its edge — LibreOffice's numbered
formula and Word's tab-stop recipe — so both files keep it as text, tabs and a sequence field.
The formula turns inline: it no longer stands alone, which is what the importers read display off.

## A pasted formula is a picture, not a formula

Real documents mix both: one will carry OMML formulas *and* equations its author pasted
as raster images. Those import as `image` nodes and offer the image toolbar's wrap options on
click — in Word and LibreOffice too. Nothing short of OCR changes that, so a click that offers
wrap options instead of the formula dialog comes from the document, not from a broken import.

## Testing note

`npm run test:lo`'s formula leg needs the **`libreoffice-math`** package — LibreOffice is
modular and Writer alone cannot hold a formula object, so without it every formula is silently
dropped on load (measured: converting a formula-bearing `.docx` with a Writer-only
install yields an `.odt` with zero formulas). The leg then fails on "both objects survive", which
looks like a broken export but is the missing component. Check `dpkg -l | grep
libreoffice-math` before investigating that failure. A desktop LibreOffice ships Math; only
stripped-down server/container installs don't.
