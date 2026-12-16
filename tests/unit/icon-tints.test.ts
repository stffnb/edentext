// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FILLED, STROKED, TINTS, TINT_OF, type IconName } from '../../src/lib/components/ribbon/icons';
import { setIconColors } from '../../src/lib/storage/iconColors.svelte';

// A tinted part names a path by index, so a glyph redrawn with fewer paths would lose its
// colour silently; each index must name a path of the right list.
describe('glyph accents', () => {
  it('tint only paths the glyph has', () => {
    for (const [name, tint] of Object.entries(TINTS) as [IconName, NonNullable<(typeof TINTS)[IconName]>][]) {
      const stroked = (STROKED as Record<string, readonly string[]>)[name] ?? [];
      const filled = (FILLED as Record<string, readonly string[]>)[name] ?? [];
      for (const t of [tint, tint.also ?? tint]) {
        const parts = [...(t.stroke ?? []), ...(t.wash ?? []), ...(t.fill ?? [])];
        expect(parts.length, name).toBeGreaterThan(0);
        for (const i of [...(t.stroke ?? []), ...(t.wash ?? [])]) expect(i, name).toBeLessThan(stroked.length);
        for (const i of t.fill ?? []) expect(i, name).toBeLessThan(filled.length);
      }
    }
  });

  it('every colour has a light and a dark token and its class', () => {
    const css = readFileSync('src/styles/global.css', 'utf8');
    for (const c of new Set(Object.values(TINT_OF))) {
      expect(css.match(new RegExp(`--w-icon-${c}:`, 'g'))?.length, c).toBe(2);
      expect(css, c).toContain(`.tint-${c} {`);
    }
  });

  it('the icon colour setting is kept and marks <html>, the colourful default as nothing', () => {
    setIconColors('monochrome');
    expect(document.documentElement.dataset.iconColors).toBe('monochrome');
    expect(localStorage.getItem('edentext-icon-colors')).toBe('monochrome');
    setIconColors('colorful');
    expect(document.documentElement.hasAttribute('data-icon-colors')).toBe(false);
    expect(localStorage.getItem('edentext-icon-colors')).toBeNull();
  });
});
