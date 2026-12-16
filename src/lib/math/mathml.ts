// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// MathML face of the formula AST: what the browser renders on screen and what goes
// into the .odt's embedded formula object. Foreign MathML is parsed back into the AST
// (never re-emitted verbatim), so nothing untrusted reaches the NodeView's innerHTML.

import {
  type MathNode, type TxtKind, row, txt, pairBrackets, classify, FUNCS, ACCENTS, accentOf, accentNode, INVISIBLE, isFunc, isNaryOp,
  normColor, colored, joinColors, styledChar, sizeRatio, sizeOf, cellAlign, withAlign, type StrikeDir,
  astToLatex, parseLatex,
} from './latex';
import { applyStarMathHints } from './starmathHints';

export const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const TAG_BY_KIND: Record<TxtKind, string> = { i: 'mi', n: 'mn', o: 'mo', f: 'mi' };

const GREEK_CAP = /^[\u0391-\u03a9]$/;
const NARROW: Record<string, string> = { widehat: 'hat', widetilde: 'tilde' };
const BRACKETS = /^[([{|‖⟨⟦〈⌊⌈)\]}⟩⟧〉⌋⌉]$/;
const THIN = '<mspace width="0.1667em"/>';
const STRIKES: Record<StrikeDir, string> = { h: 'horizontalstrike', u: 'updiagonalstrike', d: 'downdiagonalstrike', x: 'updiagonalstrike downdiagonalstrike' };
const LINE = (to: string) => `linear-gradient(${to},transparent calc(50% - 0.03em),currentColor calc(50% - 0.03em),currentColor calc(50% + 0.03em),transparent calc(50% + 0.03em))`;
const STRIKE_BG: Record<StrikeDir, string> = { h: LINE('to top'), u: LINE('to top left'), d: LINE('to top right'), x: `${LINE('to top left')},${LINE('to top right')}` };

// A row that MathML needs as a single element (mfrac, msup, … each take exactly one
// child per slot), so a multi-node row is wrapped in <mrow>.
function slot(n: MathNode): string {
  const xml = astToMathml(n);
  return n.k === 'row' && n.xs.length !== 1 ? `<mrow>${xml}</mrow>` : xml;
}

// A sign alone in a script is no binary operator: WebKit gave it a relation's space on either side.
const lone = (xml: string) => (/^<mo>[^<]*<\/mo>$/.test(xml) ? xml.replace('<mo>', '<mo lspace="0" rspace="0">') : xml);

// A function name (isFunc) is an operator: TeX sets a thin space on either side of
// it next to an ordinary atom, none before a bracket (a fence or a bracketed matrix too:
// both formats set sin(a) tight) or beside a binary operator.
const isOp = (n: MathNode | undefined): boolean => !n || n.k === 'space' || (n.k === 'txt' && n.kind === 'o');
const opensBracket = (n: MathNode | undefined): boolean => isOp(n) || ((n?.k === 'fence' || n?.k === 'matrix') && !!n.open);

// LibreOffice spacing: every neighbour in a row a tenth of the font apart (its 10 % horizontal
// distance), operators and relations too, where TeX sets relations a quarter em off.
let loSpacing = false;
// The object's base size (pt), which a size in points is against, and LibreOffice's
// "scale all brackets": a plain bracket pair stretches over what it holds, as a fence.
let baseSize = 12;
let scaleAll = false;
export interface FormulaObject { base?: number; scaleAll?: boolean }
const LO_GAP = '<mspace width="0.1em"/>';
// Beside quoted text LibreOffice leaves ~0.22em (its PDF: 2.0 and 2.9pt round "for" at 11pt).
const TEXT_GAP = '<mspace width="0.22em"/>';
// Text: an upright word of two letters or more that names no function (a lone letter is a symbol).
const isText = (n: MathNode | undefined): boolean => n?.k === 'txt' && n.kind === 'f' && !isFunc(n) && /\p{L}.*\p{L}/u.test(n.s);
const INTEGRALS = /^[∫∬∭∮∯∰]$/;
const INT_GAP = '<mspace width="0.25em"/>';
// A cell's alignment: Gecko and WebKit read columnalign (and text-align), Chromium only justify-items.
const ALIGN_MTD: Record<string, string> = {
  l: ' columnalign="left" style="text-align:left;justify-items:start"', r: ' columnalign="right" style="text-align:right;justify-items:end"',
};
const bareIntegral = (n: MathNode | undefined): boolean => n?.k === 'txt' && n.kind === 'o' && INTEGRALS.test(n.s);
// The engines ignore an italic mathvariant: a name of several letters is the text face's italic,
// as TeX's \mathit and LibreOffice set it (math italic letters copied and searched as symbols).
const ITALIC_NAME = "font-family:'Liberation Serif',serif;font-style:italic";

