// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What the engines get wrong when they typeset a formula, put right on the element itself
// (inline styles), so a copy, a picture or a print page carries it along.

const SLACK = 0.05;

// Each engine sizes a stretchy part (a radical sign, a stretched bracket) by the widest form
// the font has when it measures a box's content, not by the form it draws. Chromium does it
// inside msqrt/mroot too, leaving up to 0.42em blank after the radicand (STIX Two Math's
// glyph assembly); all three do it for the inline-block a formula sits in. Right
// margins take both back; they are kept per source, so a formula typeset off screen gets them.
interface Fit { rads: string[]; fences: string[]; math: string; size: string; fit: string | null; box: string }
const fitted = new Map<string, Fit>();
const KEEP = 500;   // sources remembered; an editing session mints a new one per change

// Screen px per CSS px at `el`: the zoom scales every client rect but not the font size
// the trims are reckoned in. Read off the nearest box wide enough to round finely.
function scaleAt(el: Element): number {
  for (let e: Element | null = el; e; e = e.parentElement) {
    if (e instanceof HTMLElement && e.offsetWidth >= 100) return e.getBoundingClientRect().width / e.offsetWidth || 1;
  }
  return 1;
}

const radicals = (root: ParentNode) => Array.from(root.querySelectorAll('msqrt, mroot')) as unknown as HTMLElement[];
const fences = (root: ParentNode) => Array.from(root.querySelectorAll('mo[stretchy="true"]')) as unknown as HTMLElement[];
const mathOf = (root: ParentNode) => root.querySelector('math') as unknown as HTMLElement | null;

/** Puts the trims last measured for `key` on the formula under `root`. */
export function applyFitted(root: ParentNode, key: string): void {
  const got = fitted.get(key);
  const rads = radicals(root), fs = fences(root), math = mathOf(root);
  if (!got || got.rads.length !== rads.length || got.fences.length !== fs.length || !math) return;
  rads.forEach((r, i) => { r.style.marginRight = got.rads[i]; });
  fs.forEach((f, i) => { f.style.marginInline = got.fences[i]; });
  math.style.marginRight = got.math;
  math.style.fontSize = got.size;
  if (got.fit) math.setAttribute('data-fit', got.fit); else math.removeAttribute('data-fit');
  if (root instanceof HTMLElement) root.style.minWidth = got.box;
}

// A formula wider than the box its file stores is set smaller, as LibreOffice scales the
// object into its frame, but by no more than SHRINK: ours ran up to a quarter wider (operator
// spacing, STIX), which read as a smaller font. What still overflows widens the box.
const SHRINK = 0.85;
function boxFit(holder: HTMLElement): { size: string; box: string } | null {
  const math = mathOf(holder);
  // The object's own size (formulaFonts) is what a fit scales; none, the text's.
  const base = math?.getAttribute('data-size') ?? '';
  if (!math || !holder.isConnected || !holder.classList.contains('formula-sized')) {
    return holder.style.minWidth || (math && math.style.fontSize !== base) ? { size: base, box: '' } : null;
  }
  const k = scaleAt(holder);
  const fs = (parseFloat(getComputedStyle(holder).fontSize) || 16) * k;
  const was = parseFloat(math.getAttribute('data-fit') ?? '') || 1;
  const natural = math.getBoundingClientRect().width / was;
  const stored = parseFloat(holder.style.width) * k || 0;
  math.removeAttribute('data-fit');
  if (!natural || natural <= stored + SLACK * fs) return { size: base, box: '' };
  const fit = Math.max(SHRINK, stored / natural);
  const over = natural * fit > stored + SLACK * fs;
  math.setAttribute('data-fit', fit.toFixed(4));
  return { size: base ? `calc(${base} * ${fit.toFixed(4)})` : `${(fit * 100).toFixed(2)}%`, box: over ? `${(natural * fit / fs).toFixed(4)}em` : '' };
}

