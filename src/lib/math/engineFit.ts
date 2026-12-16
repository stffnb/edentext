// What the engines get wrong when they typeset a formula, put right on the element itself
// (inline styles), so a copy, a picture or a print page carries it along.

const SLACK = 0.05;

// Each engine sizes a stretchy part (a radical sign, a stretched bracket) by the widest form
// the font has when it measures a box's content, not by the form it draws. Chromium does it
// inside msqrt/mroot too, leaving up to 0.42em blank after the radicand (STIX Two Math's
// glyph assembly); all three do it for the inline-block a formula sits in. Right
// margins take both back; they are kept per source, so a formula typeset off screen gets them.
interface Fit { rads: string[]; math: string }
const fitted = new Map<string, Fit>();

const radicals = (root: ParentNode) => Array.from(root.querySelectorAll('msqrt, mroot')) as unknown as HTMLElement[];
const mathOf = (root: ParentNode) => root.querySelector('math') as unknown as HTMLElement | null;

/** Puts the trims last measured for `key` on the formula under `root`. */
export function applyFitted(root: ParentNode, key: string): void {
  const got = fitted.get(key);
  const rads = radicals(root), math = mathOf(root);
  if (!got || got.rads.length !== rads.length || !math) return;
  rads.forEach((r, i) => { r.style.marginRight = got.rads[i]; });
  math.style.marginRight = got.math;
}

/** Trims the blank after every msqrt/mroot under `root`, innermost first. */
export function fitRadicals(root: ParentNode): void {
  const rads = radicals(root).reverse();
  if (!rads.length || !rads[0].getBoundingClientRect().width) return;
  for (const rad of rads) {
    const box = rad.getBoundingClientRect();
    if (!box.width) continue;
    const cs = getComputedStyle(rad);
    const fs = parseFloat(cs.fontSize) || 16;
    let right = -Infinity;
    for (const kid of Array.from(rad.children)) {
      const r = kid.getBoundingClientRect();
      if (r.width || r.height) right = Math.max(right, r.right + Math.min(0, parseFloat(getComputedStyle(kid).marginRight) || 0));
    }
    const excess = box.right - (parseFloat(cs.paddingRight) || 0) - (parseFloat(cs.borderRightWidth) || 0) - right;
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
  const fs = parseFloat(getComputedStyle(math).fontSize) || 16;
  const had = (parseFloat(math.style.marginRight) || 0) * fs;
  const room = holder.getBoundingClientRect().right - (parseFloat(cs.paddingRight) || 0) - (parseFloat(cs.borderRightWidth) || 0)
    - math.getBoundingClientRect().right;
  const want = had - room;
  if (Math.abs(want - had) < 0.02 * fs) return null;
  return Math.abs(want) > SLACK * fs ? `${(want / fs).toFixed(4)}em` : '';
}

/** Fits the formulas held by `holders` (their `data-fit-key` keeps the result). */
export function fitFormulas(holders: HTMLElement[]): void {
  const live = holders.filter((h) => h.isConnected);
  for (const h of live) fitRadicals(h);
  const trims = live.map(holderTrim);
  live.forEach((h, i) => {
    const math = mathOf(h);
    if (!math) return;
    if (trims[i] != null) math.style.marginRight = trims[i]!;
    const key = h.dataset.fitKey;
    if (key != null) fitted.set(key, { rads: radicals(h).map((r) => r.style.marginRight), math: math.style.marginRight });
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

/** The radical's own right margin where `fitRadicals` set one, in px (0 or negative). */
export function radicalTrim(el: Element): number {
  if (el.localName !== 'msqrt' && el.localName !== 'mroot') return 0;
  return Math.min(0, parseFloat(getComputedStyle(el).marginRight) || 0);
}

// WebKit sets a fixed accent whose mark has no wide forms in the font (every narrow one
// but the arrow) about half an em above its base. Inline, so copies and pictures keep it.
const webkit = typeof CSS !== 'undefined' && CSS.supports('hanging-punctuation: first') && CSS.supports('font: -apple-system-body');

/** Sets WebKit's narrow accents down onto their base under `root`; elsewhere nothing. */
export function lowerAccents(root: ParentNode): void {
  if (!webkit) return;
  root.querySelectorAll<HTMLElement>('mover[accent="true"] > mo[stretchy="false"]').forEach((mo) => {
    if (mo.textContent !== '→') mo.style.marginBottom = '-0.53em';
  });
}
