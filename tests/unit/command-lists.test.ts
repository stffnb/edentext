// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The user's own lists of commands (quick access bar, Favorites tab): what is read back from the browser's
// storage, and the steps the right-click menu and the customise dialog take on it.
import { describe, expect, it } from 'vitest';
import { MAX_COMMANDS, MAX_GROUPS, MAX_GROUP_NAME, PINNABLE, allOf, mergedGroups, mergedIds, movedCommand, movedGroup, movedGroupCommand, withCommand, withGroupCommand, withoutCommand, withoutGroupCommand } from '../../src/lib/components/ribbon/commandLists';
import { parseFavorites } from '../../src/lib/storage/favorites.svelte';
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
    for (const field of ['fontFamily', 'fontSize', 'spaceBefore', 'crop-top', 'customizeQuickAccess', 'customizeFavorites']) expect(ids).not.toContain(field);
    for (const id of ['bold', 'sortParagraphs', 'sort-desc', 'newDocument', 'insertAbove']) expect(ids).toContain(id);
  });
});

describe('the groups of the Favorites tab', () => {
  const groups = [{ name: 'One', commands: ['a', 'gone', 'b'] }, { name: '', commands: [] }, { name: 'Two', commands: ['c'] }];
  const show = (g: typeof groups) => g.map((x) => `${x.name}:${x.commands.join()}`).join(' ');

  it('reads what is stored: each command once in all, names and numbers within their limits', () => {
    for (const raw of [null, '', '{', '7', '{}', '[null,4,"x"]']) expect(parseFavorites(raw), String(raw)).toEqual([]);
    expect(parseFavorites(JSON.stringify([{ name: ' One ', commands: ['a', 'b', 'a'] }, { commands: ['b', 'later'] }, { name: 3, commands: 'x' }])))
      .toEqual([{ name: 'One', commands: ['a', 'b'] }, { name: '', commands: ['later'] }, { name: '', commands: [] }]);
    const many = Array.from({ length: MAX_GROUPS + 3 }, (_, i) => ({ name: 'n'.repeat(99), commands: Array.from({ length: 9 }, (_, j) => `c${i}-${j}`) }));
    const read = parseFavorites(JSON.stringify(many));
    expect([read.length, read[0].name.length, allOf(read).length]).toEqual([MAX_GROUPS, MAX_GROUP_NAME, MAX_COMMANDS]);
  });

  it('adds into a group, making the first, never twice and never past the limit', () => {
    expect(withGroupCommand([], 'x')).toEqual([{ name: '', commands: ['x'] }]);
    expect(show(withGroupCommand(groups, 'x'))).toBe('One:a,gone,b : Two:c,x');
    expect(show(withGroupCommand(groups, 'x', 0, 'a'))).toBe('One:a,x,gone,b : Two:c');
    expect(withGroupCommand(groups, 'c', 0)).toEqual(groups);
    const full = [{ name: '', commands: Array.from({ length: MAX_COMMANDS }, (_, i) => `c${i}`) }, { name: '', commands: [] }];
    expect(withGroupCommand(full, 'x')).toEqual(full);
    expect(show(withoutGroupCommand(groups, 'b'))).toBe('One:a,gone : Two:c');
  });

  it('moves a command through its group and over into the next, and a group as a whole', () => {
    const shown = (id: string) => id !== 'gone';
    expect(show(movedGroupCommand(groups, 'b', -1, shown))).toBe('One:b,a,gone : Two:c');
    expect(show(movedGroupCommand(groups, 'b', 1, shown))).toBe('One:a,gone :b Two:c');
    expect(show(movedGroupCommand(groups, 'c', -1, shown))).toBe('One:a,gone,b :c Two:');
    expect(movedGroupCommand(groups, 'a', -1, shown)).toEqual(groups);
    expect(movedGroupCommand(groups, 'c', 1, shown)).toEqual(groups);
    expect(show(movedGroup(groups, 0, 1))).toBe(': One:a,gone,b Two:c');
    expect(movedGroup(groups, 0, -1)).toEqual(groups);
    expect(movedGroup(groups, 2, 1)).toEqual(groups);
  });
});

describe('a list two tabs changed', () => {
  const g = (text: string) => text.split(' ').filter(Boolean).map((x) => ({ name: x.split(':')[0], commands: x.split(':')[1].split(',').filter(Boolean) }));
  const show = (groups: { name: string; commands: string[] }[]) => groups.map((x) => `${x.name}:${x.commands}`).join(' ');

  it('has what either added, not what either took out, in the order either gave it', () => {
    const base = ['a', 'b', 'c'];
    for (const [mine, theirs, both] of [
      ['a,b,c', 'c,x,b', 'c,x,b'], ['a,x,b,c', 'a,b,c,y', 'a,x,b,c,y'], ['b,c', 'a,c', 'c'], ['c,b,a', 'a,b,y', 'b,y,a'], ['c,b,a', 'b,a,c', 'c,b,a'], ['x,a,b,c', 'x,b', 'x,b'],
    ]) expect(mergedIds(base, mine.split(','), theirs.split(',')).join(), `${mine} + ${theirs}`).toBe(both);
  });

  it('keeps groups and names of both', () => {
    for (const [base, mine, theirs, both] of [
      ['', ':a', ':b', ':a,b'],
      [':a', ':b', 'Named:a', 'Named:b'],
      ['One:a,b Two:c', 'One:a,b,x Two:c', 'One:a Two:c,y', 'One:a,x Two:c,y'],
      ['One:a,b Two:c', 'First:a,b Two:c', 'One:a Two:c,b Three:d', 'First:a Two:c,b Three:d'],
      ['One:a Two:c', 'Two:c One:a', 'One:a,b', 'One:a,b'],
      ['One:a', 'One:a Mine:', 'One:a,y :d', 'One:a,y Mine: :d'],
    ]) expect(show(mergedGroups(g(base), g(mine), g(theirs))), `${mine} + ${theirs}`).toBe(both);
  });
});
