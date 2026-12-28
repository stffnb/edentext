// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect, vi } from 'vitest';
import { detectAvailableFonts } from '../../src/lib/utils/fontDetect';

describe('installed fonts', () => {
  it('finds one without Latin letters by its line metrics', () => {
    // What a browser measures: the text falls back, the line keeps the first installed font's.
    const fonts: Record<string, [number, number]> = { Latin: [420, 70], 'Lohit Telugu': [400, 90] };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      font: '',
      measureText(this: { font: string }) {
        const [width, ascent] = fonts[/"(.+)"/.exec(this.font)?.[1] ?? ''] ?? [400, 70];
        return { width, fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: 20 };
      },
    } as never);
    expect(detectAvailableFonts(['Latin', 'Lohit Telugu', 'Not Installed'])).toEqual(['Latin', 'Lohit Telugu']);
    vi.restoreAllMocks();
  });
});
