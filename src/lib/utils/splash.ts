// The start screen index.html paints before the bundle loads (#splash). Called once the
// editor has painted its first page: from then on input passes through it, and it goes
// once it has stood HOLD_MS past the first paint, fading out unless motion is reduced.
const HOLD_MS = 300;
const FADE_MS = 200;

export function dismissSplash(): void {
  const el = document.getElementById('splash');
  if (!el) return;
  if (document.documentElement.classList.contains('no-splash')) return el.remove();
  el.classList.add('ready');
  const painted = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0;
  setTimeout(() => {
    if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return el.remove();
    el.classList.add('gone');
    // A background tab runs no transition; the timer removes it all the same.
    setTimeout(() => el.remove(), FADE_MS + 50);
  }, Math.max(0, painted + HOLD_MS - performance.now()));
}
