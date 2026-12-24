// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Node 26 ships its own `localStorage` global, undefined unless the process gets
// --localstorage-file, and it shadows the one jsdom installs. Modules that read
// storage at import time then throw before a single test runs.
if (!globalThis.localStorage) {
  const store = new Map<string, string>();
  const shim: Storage = {
    get length() { return store.size; },
    key: (i) => [...store.keys()][i] ?? null,
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => void store.set(k, String(v)),
    removeItem: (k) => void store.delete(k),
    clear: () => store.clear(),
  };
  Object.defineProperty(globalThis, 'localStorage', { value: shim, configurable: true });
}

// jsdom has no alert(); a load failure reporting through one would print
// "Not implemented" from every suite that builds a spell-checking editor.
globalThis.alert = () => {};

// Features still hidden in the app (src/lib/features.ts) are on in tests, so their own
// tests keep running; tests/unit/features.test.ts checks the defaults.
import { setHostFeatures } from '../src/lib/features';
setHostFeatures('all');

// An editor a test leaves open would run its timers (spelling, references) after the
// file's DOM is gone, which fails the run: each file ends by closing the ones still open.
import { Editor } from '@tiptap/core';
import { afterAll } from 'vitest';
const mounted = new Set<Editor>();
const { mount } = Editor.prototype;
Editor.prototype.mount = function (el) { mounted.add(this); mount.call(this, el); };
afterAll(() => { for (const editor of mounted) if (!editor.isDestroyed) editor.destroy(); mounted.clear(); });
