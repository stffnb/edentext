// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { linesAround, MIN_SIDE, type Hole, type LineBox, type LineWords } from '../../src/lib/editor/extensions/wrapBothSides';

// Forty words of 30px with 5px spaces, 20px high, in a column of 600px.
const WIDE = 30, HIGH = 20;
const words = (over: Partial<LineWords> = {}): LineWords => {
  const n = 40, each = <T>(v: T) => Array<T>(n).fill(v);
  return { start: each(0).map((_, i) => i * 35), end: each(0).map((_, i) => i * 35 + WIDE), blanks: each(1), inner: each(0), ends: each(false), rise: each(HIGH - 5), drop: each(5), ...over };
};
const box = (align: LineBox['align'] = 'left'): LineBox => ({ left: 0, right: 600, first: 0, top: 0, align, slack: 0.5 });
const middle: Hole = { left: 220, right: 380, top: 30, bottom: 75 };
const second: Hole = { left: 150, right: 260, top: 65, bottom: 110 };

const cases: [string, LineWords, LineBox, Hole[]][] = [
  ['left', words(), box(), [middle]],
  ['justified', words(), box('justify'), [middle]],
  ['justified with non-breaking spaces', words({ inner: Array(40).fill(1) }), box('justify'), [middle]],
  ['centred', words(), box('center'), [middle]],
  ['right', words(), box('right'), [middle]],
  ['two frames', words(), box('justify'), [middle, second]],
  ['a tall word', words({ rise: Array.from({ length: 40 }, (_, i) => (i === 3 ? 40 : HIGH - 5)) }), box(), [middle]],
  // It fits in the line above the frame until that line, as tall as it, reaches the frame.
  ['a tall word the frame sends to the next line', words({ rise: Array.from({ length: 40 }, (_, i) => (i === 12 ? 40 : HIGH - 5)) }), box('justify'), [{ ...middle, top: 45, bottom: 90 }]],
  ['a small drop beside a small rise', words({ rise: Array.from({ length: 40 }, (_, i) => (i % 2 ? 12 : 15)), drop: Array.from({ length: 40 }, (_, i) => (i % 2 ? 8 : 5)) }), box('justify'), [middle]],
  ['a manual break', words({ ends: Array.from({ length: 40 }, (_, i) => i === 19) }), box('justify'), [middle]],
];

describe('lines beside a frame with text on both sides', () => {
  it.each(cases)('%s: every word once and in order, none on the frame, both sides taken', (_name, w, b, holes) => {
    const set = linesAround(w, b, holes)!;
    expect(set.beside).toBe(true);
    // The pieces follow on each other from the first word to the last one set.
    expect(set.pieces.flatMap((p) => Array.from({ length: p.to - p.from + 1 }, (_, i) => p.from + i)))
      .toEqual(Array.from({ length: set.done }, (_, i) => i));
    const lines = new Map<number, typeof set.pieces>();
    for (const p of set.pieces) lines.set(p.line, [...(lines.get(p.line) ?? []), p]);
    let y = b.top, split = 0;
    for (const pieces of lines.values()) {
      const [rise, drop] = [w.rise, w.drop].map((v) => Math.max(...pieces.flatMap((p) => v.slice(p.from, p.to + 1)))), high = rise + drop;
      let after = b.left;
      for (const p of pieces) {
        const spaces = w.blanks.slice(p.from, p.to).reduce((a, n) => a + n, 0) + w.inner.slice(p.from, p.to + 1).reduce((a, n) => a + n, 0);
        const right = p.x + w.end[p.to] - w.start[p.from] + p.stretch * spaces;
        expect(p.x).toBeGreaterThanOrEqual(after);
        expect(right).toBeLessThanOrEqual(b.right);
        for (const h of holes) if (h.top < y + high - 0.5 && h.bottom > y + 0.5) expect(right <= h.left || p.x >= h.right).toBe(true);
        if (w.ends.slice(p.from, p.to).includes(true)) throw new Error('a piece runs over a manual break');
        after = right;
      }
      if (pieces.length > 1) split++;
      y += high;
    }
    expect(split).toBeGreaterThan(0);
    expect(set.bottom).toBe(y);
  });

  it('leaves a side under the minimum empty, and gives up where a word fits on neither', () => {
    const narrow = linesAround(words(), box(), [{ ...middle, left: MIN_SIDE - 1 }])!;
    expect(narrow.pieces.filter((p) => p.line === 1).map((p) => p.x)).toEqual([middle.right]);
    const long = words();
    for (let i = 17; i < 40; i++) { long.end[i] += 250; if (i > 17) long.start[i] += 250; }
    expect(linesAround(long, box(), [middle])).toBeNull();
  });
});