function rowMathml(all: MathNode[]): string {
  const xs = scaleAll ? pairBrackets(all) : all;
  if (loSpacing) {
    // A function name keeps its thin space before the argument (measured alike there), none
    // before a bracket: LibreOffice sets ln(x) tight.
    return xs.map((n, i) => (!i ? '' : isFunc(xs[i - 1]) ? (!isOp(n) || n?.k !== 'txt' ? (opensBracket(n) ? '' : THIN) : BRACKETS.test(n.s) ? '' : LO_GAP) : isText(n) || isText(xs[i - 1]) ? TEXT_GAP : bareIntegral(xs[i - 1]) ? INT_GAP : LO_GAP) + (isFunc(n) ? `<mrow>${astToMathml(n)}<mo>&#x2061;</mo></mrow>`
      : astToMathml(n))).join('');
  }
  return xs.map((n, i) => {
    if (!isFunc(n)) return astToMathml(n);
    // The mrow keeps Firefox from adding a space of its own after the name.
    const lead = isOp(xs[i - 1]) || isFunc(xs[i - 1]) ? '' : THIN;
    const trail = opensBracket(xs[i + 1]) ? '' : THIN;
    return `${lead}<mrow>${astToMathml(n)}<mo>&#x2061;</mo></mrow>${trail}`;
  }).join('');
}

// A brace's base with the strut it stands off. LibreOffice measures from a fraction's
// numerator's (denominator's) line, not its ink, so spaced as it the strut goes there.
function braceBase(x: MathNode, over: boolean): string {
  const inner = x.k === 'row' && x.xs.length === 1 ? x.xs[0] : x;
  if (loSpacing && inner.k === 'frac') {
    const num = over ? braceBase(inner.num, true) : slot(inner.num), den = over ? slot(inner.den) : `<mrow>${astToMathml(inner.den)}<mspace depth="0.145em"/></mrow>`;
    return `<mfrac${inner.noBar ? ' linethickness="0"' : ''}>${num}${den}</mfrac>`;
  }
  return `<mrow>${astToMathml(x)}${over ? '<mspace height="0.65em"/>' : '<mspace depth="0.22em"/>'}</mrow>`;
}

