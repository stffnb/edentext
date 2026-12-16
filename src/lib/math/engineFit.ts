// What the engines get wrong when they typeset a formula, put right on the element itself
// (inline styles), so a copy, a picture or a print page carries it along.

const SLACK = 0.05;

// Each engine sizes a stretchy part (a radical sign, a stretched bracket) by the widest form
// the font has when it measures a box's content, not by the form it draws. Chromium does it
// inside msqrt/mroot too, leaving up to 0.42em blank after the radicand (STIX Two Math's
// glyph assembly); all three do it for the inline-block a formula sits in. Right
// margins take both back; they are kept per source, so a formula typeset off screen gets them.
interface Fit { rads: string[]; math: string; size: string; fit: string | null; box: string }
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
const mathOf = (root: ParentNode) => root.querySelector('math') as unknown as HTMLElement | null;

/** Puts the trims last measured for `key` on the formula under `root`. */
export function applyFitted(root: ParentNode, key: string): void {
  const got = fitted.get(key);
  const rads = radicals(root), math = mathOf(root);
  if (!got || got.rads.length !== rads.length || !math) return;
  rads.forEach((r, i) => { r.style.marginRight = got.rads[i]; });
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
  for (const h of live) fitRadicals(h);
  const trims = live.map(holderTrim);
  live.forEach((h, i) => {
    const math = mathOf(h);
    if (!math) return;
    if (trims[i] != null) math.style.marginRight = trims[i]!;
    const key = h.dataset.fitKey;
    if (key == null) return;
    fitted.delete(key);
    fitted.set(key, { rads: radicals(h).map((r) => r.style.marginRight), math: math.style.marginRight, size: math.style.fontSize, fit: math.getAttribute('data-fit'), box: h.style.minWidth });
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

/** The radical's own right margin where `fitRadicals` set one, in screen px (0 or negative). */
export function radicalTrim(el: Element): number {
  if (el.localName !== 'msqrt' && el.localName !== 'mroot') return 0;
  return Math.min(0, parseFloat(getComputedStyle(el).marginRight) || 0) * scaleAt(el);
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
const TALL = /[A-Zbdfhklt\u0391-\u03a9\u03b2\u03b4\u03b6\u03b8\u03bb\u03be\u03c6\u03c8]/;

/** Puts accents where the engine misplaces them under `root`: WebKit's narrow ones down onto
 *  their base, Chromium's and WebKit's over a single italic letter towards its slant, Gecko's braces. */
export function lowerAccents(root: ParentNode): void {
  if (webkit) {
    root.querySelectorAll<HTMLElement>('mover[accent="true"] > mo[stretchy="false"]:not([mathsize])').forEach((mo) => {
      mo.style.marginBottom = '-0.53em';
    });
    // A token in a face of its own (formulaFonts) left the stretched and large signs in
    // another face (⇌ blank, ∫ small): they then name the math font themselves.
    if (root.querySelector('mi[style*="font-family"], mn[style*="font-family"], mtext[style*="font-family"]')) {
      root.querySelectorAll<HTMLElement>('mo').forEach((mo) => { mo.style.fontFamily = "'STIX Two Math', math"; });
    }
  }
  if (gecko) {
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
