// AGPL-3.0-only with additional terms under section 7: see NOTICE.md.
// `?embed=1`: the app runs inside another application's iframe, which owns the file.
// A module of its own, since docScope.ts reads it while the import graph is walked.
const query = (() => {
  try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); }
})();
export const embedded = query.has('embed');

// What embed.js puts in the frame's address beside `embed`, so the start screen and the first
// frame have it before `init` (index.html's head script reads the same): the host's theme and
// language, and `awaitLoad`, a first document on its way that the start screen waits for.
export const hostStart = {
  theme: embedded ? query.get('theme') : null,
  locale: embedded ? query.get('locale') : null,
  awaitLoad: embedded && query.has('awaitLoad'),
};

// `#collab=<key>` or `#view=<keys>`: this tab joins a shared session (`collab/key.ts`), as
// `collab=…`/`view=…`. It keeps no copy of its own, like an embedded editor.
export const collabKey = (() => {
  try { return /(?:^#|&)((?:collab|view)=[^&]*)/.exec(location.hash)?.[1] ?? null; } catch { return null; }
})();
