// Copyright © 2026 Steffen Becker. The theme switch of the edentext.app pages. Each page's
// head script applies the stored choice before the first paint; this keeps it for the next.
const KEY = 'edentext-site-theme';
const root = document.documentElement;
for (const button of document.querySelectorAll('.theme')) {
  button.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem(KEY, root.dataset.theme);
    } catch {}
  });
}
// A section below the fold rises in when it is reached; the editor's frame stays untouched.
if (!matchMedia('(prefers-reduced-motion: reduce)').matches && 'IntersectionObserver' in window) {
  const seen = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('in');
      seen.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px -8% 0px' });
  for (const el of document.querySelectorAll('main section:not(.demo-sec) > .wrap')) {
    if (el.getBoundingClientRect().top < innerHeight) continue;
    el.classList.add('rise');
    seen.observe(el);
  }
}
// Another tab of the site switched.
addEventListener('storage', (e) => {
  if (e.key === KEY && (e.newValue === 'light' || e.newValue === 'dark')) root.dataset.theme = e.newValue;
});