export function astToMathml(n: MathNode): string {
  switch (n.k) {
    case 'row': return rowMathml(n.xs);
    case 'txt': {
      // Spaces in a token are trimmed or collapsed: text holding one keeps it as a no-break space.
      if (n.kind === 'f' && /\s/.test(n.s)) return `<mtext>${esc(n.s).replace(/\s/g, '\u00a0')}</mtext>`;
      if (n.kind === 'f') return `<mi mathvariant="normal">${esc(n.s)}</mi>`;
      // Multi-letter identifiers stay upright in MathML unless split, and a number
      // like 3.14 is one token — so emit the run whole and let the class pick the tag.
      // A bracket typed without \left stays glyph-height; only a fence stretches.
      // A Greek capital is upright, though MathML sets a lone <mi> italic; several letters
      // of one identifier (\mathit) are italic, though MathML sets them upright.
      const attr = n.kind === 'o' && BRACKETS.test(n.s) ? ' stretchy="false"'
        : n.kind === 'i' && GREEK_CAP.test(n.s) ? ' mathvariant="normal"'
          : n.kind === 'i' && Array.from(n.s).length > 1 ? ` mathvariant="italic" style="${ITALIC_NAME}"` : '';
      // A hyphen typed as minus is the minus sign and an asterisk the centred one (U+2217),
      // as LibreOffice and Word draw them; the font's own asterisk sits raised.
      const s = n.kind === 'o' && n.s === '-' ? '−' : n.kind === 'o' && n.s === '*' ? '∗' : n.s;
      // Spaced as LibreOffice, a sign has no space of its own, alone in a formula too (WebKit's had).
      // A bare integral sign is drawn as one with limits (the nary case below), not at display size.
      const tight = loSpacing && n.kind === 'o' ? `${INTEGRALS.test(n.s) ? ' largeop="false" mathsize="140%"' : ''} lspace="0" rspace="0"` : '';
      return `<${TAG_BY_KIND[n.kind]}${attr}${tight}>${esc(s)}</${TAG_BY_KIND[n.kind]}>`;
    }
    case 'frac': return `<mfrac${n.noBar ? ' linethickness="0"' : ''}>${slot(n.num)}${slot(n.den)}</mfrac>`;
    case 'script': {
      const base = slot(n.base);
      if (n.lim && n.sub && n.sup) return `<munderover>${base}${slot(n.sub)}${slot(n.sup)}</munderover>`;
      // LibreOffice sets a label 4pt under its brace at 12pt where the engines leave 3: moved, not resized.
      const label = (x: MathNode) => (loSpacing && n.base.k === 'acc' && n.base.name === 'underbrace' ? `<mpadded voffset="-0.09em">${slot(x)}</mpadded>` : slot(x));
      if (n.lim) return n.sub ? `<munder>${base}${label(n.sub)}</munder>` : `<mover>${base}${slot(n.sup ?? row([]))}</mover>`;
      if (n.sub && n.sup) return `<msubsup>${base}${lone(slot(n.sub))}${lone(slot(n.sup))}</msubsup>`;
      if (n.sub) return `<msub>${base}${lone(slot(n.sub))}</msub>`;
      return `<msup>${base}${lone(slot(n.sup ?? row([])))}</msup>`;
    }
    case 'sqrt':
      return n.index
        ? `<mroot>${slot(n.x)}${slot(n.index)}</mroot>`
        : `<msqrt>${astToMathml(n.x)}</msqrt>`;
    case 'fence': {
      const open = n.open ? `<mo stretchy="true">${esc(n.open)}</mo>` : '';
      const close = n.close ? `<mo stretchy="true">${esc(n.close)}</mo>` : '';
      return `<mrow>${open}${astToMathml(n.x)}${close}</mrow>`;
    }
    case 'nary': {
      // A named operator (lim) is no dictionary entry: the engines lead it with an infix
      // operator's thick space, at the formula's start too.
      const loInt = loSpacing && INTEGRALS.test(n.op);
      // LibreOffice draws an integral at 1.36em where STIX's display one is 2.3em tall (probed):
      // spaced as LibreOffice, it is the text-size sign at 140 %, its space after it an mspace
      // (WebKit puts an embellished operator's rspace before its scripts).
      const op = Array.from(n.op).length > 1 ? `<mo lspace="0">${esc(n.op)}</mo>`
        : loInt ? `<mo largeop="false" mathsize="140%" lspace="0" rspace="0">${esc(n.op)}</mo>` : `<mo>${esc(n.op)}</mo>`;
      const under = n.under;
      let sign = op;
      if (n.lo && n.hi) sign = `<${under ? 'munderover' : 'msubsup'}>${op}${slot(n.lo)}${slot(n.hi)}</${under ? 'munderover' : 'msubsup'}>`;
      else if (n.lo) sign = `<${under ? 'munder' : 'msub'}>${op}${slot(n.lo)}</${under ? 'munder' : 'msub'}>`;
      else if (n.hi) sign = `<${under ? 'mover' : 'msup'}>${op}${slot(n.hi)}</${under ? 'mover' : 'msup'}>`;
      return `<mrow>${sign}${loInt ? INT_GAP : ''}${astToMathml(n.x)}</mrow>`;
    }
    case 'acc': {
      // A wide mark over one character is the narrow one: the engines stretch it to the
      // font's next size up, wider than the letter (LibreOffice draws the narrow one too).
      const single = n.x.k === 'txt' && Array.from(n.x.s).length === 1;
      const a = ACCENTS[single ? NARROW[n.name] ?? n.name : n.name] ?? ACCENTS.hat;
      // Only a wide accent stretches; a narrow one keeps its glyph whatever the base. The
      // vector arrow is a full arrow, set small as an accent (the combining one has no width).
      // No operator spacing: WebKit puts the arrow's (a relation's) inside the accent box.
      const size = n.name === 'vec' || n.name === 'dddot' ? ' mathsize="70%"' : '';
      const mark = `<mo stretchy="${a.wide ? 'true' : 'false'}" lspace="0" rspace="0"${size}>${esc(a.mathml)}</mo>`;
      // A brace stands off its base's line box by a widthless strut accent (TeX kerns 3pt, LibreOffice
      // ~0.25em): the engines set an accent on the ink, WebKit's brace touching it, and only Firefox
      // reads mpadded's "+". The parser drops the struts.
      const base = n.name === 'overbrace' ? `<mover accent="true">${braceBase(n.x, true)}<mspace height="0.2em"/></mover>`
        : n.name === 'underbrace' ? `<munder accentunder="true">${braceBase(n.x, false)}<mspace depth="0.05em"/></munder>` : slot(n.x);
      return a.under
        ? `<munder accentunder="true">${base}${mark}</munder>`
        : `<mover accent="true">${base}${mark}</mover>`;
    }
    case 'matrix': {
      const body = n.rows
        .map((r, i) => `<mtr>${r.map((c, j) => `<mtd${ALIGN_MTD[cellAlign(n, i, j)] ?? ''}>${astToMathml(c)}</mtd>`).join('')}</mtr>`)
        .join('');
      const open = n.open ? `<mo stretchy="true">${esc(n.open)}</mo>` : '';
      const close = n.close ? `<mo stretchy="true">${esc(n.close)}</mo>` : '';
      return `<mrow>${open}<mtable>${body}</mtable>${close}</mrow>`;
    }
    case 'space': return `<mspace width="${n.em}em"/>`;
    case 'phantom': return `<mphantom>${astToMathml(n.x)}</mphantom>`;
    // Chromium draws no menclose: the line is a background (printed too), where the others draw theirs.
    case 'strike': return `<menclose notation="${STRIKES[n.dir]}" style="background:${STRIKE_BG[n.dir]};print-color-adjust:exact">${astToMathml(n.x)}</menclose>`;
    case 'size': return `<mstyle mathsize="${+(sizeRatio(n.size, baseSize) * 100).toFixed(2)}%">${astToMathml(n.x)}</mstyle>`;
    // MathML Core has no mathcolor (Chromium ignores it): the style carries it on screen.
    case 'color': return `<mstyle mathcolor="${n.color}" style="color:${n.color}">${astToMathml(n.x)}</mstyle>`;
  }
}

