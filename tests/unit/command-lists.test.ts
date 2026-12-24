// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The user's own list of commands (quick access bar): what is read back from the browser's
// storage, and the steps the right-click menu and the customise dialog take on it.
import { describe, expect, it } from 'vitest';
import { MAX_COMMANDS, PINNABLE, movedCommand, withCommand, withoutCommand } from '../../src/lib/components/ribbon/commandLists';
import { parseQuickAccess } from '../../src/lib/storage/quickAccess.svelte';

const stored = (v: unknown) => parseQuickAccess(JSON.stringify(v));

describe('the stored quick access list', () => {
  it('is off and empty where nothing usable is stored', () => {
    const none = { position: 'off', commands: [] };
    for (const raw of [null, '', '{', 'null', '7', '[]', '{"position":"left","commands":"bold"}']) expect(parseQuickAccess(raw), String(raw)).toEqual(none);
  });

  it('keeps the order and an id it does not know, each once, and no more than fit', () => {
    expect(stored({ position: 'below', commands: ['italic', 'from-a-later-version', 'bold', 'italic', 4, null, ''] }))
      .toEqual({ position: 'below', commands: ['italic', 'from-a-later-version', 'bold'] });
    const many = Array.from({ length: MAX_COMMANDS + 5 }, (_, i) => `c${i}`);
    expect(stored({ position: 'above', commands: many }).commands).toEqual(many.slice(0, MAX_COMMANDS));
  });
});

describe('changing a list of commands', () => {
  const list = ['a', 'gone', 'b', 'c'];
  it('adds at the end or after a command, never twice and never past the limit', () => {
    expect(withCommand(list, 'x')).toEqual([...list, 'x']);
    expect(withCommand(list, 'x', 'a')).toEqual(['a', 'x', 'gone', 'b', 'c']);
    expect(withCommand(list, 'b')).toEqual(list);
    const full = Array.from({ length: MAX_COMMANDS }, (_, i) => `c${i}`);
    expect(withCommand(full, 'x')).toEqual(full);
  });

  it('moves past what is not shown and stops at the ends', () => {
    const shown = (id: string) => id !== 'gone';
    expect(movedCommand(list, 'b', -1, shown)).toEqual(['b', 'a', 'gone', 'c']);
    expect(movedCommand(list, 'a', 1, shown)).toEqual(['gone', 'b', 'a', 'c']);
    expect(movedCommand(list, 'a', -1)).toEqual(list);
    expect(movedCommand(list, 'c', 1)).toEqual(list);
    expect(withoutCommand(list, 'gone')).toEqual(['a', 'b', 'c']);
  });

  it('offers no field and no command twice', () => {
    const ids = PINNABLE.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const field of ['fontFamily', 'fontSize', 'spaceBefore', 'crop-top', 'customizeQuickAccess']) expect(ids).not.toContain(field);
    for (const id of ['bold', 'sortParagraphs', 'sort-desc', 'newDocument', 'insertAbove']) expect(ids).toContain(id);
  });
});
