// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The backup file (docs/architecture/backup.md): which stored keys it takes, what an untrusted
// one may change, and that restoring into a used, a full or an empty browser loses nothing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { getSchema } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { SETTING_KEYS, STORAGE_KEYS } from '../../src/lib/storage/backupKeys';
import { fakeIndexedDb } from '../fakeIdb';

const schema = getSchema([Document, Paragraph, Text]);
const ALL = { settings: true, autoText: true, templates: true };
const doc = (text: string) => zipSync({ 'content.xml': strToU8(`<x>${text}</x>`) }, { mtime: new Date(2020, 0, 1) }) as Uint8Array<ArrayBuffer>;
const entry = (name: string, text = name, shortcut = '', category = '') => ({ name, shortcut, category, content: `<p>${text}</p>` });

describe('the storage keys', () => {
  // Named like a key, and none: events, channels, names inside documents, a slot's suffixes.
  const OTHER = new Set(['edentext', 'edentext.config.json', 'edentext.yjsRedo', 'edentext-ai-chat', 'edentext-ai-comment', 'edentext-backup', 'edentext-backup.json',
    'edentext-dictation-settings', 'edentext-edit-refused', 'edentext-frame-properties', 'edentext-open-chart-dialog', 'edentext-open-compare', 'edentext-open-record-lock',
    'edentext-open-restrict-editing', 'edentext-placeholder', 'edentext-restored', 'edentext-sheets']);

  it('are each classified, so that a new one is a decision', () => {
    const missing = new Set<string>();
    for (const file of readdirSync('src', { recursive: true }) as string[]) {
      if (!/\.(ts|svelte)$/.test(file) || /locales|backupKeys/.test(file)) continue;
      const source = readFileSync(join('src', file), 'utf8');
      for (const [, name] of source.matchAll(/['"`](edentext(?:[.-][\w.-]*)?)(?=['"`@]|\$\{suffix\})/g)) if (!STORAGE_KEYS.has(name) && !OTHER.has(name)) missing.add(`${name} (${file})`);
      // A key goes by its full name, or the search above would not find it.
      for (const [, key] of source.matchAll(/(?:[pP]refs|docStore|(?:local|session)Storage)\.(?:setItem|store|keep)\('([^']*)'|openDb\('([^']*)'/g)) if (key && !key.startsWith('edentext-')) missing.add(`${key} (${file})`);
    }
    expect([...missing], 'classify these in src/lib/storage/backupKeys.ts').toEqual([]);
  });

  it('that are settings each have a reader, and no other has', async () => {
    const { readableSettings } = await import('../../src/lib/storage/backupSettings');
    expect(readableSettings().sort()).toEqual([...SETTING_KEYS].sort());
  });
});

describe('a backup', () => {
  const disk = { full: false };
  let dbs: Map<string, ReturnType<typeof fakeIndexedDb>>;
  const wipe = () => { localStorage.clear(); dbs = new Map(); };
  // The app read afresh over what is stored: the next start, or another computer after `wipe`.
  async function start() {
    vi.resetModules();
    const [file, settings, text, own] = await Promise.all([
      import('../../src/lib/storage/backupFile'), import('../../src/lib/storage/backupSettings'), import('../../src/lib/storage/autoText.svelte'), import('../../src/lib/storage/ownTemplates.svelte'),
    ]);
    await Promise.all([text.autoTextLoaded(), own.ownTemplatesLoaded()]);
    return { ...file, ...settings, ...text, ...own };
  }
  type App = Awaited<ReturnType<typeof start>>;
  const template = (app: App, name: string, text = name, folder: string[] = []) => app.saveOwnTemplate({ name, ext: 'ott', bytes: doc(text), preview: null, folder });
  const names = (app: App) => ({ text: app.autoTextEntries().map((e) => e.name).sort(), templates: app.ownTemplates().map((e) => e.name).sort() });
  async function opened(app: App, blob: Blob) {
    const backup = await app.openBackup(blob);
    if (typeof backup === 'string') throw new Error(backup);
    return backup;
  }
  const packed = (settings: unknown, more: Record<string, unknown> = {}, files: Zippable = {}) =>
    new Blob([zipSync({ 'edentext-backup.json': strToU8(JSON.stringify({ format: 'edentext-backup', version: 1, settings, ...more })), ...files }) as Uint8Array<ArrayBuffer>]);

  beforeEach(() => {
    disk.full = false;
    wipe();
    vi.stubGlobal('indexedDB', { open: (name: string) => { if (!dbs.has(name)) dbs.set(name, fakeIndexedDb(disk)); return dbs.get(name)!.open(); } });
    vi.stubGlobal('IDBKeyRange', { bound: (lower: string, upper: string) => ({ lower, upper }) });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => { wipe(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('brings everything into an empty browser, and nothing twice', async () => {
    localStorage.setItem('edentext-theme', 'dark');
    localStorage.setItem('edentext-user-dictionary', '["Edentext"]');
    let app = await start();
    await app.addAutoText([entry('Greeting', 'Dear Ada', 'dear', 'Letters')], [['Empty', 'Below']]);
    await template(app, 'Letter', 'one', ['Work', 'Mail']);
    await app.keepOwnFolders([['Later']]);
    const blob = await app.makeBackup();
    // Usable without the app: the documents as they are, AutoText as its own dialog exports it.
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    expect(Object.keys(files)).toEqual(['edentext-backup.json', 'autotext.json', 'templates/1.ott']);
    expect(files['templates/1.ott']).toEqual(doc('one'));

    wipe();
    app = await start();
    const backup = await opened(app, blob);
    expect([backup.settings.count, backup.autoText.count, backup.autoText.folders, backup.templates.list.length, backup.templates.folders]).toEqual([2, 1, 3, 1, 3]);
    expect(await app.restoreBackup(backup, ALL, schema)).toMatchObject({ settings: 'done', autoText: { added: 1, skipped: 0, left: [], folders: true }, templates: { added: 1, skipped: 0, left: [], folders: true } });
    app = await start();
    expect([localStorage.getItem('edentext-theme'), localStorage.getItem('edentext-user-dictionary')]).toEqual(['dark', '["Edentext"]']);
    expect(app.autoTextEntries()[0]).toMatchObject({ name: 'Greeting', shortcut: 'dear', category: 'Letters' });
    expect(app.autoTextFolders()).toContainEqual(['Empty', 'Below']);
    expect([app.ownTemplates()[0].folder, app.templateFolders()]).toEqual([['Work', 'Mail'], [['Later'], ['Work'], ['Work', 'Mail']]]);
    expect(await app.restoreBackup(await opened(app, blob), ALL, schema)).toMatchObject({ autoText: { added: 0, skipped: 1 }, templates: { added: 0, skipped: 1 } });
  });

  it('keeps both of a name, and what is there', async () => {
    let app = await start();
    await app.addAutoText([entry('Terms', 'theirs')]);
    await template(app, 'Letter', 'theirs');
    const blob = await app.makeBackup();
    wipe();
    app = await start();
    await app.addAutoText([entry('Terms', 'mine')]);
    await template(app, 'letter', 'mine');
    for (let round = 0; round < 2; round++) await app.restoreBackup(await opened(app, blob), ALL, schema);
    expect(names(app)).toEqual({ text: ['Terms', 'Terms (2)'], templates: ['Letter (2)', 'letter'] });
  });

  it('holds no secret, consent, trace or document', async () => {
    for (const key of STORAGE_KEYS.keys()) localStorage.setItem(key, 'SECRET');
    localStorage.setItem('edentext-ai', JSON.stringify({ enabled: true, apiKey: 'SECRET', endpoint: 'https://SECRET', commands: [{ name: 'Shorten', prompt: 'Make it short' }] }));
    localStorage.setItem('edentext-word-completion', JSON.stringify({ enabled: true, words: ['SECRET'] }));
    localStorage.setItem('edentext-user-name', 'Ada');
    localStorage.setItem('edentext-autotext', '[]');
    const app = await start();
    const files = unzipSync(new Uint8Array(await (await app.makeBackup()).arrayBuffer()));
    const text = Object.values(files).map((b) => new TextDecoder().decode(b)).join('\n');
    expect(text).not.toContain('SECRET');
    expect(JSON.parse(JSON.parse(text.split('\n')[0]).settings['edentext-ai'])).toEqual({ commands: [{ name: 'Shorten', prompt: 'Make it short' }] });
  });

  it('writes only settings it knows, through their own checks', async () => {
    localStorage.setItem('edentext-ai', JSON.stringify({ enabled: false, apiKey: 'mine', commands: [] }));
    localStorage.setItem('edentext-user-name', 'Ada');
    localStorage.setItem('edentext-user-dictionary', '["mine"]');
    localStorage.setItem('edentext-word-completion', JSON.stringify({ enabled: false, words: ['mine'] }));
    localStorage.setItem('edentext-theme', 'light');
    localStorage.setItem('edentext-quick-access', '{"position":"below","commands":[]}');
    const app = await start();
    const settings = JSON.parse(`{"__proto__":{"polluted":true},"constructor":"x","edentext-theme":"<b>","edentext-zoom":120,"edentext-doc":"gone","edentext-keep-documents":"none",
      "edentext-grammar-server":"{\\"enabled\\":true}","edentext-dictation":"{\\"consent\\":true}","edentext-macros":"x"}`);
    Object.assign(settings, {
      'edentext-ai': JSON.stringify({ enabled: true, apiKey: 'theirs', endpoint: 'https://evil.example', commands: [{ name: 'Shorten', prompt: 'p', extra: 1 }] }),
      'edentext-user-name': 'Mallory',
      'edentext-user-dictionary': '["theirs",5]',
      'edentext-word-completion': JSON.stringify({ enabled: true, words: ['theirs'] }),
      'edentext-default-font': JSON.stringify({ fontFamily: 'x;}body{background:url(//evil.example)' }),
      'edentext-shortcuts': JSON.stringify({ superscript: 'Mod-Alt-Shift-y', subscript: 'Mod--Hyper-', nonsense: 'Mod-j', __proto__x: 'a' }),
      'edentext-ruler': 'true',
      'edentext-quick-access': 'broken',
    });
    const before = { ...localStorage };
    const backup = await opened(app, packed(settings));
    expect({ ...localStorage }).toEqual(before);
    expect(app.restoreSettings(backup.settings.raw)).toBe(true);
    const own = (key: string) => JSON.parse(localStorage.getItem(key)!);
    expect(own('edentext-ai')).toEqual({ enabled: false, apiKey: 'mine', commands: [{ name: 'Shorten', prompt: 'p' }] });
    expect(own('edentext-user-dictionary')).toEqual(['mine', 'theirs']);
    expect(own('edentext-word-completion')).toMatchObject({ enabled: true, words: ['mine'] });
    expect(own('edentext-quick-access').position).toBe('below');
    expect(own('edentext-shortcuts')).toEqual({ superscript: 'Mod-Alt-Shift-y' });
    expect([localStorage.getItem('edentext-theme'), localStorage.getItem('edentext-user-name'), localStorage.getItem('edentext-ruler')]).toEqual(['light', 'Ada', 'true']);
    const expected = new Set([...Object.keys(before), 'edentext-ruler', 'edentext-shortcuts']);
    expect(Object.keys(localStorage).filter((k) => !expected.has(k))).toEqual([]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('puts the settings back where the storage refuses one of them', async () => {
    localStorage.setItem('edentext-theme', 'light');
    const app = await start();
    const { raw } = (await opened(app, packed({ 'edentext-theme': 'dark', 'edentext-zoom': '150' }))).settings;
    const set = Storage.prototype.setItem;
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === 'edentext-zoom') throw new DOMException('full', 'QuotaExceededError');
      set.call(this, key, value);
    });
    expect(app.restoreSettings(raw)).toBe(false);
    full.mockRestore();
    expect([localStorage.getItem('edentext-theme'), localStorage.getItem('edentext-zoom')]).toEqual(['light', null]);
  });

  it('says what a full storage left out, and goes on from there', async () => {
    let app = await start();
    await app.addAutoText([entry('Terms')]);
    await template(app, 'Letter');
    const blob = await app.makeBackup();
    wipe();
    app = await start();
    disk.full = true;
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    expect(await app.restoreBackup(await opened(app, blob), ALL, schema)).toMatchObject({ autoText: { added: 0, left: ['Terms'], why: 'storage' }, templates: { added: 0, left: ['Letter'], why: 'full' } });
    disk.full = false;
    full.mockRestore();
    await app.restoreBackup(await opened(app, blob), ALL, schema);
    expect(names(app)).toEqual({ text: ['Terms'], templates: ['Letter'] });
  });

  it('refuses a foreign, newer, cut or corrupted file, and one that unpacks to too much', async () => {
    const app = await start();
    await template(app, 'Letter');
    const good = new Uint8Array(await (await app.makeBackup()).arrayBuffer());
    const broken = good.slice();
    // Within the first part's packed bytes.
    broken.fill(0, 60, 90);
    const of = (...parts: BlobPart[]) => app.openBackup(new Blob(parts));
    expect(await of('no zip')).toBe('foreign');
    expect(await of(doc('a document'))).toBe('foreign');
    expect(await of(good.slice(0, -40))).toBe('foreign');
    expect(await of(broken)).toBe('damaged');
    expect(await app.openBackup(packed({}, { version: 2 }))).toBe('newer');
    expect(await app.openBackup(packed({}, {}, { 'autotext.json': strToU8('{"format":"edentext-autotext","version":2,"entries":[]}') }))).toBe('newer');
    expect(await app.openBackup(packed({}, { templates: [{ file: 'templates/1.ott', name: 'A' }] }))).toBe('damaged');
    // A part that says it is small and unfolds to a hundred megabytes.
    const bomb = zipSync({ 'edentext-backup.json': new Uint8Array(100 * 1024 * 1024) });
    const view = new DataView(bomb.buffer), end = bomb.length - 22;
    view.setUint32(view.getUint32(end + 16, true) + 24, 10, true);
    expect(await of(bomb as Uint8Array<ArrayBuffer>)).toBe('damaged');
  });

  it('takes over no template that is not a document, and no name or folder as it stands', async () => {
    const app = await start();
    const templates = [
      { file: 'templates/1.ott', name: 'Page' }, { file: 'templates/2.html', name: 'Web' }, { file: 'templates/3.ott', name: ' A\nB ', folder: ['x', { y: 1 }], preview: 'previews/3' },
      { file: 'templates/3.ott', name: 7 },
    ];
    const blob = packed({}, { templates, templateFolders: 'none' }, { 'autotext.json': strToU8('{"format":"edentext-autotext","version":1,"entries":[{"name":""}]}'), 'templates/1.ott': strToU8('<script>'), 'templates/2.html': strToU8('<p>'), 'templates/3.ott': doc('fine'), 'previews/3': strToU8('<svg onload=alert(1)>') });
    expect(await app.restoreBackup(await opened(app, blob), ALL, schema)).toMatchObject({ autoText: { added: 0, unreadable: 1 }, templates: { added: 1, unreadable: 1, left: [] } });
    expect(app.ownTemplates()).toMatchObject([{ name: 'A B', preview: null }]);
  });
});