/** Where a formula's spacing comes from: null TeX's (MathML's, Word's), 'lo' LibreOffice's. */
export type FormulaSpacing = 'lo' | null;

// The full <math> element for one formula. `displayStyle` (default: as `display`) sets
// fractions and limits at full size in an inline formula, or small in a displayed one.
export function mathmlDocument(latexAst: MathNode, display: boolean, latex?: string, starMath?: string, displayStyle?: boolean | null, spacing: FormulaSpacing = null, object: FormulaObject | null = null): string {
  // A file (annotated) names its spacing and scaling, which its own application draws; the screen draws them.
  loSpacing = spacing === 'lo' && latex == null;
  scaleAll = !!object?.scaleAll && latex == null;
  baseSize = object?.base ?? 12;
  let inner: string;
  try { inner = astToMathml(latexAst); } finally { loSpacing = false; scaleAll = false; baseSize = 12; }
  // A table sets its cells small; one at full size throughout (LibreOffice's) keeps them so.
  const body = `<mrow>${inner}</mrow>`.replace(/<mtable>/g, displayStyle ? '<mtable displaystyle="true">' : '<mtable>');
  // The LaTeX source rides along so our own documents re-import losslessly; a foreign
  // reader ignores the annotation and renders the presentation markup (LibreOffice its StarMath).
  const sm = starMath != null ? `<annotation encoding="StarMath 5.0">${esc(starMath)}</annotation>` : '';
  const annotated = latex != null
    ? `<semantics>${body}<annotation encoding="application/x-tex">${esc(latex)}</annotation>${sm}</semantics>`
    : body;
  const style = displayStyle == null ? '' : ` displaystyle="${displayStyle}"`;
  const named = spacing && latex != null ? ` data-spacing="${spacing}"` : '';
  return `<math xmlns="${MATHML_NS}" display="${display ? 'block' : 'inline'}"${style}${named}>${annotated}</math>`;
}

// ---- parsing ---------------------------------------------------------------

const kids = (el: Element): Element[] =>
  Array.from(el.children).filter(c => c.localName !== 'annotation' && c.localName !== 'annotation-xml');

const one = (el: Element, i: number): MathNode => {
  const c = kids(el)[i];
  return c ? parseMathmlNode(c) : row([]);
};

// A row's children without what only sets a function name apart: the invisible
// function application and the thin space beside the name.
const STRUT: MathNode = { k: 'row', xs: [] };
const isStrut = (el: Element | undefined): boolean => el?.localName === 'mspace' && !el.hasAttribute('width') && (el.hasAttribute('height') || el.hasAttribute('depth'));
function content(cs: Element[]): MathNode[] {
  const xs = joinColors(cs.map(parseMathmlNode).filter((n) => n !== STRUT && !(n.k === 'txt' && n.kind === 'o' && INVISIBLE.test(n.s))));
  const thin = (n: MathNode) => n.k === 'space' && Math.abs(n.em - 0.1667) < 0.001;
  return xs.filter((n, i) => !thin(n) || !(isFunc(xs[i - 1]) || isFunc(xs[i + 1])));
}

