// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What was copied or cut, newest first, for the clipboard pane. In this tab's memory only,
// unless the user keeps it (off by default: copied text can be private): then the items are
// in IndexedDB too (clipStore.ts) and every tab shows the same ones. A tab writes an item
// once, when it is copied or keeping starts, so none comes back that another tab deleted.

import { embedded } from '../embed/mode';
import { CLIP_LIMITS, clipId, clipSize, clipTime, dropClips, markKeeping, putClips, readClips, type StoredClip } from './clipStore';
import { loadRetention, volatile } from './docScope';
import { IDB_SRC } from './imageStore';
import { prefKey, prefs } from './prefs';

export type ClipKind = 'text' | 'picture' | 'table' | 'mixed';
export type ClipItem = StoredClip & {
  // `html` is the editor's own clipboard HTML (with its slice data), pasted as a paste of it would be.
  kind: ClipKind;
  /** The first picture's `data:` address, for a thumbnail. */
  thumb: string | null;
  /** Never stored: from a protected document, too large, or naming a picture stored elsewhere. */
  tabOnly: boolean;
};

// '1' = kept; 'clear' = switched off, with the stored items still to be deleted.
const KEEP_KEY = 'edentext-clipboard-keep';
/** Whether keeping is offered: not where the app stores nothing (embedded, a joined session, documents off). */
export const clipsKeepable = !volatile && typeof indexedDB !== 'undefined';

let items = $state.raw<ClipItem[]>([]);
let keep = $state(false);
let trouble = $state<'store' | 'delete' | null>(null);
// The items that are or were stored: another tab may have deleted them since.
const shared = new Set<string>();

export const clipboardHistory = (): ClipItem[] => items;
export const keepClips = (): boolean => keep;
/** What the browser's storage refused last: keeping an item, or deleting one. */
export const clipTrouble = (): 'store' | 'delete' | null => trouble;

function kindOf(html: string, text: string): ClipKind {
  if (/<table[\s>]/i.test(html)) return 'table';
  if (/<img[\s>]/i.test(html)) return text.trim() ? 'mixed' : 'picture';
  return 'text';
}
function itemOf({ id, html, text }: StoredClip, tabOnly = false): ClipItem {
  const thumb = /<img[^>]*\ssrc="(data:image\/[^"]+)"/i.exec(html)?.[1] ?? null;
  return { id, html, text, kind: kindOf(html, text), thumb, tabOnly };
}

const channel = clipsKeepable && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(prefKey('edentext-clipboard')) : null;
type News = 'on' | 'off' | { added: string[]; gone: string[] };
const tell = (news: News) => channel?.postMessage(news);

// One thing at a time, in the order asked for; a refusal is shown, never thrown.
let queue: Promise<void> = Promise.resolve();
function inTurn(what: 'store' | 'delete', run: () => Promise<void>, undo?: () => void): Promise<void> {
  return (queue = queue.then(run).catch((err) => {
    console.warn('[clipboard history]', err);
    trouble = what;
    undo?.();
  }));
}

/** Resolves once everything asked for so far is stored or refused. */
export const clipsSettled = (): Promise<void> => queue;

// The items and `more` as one list; returns the ids left out as an older copy of the same.
function merge(more: ClipItem[]): string[] {
  const twice: string[] = [];
  const seen = new Map<string, ClipItem>();
  const byId = new Map([...items, ...more].map((i) => [i.id, i]));
  for (const i of [...byId.values()].sort((a, b) => (a.id < b.id ? 1 : -1))) {
    const said = `${i.html}\n${i.text}`;
    if (seen.has(said)) twice.push(i.id);
    else seen.set(said, i);
  }
  items = [...seen.values()].slice(0, CLIP_LIMITS.count);
  return twice;
}

// Within a turn: adds what is still listed and may be stored, and deletes `gone`.
async function put(add: ClipItem[], gone: string[] = []): Promise<void> {
  add = add.filter((i) => !i.tabOnly && items.some((x) => x.id === i.id));
  if (!keep || !(add.length || gone.length)) return;
  if (!await putClips(add, gone)) { keep = false; return; }
  for (const i of add) shared.add(i.id);
  tell({ added: add.map((i) => i.id), gone });
  if (trouble === 'store') trouble = null;
}

