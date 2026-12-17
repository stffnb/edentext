// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A sideways scroller following the wheel smoothly (RibbonScroll: the band, the tab strip and
// a scroller inside them such as the style gallery). Every step moves a target, clamped to the
// scroller, and the scroller follows it as a critically damped spring by frame time: a notch
// eases in and out, spinning keeps an even speed, a trackpad's stream trails it by about
// 2/FOLLOW s, and it never overshoots. Reduced motion moves at once.
const FOLLOW = 40; // the spring's angular frequency, 1/s: a lone notch settles in about 120 ms
const SUBSTEP = 0.004; // s: alike at 60 and 120 Hz

interface Glide { pos: number; vel: number; target: number; seen: number; frame: number; last: number }
const glides = new WeakMap<HTMLElement, Glide>();

const forward = (el: HTMLElement): number => (getComputedStyle(el).direction === 'rtl' ? -1 : 1);

function clampLeft(el: HTMLElement, left: number): number {
  const max = el.scrollWidth - el.clientWidth;
  // scrollLeft runs negative towards the end in a right-to-left scroller, in every engine.
  return forward(el) < 0 ? Math.min(0, Math.max(-max, left)) : Math.max(0, Math.min(max, left));
}

// Whether the scroller still stands where the glide last put it: anything else that scrolled
// it (a chevron, a reveal, the keyboard) moves it further than an engine's rounding does.
const ours = (el: HTMLElement, g: Glide): boolean => Math.abs(el.scrollLeft - g.seen) <= 1;

function put(el: HTMLElement, g: Glide, left: number): void {
  g.pos = left;
  el.scrollLeft = left;
  g.seen = el.scrollLeft;
}

/** Stops a glide under way, where it is (a chevron or a reveal takes over). */
export function stopGlide(el: HTMLElement | undefined): void {
  const g = el && glides.get(el);
  if (!g) return;
  cancelAnimationFrame(g.frame);
  g.frame = 0;
  g.vel = 0;
}

function frame(el: HTMLElement, g: Glide, now: number): void {
  if (!el.isConnected || !ours(el, g)) return stopGlide(el);
  let dt = Math.min(64, Math.max(0, now - g.last)) / 1000;
  g.last = now;
  g.target = clampLeft(el, g.target);
  let at = g.pos;
  while (dt > 0) {
    const h = Math.min(dt, SUBSTEP);
    dt -= h;
    g.vel += (FOLLOW * FOLLOW * (g.target - at) - 2 * FOLLOW * g.vel) * h;
    const next = at + g.vel * h;
    // Crossing the target ends the glide there instead of swinging past it.
    if ((g.target - at) * (g.target - next) <= 0) { at = g.target; g.vel = 0; break; }
    at = next;
  }
  if (Math.abs(g.target - at) < 0.5 && Math.abs(g.vel) < 30) { at = g.target; g.vel = 0; }
  put(el, g, at);
  g.frame = at !== g.target || g.vel !== 0 ? requestAnimationFrame((t) => frame(el, g, t)) : 0;
}

/** Moves `el`'s target by `step` px towards its end (negative: its start) and returns the part
 *  its end or start left over. Its own fractional position: a rounding engine keeps small steps. */
export function glideBy(el: HTMLElement, step: number): number {
  let g = glides.get(el);
  if (!g) glides.set(el, g = { pos: 0, vel: 0, target: 0, seen: NaN, frame: 0, last: 0 });
  if (!ours(el, g)) { stopGlide(el); g.pos = g.target = g.seen = el.scrollLeft; }
  const dir = forward(el), from = g.frame ? g.target : g.pos;
  const to = clampLeft(el, from + step * dir);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    stopGlide(el);
    put(el, g, g.target = to);
  } else {
    g.target = to;
    if (!g.frame && to !== g.pos) {
      g.last = performance.now();
      g.frame = requestAnimationFrame((t) => frame(el, g, t));
    }
  }
  return step - (to - from) * dir;
}