// Presentation MathML → AST. Unknown elements recurse into their children, so a
// construct we don't model still contributes its text instead of disappearing.
// A colour (mathcolor, LibreOffice's older color) may sit on any element but the root.
export function parseMathmlNode(el: Element): MathNode {
  const color = el.localName === 'math' ? null : normColor(attr(el, 'mathcolor') ?? attr(el, 'color'));
  return colored(color, color === null && el.localName === 'math' ? parseElement(el) : sized(el, parseElement(el)));
}

// An attribute, plain or in the MathML namespace (older LibreOffice wrote math:stretchy, math:encoding).
const attr = (el: Element, name: string): string | null => el.getAttribute(name) ?? el.getAttributeNS('http://www.w3.org/1998/Math/MathML', name);

// Signs typed as LibreOffice text ("=") are drawn as the signs themselves.
const SIGNS = /^(?:(?![|‖⟨⟩⌊⌋⌈⌉])[\p{Sm}*\-])+$/u;

// The mathvariant an <mstyle> sets on the tokens inside it (LibreOffice's bold, ital).
let inherited: string | null = null;
let fromStarMath = false;
// Several-letter <mi>s with no variant: StarMath tells an identifier (italic) from `func df`.
let bareNames: MathNode[] = [];

// mathsize as a size switch: LibreOffice writes points against the object's base.
const NAMED_SIZE: Record<string, number> = { small: 0.8, normal: 1, big: 1.2 };
function sized(el: Element, x: MathNode): MathNode {
  const v = (attr(el, 'mathsize') ?? '').trim();
  const m = /^([\d.]+)\s*(pt|px|%|em)?$/.exec(v);
  const ratio = NAMED_SIZE[v] ?? (m ? +m[1] / ({ pt: baseSize, px: baseSize * 4 / 3, '%': 100, em: 1 }[m[2] ?? 'em'] ?? 1) : 1);
  const size = sizeOf(ratio, baseSize);
  return size != null ? { k: 'size', size, x } : x;
}

