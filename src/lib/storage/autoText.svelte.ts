// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The AutoText library as a reactive singleton: F3 and the menus read it at once, every change
// is stored first and shown then, so what is listed is what is kept. Another tab's changes come
// over a channel by id. Without a database the entries stay in the localStorage list.

import {
  AUTOTEXT_KEY, addRecords, deleteRecords, patchRecords, readListed, readRecords, readRecordsOf, sortEntries, takeOverListed, writeListed,
  type AutoTextDraft, type AutoTextEntry,
} from './autoText';
import { prefKey } from './prefs';

let current = $state.raw<AutoTextEntry[]>(sortEntries(readListed() ?? []));
// The entries that live in the localStorage list, and whether there is a database at all.
let listed = $state.raw<ReadonlySet<string>>(new Set(current.map((e) => e.id)));
let database = $state(typeof indexedDB !== 'undefined');

export const autoTextEntries = (): AutoTextEntry[] => current;
/** Whether entries are kept where only a few have room, the database being blocked or full. */
export const autoTextLimited = (): boolean => !database || listed.size > 0;

const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(prefKey(AUTOTEXT_KEY));
const tell = (ids: string[]) => { if (ids.length) channel?.postMessage(ids); };

// One thing at a time: a load never puts back what a change behind it took out.
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run);
  queue = next.catch(() => {});
  return next;
}

async function load(): Promise<void> {
  let records: AutoTextEntry[] = [];
  let moved = false;
  if (typeof indexedDB !== 'undefined') {
    // A list that cannot be moved (a full storage) stays where it is, and usable.
    try { moved = await takeOverListed(); } catch { /* shown from the list below */ }
    try {
      records = await readRecords();
      database = true;
    } catch { database = false; }
  }
  const known = new Set(records.map((e) => e.id));
  const rest = (readListed() ?? []).filter((e) => !known.has(e.id));
  listed = new Set(rest.map((e) => e.id));
  current = sortEntries([...records, ...rest]);
  if (moved) tell([...known]);
}
const loaded = inTurn(load);
/** Resolves once the stored entries are in. */
export const autoTextLoaded = (): Promise<void> => loaded;

// What stands under `ids` now, in place of what stood there.
function show(ids: string[], entries: AutoTextEntry[]): void {
  const gone = new Set(ids);
  current = sortEntries([...current.filter((e) => !gone.has(e.id)), ...entries]);
}
function writeList(ids: string[], entries: AutoTextEntry[]): void {
  const gone = new Set(ids);
  const next = [...current.filter((e) => listed.has(e.id) && !gone.has(e.id)), ...entries];
  writeListed(next);
  listed = new Set(next.map((e) => e.id));
}

// Stored, then shown; false with nothing changed where the storage refuses.
function change(run: () => Promise<{ ids: string[]; entries: AutoTextEntry[] }>): Promise<boolean> {
  return inTurn(async () => {
    try {
      const { ids, entries } = await run();
      show(ids, entries);
      tell(ids);
      return true;
    } catch (err) {
      console.warn('[autotext] not stored:', err);
      return false;
    }
  });
}

let seq = 0;
const newId = () => `e${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** Adds entries, all or none; the caller has seen to their names (`autoTextClash`). */
export function addAutoText(drafts: AutoTextDraft[]): Promise<boolean> {
  const entries: AutoTextEntry[] = drafts.map((d) => ({ ...d, id: newId() }));
  const ids = entries.map((e) => e.id);
  return change(async () => {
    if (database) await addRecords(entries);
    else writeList([], entries);
    return { ids, entries };
  });
}

/** Changes what `patch` names in the entries of these ids. */
export function updateAutoText(ids: string[], patch: Partial<AutoTextDraft>): Promise<boolean> {
  return change(async () => {
    const own = current.filter((e) => ids.includes(e.id));
    const inList = own.filter((e) => listed.has(e.id)).map((e) => ({ ...e, ...patch }));
    const stored = own.filter((e) => !listed.has(e.id));
    if (stored.length) await patchRecords(stored, patch);
    if (inList.length) writeList(inList.map((e) => e.id), inList);
    return { ids, entries: [...inList, ...(stored.length ? await readRecordsOf(stored.map((e) => e.id)) : [])] };
  });
}

export function removeAutoText(ids: string[]): Promise<boolean> {
  return change(async () => {
    const inList = ids.filter((id) => listed.has(id));
    const stored = ids.filter((id) => !listed.has(id));
    if (stored.length) await deleteRecords(stored);
    if (inList.length) writeList(inList, []);
    return { ids, entries: [] };
  });
}

if (channel) {
  // Node's keeps a process alive for a listening channel.
  (channel as unknown as { unref?: () => void }).unref?.();
  channel.onmessage = (e: MessageEvent<string[]>) => void inTurn(async () => {
    try { show(e.data, await readRecordsOf(e.data)); } catch { /* read again at the next start */ }
  });
}
// The localStorage list changed in another tab: one without a database, or an earlier version's.
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === prefKey(AUTOTEXT_KEY)) void inTurn(load); });
