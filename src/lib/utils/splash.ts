// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The start screen index.html paints before the bundle loads (#splash), called once the
// editor is up: it stands SHOW_MS from its first paint, fade included, or until the editor
// has painted if the start was slower. index.html's guard holds back input while it is in the DOM.
const SHOW_MS = 1400;
const FADE_MS = 150;
// What it waits for beside the editor (holdSplash) holds it no longer than this from the
// navigation; a first paint that has not come by then no longer counts either.
const LIMIT_MS = 3000;
// No frame this long after the editor is up: the page is not being drawn.
const UNSEEN_MS = 250;
// How much of the wordmark must be inside the host page's viewport for an iframe to count as seen.
const SEEN_RATIO = 0.99;

const held: Promise<unknown>[] = [];
const waits: Promise<unknown>[] = [];

/** Whether the start screen is up, so loading ahead behind it costs the visitor nothing. */
export function splashShown(): boolean {
  return !!document.getElementById('splash') && !document.documentElement.classList.contains('no-splash');
}

/** Keeps the start screen up until `work` settles: LIMIT_MS from the navigation at most, unless
 *  `ownLimit` says the work ends itself in time. */
export function holdSplash(work: Promise<unknown>, ownLimit = false): void {
  (ownLimit ? waits : held).push(work.catch(() => {}));
}

/**
 * Resolves once the start screen can be seen: at once, or when a hidden tab is shown or an
 * iframe's wordmark has come into its host page's viewport, or the frame has been clicked.
 * `true` if it had to wait for that.
 */
function whenSeen(el: HTMLElement): Promise<boolean> {
  return new Promise((done) => {
    let framed = false;
    try { framed = window.top !== window; } catch { framed = true; }
    const mark = el.querySelector('p') ?? el;
    let inView = !framed || !('IntersectionObserver' in window);
    let waited = false;
    let io: IntersectionObserver | null = null;
    const check = () => {
      if (!inView || document.hidden) return void (waited = true);
      io?.disconnect();
      removeEventListener('resize', observe);
      removeEventListener('pointerup', clicked);
      document.removeEventListener('visibilitychange', check);
      done(waited);
    };
    // A cross-origin frame learns from its observer whether the host page shows it. Seen is
    // most of what the frame itself can show of the wordmark; a frame too small for any is seen.
    const need = (r: DOMRectReadOnly) => {
      const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
      const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
      return w > 0 && h > 0 ? (w * h) / (r.width * r.height) * SEEN_RATIO : 0;
    };
    function observe() {
      io?.disconnect();
      const at = need(mark.getBoundingClientRect());
      if (!at) return void ((inView = true), check());
      const steps = Array.from({ length: 21 }, (_, i) => i / 20);
      io = new IntersectionObserver((entries) => {
        const e = entries[entries.length - 1];
        inView = e.intersectionRatio >= need(e.boundingClientRect) - 1e-6;
        check();
      }, { threshold: [...steps, at] });
      io.observe(mark);
    }
    // Who clicks the frame sees it, though its host clips the wordmark for good or the observer
    // finds nothing (WebKit under a host's CSS zoom). index.html's guard lets pointerup pass.
    const clicked = () => { inView = true; check(); };
    document.addEventListener('visibilitychange', check);
    if (inView) return check();
    addEventListener('resize', observe);
    addEventListener('pointerup', clicked);
    observe();
  });
}

export function dismissSplash(): void {
  const first = document.getElementById('splash');
  if (!first) return;
  if (document.documentElement.classList.contains('no-splash')) return first.remove();
  void whenSeen(first).then((waited) => {
    if (!waited) return settle(first);
    // It stood where no one saw it (an iframe below the fold, a background tab) and the editor
    // is long up: the screen starts over now, its animation from the top, and stands its time.
    const el = first.cloneNode(true) as HTMLElement;
    first.replaceWith(el);
    settle(el, performance.now());
  });
}

function settle(el: HTMLElement, seenAt?: number): void {
  const leave = (painted: number) => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fade = still ? 0 : FADE_MS;
    const at = (from: number, ms: number) => new Promise((r) => setTimeout(r, Math.max(0, from + ms - fade - performance.now())));
    void Promise.all([at(painted, SHOW_MS), Promise.race([Promise.all(held), at(0, LIMIT_MS)]), ...waits]).then(() => {
      if (document.hidden || !fade) return el.remove();
      el.classList.add('gone');
      // A page not being drawn runs no transition; the timer removes it all the same.
      setTimeout(() => el.remove(), fade);
    });
  };
  if (seenAt !== undefined) return leave(seenAt);
  // Two frames on, the editor has painted. Where no frame comes and nothing was painted yet
  // though the page counts as seen, it counts from the navigation.
  let started = false;
  const go = (framed: boolean) => {
    if (started) return;
    started = true;
    const painted = performance.getEntriesByName('first-contentful-paint')[0];
    if (!framed && !painted) return void leave(0);
    // Should the editor be up before the first paint, the time counts from that paint, not
    // from the editor's frames, unless none has come by LIMIT_MS.
    if (painted || !PerformanceObserver.supportedEntryTypes?.includes('paint')) return void leave(painted?.startTime ?? 0);
    const fallback = setTimeout(() => { seen.disconnect(); leave(0); }, Math.max(0, LIMIT_MS - performance.now()));
    const seen = new PerformanceObserver((list) => {
      const fcp = list.getEntriesByName('first-contentful-paint')[0];
      if (fcp) { seen.disconnect(); clearTimeout(fallback); leave(fcp.startTime); }
    });
    seen.observe({ type: 'paint', buffered: true });
  };
  requestAnimationFrame(() => requestAnimationFrame(() => go(true)));
  setTimeout(() => go(false), UNSEEN_MS);
}
