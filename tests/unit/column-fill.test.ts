// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The balanced end of a columns section (columnFill.ts): lines per column as LibreOffice
// gives them, the text-flow rules yielding only where a full column could not keep them.
import { describe, expect, it } from 'vitest';
import { balanceColumns, fillColumns, type FillBlock } from '../../src/lib/editor/extensions/columnFill';

// '3' is three lines, '1k' kept with the next, 't' its lines together, 'o' no widow control.
const blocks = (spec: string): FillBlock[] => spec.split(' ').map((b) => ({
  units: Array(parseInt(b)).fill(10), marginTop: 0, widow: !b.includes('o'),
  keepLines: b.includes('t'), keepNext: b.includes('k'), breakBefore: false,
}));
const lines = (spec: string, count: number, page = 50) => balanceColumns(blocks(spec), count, page * 10)?.heights.map((h) => h / 10).join('|');

describe('balanced columns', () => {
  it.each([
    [2, '2', '2'], [2, '3', '3'], [2, '4', '2|2'], [2, '5', '3|2'], [3, '2', '2'], [3, '4', '2|2'], [3, '5', '2|1|2'], [3, '7', '3|2|2'],
    [2, '2o', '1|1'], [2, '3o', '2|1'], [3, '3o', '1|1|1'], [2, '3 1', '3|1'], [3, '1 3', '1|3'], [3, '2 3', '2|3'],
    [2, '2t', '2'], [2, '4t 4t', '4|4'], [2, '1 4t 1', '5|1'],
    [2, '1k 1', '2'], [2, '1k 2', '3'], [2, '1k 3', '4'], [2, '1k 4', '3|2'], [2, '1k 1k 2', '4'], [2, '1k 4t', '5'], [3, '1k 3', '4'], [2, '2 1k 2', '2|3'],
  ])('%i columns of %s', (count, spec, want) => expect(lines(spec, count)).toBe(want));

  it('parts what no column of the page holds', () => {
    expect(lines('60t', 2)).toBe('30|30');
    expect(lines('70', 2)).toBe('35|35');
    expect(lines('1k 1k 60 3', 2)).toBe('33|32');
  });

  it('moves a whole run of kept blocks on, not its last alone', () => {
    expect(fillColumns(blocks('46 1k 1k 1k 2'), 500, 2)?.cuts).toEqual([{ block: 1, unit: 0 }]);
  });

  it('places every line once within the page, whatever the rules', () => {
    let seed = 7;
    const next = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let i = 0; i < 3000; i++) {
      const spec = Array.from({ length: 1 + next(9) }, () => `${1 + next(14)}${['', '', 'k', 't', 'o', 'kt', 'ko'][next(7)]}`).join(' ');
      const own = blocks(spec), count = 2 + next(3), page = 6 + next(12);
      const plan = balanceColumns(own, count, page * 10);
      expect(!!plan, spec).toBe(!!fillColumns(own, page * 10, count));
      if (!plan) continue;
      expect(plan.heights.reduce((a, b) => a + b, 0), spec).toBe(own.reduce((s, b) => s + b.units.length * 10, 0));
      expect(Math.max(...plan.heights), spec).toBeLessThanOrEqual(page * 10 + 0.5);
      plan.cuts.reduce((last, c) => { const at = c.block * 100 + c.unit; expect(at, spec).toBeGreaterThan(last); return at; }, 0);
    }
  });
});