/** Trims the blank after every msqrt/mroot under `root`, innermost first. */
export function fitRadicals(root: ParentNode): void {
  const rads = radicals(root).reverse();
  if (!rads.length || !rads[0].getBoundingClientRect().width) return;
  const k = scaleAt(rads[0]);
  for (const rad of rads) {
    const box = rad.getBoundingClientRect();
    if (!box.width) continue;
    const cs = getComputedStyle(rad);
    const fs = (parseFloat(cs.fontSize) || 16) * k;
    let right = -Infinity;
    for (const kid of Array.from(rad.children)) {
      const r = kid.getBoundingClientRect();
      if (r.width || r.height) right = Math.max(right, r.right + Math.min(0, parseFloat(getComputedStyle(kid).marginRight) || 0) * k);
    }
    const excess = box.right - ((parseFloat(cs.paddingRight) || 0) + (parseFloat(cs.borderRightWidth) || 0)) * k - right;
    rad.style.marginRight = right > -Infinity && excess > SLACK * fs ? `${-(excess / fs).toFixed(4)}em` : '';
  }
}

// STIX Two Math's vertical variants of the fences (ink heights, advances; 1/1000 em) and
// their glyph assembly's advance (none: the largest variant). Fetched from its MATH table.
const STEPS = [932, 1186, 1426, 1666, 1906, 2144, 2384, 2624, 2864, 3100, 3340, 3580, 3820];
const PAREN = { w: [357, 381, 404, 427, 450, 473, 496, 519, 542, 564, 587, 610, 633], asm: 484 };
const SQUARE = { w: [349, 370, 390, 409, 429, 449, 469, 488, 508, 528, 548, 567, 587], asm: 585 };
const CURLY = { w: [327, 350, 372, 393, 415, 437, 458, 480, 501, 523, 545, 566, 588], asm: 600 };
const ANGLE = { w: [339, 369, 397, 424, 452, 480, 508, 536, 564, 591, 619, 647, 675], asm: 0 };
const VARIANTS: Record<string, { w: number[]; asm: number }> = {
  '(': PAREN, ')': PAREN, '[': SQUARE, ']': SQUARE, '\u230a': SQUARE, '\u230b': SQUARE, '\u2308': SQUARE, '\u2309': SQUARE,
  '{': CURLY, '}': CURLY, '\u27e8': ANGLE, '\u27e9': ANGLE, '|': { w: [267], asm: 267 }, '\u2016': { w: [427], asm: 427 },
};

/** Takes back the blank Chromium leaves round a stretched fence under `root`: it boxes the sign
 *  at its widest variant and centres the one it draws (picked by height, the box's). Firefox
 *  and WebKit box the drawn one, so nothing is left to take. */
export function fitFences(root: ParentNode): void {
  const all = fences(root);
  if (!all.length) return;
  const k = scaleAt(all[0]);
  for (const mo of all) {
    const v = VARIANTS[mo.textContent ?? ''];
    const box = mo.getBoundingClientRect();
    if (!v || !box.width) continue;
    const fs = (parseFloat(getComputedStyle(mo).fontSize) || 16) * k;
    const h = box.height / fs * 1000;
    const i = STEPS.findIndex((s, j) => j < v.w.length && s >= h - 20);
    const drawn = i >= 0 ? v.w[i] : v.asm || v.w[v.w.length - 1];
    const blank = box.width / fs - drawn / 1000;
    mo.style.marginInline = blank > SLACK ? `${-(blank / 2).toFixed(4)}em` : '';
  }
}

// The math's right margin (em; null: leave it) that makes its inline-block holder end where
// it does: wider by the estimate, or narrower (WebKit, a stretched accent). Reads only.
function holderTrim(holder: HTMLElement): string | null {
  const math = mathOf(holder);
  if (!math || !holder.isConnected) return null;
  const cs = getComputedStyle(holder);
  if (cs.display !== 'inline-block' || holder.classList.contains('formula-sized')) return math.style.marginRight ? '' : null;
  const k = scaleAt(holder);
  const fs = (parseFloat(getComputedStyle(math).fontSize) || 16) * k;
  const had = (parseFloat(math.style.marginRight) || 0) * fs;
  const room = holder.getBoundingClientRect().right - ((parseFloat(cs.paddingRight) || 0) + (parseFloat(cs.borderRightWidth) || 0)) * k
    - math.getBoundingClientRect().right;
  const want = had - room;
  if (Math.abs(want - had) < 0.02 * fs) return null;
  return Math.abs(want) > SLACK * fs ? `${(want / fs).toFixed(4)}em` : '';
}