function parseElement(el: Element): MathNode {
  const cs = kids(el);
  switch (el.localName) {
    case 'mstyle': {
      const was = inherited;
      // LibreOffice writes nbold as normal, and draws its letters italic all the same.
      const variant = attr(el, 'mathvariant');
      inherited = variant === 'normal' && fromStarMath ? null : variant ?? inherited;
      try { return fence(content(cs)); } finally { inherited = was; }
    }
    case 'mphantom': return { k: 'phantom', x: fence(content(cs)) };
    case 'menclose': {
      const notes = (attr(el, 'notation') ?? '').split(/\s+/);
      const up = notes.includes('updiagonalstrike'), down = notes.includes('downdiagonalstrike');
      const dir: StrikeDir | null = up && down ? 'x' : up ? 'u' : down ? 'd' : notes.includes('horizontalstrike') ? 'h' : null;
      return dir ? { k: 'strike', dir, x: fence(content(cs)) } : fence(content(cs));
    }
    case 'math':
    case 'semantics':
    case 'mrow':
    case 'mpadded':
    case 'mtd':
      return fence(content(cs));
    case 'mi': {
      const s = el.textContent ?? '';
      const variant = attr(el, 'mathvariant') ?? inherited;
      if (variant && variant !== 'normal' && variant !== 'italic') return varied(s, variant, true);
      // A lone Greek capital is italic in MathML unless marked upright: the math italic letter.
      if (variant == null && GREEK_CAP.test(s)) return txt(String.fromCodePoint(0x1D6E2 + s.charCodeAt(0) - 0x391), 'i');
      // A function name is upright whatever the markup says (LibreOffice writes a bare <mi>sin</mi>).
      // A name of several letters is upright unless marked italic, as MathML sets it (arcoth);
      // a Latin letter marked upright is too (LibreOffice's func e, chemistry).
      const name = variant !== 'italic' && (FUNCS.includes(s) || s === 'lim');
      const upright = (variant === 'normal' && /^[A-Za-z]$/.test(s)) || ((variant == null || variant === 'normal') && Array.from(s).length > 1);
      const node: MathNode = { k: 'txt', s, kind: name || upright ? 'f' : classify(Array.from(s)[0] ?? 'x') };
      if (fromStarMath && !name && variant == null && upright) bareNames.push(node);
      if (fromStarMath && !s) bareNames.push(node);
      return node;
    }
    case 'mn': return inherited && inherited !== 'normal' && inherited !== 'italic' ? varied(el.textContent ?? '', inherited, false) : txt(el.textContent ?? '', 'n');
    // LibreOffice writes the minus and the asterisk typed as - and * as their math signs.
    case 'mo': {
      const s = angle((el.textContent ?? '').replace(/^\u2212$/, '-').replace(/^\u2217$/, '*')), n = txt(s, 'o');
      if (attr(el, 'stretchy') === 'false' && BRACKETS.test(s)) fixed.add(n);
      if (attr(el, 'stretchy') === 'true' && BRACKETS.test(s)) stretched.add(n);
      return n;
    }
    case 'mtext': {
      const s = (el.textContent ?? '').replace(/\u00a0/g, ' ');
      const variant = attr(el, 'mathvariant') ?? inherited;
      if (variant && variant !== 'normal' && !/\s/.test(s) && s) return varied(s, variant, false);
      return SIGNS.test(s) ? txt(s.replace(/\u2212/g, '-').replace(/\u2217/g, '*'), 'o') : { k: 'txt', s, kind: 'f' };
    }
    case 'mfrac': {
      const frac: MathNode = { k: 'frac', num: one(el, 0), den: one(el, 1) };
      const thick = attr(el, 'linethickness') ?? '';
      if (/\d/.test(thick) && /^\s*0*\.?0*\s*[a-z%]*\s*$/i.test(thick)) frac.noBar = true;
      return frac;
    }
    case 'msqrt': return { k: 'sqrt', x: fence(content(cs)) };
    case 'mroot': return { k: 'sqrt', x: one(el, 0), index: one(el, 1) };
    case 'msub': return beside(one(el, 0), one(el, 1), undefined);
    case 'msup': return beside(one(el, 0), undefined, one(el, 1));
    case 'msubsup': return beside(one(el, 0), one(el, 1), one(el, 2));
    // A strut over or under a base (a brace's gap) is no script.
    case 'munder': return isStrut(cs[1]) ? one(el, 0) : under(el, cs);
    case 'mover': return isStrut(cs[1]) ? one(el, 0) : over(el, cs);
    case 'munderover': return limits(one(el, 0), one(el, 1), one(el, 2), true);
    // Scripts before a base (LibreOffice's lsub/lsup) ride an empty base in front of it.
    case 'mmultiscripts': {
      const at = cs.findIndex((c) => c.localName === 'mprescripts');
      const pair = (list: Element[]): MathNode[] => (list.length ? [list[0], list[1]] : []).map((c) => (!c || c.localName === 'none' ? row([]) : parseMathmlNode(c)));
      const script = (base: MathNode, [sub, sup]: MathNode[]): MathNode => {
        const has = (n?: MathNode) => n && !(n.k === 'row' && !n.xs.length);
        return has(sub) || has(sup) ? { k: 'script', base, sub: has(sub) ? sub : undefined, sup: has(sup) ? sup : undefined } : base;
      };
      const post = cs.slice(1, at < 0 ? undefined : at), pre = at < 0 ? [] : cs.slice(at + 1);
      const main = script(cs[0] ? parseMathmlNode(cs[0]) : row([]), pair(post));
      return pre.length ? row([script(row([]), pair(pre)), main]) : main;
    }
    // LibreOffice's left( … right): the brackets are attributes, the children comma-separated.
    case 'mfenced': {
      const at = (name: string, dflt: string) => (el.hasAttribute(name) ? el.getAttribute(name)! : dflt).trim();
      const seps = Array.from(at('separators', ',').replace(/\s/g, ''));
      const xs = cs.flatMap((c, i) => (i && seps.length ? [txt(seps[Math.min(i, seps.length) - 1], 'o'), parseMathmlNode(c)] : [parseMathmlNode(c)]));
      const [open, close] = [angle(at('open', '(')), angle(at('close', ')'))];
      return fence([...(open ? [txt(open, 'o')] : []), ...xs, ...(close ? [txt(close, 'o')] : [])]);
    }
    case 'mtable': {
      // columnalign on the table (one per column), a row or a cell, the nearest winning.
      const list = (e: Element | undefined) => (e ? attr(e, 'columnalign') ?? '' : '').trim().split(/\s+/);
      const align = cs.map((r) => kids(r).map((c, j) => {
        const own = list(c)[0] || list(r)[Math.min(j, list(r).length - 1)] || list(el)[Math.min(j, list(el).length - 1)];
        return own === 'left' ? 'l' : own === 'right' ? 'r' : 'c';
      }));
      return withAlign({ k: 'matrix', rows: cs.map(r => kids(r).map(parseMathmlNode)), open: '', close: '' }, align);
    }
    case 'mspace': {
      if (isStrut(el)) return STRUT;
      const w = parseFloat(attr(el, 'width') ?? '0');
      return { k: 'space', em: Number.isFinite(w) ? w : 0.167 };
    }
    default:
      return cs.length ? fence(content(cs)) : txt(el.textContent ?? '', 'o');
  }
}

