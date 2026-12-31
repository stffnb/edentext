// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type * as Y from 'yjs';
import { HF_ZONE_KEYS, type HfSet } from '../storage/headerFooter';
import type { StateStep } from './extensions/stateHistory';

// The sections past the first in the shared map, each under its own id with its place
// (`layout/sections/<uid>`: { at, set }), and its zones as `hf:<uid>:<key>`: a section put in
// or taken out by one client leaves the others' entries alone. The app counts sections
// (`hf:<index>:<key>`); this translates. The first section's zones are `hf:0:<key>`.

export type SectionSet = Partial<HfSet>;
type Placed = { at: number; set: SectionSet };
export const SECTIONS = 'layout/sections';
const ENTRY = `${SECTIONS}/`;

/** A section's id; one without (no app behind it) goes by its index. */
const uidOf = (set: SectionSet | undefined, index: number): string => (index && set?.uid) || String(index);
const uidAt = (sets: SectionSet[], index: number) => uidOf(sets[index - 1], index);
export const zoneEntry = (sets: SectionSet[], id: string): string => {
  const [, i, key] = id.split(':');
  return `hf:${uidAt(sets, +i)}:${key}`;
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The sections the map holds, in order; two put in one place at once go by id. */
export function sectionsIn(side: Y.Map<unknown>): SectionSet[] {
  const all: [string, Placed][] = [];
  for (const [k, v] of side.entries()) if (k.startsWith(ENTRY)) all.push([k, v as Placed]);
  return all.sort(([a, p], [b, q]) => p.at - q.at || (a < b ? -1 : 1)).map(([, p]) => p.set);
}

/** The entries for `sets`: one that stays in order keeps its place in the map. */
export function sectionEntries(sets: SectionSet[], side?: Y.Map<unknown>): Map<string, Placed> {
  const keys = sets.map((s, i) => ENTRY + uidOf(s, i + 1));
  const at = keys.map((k) => (side?.get(k) as Placed | undefined)?.at);
  // The longest run already in order stays; the others are placed between.
  const best: number[][] = [];
  at.forEach((p, i) => {
    if (p === undefined) { best.push([]); return; }
    const before = best.filter((run, j) => run.length && at[j]! < p).sort((a, b) => b.length - a.length)[0] ?? [];
    best.push([...before, i]);
  });
  const stay = new Set(best.sort((a, b) => b.length - a.length)[0]);
  const place: number[] = [];
  for (let i = 0; i < keys.length; i++) {
    if (stay.has(i)) { place.push(at[i]!); continue; }
    let end = i;
    while (end < keys.length && !stay.has(end)) end++;
    const from = place[i - 1] ?? (end < keys.length ? at[end]! - 2 : 0);
    const to = end < keys.length ? at[end]! : from + 2 * (end - i + 1);
    place.push(from + (to - from) / (end - i + 1));
  }
  const fits = place.every((p, i) => !i || p > place[i - 1]);
  return new Map(keys.map((k, i) => [k, { at: fits ? place[i] : i + 1, set: sets[i] }]));
}

const linked = (set: SectionSet | undefined, key: string) => !!set?.[key.startsWith('header') ? 'headerLinked' : 'footerLinked'];
/** What a zone shows: a linked section's is the one before's. */
function shown(side: Y.Map<unknown>, sets: SectionSet[], index: number, key: string): unknown {
  while (index > 0 && linked(sets[index - 1], key)) index--;
  return side.get(`hf:${uidAt(sets, index)}:${key}`);
}

/** The zone entries an edit writes that took the sections from `was` to `now`: those its
 *  steps name, and those of a section put in or no longer linked. */
export function zoneWrites(side: Y.Map<unknown>, was: SectionSet[], now: SectionSet[], steps: StateStep[], pack: (v: unknown) => unknown): Map<string, unknown> {
  const out = new Map<string, unknown>();
  const to = new Map(steps.map((s) => [s.id, s]));
  const before = new Map(was.map((s, i) => [uidOf(s, i + 1), i + 1]));
  for (const s of to.values()) {
    const [, i, key] = s.id.split(':');
    const index = +i;
    if (index > now.length && index <= was.length) continue;
    if (linked(now[index - 1], key)) continue;
    const id = zoneEntry(now, s.id), value = pack(s.to);
    if (!same(side.get(id), value)) out.set(id, value);
  }
  now.forEach((set, k) => {
    const index = k + 1, uid = uidOf(set, index), old = before.get(uid);
    for (const key of HF_ZONE_KEYS) {
      if (to.has(`hf:${index}:${key}`) || linked(set, key)) continue;
      if (old === index && !linked(was[k], key)) continue;
      // No step for it: the zone is what the section at this index showed before.
      const value = shown(side, was, index, key) ?? null;
      if (!same(side.get(`hf:${uid}:${key}`) ?? null, value)) out.set(`hf:${uid}:${key}`, value);
    }
  });
  return out;
}

/** The app's zones an update changed, by the app's id with their value in the map: those of
 *  the entries `keys`, and with `held` (what the app has, by section) each that differs. */
export function zonesFrom(side: Y.Map<unknown>, keys: string[], held: { sets: SectionSet[]; zone: (id: string) => unknown } | null, unpack: (v: unknown) => unknown): Map<string, unknown> {
  const sets = sectionsIn(side), out = new Map<string, unknown>();
  const index = new Map([['0', 0], ...sets.map((s, i): [string, number] => [uidOf(s, i + 1), i + 1])]);
  for (const k of keys) {
    const [kind, uid, key] = k.split(':');
    if (kind !== 'hf') continue;
    // An entry whose section is gone waits for an undo to bring that back.
    const i = index.get(uid) ?? (/^\d+$/.test(uid) ? +uid : null);
    if (i !== null) out.set(`hf:${i}:${key}`, unpack((i <= sets.length ? shown(side, sets, i, key) : side.get(k)) ?? null));
  }
  if (!held) return out;
  const at = new Map(held.sets.map((s, i) => [uidOf(s, i + 1), i + 1]));
  sets.forEach((set, k) => {
    for (const key of HF_ZONE_KEYS) {
      const old = at.get(uidOf(set, k + 1)), id = `hf:${k + 1}:${key}`;
      const value = unpack(shown(side, sets, k + 1, key) ?? null);
      if (!out.has(id) && (old === undefined || !same(held.zone(`hf:${old}:${key}`) ?? null, value))) out.set(id, value);
    }
  });
  return out;
}