/** Fits the formulas held by `holders` (their `data-fit-key` keeps the result). */
export function fitFormulas(holders: HTMLElement[]): void {
  const live = holders.filter((h) => h.isConnected);
  const boxes = live.map(boxFit);
  live.forEach((h, i) => {
    const math = mathOf(h), b = boxes[i];
    if (math && b) { math.style.fontSize = b.size; h.style.minWidth = b.box; }
  });
  for (const h of live) { fitRadicals(h); fitFences(h); }
  const trims = live.map(holderTrim);
  live.forEach((h, i) => {
    const math = mathOf(h);
    if (!math) return;
    if (trims[i] != null) math.style.marginRight = trims[i]!;
    const key = h.dataset.fitKey;
    if (key == null) return;
    fitted.delete(key);
    fitted.set(key, { rads: radicals(h).map((r) => r.style.marginRight), fences: fences(h).map((f) => f.style.marginInline), math: math.style.marginRight, size: math.style.fontSize, fit: math.getAttribute('data-fit'), box: h.style.minWidth });
    if (fitted.size > KEEP) fitted.delete(fitted.keys().next().value!);
  });
}

const pending = new Set<HTMLElement>();
let watching = false;

/** Fits a formula once it is in the page (a node view's element is by the next microtask),
 *  together with every other one rendered in the same task, and again when a font arrives. */
export function fitWhenPlaced(holder: HTMLElement, key: string): void {
  holder.dataset.fitKey = key;
  applyFitted(holder, key);
  if (!pending.size) queueMicrotask(() => { const all = [...pending]; pending.clear(); fitFormulas(all); });
  pending.add(holder);
  const doc = holder.ownerDocument;
  if (watching || !doc.fonts) return;
  watching = true;
  doc.fonts.addEventListener('loadingdone', () => fitFormulas(Array.from(doc.querySelectorAll<HTMLElement>('[data-fit-key]'))));
}

/** The blank `fitRadicals`/`fitFences` took back inside `el`'s box, in screen px (0 or positive). */
export function fittedBlank(el: Element): { left: number; right: number } {
  const fence = el.localName === 'mo' && (el as HTMLElement).style.marginInline !== '';
  if (!fence && el.localName !== 'msqrt' && el.localName !== 'mroot') return { left: 0, right: 0 };
  const cs = getComputedStyle(el), k = scaleAt(el);
  const right = -Math.min(0, parseFloat(cs.marginRight) || 0) * k;
  return { left: fence ? right : 0, right };
}

// WebKit sets a fixed accent whose mark has no wide forms in the font (every narrow one
// but the small arrow and dots) about half an em above its base. Inline, so copies and
// pictures keep it.
const webkit = typeof CSS !== 'undefined' && CSS.supports('hanging-punctuation: first') && CSS.supports('font: -apple-system-body');

// Only Gecko places an accent over a slanted letter by the font's attachment point; the
// others centre it on the letter's box, left of the top it leans to. The mark moves right
// by the slant (STIX Two Math's italic, ~12°) at half the letter's height.
const gecko = typeof CSS !== 'undefined' && CSS.supports('-moz-appearance: none');
const SLANT = 0.21;
const SCRIPTED = /^(msub|msup|msubsup|munder|mover|munderover|mmultiscripts|mfrac|mroot)$/;
const TALL = /[A-Zbdfhklt\u0391-\u03a9\u03b2\u03b4\u03b6\u03b8\u03bb\u03be\u03c6\u03c8]/;

/** Puts accents where the engine misplaces them under `root`: WebKit's narrow ones down onto
 *  their base, Chromium's and WebKit's over a single italic letter towards its slant, Gecko's braces.
 *  A table's columns are 0.8em apart (WebKit's 0.47em) and none at its edges, as TeX's and Gecko's. */
