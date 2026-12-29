// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect, vi } from 'vitest';
import { fakeIndexedDb } from '../fakeIdb';

describe('the autosave keeps a few earlier versions', () => {
  it('takes one every few minutes and thins the older ones by how heavy the document is', async () => {
    const idb = fakeIndexedDb();
    vi.stubGlobal('indexedDB', { open: idb.open });
    const { keepSnapshot, listSnapshots, readSnapshot } = await import('../../src/lib/storage/snapshots');
    const now = vi.spyOn(Date, 'now');
    const at = (min: number) => 1_800_000_000_000 + min * 60_000;

    now.mockReturnValue(at(0));
    await keepSnapshot({ type: 'doc', v: 1 });
    now.mockReturnValue(at(1));
    await keepSnapshot({ type: 'doc', v: 2 }); // a minute on: still the same version
    expect(await listSnapshots()).toEqual([at(0)]);

    // A document heavy with pictures keeps three: the newest two and one from before them.
    const heavy = () => 20 * 1024 * 1024;
    for (const m of [6, 12, 18]) {
      now.mockReturnValue(at(m));
      await keepSnapshot({ type: 'doc', v: m }, heavy);
    }
    expect(await listSnapshots()).toEqual([at(18), at(12), at(0)]);
    expect(idb.data.size).toBe(3);
    expect(await readSnapshot(at(12))).toEqual({ app: __APP_VERSION__, type: 'doc', v: 12 });
    expect(await readSnapshot(at(6))).toBeNull();

    // A light one keeps twelve: half an hour closely, the rest an hour apart, newest first.
    for (let m = 24; m <= 600; m += 6) {
      now.mockReturnValue(at(m));
      await keepSnapshot({ type: 'doc', v: m }, () => 50_000);
    }
    const kept = await listSnapshots();
    expect(kept.length).toBe(12);
    expect(kept.slice(0, 6)).toEqual([600, 594, 588, 582, 576, 570].map(at));
    const gaps = kept.slice(6).map((t, i, older) => (i ? older[i - 1] - t : Infinity));
    expect(gaps.every((g) => g >= 60 * 60_000)).toBe(true);
    expect(kept[6] - kept[11]).toBeGreaterThanOrEqual(5 * 60 * 60_000);
  });

  it('loses no version to a full storage but the oldest beyond three, and takes one at once when asked', async () => {
    vi.resetModules();
    let room = Infinity;
    const idb = fakeIndexedDb({ get full() { return idb.data.size > room; } });
    vi.stubGlobal('indexedDB', { open: idb.open });
    const { keepSnapshot, listSnapshots } = await import('../../src/lib/storage/snapshots');
    const now = vi.spyOn(Date, 'now');
    const at = (min: number) => 1_800_000_000_000 + min * 60_000;
    for (const m of [0, 6, 12, 18, 24]) {
      now.mockReturnValue(at(m));
      expect(await keepSnapshot({ v: m })).toBe(true);
    }
    room = 4;
    now.mockReturnValue(at(25));
    expect(await keepSnapshot({ v: 25 })).toBe(false); // a minute on
    expect(await keepSnapshot({ v: 25 }, undefined, true)).toBe(true);
    expect(await listSnapshots()).toEqual([25, 24, 18, 12].map(at));
    // No room at all: what is there stays, also where the document's weight would thin it.
    room = 0;
    now.mockReturnValue(at(31));
    expect(await keepSnapshot({ v: 31 }, () => 40 * 1024 * 1024)).toBe(false);
    expect(await listSnapshots()).toEqual([25, 24, 18, 12].map(at));
  });
});
