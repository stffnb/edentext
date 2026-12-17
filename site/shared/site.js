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
// Another tab of the site switched.
addEventListener('storage', (e) => {
  if (e.key === KEY && (e.newValue === 'light' || e.newValue === 'dark')) root.dataset.theme = e.newValue;
});
