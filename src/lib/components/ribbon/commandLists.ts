// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { RIBBON_COMMANDS, type RibbonCommand } from './commands';

// Lists of commands the user puts together: the quick access bar's, and whatever other
// target the customise dialog fills. Plain data; `storage/quickAccess.svelte.ts` and
// `storage/favorites.svelte.ts` keep them.

/** Enough for any bar, and an end to what a broken or foreign preference can hold. */
export const MAX_COMMANDS = 60;

export const BAR_POSITIONS = ['off', 'above', 'below'] as const;
export type BarPosition = (typeof BAR_POSITIONS)[number];

// Commands a button cannot stand for. A field needs its box to type in, on the band or in
// its menu; a gallery drawn into the band has no button to open it.
const FIELDS = ['fontFamily', 'fontSize', 'indentLeft', 'indentRight', 'spaceBefore', 'spaceAfter', 'rowHeight', 'columnWidth',
  'tableWidth', 'tableIndent', 'shapeWidth', 'shapeHeight', 'tableStyle',
  'columnCount', 'frameAnchor', 'frameAlign', 'picture-scale', 'picture-rotation', 'picture-brightness', 'picture-contrast', 'picture-transparency',
  'picture-borderWidth', 'picture-borderDash', 'borderWidth', 'borderDash', 'shapeTransparency', 'shapePadding', 'shapeRotation', 'shapeArrows', 'pageVAlign', 'customizeQuickAccess', 'customizeFavorites'];
// Switches inside a menu: their state shows only while the menu is open. The menu itself is offered.
const MENU_SWITCHES = ['textEffects-outline', 'textEffects-shadow', 'textEffects-glow', 'textEffects-relief', 'textEffects-hidden', 'emphasis',
  'underlineColor', 'checklist', 'drawTable', 'tableEraser', 'columnSeparator', 'focusDim', 'shapeGradient', 'shapeGrow'];
const LEFT_OUT = new Set([...FIELDS, ...MENU_SWITCHES]);
const LEFT_OUT_GROUPS = /^(wrapGap|framePos|crop|shapeFlip)-/;

/** Whether a button of its own can run the command as its control does. */
export const canPin = (id: string): boolean => !LEFT_OUT.has(id) && !LEFT_OUT_GROUPS.test(id);

export const PINNABLE: readonly RibbonCommand[] = RIBBON_COMMANDS.filter((c) => canPin(c.id));

/** A stored list as it may be used: known or not, each id once and no more than fit. */
export function cleanIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 200))].slice(0, MAX_COMMANDS);
}

export const isFull = (ids: readonly string[]): boolean => ids.length >= MAX_COMMANDS;

/** The list with `id` after `after` (or at the end); unchanged where it is in it or full. */
export function withCommand(ids: readonly string[], id: string, after?: string | null): string[] {
  if (ids.includes(id) || isFull(ids)) return [...ids];
  const at = after ? ids.indexOf(after) + 1 : 0;
  return at ? [...ids.slice(0, at), id, ...ids.slice(at)] : [...ids, id];
}

export const withoutCommand = (ids: readonly string[], id: string): string[] => ids.filter((x) => x !== id);

/** The list with `id` one place on among the `shown` ones, passing over what is hidden. */
export function movedCommand(ids: readonly string[], id: string, step: 1 | -1, shown: (id: string) => boolean = () => true): string[] {
  const from = ids.indexOf(id);
  let to = from + step;
  while (to >= 0 && to < ids.length && !shown(ids[to])) to += step;
  if (from < 0 || to < 0 || to >= ids.length) return [...ids];
  const next = withoutCommand(ids, id);
  next.splice(to, 0, id);
  return next;
}

/** A named group of the Favorites tab; without a name it shows the default one. */
export type CommandGroup = { name: string; commands: string[] };

export const MAX_GROUPS = 12;
export const MAX_GROUP_NAME = 40;

export const allOf = (groups: readonly CommandGroup[]): string[] => groups.flatMap((g) => g.commands);
export const groupOf = (groups: readonly CommandGroup[], id: string): number => groups.findIndex((g) => g.commands.includes(id));

/** Stored groups as they may be used: a command once in all of them, and no more than fit. */
export function cleanGroups(value: unknown): CommandGroup[] {
  if (!Array.isArray(value)) return [];
  const groups = value.filter((g) => !!g && typeof g === 'object').slice(0, MAX_GROUPS)
    .map((g) => ({ name: typeof g.name === 'string' ? g.name.trim().slice(0, MAX_GROUP_NAME) : '', commands: cleanIds(g.commands) }));
  const kept = new Set(cleanIds(allOf(groups)));
  return groups.map((g) => ({ ...g, commands: g.commands.filter((id) => kept.delete(id)) }));
}

const changed = (groups: readonly CommandGroup[], at: number, commands: string[]): CommandGroup[] =>
  groups.map((g, i) => (i === at ? { ...g, commands } : g));

/** The groups with `id` in the group `at`, after `after` or at its end; the first group is made for it. */
export function withGroupCommand(groups: readonly CommandGroup[], id: string, at = groups.length - 1, after?: string | null): CommandGroup[] {
  const all = allOf(groups);
  if (all.includes(id) || isFull(all)) return [...groups];
  if (!groups.length) return [{ name: '', commands: [id] }];
  return changed(groups, at, withCommand(groups[at].commands, id, after));
}

export const withoutGroupCommand = (groups: readonly CommandGroup[], id: string): CommandGroup[] =>
  groups.map((g) => (g.commands.includes(id) ? { ...g, commands: withoutCommand(g.commands, id) } : g));

/** `id` one place on; past the end of its group it goes over into the neighbouring one. */
export function movedGroupCommand(groups: readonly CommandGroup[], id: string, step: 1 | -1, shown: (id: string) => boolean = () => true): CommandGroup[] {
  const at = groupOf(groups, id);
  if (at < 0) return [...groups];
  const own = groups[at].commands;
  const i = own.indexOf(id);
  if ((step > 0 ? own.slice(i + 1) : own.slice(0, i)).some(shown)) return changed(groups, at, movedCommand(own, id, step, shown));
  const next = groups[at + step];
  if (!next) return [...groups];
  return changed(withoutGroupCommand(groups, id), at + step, step > 0 ? [id, ...next.commands] : [...next.commands, id]);
}

/** The group `at` one place on, with its commands. */
export function movedGroup(groups: readonly CommandGroup[], at: number, step: 1 | -1): CommandGroup[] {
  const next = [...groups];
  if (next[at] && next[at + step]) next.splice(at + step, 0, ...next.splice(at, 1));
  return next;
}