export function lowerAccents(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('mtd').forEach((td) => {
    td.style.paddingLeft = td.previousElementSibling ? '0.4em' : '0';
    td.style.paddingRight = td.nextElementSibling ? '0.4em' : '0';
  });
  if (webkit) {
    root.querySelectorAll<HTMLElement>('mover[accent="true"] > mo[stretchy="false"]:not([mathsize])').forEach((mo) => {
      mo.style.marginBottom = '-0.53em';
    });
    // Its under-brace glyph reaches higher: under a fraction's strut (spaced 'lo') 3.0pt, now 3.6 (C/F 3.75).
    root.querySelectorAll('munder[accentunder="true"] > mfrac > mrow > mspace[depth="0.145em"]').forEach((s) => s.setAttribute('depth', '0.195em'));
    // A token in a face of its own (formulaFonts) left the stretched and large signs in
    // another face (⇌ blank, ∫ small): they then name the math font themselves.
    if (root.querySelector('mi[style*="font-family"], mn[style*="font-family"], mtext[style*="font-family"]')) {
      root.querySelectorAll<HTMLElement>('mo').forEach((mo) => { mo.style.fontFamily = "'STIX Two Math', math"; });
    }
  }
  if (gecko) {
    // Gecko spaces a table by its attributes on top of the cells' padding (a 3-row one 78px against 54).
    root.querySelectorAll('mtable').forEach((t) => { t.setAttribute('rowspacing', '0'); t.setAttribute('columnspacing', '0'); });
    // Gecko maps an italic mathvariant to math letters, which a text face lacks; a name set
    // in the face's italic needs none. A face named on a script itself kept it at full size
    // (scaled only below the element that steps the script level), so it gets an mrow.
    root.querySelectorAll('[mathvariant="italic"][style*="font-style"]').forEach((e) => e.removeAttribute('mathvariant'));
    // Its operator table makes the circled signs and ⨝ large in display style; the others' does not.
    root.querySelectorAll('mo:not([largeop])').forEach((mo) => { if (/^[⊕⊖⊗⊙⨝⨞]$/u.test(mo.textContent ?? '')) mo.setAttribute('largeop', 'false'); });
    root.querySelectorAll('mi[style*="font-family"], mn[style*="font-family"], mtext[style*="font-family"]').forEach((e) => {
      const p = e.parentElement;
      if (!p || !SCRIPTED.test(p.localName) || (p.localName !== 'mfrac' && p.firstElementChild === e)) return;
      const row = e.ownerDocument.createElementNS(e.namespaceURI, 'mrow');
      p.replaceChild(row, e);
      row.appendChild(e);
    });
    // Gecko sets a brace 0.05em further off its base, an under-brace's label 0.1em lower and
    // an over-brace's 0.05em higher (moved, as a margin there moved it 0.2em).
    root.querySelectorAll<HTMLElement>('mo').forEach((mo) => {
      const over = mo.textContent === '\u23de';
      if (!over && mo.textContent !== '\u23df') return;
      mo.style[over ? 'marginBottom' : 'marginTop'] = '-0.047em';
      const outer = mo.parentElement?.parentElement, label = outer?.children[1] as HTMLElement | undefined;
      if (!over && label && outer!.children[0] === mo.parentElement) label.style.marginTop = '-0.1em';
      if (over && label && outer!.children[0] === mo.parentElement) label.style.transform = 'translateY(0.07em)';
    });
    return;
  }
  root.querySelectorAll<HTMLElement>('mover[accent="true"]').forEach((mv) => {
    const [base, mark] = Array.from(mv.children) as HTMLElement[];
    const ch = base?.localName === 'mi' && !base.getAttribute('mathvariant') ? base.textContent ?? '' : '';
    if (!mark || Array.from(ch).length !== 1 || !/\p{L}/u.test(ch)) return;
    mark.style.transform = `translateX(${(SLANT * (TALL.test(ch) ? 0.68 : 0.45) / 2).toFixed(3)}em)`;
  });
}
