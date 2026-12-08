import { describe, expect, it } from 'vitest';
import { FILLED, STROKED, TINTS, type IconName } from '../../src/lib/components/ribbon/icons';

// A tinted part names a path by index, so a glyph redrawn with fewer paths would lose its
// colour silently; each index must name a path of the right list.
describe('glyph accents', () => {
  it('tint only paths the glyph has', () => {
    for (const [name, tint] of Object.entries(TINTS) as [IconName, NonNullable<(typeof TINTS)[IconName]>][]) {
      const stroked = (STROKED as Record<string, readonly string[]>)[name] ?? [];
      const filled = (FILLED as Record<string, readonly string[]>)[name] ?? [];
      const parts = [...(tint.stroke ?? []), ...(tint.wash ?? []), ...(tint.fill ?? [])];
      expect(parts.length, name).toBeGreaterThan(0);
      for (const i of [...(tint.stroke ?? []), ...(tint.wash ?? [])]) expect(i, name).toBeLessThan(stroked.length);
      for (const i of tint.fill ?? []) expect(i, name).toBeLessThan(filled.length);
    }
  });
});
