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
  const leave = (painted: number) => setTimeout(() => {
    if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return el.remove();
    el.classList.add('gone');
    // A background tab runs no transition; the timer removes it all the same.
    setTimeout(() => el.remove(), FADE_MS + 50);
  }, Math.max(0, painted + HOLD_MS - performance.now()));
  // WebKit runs the app while the stylesheet still holds back the first paint: the hold
  // counts from that paint, not from the editor's frames.
  // An engine that never reports the paint lets it go a few seconds on.
  if (!PerformanceObserver.supportedEntryTypes?.includes('paint')) return void leave(0);
  const fallback = setTimeout(() => { seen.disconnect(); leave(0); }, 3000);
  const seen = new PerformanceObserver((list) => {
    const fcp = list.getEntriesByName('first-contentful-paint')[0];
    if (fcp) { seen.disconnect(); clearTimeout(fallback); leave(fcp.startTime); }
  });
  seen.observe({ type: 'paint', buffered: true });
}
