// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Pages whose footer grows with the heading at their foot, which then has no room there: whatever
// layouts they start from, in step or not, they settle with no page asking for more than it has.
import { describe, expect, it } from 'vitest';
import { ReachHold, type Reach } from '../../src/lib/components/reachHold';

const LOW: Reach = [76, 76], TALL: Reach = [76, 158];
const given = (own: readonly Reach[], hold: ReachHold) => own.map((r, i): Reach => {
  const held = hold.pages.get(i + 1);
  return held ? [Math.max(r[0], held[0]), Math.max(r[1], held[1])] : r;
});
// On the pages of `circles` a low footer lets the heading in, whose title makes it tall.
const answer = (room: readonly Reach[], circles: number[]) => room.map((r, i) => (circles.includes(i + 1) && r[1] === LOW[1] ? TALL : LOW));

describe('pages that answer their own footer', () => {
  it.each([[[2]], [[2, 5]], [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]]])('settle with room for it (%j)', (circles) => {
    for (const tall of [[], [2], circles.filter((_, i) => i % 2)]) {
      const hold = new ReachHold();
      let own: readonly Reach[] = Array.from({ length: 12 }, (_, i) => (tall.includes(i + 1) ? TALL : LOW));
      let passes = 0, room = given(own, hold);
      for (let before = ''; before !== room.join('|') && passes < 40; passes++) {
        before = room.join('|');
        own = answer(room, circles);
        hold.meet(own, 0);
        room = given(own, hold);
      }
      expect(passes).toBeLessThan(40);
      expect(answer(room, circles).every((r, i) => r[1] <= room[i][1])).toBe(true);
      expect([...hold.pages.keys()].sort((a, b) => a - b)).toEqual(circles);
    }
  });

  it('holds nothing for a layout that comes back with an edit, and lets go once no heading waits', () => {
    const hold = new ReachHold(), low = [LOW, LOW], tall = [TALL, LOW];
    expect([hold.meet(low, 1), hold.meet(tall, 1), hold.meet(low, 2)]).toEqual([false, false, false]);
    expect([hold.meet(tall, 2), hold.meet(low, 2)]).toEqual([false, true]);
    expect(hold.check(2, low, () => 'title')).toBe(false);
    expect(hold.check(3, low, () => 'title')).toBe(false);
    expect(hold.check(4, low, () => null)).toBe(true);
    expect(hold.pages.size).toBe(0);
  });
});