// mover is either an accent (\bar x) or an n-ary upper limit, told apart by @accent
// and by the mark: a lone accent character over anything but an operator.
function over(el: Element, cs: Element[]): MathNode {
  const base = one(el, 0);
  const mark = (cs[1]?.textContent ?? '').trim();
  const name = accentOf(mark);
  const accent = attr(el, 'accent') === 'true';
  const line = name === 'underline' && accent;
  if (!(name && (!ACCENTS[name].under || line) && (accent || !isOperator(base))) && !accent) return limits(base, undefined, one(el, 1), true);
  // A stretchy mark is the wide accent, a fixed one the narrow; a line over is \overline
  // unless fixed (LibreOffice writes both as a macron, the overline without stretchy). The
  // low line is our overline's mark: the only line WebKit sets in place over a base.
  const stretchy = cs[1] ? attr(cs[1], 'stretchy') : undefined;
  const wide = stretchy === 'true' ? true : stretchy === 'false' ? false : undefined;
  if (line) return { k: 'acc', name: 'overline', x: base };
  if (name === 'bar' || name === 'overline') return { k: 'acc', name: wide === false ? 'bar' : 'overline', x: base };
  return accentNode(name && !ACCENTS[name].under ? name : 'hat', base, wide);
}

function under(el: Element, cs: Element[]): MathNode {
  const base = one(el, 0);
  const name = accentOf((cs[1]?.textContent ?? '').trim());
  if (name === 'underbrace') return { k: 'acc', name, x: base };
  if ((name === 'underline' || name === 'overline' || name === 'bar') && (attr(el, 'accentunder') === 'true' || !isOperator(base))) {
    return { k: 'acc', name: 'underline', x: base };
  }
  return limits(base, one(el, 1), undefined, true);
}

const isOperator = (n: MathNode) => n.k === 'txt' && n.kind === 'o';

// A script under or over an operator is that operator's limit, over anything else a script
// set there (StarMath's csup). munder/mover put the limits under and over whatever the
// operator (LibreOffice's `int from`), msub/msup beside it, which only an n-ary sign takes.
function limits(base: MathNode, lo: MathNode | undefined, hi: MathNode | undefined, under: boolean): MathNode {
  if (isOperator(base) || (base.k === 'txt' && base.kind === 'f' && base.s === 'lim')) {
    const op = (base as { s: string }).s;
    return { k: 'nary', op, lo, hi, x: row([]), under };
  }
  return { k: 'script', base, sub: lo, sup: hi, ...(under ? { lim: true as const } : {}) };
}

const beside = (base: MathNode, lo: MathNode | undefined, hi: MathNode | undefined): MathNode =>
  (base.k === 'txt' && isNaryOp(base.s) ? limits(base, lo, hi, false) : { k: 'script', base, sub: lo, sup: hi });

// The CJK angle brackets LibreOffice writes for langle/rangle are the math ones: STIX has
// those, the others came from a fallback face as wide as a CJK character.
const angle = (s: string) => s.replace(/^[\u3008\u2329]$/, '⟨').replace(/^[\u3009\u232a]$/, '⟩');

// Brackets marked not to stretch: LibreOffice's plain ( ), drawn at the text's size, where its
// left( right) is an mfenced or a stretchy pair.
const fixed = new WeakSet<MathNode>();
// A bracket marked to stretch alone at one end of a row is a one-sided fence (`left { … right none`).
const stretched = new WeakSet<MathNode>();

