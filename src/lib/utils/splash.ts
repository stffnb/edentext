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

const held: Promise<unknown>[] = [];

/** Whether the start screen is up, so loading ahead behind it costs the visitor nothing. */
export function splashShown(): boolean {
  return !!document.getElementById('splash') && !document.documentElement.classList.contains('no-splash');
}

/** Keeps the start screen up until `work` settles, LIMIT_MS from the navigation at most. */
export function holdSplash(work: Promise<unknown>): void {
  held.push(work.catch(() => {}));
}

export function dismissSplash(): void {
  const el = document.getElementById('splash');
  if (!el) return;
  if (document.documentElement.classList.contains('no-splash')) return el.remove();
  const leave = (painted: number) => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fade = still ? 0 : FADE_MS;
    const at = (from: number, ms: number) => new Promise((r) => setTimeout(r, Math.max(0, from + ms - fade - performance.now())));
    void Promise.all([at(painted, SHOW_MS), Promise.race([Promise.all(held), at(0, LIMIT_MS)])]).then(() => {
      if (document.hidden || !fade) return el.remove();
      el.classList.add('gone');
      // A page not being drawn runs no transition; the timer removes it all the same.
      setTimeout(() => el.remove(), fade);
    });
  };
  // Two frames on, the editor has painted. Where no frame comes and nothing was painted yet
  // (a background tab, an iframe below the fold) it counts from the navigation and goes
  // unseen, so no one scrolling there later meets a fresh one over a ready editor.
  let started = false;
  const go = (framed: boolean) => {
    if (started) return;
    started = true;
    const painted = performance.getEntriesByName('first-contentful-paint')[0];
    if (!framed && !painted) return void leave(0);
    // WebKit runs the app while the stylesheet still holds back the first paint: the time
    // counts from that paint, not from the editor's frames, unless none has come by LIMIT_MS.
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
