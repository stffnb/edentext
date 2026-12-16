// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { shrinkBreaks } from '../../src/lib/editor/extensions/justifyShrink';

// Twelve 10px words with 2px spaces: nine fill 106px of a line, ten 118px.
const words = Array(12).fill(10);
const spaces = Array(12).fill(2);
const blanks = Array(12).fill(1);
const starts = (avail: number, shrinking = true) => shrinkBreaks(words, spaces, blanks, [avail], shrinking);

describe('justified lines with shrinking spaces', () => {
  it('takes the next word where shrinking deviates less than expanding', () => {
    const lines = starts(117);
    expect(lines.map((l) => l.start)).toEqual([0, 10]);
    expect(lines[0].shrink).toBeCloseTo(1 / 9);
  });

  it('expands where that deviates less, and never shrinks when off', () => {
    expect(starts(113.5).map((l) => l.start)).toEqual([0, 9]);
    expect(starts(117, false)).toEqual([{ start: 0, shrink: 0 }, { start: 9, shrink: 0 }]);
  });
});
