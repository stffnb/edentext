// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The ribbon rows' wheel glide (ribbon/wheelGlide.ts) on a fake clock and fake frames, at an even
// 16.7 ms and at a loaded machine's 8–25 ms: a fast-spun macOS mouse, notches and a trackpad's
// stream glide without a step back, a frame taking a large step at once or a stall short of the
// target, and end at the clamped sum; reduced motion moves at once. The browser can't time this.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { glideBy } from '../../src/lib/components/ribbon/wheelGlide';

type Run = { t: number[]; d: number[] };
const RUNS: Record<string, Run> = {
  'a fast-spun mouse': { t: [0, 40, 75, 105, 130, 150, 166, 182, 198, 216, 240, 270, 310, 360], d: [4, 4, 8, 12, 24, 40, 80, 120, 120, 80, 40, 12, 4, 4] },
  'notches': { t: [0, 100, 200, 300], d: [120, 120, 120, 120] },
  'a trackpad': (() => {
    const t: number[] = [], d: number[] = [];
    for (let i = 0, v = 2; v >= 0.4; i++, v = i < 6 ? v + 4 : v * 0.93) { t.push(i * 16.7); d.push(+v.toFixed(2)); }
    return { t, d };
  })(),
};

let now = 0, frames: Map<number, FrameRequestCallback>, nextId = 1, reduce = false;
beforeEach(() => {
  now = 1000; frames = new Map(); reduce = false;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.set(nextId, cb); return nextId++; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduce && q.includes('reduce') }));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

// A scroller `max` px past its width that keeps whole pixels, as WebKit does (right-to-left runs
// negative); `exact` is where the glide last put it, before that rounding.
const exact = new WeakMap<HTMLElement, number>();
function scroller(max: number, rtl = false): HTMLElement {
  const el = document.createElement('div');
  if (rtl) el.style.direction = 'rtl';
  document.body.appendChild(el);
  let left = 0;
  exact.set(el, 0);
  Object.defineProperties(el, {
    clientWidth: { get: () => 500 },
    scrollWidth: { get: () => 500 + max },
    scrollLeft: {
      get: () => left,
      set: (v: number) => { const c = rtl ? Math.min(0, Math.max(-max, v)) : Math.max(0, Math.min(max, v)); exact.set(el, Math.abs(c)); left = Math.round(c); },
    },
  });
  return el;
}

// Plays a run's steps at their times and frames `gap()` ms apart, until the glide stops asking for
// frames; per frame the position, the target its steps add up to so far and the input since the last.
function play(el: HTMLElement, run: Run, gap: () => number) {
  const out: { pos: number; exact: number; target: number; input: number }[] = [];
  let i = 0, target = 0, input = 0;
  const start = now;
  for (let n = 0; n < 2000 && (i < run.t.length || frames.size); n++) {
    const at = now + gap();
    for (; i < run.t.length && start + run.t[i] <= at; i++) {
      now = start + run.t[i];
      glideBy(el, run.d[i]);
      target += run.d[i];
      input += run.d[i];
    }
    now = at;
    const due = [...frames.values()];
    frames.clear();
    due.forEach((cb) => cb(now));
    out.push({ pos: Math.abs(el.scrollLeft), exact: exact.get(el)!, target, input });
    input = 0;
  }
  return out;
}

// A loaded machine's frames: 8 to 25 ms, from a fixed seed.
const jitter = () => { let s = 7; return () => 8 + ((s = (s * 16807) % 2147483647) % 1700) / 100; };

describe('wheel glide', () => {
  for (const [kind, run] of Object.entries(RUNS)) {
    for (const [clock, gap] of [['16.7 ms frames', () => () => 16.7], ['8–25 ms frames', jitter]] as const) {
      for (const max of [2000, 300]) {
        it(`${kind}, ${clock}, ${max} px of row`, () => {
          const el = scroller(max);
          const f = play(el, run, gap());
          const want = Math.min(max, run.d.reduce((a, b) => a + b, 0));
          const ahead = (k: number) => Math.min(max, f[k].target) - f[k].exact;
          const steps = f.map((x, k) => x.exact - (k ? f[k - 1].exact : 0));
          expect(steps.filter((d) => d < 0)).toEqual([]);
          expect(Math.abs(f.at(-1)!.pos - want)).toBeLessThanOrEqual(1);
          // A large step (40 px or more) is not taken at once: a fifth of it is still ahead after its frame.
          const atOnce = f.filter((x, k) => x.input >= 40 && ahead(k) < 0.2 * Math.min(x.input, Math.min(max, x.target) - (k ? f[k - 1].exact : 0)));
          expect(atOnce).toEqual([]);
          // No still frame between two moving ones while the target lies ahead.
          const stalls = steps.filter((d, k) => d < 0.05 && steps[k - 1] > 0.05 && steps[k + 1] > 0.05 && ahead(k) >= 1);
          expect(stalls).toEqual([]);
        });
      }
    }
  }

  it('glides a right-to-left row towards its end, negative', () => {
    const el = scroller(2000, true);
    const f = play(el, RUNS.notches, () => 16.7);
    expect(el.scrollLeft).toBe(-480);
    expect(f.filter((x) => x.pos > 0 && x.pos < 120).length).toBeGreaterThan(1);
  });

  it('adds up half-pixel steps a whole-pixel scroller would drop', () => {
    const el = scroller(2000);
    play(el, { t: Array.from({ length: 40 }, (_, i) => i * 16), d: Array(40).fill(0.5) }, () => 16.7);
    expect(el.scrollLeft).toBe(20);
  });

  it('moves at once under reduced motion', () => {
    reduce = true;
    const el = scroller(2000);
    glideBy(el, 120);
    expect(el.scrollLeft).toBe(120);
    expect(frames.size).toBe(0);
  });

  it('hands back what the end leaves over', () => {
    const el = scroller(100);
    expect(glideBy(el, 120)).toBe(20);
  });
});