// Within a turn: shows the stored items beside this tab's own and stores those not stored
// yet; one that was is left out unless `all`, as another tab may have deleted it.
async function load(all = false): Promise<void> {
  const stored = await readClips();
  if (!stored) { keep = false; return; }
  const there = new Set(stored.map((c) => c.id));
  const own = items.filter((i) => !there.has(i.id) && (all || !shared.has(i.id)));
  for (const id of there) shared.add(id);
  await put([], merge(stored.map((c) => itemOf(c))).filter((id) => there.has(id)));
  // One by one, the newest first: a storage that fills up takes as many as fit.
  for (const i of own) await put([i]);
}

/** Adds a copy at the top; the same copy again moves up instead of standing twice. */
export function recordClip(html: string, text: string, tabOnly = false): void {
  if (!html && !text.trim()) return;
  const size = clipSize({ html, text });
  // Above the newest whatever the clock says.
  const at = Math.max(Date.now(), items[0] ? clipTime(items[0].id) + 1 : 0);
  const item = itemOf({ id: clipId(at, size), html, text }, tabOnly || size > CLIP_LIMITS.item || html.includes(`src="${IDB_SRC}`));
  const again = items.filter((i) => i.html === html && i.text === text).map((i) => i.id);
  items = [item, ...items.filter((i) => !again.includes(i.id))].slice(0, CLIP_LIMITS.count);
  if (keep) void inTurn('store', () => put([item], again));
}

export function removeClip(id: string): void {
  const was = items.filter((i) => i.id === id);
  items = items.filter((i) => i.id !== id);
  if (keep) void inTurn('delete', () => put([], [id]).then(deleted), () => merge(was));
}

export function clearClips(): void {
  const was = items;
  items = [];
  if (!keep) return;
  void inTurn('delete', async () => {
    if (!keep) return;
    const gone = await dropClips();
    tell({ added: [], gone: [...new Set([...gone, ...was.map((i) => i.id)])] });
    deleted();
  }, () => merge(was));
}
const deleted = () => { if (trouble === 'delete') trouble = null; };

/** Keeps the history in this browser from now on, what is listed included; or stops in every
 *  tab and deletes what is stored, while each tab goes on listing what it has. */
export function setKeepClips(on: boolean): void {
  if (on === keep || (on && !clipsKeepable)) return;
  keep = on;
  trouble = null;
  if (!on) { stop(); return; }
  void inTurn('store', async () => {
    if (!keep) return;
    try {
      await markKeeping();
      prefs.setItem(KEEP_KEY, '1');
    } catch (err) {
      keep = false;
      throw err;
    }
    tell('on');
    await load(true);
  });
}

function stop(): void {
  // Left standing until the items are deleted, so the next start finishes what fails now.
  try { prefs.setItem(KEEP_KEY, 'clear'); } catch { /* the items go all the same */ }
  tell('off');
  void inTurn('delete', async () => {
    await dropClips(true);
    if (prefs.getItem(KEEP_KEY) === 'clear') prefs.removeItem(KEEP_KEY);
  });
}

if (channel) {
  // Node's keeps a process alive for a listening channel.
  (channel as unknown as { unref?: () => void }).unref?.();
  channel.onmessage = ({ data }: MessageEvent<News>) => {
    if (data === 'off') keep = false;
    else if (data === 'on') { keep = true; void inTurn('store', () => load()); }
    else void inTurn('store', async () => {
      if (!keep) return;
      items = items.filter((i) => !data.gone.includes(i.id));
      const added = data.added.length ? await readClips(data.added) ?? [] : [];
      for (const c of added) shared.add(c.id);
      merge(added.map((c) => itemOf(c)));
    });
  };
}

function start(): void {
  let kept: string | null = null, off = false;
  try { kept = prefs.getItem(KEEP_KEY); off = !embedded && loadRetention() === 'none'; } catch { /* blocked: nothing is kept */ }
  // Documents switched off since: the copied text goes with them.
  if (kept === 'clear' || (kept && off)) stop();
  else if (kept === '1' && clipsKeepable) { keep = true; void inTurn('store', () => load()); }
}
start();
