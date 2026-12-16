// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import { hasFormat, replaceMatches, searchDoc, searchKey, searchMatches, type FormatSpec, type Match, type SearchOptions } from './extensions/searchReplace';
import { StateStep, flushPending } from './extensions/stateHistory';
import { RECORDING } from './extensions/trackChanges';
import { ZONE_SETTLED, bodyEditor, closeZone, liveZone, openZone, zoneNodes } from './zoneReview';
import type { StyleSheet } from '../styles/styleSheet';

// Find & Replace over the whole document: the body first, then each header and footer the
// pages show, in section order, as Word's Find goes on past the main text. A closed zone
// is searched in its stored doc; the open one in its editor. A linked zone is its source's.

export type Hit = { zone: string | null; from: number; to: number };

const found = new WeakMap<PMNode, { key: string; matches: Match[] }>();
function cached(node: PMNode, o: SearchOptions): Match[] {
  const key = JSON.stringify([o.term, o.matchCase, o.wholeWord, o.useRegex, o.format]);
  const hit = found.get(node);
  if (hit?.key === key) return hit.matches;
  const matches = o.term || hasFormat(o.format) ? searchDoc(node, o) : [];
  found.set(node, { key, matches });
  return matches;
}

/** The zones searched, each once, with its matches; `live` is the open zone's editor. */
function zoneMatches(o: SearchOptions, live: Editor | null): { id: string; matches: readonly Match[] }[] {
  const open = live ? liveZone() : null;
  return zoneNodes().filter((z) => !z.linked).map(({ id, node }) => ({
    id,
    matches: id === open && live ? searchMatches(live.state).matches as Match[] : cached(node, o),
  }));
}

/** Every match in reading order: the body's (from its plugin), then the zones'. */
export function allHits(o: SearchOptions, body: Editor | null, live: Editor | null): Hit[] {
  const out: Hit[] = body ? searchMatches(body.state).matches.map((m) => ({ zone: null, from: m.from, to: m.to })) : [];
  // In selection keeps to the editor it was set in.
  if (o.inSelection) return live ? searchMatches(live.state).matches.map((m) => ({ zone: liveZone(), from: m.from, to: m.to })) : out;
  for (const z of zoneMatches(o, live)) for (const m of z.matches) out.push({ zone: z.id, from: m.from, to: m.to });
  return out;
}

const zoneRank = (zones: (string | null)[], zone: string | null) => zones.indexOf(zone);

/** The hit after (or before) the active editor's selection, wrapping round the document. */
export function nextHit(hits: Hit[], zone: string | null, from: number, to: number, dir: 1 | -1): number {
  if (!hits.length) return -1;
  const zones = [null, ...new Set(hits.map((h) => h.zone).filter((z) => z !== null))];
  const here = zoneRank(zones, zone);
  const cmp = (h: Hit) => (zoneRank(zones, h.zone) - here) || (h.from - from);
  const on = hits.findIndex((h) => h.zone === zone && h.from === from && h.to === to);
  if (on >= 0) return (on + dir + hits.length) % hits.length;
  if (dir === 1) { const i = hits.findIndex((h) => cmp(h) >= 0); return i < 0 ? 0 : i; }
  for (let i = hits.length - 1; i >= 0; i--) if (cmp(hits[i]) < 0) return i;
  return hits.length - 1;
}

/** The index among `hits` of the active editor's current match, or -1. */
export function currentHit(hits: Hit[], active: Editor | null): number {
  const body = bodyEditor();
  if (!active) return -1;
  const zone = body && active !== body ? liveZone() : null;
  const s = searchMatches(active.state);
  const m = s.matches[s.current];
  return m ? hits.findIndex((h) => h.zone === zone && h.from === m.from && h.to === m.to) : -1;
}

/** The options the body was last searched with (the find bar sets them on every editor). */
export function searchOptionsOf(editor: Editor): SearchOptions | null {
  const s = searchKey.getState(editor.state);
  return s && (s.term || hasFormat(s.format)) ? { term: s.term, matchCase: s.matchCase, wholeWord: s.wholeWord, useRegex: s.useRegex, format: s.format, inSelection: s.inSelection } : null;
}

/**
 * Selects the next or previous match across body and zones, opening or leaving a zone
 * for it. Calls `done` once the match is selected (a zone opens a tick later).
 */
export function stepSearch(active: Editor, dir: 1 | -1, done?: () => void): boolean {
  const body = bodyEditor() ?? active;
  const o = searchOptionsOf(active) ?? searchOptionsOf(body);
  if (!o) return false;
  const live = active !== body ? active : null;
  const zone = live ? liveZone() : null;
  const hits = allHits(o, body, live);
  const { from, to } = active.state.selection;
  const i = nextHit(hits, zone, from, to, dir);
  if (i < 0) return false;
  goToHit(hits[i], body, live, zone, o, done);
  return true;
}

/** Selects one hit where it is. */
export function goToHit(hit: Hit, body: Editor, live: Editor | null, zone: string | null, o: SearchOptions, done?: () => void): void {
  const select = (ed: Editor, then = done) => {
    if (ed.isDestroyed) return;
    const at = searchMatches(ed.state).matches.findIndex((m) => m.from === hit.from && m.to === hit.to);
    if (at >= 0) ed.commands.goToMatch(at);
    then?.();
  };
  if (hit.zone === zone) { select(live ?? body); return; }
  if (hit.zone === null) { closeZone(() => select(body)); return; }
  openZone(hit.zone, (ed) => {
    ed.commands.setSearch({ ...o, inSelection: false });
    select(ed, undefined);
    // A zone just opened takes the focus a frame later, its caret at the end: the match
    // is selected again after that, and `done` may take the focus back.
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(() => select(ed)));
    else done?.();
  });
}

/**
 * Replace All in every closed and open zone, as one body step: each zone's doc replaced
 * through a `StateStep`, which the open zone's editor takes back (`ZONE_SETTLED`).
 * Recorded as `author`'s when given. Returns how many matches were replaced.
 */
export function replaceInZones(o: SearchOptions, text: string, format: FormatSpec | undefined, sheet: StyleSheet, author?: string, append = false): number {
  const body = bodyEditor();
  if (!body || body.isDestroyed || o.inSelection) return 0;
  flushPending();
  const tr = body.state.tr;
  let count = 0;
  for (const { id, doc, node, linked } of zoneNodes()) {
    if (linked) continue;
    const matches = cached(node, o);
    if (!matches.length) continue;
    const ztr = EditorState.create({ doc: node }).tr;
    replaceMatches(ztr, node, matches, text, o.useRegex, format, sheet, author);
    tr.step(new StateStep(id, doc, ztr.doc.toJSON()));
    count += matches.length;
  }
  if (!count) return 0;
  // Joined to the body's Replace All just before it, so one undo takes back both.
  if (append) tr.setMeta('appendedTransaction', tr);
  body.view.dispatch(tr.setMeta(RECORDING, true).setMeta(ZONE_SETTLED, true));
  return count;
}
