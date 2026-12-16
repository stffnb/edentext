// AGPL-3.0-only with an additional term under section 7(b): see NOTICE.md.
// `?embed=1`: the app runs inside another application's iframe, which owns the file.
// A module of its own, since docScope.ts reads it while the import graph is walked.
export const embedded = (() => {
  try { return new URLSearchParams(location.search).has('embed'); } catch { return false; }
})();

// `#collab=<key>` or `#view=<keys>`: this tab joins a shared session (`collab/key.ts`), as
// `collab=…`/`view=…`. It keeps no copy of its own, like an embedded editor.
export const collabKey = (() => {
  try { return /(?:^#|&)((?:collab|view)=[^&]*)/.exec(location.hash)?.[1] ?? null; } catch { return null; }
})();
