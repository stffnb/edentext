// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { PX_PER_CM } from '../storage/pageMargins';
import { cmToUnit, lengthUnit, unitToCm, type LengthUnit } from '../i18n/lengthUnit.svelte';

// The scale both rulers draw in the chosen unit: a mark per whole unit (cm, inch; a cm for
// mm, an inch for pt and pc, numbered in their own unit), finer marks between them (quarter
// or half cm, eighths of an inch) and numbers thinned to every 2nd/5th as the zoom leaves room.

const SUB_TICK_GAP_PX = 8; // quarter/half marks need this spacing, which also clears a label
const LABEL_GAP_PX = 16; // a two-digit label plus air

// A major mark's length in cm, what its number counts in, and its subdivisions finest first.
const SCALE: Record<LengthUnit, { major: number; per: number; subs: number[] }> = {
  cm: { major: 1, per: 1, subs: [0.25, 0.5] },
  mm: { major: 1, per: 10, subs: [0.25, 0.5] },
  in: { major: 2.54, per: 1, subs: [0.125, 0.25, 0.5] },
  pt: { major: 2.54, per: 72, subs: [0.125, 0.25, 0.5] },
  pc: { major: 2.54, per: 6, subs: [1 / 6, 0.5] },
};
// Where a drag or arrow key lands, in the unit: 0.5mm, 1/16 inch, a point, a quarter pica.
const SNAP: Record<LengthUnit, number> = { cm: 0.05, mm: 0.5, in: 1 / 16, pt: 1, pc: 0.25 };

/** One snap step in cm, for the arrow keys. */
export const snapStepCm = (u: LengthUnit = lengthUnit()): number => unitToCm(SNAP[u], u);

export const snapCm = (cm: number, u: LengthUnit = lengthUnit()): number =>
  unitToCm(Math.round(cmToUnit(cm, u) / SNAP[u]) * SNAP[u], u);

/** Marks for a page `pageCm` long whose origin lies `startCm` in from its edge, in cm from
 *  the origin; `label` is the number a major mark shows when there is room for it. */
export function scaleMarks(startCm: number, pageCm: number, scale: number, u: LengthUnit = lengthUnit()) {
  const { major, per, subs } = SCALE[u];
  const first = -Math.floor(startCm / major);
  const ticks = Array.from({ length: Math.ceil(pageCm / major) + 1 }, (_, i) => first + i);
  const sub = subs.find((step) => step * major * PX_PER_CM * scale >= SUB_TICK_GAP_PX) ?? 0;
  const subTicks = sub ? ticks.flatMap((n) =>
    Array.from({ length: Math.round(1 / sub) - 1 }, (_, i) => {
      const f = (i + 1) * sub;
      return { cm: (n + f) * major, half: Math.abs(f - 0.5) < 1e-9 };
    })) : [];
  const labelEvery = [1, 2, 5].find((k) => k * major * PX_PER_CM * scale >= LABEL_GAP_PX) ?? 10;
  return {
    ticks: ticks.map((n) => ({ cm: n * major, label: n % labelEvery === 0 ? String(n * per) : null })),
    subTicks,
  };
}
