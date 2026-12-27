// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, expect, it } from 'vitest';
import { holesFor, readZoneHoles, writeZoneHoles, type ZoneHole } from '../../src/lib/editor/extensions/zoneHoles';
import { HF_ZONE_KEYS, type HfZoneKey } from '../../src/lib/storage/headerFooter';

const hole = (top: number, side: ZoneHole['side'] = 'left'): ZoneHole => ({ side, at: 200, top, bottom: top + 50, sheet: true });

describe('the holes of a header\'s and footer\'s frames', () => {
  it('writes nothing where no zone holds one', () => {
    expect(writeZoneHoles([{ first: true, even: false, zones: [[], [], []] }])).toBe('');
    expect(readZoneHoles('')).toBeNull();
  });

  it('reads back what it wrote, per section', () => {
    const sections = [{ first: false, even: true, zones: [[hole(76), hole(300, 'none')], [], []] }, { first: true, even: false, zones: [[], [{ ...hole(-12, 'right'), sheet: false }], []] }];
    expect(writeZoneHoles(sections)).not.toMatch(/[;+]/); // a custom property keeps neither as written
    const read = readZoneHoles(writeZoneHoles(sections))!;
    expect(read.map((s) => [s.first, s.even])).toEqual([[false, true], [true, false]]);
    expect(read[0].zones[0]).toEqual(sections[0].zones[0]);
    expect(read[1].zones[1]).toEqual(sections[1].zones[1]);
  });

  it('takes the page\'s own variant only where the section has it', () => {
    const zones = HF_ZONE_KEYS.map((_, i) => [hole(i * 100)]);
    const at = (key: HfZoneKey) => zones[HF_ZONE_KEYS.indexOf(key)][0];
    const of = (first: boolean, even: boolean, onFirst: boolean, onEven: boolean) => holesFor({ first, even, zones }, onFirst, onEven);
    expect(of(false, false, true, true)).toEqual([at('header'), at('footer')]);
    expect(of(true, true, true, true)).toEqual([at('headerFirst'), at('footerFirst')]);
    expect(of(true, true, false, true)).toEqual([at('headerEven'), at('footerEven')]);
    expect(holesFor(undefined, false, false)).toEqual([]);
  });
});
