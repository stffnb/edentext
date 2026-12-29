// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The settings of a backup file. Each value goes out and comes in through the loader its key is
// read by at every start, so a file holds and changes no more than the app itself would.

import { DEFAULT_SHORTCUTS, FIXED_SHORTCUTS, SHORTCUT_IDS, shortcutConflict, type ShortcutId } from '../editor/shortcuts';
import { isLocale } from '../i18n/config';
import { LENGTH_UNITS } from '../i18n/lengthUnit.svelte';
import { loadPersonal, personalDictionary } from '../spell/controller';
import { validCommands } from './ai.svelte';
import { loadAutoCorrect, loadAutoCorrectEntries, loadAutoCorrectLists } from './autoCorrect';
import { SETTING_KEYS } from './backupKeys';
import { loadCollabSettings } from './collab.svelte';
import { DATE_FORMATS } from './dateFormat.svelte';
import { loadDefaultFont } from './defaultFont.svelte';
import { parseFavorites } from './favorites.svelte';
import { ICON_COLOR_MODES } from './iconColors.svelte';
import { MARKUP_MODES, MARKUP_PLACES } from './markup.svelte';
import { loadNavigator } from './navigator.svelte';
import { loadPanes } from './panes.svelte';
import { asIfStored, prefs, restorePrefs } from './prefs';
import { parseQuickAccess } from './quickAccess.svelte';
import { loadShortcutOverrides } from './shortcuts.svelte';
import { loadSourceLibrary, mergeSources } from './sourceLibrary';
import { loadTextLibrary } from './textLibrary.svelte';
import { MAX_PAGE_COLUMNS, VIEW_MODES, loadAccent } from './theme';
import { UI_SCALES } from './uiScale.svelte';
import { loadWordCompletion } from './wordCompletion';

/** A longer value is no setting. */
const VALUE_MAX = 10_000_000;
const NAME_MAX = 200;
const WORD_MAX = 100;

/** What of `raw` may be stored (`now` is what is there), or null for nothing. While it runs,
 *  the loaders read `raw` as if it were stored already. */
type Reader = (raw: string, now: string | null) => string | null;