// An mrow whose first/last child is a stretchy bracket is a fence — recovering it keeps
// the LaTeX readable (\left( … \right)) and lets the OMML side emit an m:d. A table in
// brackets is a bracketed matrix, and a single column of two in round ones the binomial
// coefficient LibreOffice writes that way.
function fence(xs: MathNode[]): MathNode {
  const isBracket = (n: MathNode | undefined) => n?.k === 'txt' && n.kind === 'o' && /^[([{|‖⟨⟦⌊⌈]$/.test(n.s);
  const isClose = (n: MathNode | undefined) => n?.k === 'txt' && n.kind === 'o' && /^[)\]}|‖⟩⟧⌋⌉]$/.test(n.s);
  const open = isBracket(xs[0]) ? (xs[0] as { s: string }).s : '';
  const close = xs.length >= 2 && isClose(xs[xs.length - 1]) ? (xs[xs.length - 1] as { s: string }).s : '';
  const inner = row(xs.slice(open ? 1 : 0, close ? -1 : undefined));
  if (inner.k === 'matrix' && (open || close) && !inner.open && !inner.close) {
    if (open === '(' && close === ')' && inner.rows.length === 2 && inner.rows.every((r) => r.length === 1)) {
      return { k: 'fence', open, close, x: { k: 'frac', num: inner.rows[0][0], den: inner.rows[1][0], noBar: true } };
    }
    // A plain pair LibreOffice wrote (`( matrix{…} )`) stays plain beside the table, as it draws it.
    if (!fixed.has(xs[0]) && !fixed.has(xs[xs.length - 1])) return { ...inner, open, close };
  }
  if (open && close && !fixed.has(xs[0]) && !fixed.has(xs[xs.length - 1])) return { k: 'fence', open, close, x: inner };
  if (open && !close && xs.length >= 2 && stretched.has(xs[0])) return { k: 'fence', open, close: '', x: inner };
  const end = xs[xs.length - 1];
  if (!open && xs.length >= 2 && isClose(end) && stretched.has(end)) return { k: 'fence', open: '', close: (end as { s: string }).s, x: row(xs.slice(0, -1)) };
  return row(xs);
}

// A token in a letter style (mathvariant) as the Unicode mathematical letters; a lone
// letter in a bold or italic one is italic too, as a lone <mi> is.
const VARIANT: Record<string, [string, string]> = {
  bold: ['mathbf', 'boldsymbol'], 'bold-italic': ['boldsymbol', 'boldsymbol'], italic: ['mathit', 'mathit'],
  'double-struck': ['mathbb', 'mathbb'], script: ['mathcal', 'mathcal'], fraktur: ['mathfrak', 'mathfrak'],
  'sans-serif': ['mathsf', 'mathsf'], monospace: ['mathtt', 'mathtt'],
};
function varied(s: string, variant: string, lone: boolean): MathNode {
  const pair = VARIANT[variant];
  if (!pair) return txt(s, classify(Array.from(s)[0] ?? 'x'));
  const style = pair[lone && Array.from(s).length === 1 ? 1 : 0];
  return row(Array.from(s, (ch) => { const t = styledChar(style, ch); return txt(t, classify(t)); }));
}

// The <math> root of an ODF formula → AST. Prefers our own LaTeX annotation when the
// document is one we wrote, so a round trip is exact rather than merely equivalent.
export function parseMathml(mathEl: Element, base = 12, greekStyle = 2): { latex: string | null; ast: MathNode; display: boolean; displayStyle: boolean | null; spacing: FormulaSpacing } {
  const ann = Array.from(mathEl.getElementsByTagName('*'))
    .find(e => e.localName === 'annotation' && attr(e, 'encoding') === 'application/x-tex');
  const sm = Array.from(mathEl.getElementsByTagName('*')).find(e => e.localName === 'annotation' && attr(e, 'encoding') === 'StarMath 5.0');
  fromStarMath = !!sm?.textContent && !ann;
  bareNames = [];
  let ast: MathNode;
  baseSize = base;
  try { ast = parseMathmlNode(mathEl); } finally { fromStarMath = false; baseSize = 12; }
  const names = bareNames;
  bareNames = [];
  return {
    // Normalized: a trimmed source can lose the space a symbol's name ends in (\beta ).
    latex: ann?.textContent?.trim() ? astToLatex(parseLatex(ann.textContent)) : null,
    ast: sm?.textContent && !ann ? applyStarMathHints(ast, sm.textContent, names, greekStyle) : ast,
    display: attr(mathEl, 'display') === 'block',
    spacing: mathEl.getAttribute('data-spacing') === 'lo' ? 'lo' : null,
    displayStyle: ({ true: true, false: false } as Record<string, boolean>)[attr(mathEl, 'displaystyle')?.trim() ?? ''] ?? null,
  };
}
