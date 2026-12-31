// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { expect, it } from 'vitest';
import { Mapping, StepMap } from '@tiptap/pm/transform';
import '../../src/lib/editor/longMapping';

// A position mapped through many maps ends where asking each map in turn takes it, with the
// same word on whether its surroundings were deleted; so do a part and the inverse.
const SIZE = 400;
let seed = 7;
const upTo = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % (n + 1); };

function edits(kind: string, count: number): Mapping {
  const m = new Mapping();
  let size = SIZE;
  for (let i = 0; i < count; i++) {
    const ranges: number[] = [];
    // One map may change several places, some of them side by side.
    for (let at = kind === 'backwards' ? Math.max(0, size - 5 * (i + 1)) : upTo(size), n = upTo(3); n >= 0 && at <= size; n--) {
      const old = Math.min(upTo(4), size - at);
      ranges.push(at, old, upTo(4));
      at += old + upTo(2);
      if (kind === 'backwards') break;
    }
    // A mark's map is empty.
    const map = new StepMap(upTo(4) ? ranges : []);
    map.forEach((from, to, start, end) => { size += end - start - (to - from); });
    m.appendMap(map);
  }
  return m;
}

const inTurn = (m: Mapping, pos: number, assoc: number) => {
  let before = false, after = false, across = false, deleted = false;
  for (const map of m.maps.slice(m.from, m.to)) {
    const r = map.mapResult(pos, assoc);
    pos = r.pos; deleted ||= r.deleted; before ||= r.deletedBefore; after ||= r.deletedAfter; across ||= r.deletedAcross;
  }
  return { pos, deleted, before, after, across };
};
const atOnce = (m: Mapping, pos: number, assoc: number) => {
  const r = m.mapResult(pos, assoc);
  expect(m.map(pos, assoc)).toBe(r.pos);
  return { pos: r.pos, deleted: r.deleted, before: r.deletedBefore, after: r.deletedAfter, across: r.deletedAcross };
};

it.each(['anywhere', 'backwards'])('positions through hundreds of edits (%s)', (kind) => {
  for (const count of [65, 100, 300, 517]) {
    const m = edits(kind, count);
    for (const part of [m, m.slice(3), m.slice(count >> 2, count - 1), m.invert()]) {
      for (let pos = 0; pos <= SIZE; pos++) for (const assoc of [-1, 1]) expect(atOnce(part, pos, assoc)).toEqual(inTurn(part, pos, assoc));
    }
    // Maps added after a position was asked for count too.
    m.appendMap(new StepMap([0, 0, 9]));
    expect(atOnce(m, 5, 1)).toEqual(inTurn(m, 5, 1));
  }
});

// Counted, not timed: a map asks once for each of its edges, not once for every position.
it('many positions do not each ask every map', () => {
  const m = edits('backwards', 2048);
  let asked = 0;
  for (const map of m.maps) { const own = map.mapResult.bind(map); if (map !== StepMap.empty) map.mapResult = (p, a) => { asked++; return own(p, a); }; const one = map.map.bind(map); if (map !== StepMap.empty) map.map = (p, a) => { asked++; return one(p, a); }; }
  for (let i = 0; i < 2048; i++) m.slice(i).map(i % SIZE);
  expect(asked).toBeLessThan(2048 * 80);
});
