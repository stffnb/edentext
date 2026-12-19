// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// An installation's `spelling` switch and `defaults` (edentext.config.json, embed options):
// the host's value beats the file's, a user's own choice beats both, and nothing preset is stored.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const serve = (config: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(config))));

// Fresh modules, so each preference is read from storage as at a page load.
async function boot(config: unknown) {
  vi.resetModules();
  serve(config);
  const host = await import('../../src/lib/storage/hostConfig.svelte');
  await host.loadHostConfig();
  return {
    host,
    spelling: await import('../../src/lib/spell/spelling.svelte'),
    grammar: await import('../../src/lib/spell/grammar.svelte'),
    unit: await import('../../src/lib/i18n/lengthUnit.svelte'),
    autoCorrect: await import('../../src/lib/storage/autoCorrect.svelte'),
    theme: await import('../../src/lib/storage/theme'),
    language: await import('../../src/lib/storage/appLanguage'),
    toolbars: await import('../../src/lib/storage/floatingToolbars.svelte'),
  };
}

describe('installation presets', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => { vi.unstubAllGlobals(); vi.doUnmock('../../src/lib/spell/dictionary'); });

  it('starts unset preferences at the defaults, embed over file, and keeps a user choice', async () => {
    const file = { defaults: { spelling: false, grammar: true, autoCorrect: false, unit: 'mm', ruler: false, floatingToolbars: false, zoom: 'pageWidth', theme: 'dark', locale: 'de' } };
    let m = await boot(file);
    expect(m.spelling.spellingOn()).toBe(false);
    expect(m.grammar.grammarEnabled()).toBe(true);
    expect(m.unit.lengthUnit()).toBe('mm');
    expect(Object.values(m.autoCorrect.autoCorrect()).every((v) => v === false)).toBe(true);
    expect(m.theme.loadTheme()).toBe('dark');
    expect(m.theme.loadRuler()).toBe(false);
    expect(m.toolbars.floatingToolbars()).toBe(false);
    expect(m.language.loadAppLanguage()).toBe('de');
    expect(m.host.hostDefaults().zoom).toBe('pageWidth');
    expect(Object.keys(localStorage).filter((k) => !k.startsWith('edentext-live'))).toEqual([]); // a preset is never stored

    // The embedding host's defaults override the file's field by field.
    m.host.setEmbedHostConfig('defaults', { unit: 'in', grammar: false });
    expect(m.unit.lengthUnit()).toBe('in');
    expect(m.grammar.grammarEnabled()).toBe(false);
    expect(m.theme.loadTheme()).toBe('dark');

    // What the user picks is stored and wins over every default, after a reload too.
    m.spelling.setSpellingOn(true);
    m.grammar.setGrammarEnabled(true);
    m.unit.setLengthUnit('pt');
    m.autoCorrect.setAutoCorrect({ ...m.autoCorrect.autoCorrect(), quotes: true });
    m.theme.saveTheme('light');
    m.toolbars.setFloatingToolbars(true);
    m = await boot({ defaults: { spelling: false, grammar: false, unit: 'mm', theme: 'dark', floatingToolbars: false } });
    m.host.setEmbedHostConfig('defaults', { unit: 'cm' });
    expect(m.spelling.spellingOn()).toBe(true);
    expect(m.grammar.grammarEnabled()).toBe(true);
    expect(m.unit.lengthUnit()).toBe('pt');
    expect(m.autoCorrect.autoCorrect().quotes).toBe(true);
    expect(m.autoCorrect.autoCorrect().dashes).toBe(false);
    expect(m.theme.loadTheme()).toBe('light');
    expect(m.toolbars.floatingToolbars()).toBe(true);
  });

  it('ignores unknown keys and wrong types', async () => {
    const m = await boot({ defaults: { spelling: 'no', unit: 'furlong', zoom: 5000, theme: 'pink', locale: 'xx', ruler: 1, floatingToolbars: 'off', extra: true }, spelling: { enabled: 'off', locked: true } });
    expect(m.host.hostDefaults()).toEqual({});
    expect(m.host.hostSpelling()).toEqual({});
    expect(m.toolbars.floatingToolbars()).toBe(true); // on unless switched off
    m.host.setEmbedHostConfig('defaults', { zoom: 150, locale: 'fr', grammar: 'yes' });
    expect(m.host.hostDefaults()).toEqual({ zoom: 150, locale: 'fr' });
    m.host.setEmbedHostConfig('defaults', false); // not a switch: drops the host's defaults
    expect(m.host.hostDefaults()).toEqual({});
  });

  it('switches spelling off above the user and fetches no dictionary', async () => {
    const loads: string[] = [];
    vi.resetModules();
    vi.doMock('../../src/lib/spell/dictionary', () => ({
      loadChecker: async (code: string) => { loads.push(code); return { correct: () => false, suggest: () => ['x'], add: () => {} }; },
    }));
    localStorage.setItem('edentext-spell-check', 'true');
    serve({ spelling: { enabled: false } });
    const host = await import('../../src/lib/storage/hostConfig.svelte');
    const { spellingOn, spellingChosen } = await import('../../src/lib/spell/spelling.svelte');
    const { spellController } = await import('../../src/lib/spell/controller');
    await host.loadHostConfig();
    const settle = () => new Promise((r) => setTimeout(r, 0));
    await spellController.setLanguage('de');
    expect([spellingOn(), spellingChosen()]).toEqual([false, true]);
    expect(spellController.check('Wrod')).toBe(true);
    expect(spellController.suggest('Wrod')).toEqual([]);
    expect(spellController.isEnabled()).toBe(false);
    await settle();
    expect(loads).toEqual([]);
    // A host's `true` leaves the file's word; its own field overrides it, and the check loads.
    host.setEmbedHostConfig('spelling', true);
    expect(spellingOn()).toBe(false);
    host.setEmbedHostConfig('spelling', { enabled: true });
    expect(spellingOn()).toBe(true);
    spellController.check('Wrod');
    await settle();
    expect(loads).toEqual(['de']);
    expect(spellController.check('Wrod')).toBe(false);
  });

  it('lets an embedding host switch it off over the file', async () => {
    const m = await boot({});
    expect(m.spelling.spellingOn()).toBe(true);
    m.host.setEmbedHostConfig('spelling', false);
    expect([m.spelling.spellingOn(), m.spelling.spellingHostOff()]).toEqual([false, true]);
    m.host.setEmbedHostConfig('spelling', true);
    expect(m.spelling.spellingOn()).toBe(true);
  });
});
