// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The source library as a reactive singleton (like autoText.svelte.ts): Manage Sources
// lists, imports into and deletes from it.

import type { BibSource } from '../editor/extensions/bibliographyEntry';
import { onRestored } from './prefs';
import { loadSourceLibrary, mergeSources, saveSourceLibrary } from './sourceLibrary';

let current = $state<BibSource[]>(loadSourceLibrary());

export function librarySources(): BibSource[] {
  return current;
}

function set(next: BibSource[]): void {
  current = next;
  saveSourceLibrary(current);
}

/** Records merged in (see `mergeSources`); returns how many were new. */
export function importToLibrary(incoming: BibSource[]): number {
  const { list, added } = mergeSources(current, incoming);
  set(list);
  return added;
}

/** Saved under `previous` (or added where it is null or gone), keeping its place in the list. */
export function putLibrarySource(source: BibSource, previous: string | null = null): void {
  const at = current.findIndex((s) => s.identifier === (previous ?? source.identifier));
  const rest = current.filter((s, i) => i !== at && s.identifier !== source.identifier);
  if (at < 0) set([...rest, source]);
  else set([...rest.slice(0, at), source, ...rest.slice(at)]);
}

export function removeLibrarySource(identifier: string): void {
  set(current.filter((s) => s.identifier !== identifier));
}

onRestored('edentext-source-library', () => { current = loadSourceLibrary(); });
