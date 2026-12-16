// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, expect, it } from 'vitest';
import { DEFAULT_PRINT, fitInCell, printedPages, sheetGroups, sheetLayout, type PrintSettings } from '../../src/lib/export/printLayout';

const with_ = (o: Partial<PrintSettings>): PrintSettings => ({ ...DEFAULT_PRINT, ...o });

describe('print settings → pages and sheets', () => {
  it('picks the pages: all, current, a range, odd or even by page number', () => {
    expect(printedPages(DEFAULT_PRINT, 4, 2)).toEqual([0, 1, 2, 3]);
    expect(printedPages(with_({ pages: 'current' }), 4, 3)).toEqual([2]);
    expect(printedPages(with_({ pages: 'current' }), 4, 9)).toEqual([3]);
    expect(printedPages(with_({ pages: 'list', list: '5, 1-3' }), 6, 1)).toEqual([0, 1, 2, 4]);
    expect(printedPages(with_({ pages: 'list', list: '2-x' }), 6, 1)).toBeNull();
    expect(printedPages(with_({ parity: 'odd' }), 5, 1)).toEqual([0, 2, 4]);
    expect(printedPages(with_({ parity: 'even', pages: 'list', list: '2-5' }), 6, 1)).toEqual([1, 3]);
    // A filter that leaves nothing prints nothing.
    expect(printedPages(with_({ parity: 'even', pages: 'current' }), 6, 3)).toBeNull();
  });

  it('groups the pages into sheets, reversed as a stack', () => {
    expect(sheetGroups(5, 1, false)).toEqual([[0], [1], [2], [3], [4]]);
    expect(sheetGroups(5, 2, false)).toEqual([[0, 1], [2, 3], [4]]);
    expect(sheetGroups(5, 4, true)).toEqual([[4], [0, 1, 2, 3]]);
    expect(sheetGroups(3, 1, true)).toEqual([[2], [1], [0]]);
  });

  it('lays pages out on the sheet without overlap and within it', () => {
    const a4 = { width: 794, height: 1123 };
    for (const n of [1, 2, 4] as const) {
      const sheet = sheetLayout(a4, n);
      expect(sheet.cells).toHaveLength(n);
      const placed = sheet.cells.map((c) => fitInCell(a4, c));
      for (const r of placed) {
        expect(r.x).toBeGreaterThanOrEqual(-1e-9);
        expect(r.y).toBeGreaterThanOrEqual(-1e-9);
        expect(r.x + r.width).toBeLessThanOrEqual(sheet.width + 1e-9);
        expect(r.y + r.height).toBeLessThanOrEqual(sheet.height + 1e-9);
        expect(r.width / r.height).toBeCloseTo(a4.width / a4.height, 6);
      }
      for (let i = 1; i < placed.length; i++) {
        const [p, q] = [placed[i - 1], placed[i]];
        expect(p.x + p.width <= q.x + 1e-9 || p.y + p.height <= q.y + 1e-9).toBe(true);
      }
    }
    // Two to a sheet turn the paper: portrait pages side by side on a landscape sheet.
    expect(sheetLayout(a4, 2)).toMatchObject({ width: 1123, height: 794 });
    expect(sheetLayout(a4, 4)).toMatchObject({ width: 794, height: 1123 });
  });
});