const oneOf = (values: readonly (string | number)[]): Reader => (raw) => (values.some((v) => String(v) === raw) ? raw : null);
const flag = oneOf(['true', 'false']);
const json = (load: () => unknown): Reader => () => JSON.stringify(load());
const parsed = (raw: string | null): Record<string, unknown> => {
  try { const v = JSON.parse(raw ?? '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
};
// Keys a press can make (`comboFromEvent`): a plain character needs Ctrl, Command or Alt.
const COMBO = /^(?:(?:(?:Mod|Ctrl|Alt)-)(?:(?:Mod|Ctrl|Alt|Shift)-){0,3}(?:[^\s\p{C}]|[A-Z][A-Za-z]{1,19}|F\d{1,2})|(?:Shift-)?(?:F\d{1,2}|Insert))$/u;
function cleanShortcuts(all: Record<string, string>): Record<string, string> {
  let own = Object.fromEntries(SHORTCUT_IDS.filter((id) => !FIXED_SHORTCUTS.has(id) && Object.hasOwn(all, id) && COMBO.test(all[id]) && all[id] !== DEFAULT_SHORTCUTS[id])
    .map((id) => [id, all[id]]));
  // One left out may give its default key back, which another took.
  for (let before = -1; before !== Object.keys(own).length;) {
    before = Object.keys(own).length;
    for (const [id, combo] of Object.entries(own)) {
      if (shortcutConflict(id as ShortcutId, combo, own)) { own = { ...own }; delete own[id]; }
    }
  }
  return own;
}

const union = (a: readonly string[], b: readonly string[]) => [...new Set([...a, ...b])];

const PLAIN_READERS: Record<string, Reader> = {
  'edentext-theme': oneOf(['light', 'dark', 'allBlack', 'auto']),
  'edentext-accent': (raw) => (loadAccent() === raw ? raw : null),
  'edentext-app-language': (raw) => (isLocale(raw) ? raw : null),
  'edentext-date-format': oneOf(DATE_FORMATS),
  'edentext-length-unit': oneOf(LENGTH_UNITS),
  'edentext-ui-scale': oneOf(UI_SCALES),
  'edentext-icon-colors': oneOf(ICON_COLOR_MODES),
  'edentext-view-mode': oneOf(VIEW_MODES),
  'edentext-phone-view': oneOf(VIEW_MODES),
  'edentext-phone-zoom': (raw) => (/^\d{1,3}$/.test(raw) ? raw : null),
  'edentext-page-columns': oneOf(Array.from({ length: MAX_PAGE_COLUMNS }, (_, i) => i + 1)),
  'edentext-zoom': (raw) => (/^\d{1,3}$/.test(raw) ? raw : null),
  'edentext-zoom-fit': oneOf(['pageWidth', 'wholePage', 'none']),
  'edentext-markup-mode': oneOf(MARKUP_MODES),
  'edentext-markup-comment-place': oneOf(MARKUP_PLACES),
  'edentext-markup-change-place': oneOf(MARKUP_PLACES),
  ...Object.fromEntries(['auto-language', 'field-shading', 'floating-toolbars', 'focus-dim', 'formatting-marks', 'markup-changes', 'markup-comments',
    'markup-resolved', 'number-recognition', 'page-labels', 'print-markup', 'ribbon-collapsed', 'ruler', 'spell-check', 'split'].map((k) => [`edentext-${k}`, flag])),
  // A file from someone else must not sign this user's comments.
  'edentext-user-name': (raw, now) => (now?.trim() ? now : raw.replace(/\p{Cc}+/gu, ' ').trim().slice(0, NAME_MAX) || null),
};
const JSON_READERS: Record<string, Reader> = {
  'edentext-default-font': () => {
    const font = loadDefaultFont();
    // A name that is one: it ends up in style sheets.
    return font.fontFamily && !/^[^;:{}<>()"\\\p{C}]{1,100}$/u.test(font.fontFamily) ? null : JSON.stringify(font);
  },
  'edentext-navigator': json(loadNavigator),
  'edentext-panes': json(loadPanes),
  'edentext-text-library': json(loadTextLibrary),
  'edentext-collab': json(loadCollabSettings),
  'edentext-autocorrect': json(loadAutoCorrect),
  'edentext-quick-access': (raw) => JSON.stringify(parseQuickAccess(raw)),
  'edentext-favorites': (raw) => JSON.stringify(parseFavorites(raw)),
  'edentext-shortcuts': () => JSON.stringify(cleanShortcuts(loadShortcutOverrides())),
  // What the user typed in stays beside what the file adds.
  'edentext-user-dictionary': (_raw, now) => {
    if (!personalDictionary) return null;
    const words = loadPersonal().filter((w) => w.trim() && w.length <= WORD_MAX && !/\p{Cc}/u.test(w));
    return JSON.stringify(union(asIfStored('edentext-user-dictionary', now, loadPersonal), words));
  },
  'edentext-autocorrect-entries': (_raw, now) => {
    const file = loadAutoCorrectEntries().map(({ from, to }) => ({ from, to }));
    const own = asIfStored('edentext-autocorrect-entries', now, loadAutoCorrectEntries);
    const said = new Set(file.map((e) => e.from));
    return JSON.stringify([...own.filter((e) => !said.has(e.from)), ...file]);
  },
  'edentext-autocorrect-lists': (_raw, now) => {
    const file = loadAutoCorrectLists();
    if (now === null) return JSON.stringify(file);
    const own = asIfStored('edentext-autocorrect-lists', now, loadAutoCorrectLists);
    return JSON.stringify({ removed: file.removed, abbreviations: union(own.abbreviations, file.abbreviations), twoInitials: union(own.twoInitials, file.twoInitials) });
  },
  'edentext-source-library': (_raw, now) =>
    JSON.stringify(mergeSources(asIfStored('edentext-source-library', now, loadSourceLibrary), loadSourceLibrary()).list),
  // The words collected from documents stay behind, and stay here.
  'edentext-word-completion': (_raw, now) => {
    const { words } = parsed(now);
    return JSON.stringify({ ...loadWordCompletion(), words: Array.isArray(words) ? words : [] });
  },
  // The user's own commands alone: neither a provider and its key nor the switch.
  'edentext-ai': (raw, now) => {
    const own = parsed(now), have = validCommands(own.commands), names = new Set(have.map((c) => c.name));
    const more = validCommands(parsed(raw).commands).filter((c) => !names.has(c.name)).map(({ name, prompt }) => ({ name: name.slice(0, NAME_MAX), prompt }));
    return have.length || more.length ? JSON.stringify({ ...own, commands: [...have, ...more] }) : null;
  },
};

const READERS: Record<string, Reader> = { ...PLAIN_READERS, ...JSON_READERS };

function readValue(key: string, raw: unknown, now: string | null): string | null {
  if (typeof raw !== 'string' || raw.length > VALUE_MAX || !Object.hasOwn(READERS, key)) return null;
  try {
    // The loaders fall back to defaults, which must not replace the user's own for an unreadable value.
    if (Object.hasOwn(JSON_READERS, key) && typeof (JSON.parse(raw) ?? '') !== 'object') return null;
    return asIfStored(key, raw, () => READERS[key](raw, now));
  } catch { return null; }
}

/** The keys a reader exists for. */
export const readableSettings = (): string[] => Object.keys(READERS);

/** The user's settings as a file takes them. */
export function settingsForBackup(): Record<string, string> {
  return Object.fromEntries(SETTING_KEYS.flatMap((key) => {
    const value = readValue(key, prefs.getItem(key), null);
    return value === null ? [] : [[key, value]];
  }));
}

/** What of a file's settings this version can take over, as it would be stored. */
export function readSettings(raw: unknown): Map<string, string> {
  const out = new Map<string, string>();
  if (!raw || typeof raw !== 'object') return out;
  for (const key of SETTING_KEYS) {
    const value = Object.hasOwn(raw, key) ? readValue(key, (raw as Record<string, unknown>)[key], prefs.getItem(key)) : null;
    if (value !== null) out.set(key, value);
  }
  return out;
}

/** Takes a file's settings over, all or none; false where the browser's storage refused. */
export const restoreSettings = (raw: unknown): boolean => restorePrefs(readSettings(raw));
