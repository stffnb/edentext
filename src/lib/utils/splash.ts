// The start screen index.html paints before the bundle loads (#splash), called once the
// editor has painted: it stands SHOW_MS from its first paint, fade included, or until now
// if the start was slower. index.html's guard holds back all input until it has left.
const SHOW_MS = 1000;
const FADE_MS = 150;

export function dismissSplash(): void {
  const el = document.getElementById('splash');
  if (!el) return;
  if (document.documentElement.classList.contains('no-splash')) return el.remove();
  const leave = (painted: number) => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fade = still ? 0 : FADE_MS;
    setTimeout(() => {
      if (document.hidden || !fade) return el.remove();
      el.classList.add('gone');
      // A background tab runs no transition; the timer removes it all the same.
      setTimeout(() => el.remove(), fade);
    }, Math.max(0, painted + SHOW_MS - fade - performance.now()));
  };
  // WebKit runs the app while the stylesheet still holds back the first paint: the time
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
