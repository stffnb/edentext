// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Preferences of the embedded and the full editor live apart on one origin (storage/prefs.ts),
// and nothing outside the wrapper reaches the browser's storage on its own.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

async function load(search: string) {
  history.replaceState(null, '', `/${search}`);
  vi.resetModules();
  return import('../../src/lib/storage/prefs');
}

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});

describe('preference namespaces', () => {
  it('keeps the full editor on its bare keys', async () => {
    const { prefs, prefKey } = await load('');
    prefs.setItem('edentext-zoom', '150');
    expect(localStorage.getItem('edentext-zoom')).toBe('150');
    expect(prefKey('edentext-zoom')).toBe('edentext-zoom');
  });

  it('puts the embedded editor under embed: and never reads the bare keys', async () => {
    localStorage.setItem('edentext-zoom', '150');
    sessionStorage.setItem('edentext-opening', 'full');
    const { prefs, tabPrefs, prefKey } = await load('?embed=1');
    expect(prefs.getItem('edentext-zoom')).toBeNull();
    expect(tabPrefs.getItem('edentext-opening')).toBeNull();
    prefs.setItem('edentext-zoom', '80');
    prefs.removeItem('edentext-theme');
    expect(localStorage.getItem('edentext-zoom')).toBe('150');
    expect(localStorage.getItem('embed:edentext-zoom')).toBe('80');
    expect(prefs.getItem('edentext-zoom')).toBe('80');
    expect(prefKey('edentext-zoom')).toBe('embed:edentext-zoom');
    const full = await load('');
    expect(full.prefs.getItem('edentext-zoom')).toBe('150');
  });
});

describe('a full storage', () => {
  it('keeps a refused setting for the page, unless another tab stores a later one', async () => {
    const { prefs } = await load('');
    prefs.setItem('edentext-zoom', '100');
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    try { prefs.setItem('edentext-zoom', '80'); } finally { full.mockRestore(); }
    expect([prefs.getItem('edentext-zoom'), localStorage.getItem('edentext-zoom')]).toEqual(['80', '100']);
    localStorage.setItem('edentext-zoom', '120');
    expect(prefs.getItem('edentext-zoom')).toBe('120');
  });
});

// Cookies blocked, a sandboxed frame or a third-party one: the browser throws at the mere look at it.
describe('a browser that blocks its storage', () => {
  it('starts, keeps the document in memory and a setting as long as the page', async () => {
    const own = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')!;
    const denied = () => { throw new DOMException('denied', 'SecurityError'); };
    for (const name of ['localStorage', 'sessionStorage']) vi.stubGlobal(name, null);
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: denied });
    try {
      const { prefs } = await load('');
      expect(prefs.getItem('edentext-zoom')).toBeNull();
      prefs.setItem('edentext-zoom', '80');
      expect(prefs.getItem('edentext-zoom')).toBe('80');
      expect(() => prefs.store('edentext-zoom', '80')).toThrow();
      const scope = await import('../../src/lib/storage/docScope');
      expect(scope.volatile).toBe(true);
      await scope.pruneOldDocuments();
      expect(await scope.listDocuments()).toEqual([]);
      expect(scope.keepAsNewDocument([['edentext-doc', '{}']])).toBeNull();
    } finally {
      Object.defineProperty(globalThis, 'localStorage', own);
      vi.unstubAllGlobals();
    }
  });
});

// Only these touch localStorage/sessionStorage themselves; everything else goes through prefs.ts.
const ALLOWED = new Set([
  // The wrapper itself.
  'src/lib/storage/prefs.ts',
  // The documents' own store (keys per document, markers, the tab's slot); embedded it lists
  // no document and keeps its own in memory (`volatile`, `markers`).
  'src/lib/storage/docScope.ts',
  // The picture sweep scans every stored document for the keys it still names; read only.
  'src/lib/storage/imageStore.ts',
  // A developer's feature switch, read only and shared on purpose: no reader sets it.
  'src/lib/features.ts',
]);

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? sources(p) : /\.(svelte|ts|js|mjs)$/.test(f) ? [p] : [];
  });
}

describe('storage access', () => {
  it('goes through the preference wrapper outside the allowlist', () => {
    const bad = sources('src').filter((f) => !ALLOWED.has(f.split('\\').join('/'))).flatMap((f) =>
      readFileSync(f, 'utf8').split('\n').map((line, i) => {
        const code = line.replace(/\/\/.*$|\/\*.*?\*\/|<!--.*?-->/g, '').trim();
        return /^\*/.test(code) || !/\b(localStorage|sessionStorage)\b/.test(code) ? null : `${f}:${i + 1}`;
      }).filter((x): x is string => !!x));
    expect(bad).toEqual([]);
  });

  it('reads the head script\'s preferences in the embedded namespace too', () => {
    const html = readFileSync('index.html', 'utf8');
    const lines = html.split('\n').filter((l) => /\b(localStorage|sessionStorage)\b/.test(l));
    expect(lines.map((l) => l.trim())).toEqual(["return h && known(h) ? h : localStorage.getItem((embed ? 'embed:' : '') + k);"]);
    expect(html).toMatch(/pref\('edentext-theme', 'theme',/);
    expect(html).toMatch(/pref\('edentext-app-language', 'locale',/);
  });

  // embed.js puts the host's theme and language in the frame's address, so they hold from the
  // first paint; they win over the reader's stored choice, are never stored and count only embedded.
  it('starts in the theme and language a host put in the frame\'s address', async () => {
    const start = async (search: string) => {
      await load(search);
      return [(await import('../../src/lib/storage/theme')).loadTheme(), (await import('../../src/lib/storage/appLanguage')).loadAppLanguage()];
    };
    localStorage.setItem('embed:edentext-theme', 'light');
    localStorage.setItem('embed:edentext-app-language', 'fr');
    expect(await start('?embed=1&theme=dark&locale=de')).toEqual(['dark', 'de']);
    expect(await start('?embed=1&theme=pink&locale=xx')).toEqual(['light', 'fr']);
    expect(await start('?embed=1')).toEqual(['light', 'fr']);
    expect((await start('?theme=allBlack&locale=de'))[0]).not.toBe('allBlack');
    expect(Object.keys(localStorage).sort()).toEqual(['embed:edentext-app-language', 'embed:edentext-theme']);
    expect(localStorage.getItem('embed:edentext-theme')).toBe('light');
    await load('?embed=1&awaitLoad=1');
    expect((await import('../../src/lib/embed/mode')).hostStart.awaitLoad).toBe(true);
    await load('?awaitLoad=1');
    expect((await import('../../src/lib/embed/mode')).hostStart.awaitLoad).toBe(false);
  });
});
