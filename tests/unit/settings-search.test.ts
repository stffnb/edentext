// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Settings' search: every row of the dialog has an index entry and every entry a row, and
// a query finds a setting by its label (the English one too), a choice or a shortcut.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import de from '../../src/lib/i18n/locales/de';
import { SETTINGS, searchSettings, shortcutEntries } from '../../src/lib/components/settingsIndex';

const src = readFileSync('src/lib/components/SettingsDialog.svelte', 'utf8');

describe('settings search', () => {
  it('indexes every row of the dialog, and only those', () => {
    const rows = [...src.matchAll(/<div class="row[ "][^>]*>/g)].map((m) => m[0]);
    // A row is a setting (`data-setting`) or a status line with no control of its own.
    expect(rows.filter((r) => !/data-setting|data-status/.test(r))).toEqual([]);
    const marked = [...src.matchAll(/data-setting="(\w+)"|placeRow\('(\w+)'/g)].map((m) => m[1] ?? m[2]);
    const ids = SETTINGS.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...marked].sort()).toEqual([...ids].sort());
  });

  const find = (q: string) => searchSettings(q, [...SETTINGS, ...shortcutEntries()], de).map((e) => e.id);

  it('matches labels without case or accents, the English label and a choice', () => {
    expect(find('STANDARDSCHRIFT')[0]).toBe('defaultFont');
    expect(find('rechtschreibprufung')).toContain('spellLanguage');
    expect(find('ruler')[0]).toBe('ruler');
    expect(find('dark')).toContain('theme');
  });

  it('offers a command\'s keyboard shortcut', () => {
    expect(find('speichern')).toContain('key-save');
    expect(find('zzzz')).toEqual([]);
  });
});
