// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Mapping, MapResult, type StepMap } from '@tiptap/pm/transform';

// Mapping a position asks every step's map in turn, and plugins, decorations and links map
// one position or more per step: quadratic, seconds for a Replace All in a long document.
// Runs of maps are therefore joined into one table, in which a position is looked up.

// What a run of maps does to positions from `at` up to the next entry's: `to` onwards, one
// by one (`moves`) or all to `to`; `del` holds MapResult's deletion flags.
type Table = { at: number[]; to: number[]; moves: number[]; del: number[] };
type Raw = { mapResult(pos: number, assoc: number): { pos: number; delInfo: number } };

const RUN = 32;

const empty = (): Table => ({ at: [], to: [], moves: [], del: [] });

function add(t: Table, at: number, to: number, moves: number, del: number) {
  const k = t.at.length - 1;
  if (k >= 0 && t.del[k] === del && t.to[k] + (t.moves[k] ? at - t.at[k] : 0) === to && t.moves[k] === moves) return;
  t.at.push(at); t.to.push(to); t.moves.push(moves); t.del.push(del);
}

// One map's table. The map itself answers for each of its edges and for the inside.
function tableOf(map: StepMap, assoc: number): Table {
  const t = empty();
  const put = (pos: number, moves: number) => {
    const r = (map as unknown as Raw).mapResult(pos, assoc);
    add(t, pos, r.pos, moves, r.delInfo);
  };
  put(0, 1);
  map.forEach((from, to) => {
    if (from > t.at[t.at.length - 1]) put(from, 1);
    if (to > from + 1) put(from + 1, 0);
    if (to > from) put(to, 1);
    put(to + 1, 1);
  });
  return t;
}

function lookup(t: Table, pos: number): number {
  let lo = 0, hi = t.at.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (t.at[mid] <= pos) lo = mid; else hi = mid - 1;
  }
  return lo;
}

// `a`, then `b`.
function join(a: Table, b: Table): Table {
  const t = empty();
  let j = 0;
  for (let i = 0; i < a.at.length; i++) {
    const at = a.at[i], to = a.to[i];
    while (j + 1 < b.at.length && b.at[j + 1] <= to) j++;
    while (j > 0 && b.at[j] > to) j--;
    const through = (k: number, pos: number) => b.to[k] + (b.moves[k] ? pos - b.at[k] : 0);
    add(t, at, through(j, to), a.moves[i] & b.moves[j], a.del[i] | b.del[j]);
    if (!a.moves[i]) continue;
    const end = i + 1 < a.at.length ? to + a.at[i + 1] - at : Infinity;
    while (j + 1 < b.at.length && b.at[j + 1] < end) {
      j++;
      add(t, at + b.at[j] - to, b.to[j], b.moves[j], a.del[i] | b.del[j]);
    }
  }
  return t;
}

// By the array of maps, which only ever grows: the table of each run asked for, `size` maps
// (a power of two) from a multiple of it on.
const tables = new WeakMap<readonly StepMap[], Map<number, Table>>();

function runTable(maps: readonly StepMap[], start: number, size: number, assoc: number): Table {
  if (size === 1) return tableOf(maps[start], assoc);
  const build = () => join(runTable(maps, start, size / 2, assoc), runTable(maps, start + size / 2, size / 2, assoc));
  if (size < RUN) return build();
  let own = tables.get(maps);
  if (!own) tables.set(maps, own = new Map());
  // Runs that start together differ in size, so start and size add up to one of a kind.
  const key = (start * 2 + size) * assoc;
  let t = own.get(key);
  if (!t) own.set(key, t = build());
  return t;
}

function mapLong(m: Mapping, pos: number, side: number): { pos: number; del: number } {
  const assoc = side < 0 ? -1 : 1, maps = m.maps;
  let del = 0, i = m.from;
  while (i < m.to) {
    if (i % RUN || i + RUN > m.to) {
      const r = (maps[i++] as unknown as Raw).mapResult(pos, assoc);
      pos = r.pos; del |= r.delInfo;
      continue;
    }
    let size = RUN;
    while (i % (size * 2) === 0 && i + size * 2 <= m.to) size *= 2;
    const t = runTable(maps, i, size, assoc), k = lookup(t, pos);
    pos = t.to[k] + (t.moves[k] ? pos - t.at[k] : 0);
    del |= t.del[k];
    i += size;
  }
  return { pos, del };
}

const proto = Mapping.prototype, { map, mapResult } = proto;
// Mirrored maps give deleted positions back, which no table knows.
const long = (m: Mapping) => m.to - m.from > 2 * RUN && !(m as unknown as { mirror?: number[] }).mirror;

proto.map = function (this: Mapping, pos, assoc = 1) {
  return long(this) && pos >= 0 ? mapLong(this, pos, assoc).pos : map.call(this, pos, assoc);
};
proto.mapResult = function (this: Mapping, pos, assoc = 1) {
  if (!long(this) || pos < 0) return mapResult.call(this, pos, assoc);
  const r = mapLong(this, pos, assoc);
  return new (MapResult as unknown as new (pos: number, del: number, recover: null) => MapResult)(r.pos, r.del, null);
};
