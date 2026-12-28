// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { prefs, onRestored } from './prefs';

// Who is working here, for this browser and not for one document: comments and recorded
// changes carry this name. The author in the document's properties says who wrote a
// file, and on a file from someone else that is them.

const KEY = 'edentext-user-name';

let current = $state(prefs.getItem(KEY) ?? '');

export function userName(): string { return current.trim(); }

// The name a shared session shows for someone without one (a numbered guest), so what
// they record or comment carries the name the others see them under.
let fallback: () => string = () => '';
export function setAuthorFallback(name: () => string): void { fallback = name; }

/** Who comments and recorded changes are by: the user's name, else the session's guest name. */
export function authorName(): string { return userName() || fallback(); }

/** `keep: false` holds the name for this page only, as an embedding host's does. */
export function setUserName(name: string, keep = true): void {
  current = name;
  if (!keep) return;
  if (name.trim()) prefs.setItem(KEY, name);
  else prefs.removeItem(KEY);
}

onRestored(KEY, () => { current = prefs.getItem(KEY) ?? ''; });
