// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { mount } from 'svelte';
import App from './App.svelte';
import './styles/global.css';
import { loadTheme, applyTheme, appliedTheme, loadAccent, applyAccent } from './lib/storage/theme';
import { applyUiScale } from './lib/storage/uiScale.svelte';
import { applyIconColors } from './lib/storage/iconColors.svelte';
import { loadCatalog, locale, setLocale } from './lib/i18n/i18n.svelte';
import { reflectLocale } from './lib/i18n/config';
import { startTabPresence, pruneOldDocuments } from './lib/storage/docScope';
import { storageBlocked } from './lib/storage/prefs';
import { dragDialogs } from './lib/utils/dragWindow';
import { collabKey, embedded } from './lib/embed/mode';
import { hostDefaults, loadHostConfig } from './lib/storage/hostConfig.svelte';
import { settleNewerContent } from './lib/import/newerContent';
import { loadAppLanguage } from './lib/storage/appLanguage';
import { warmUp } from './lib/utils/warmUp';

// This tab holds its document while it lives; the ones no tab has held for a while
// and that fell out of the newest few are dropped here. An embedded editor holds none, nor
// one joining a session: its empty slot id would name the first document.
// Settled before the app mounts: the page may reload into the document it should show.
const reloading = embedded || collabKey ? null : startTabPresence().then((yes) => {
    if (!yes) void pruneOldDocuments();
    return yes;
});

dragDialogs();

// Fonts and readers load while the start screen still stands (utils/warmUp.ts).
warmUp();

// The installation's AI and dictation presets, fetched while the rest starts; the app
// mounts once they are in, so a lock or a switched-off feature holds from the first frame.
const presets = loadHostConfig();
// The installation's default theme and UI language, where the user has picked neither.
const presetLook = presets.then(() => {
    applyTheme(loadTheme());
    const start = loadAppLanguage();
    return start !== locale() ? setLocale(start, false) : undefined;
});

// Apply saved theme before mount to prevent flash of wrong theme
applyTheme(loadTheme());
applyAccent(loadAccent());
applyUiScale();
applyIconColors();

// Resolve the UI locale before mount and reflect it on <html lang dir> (chrome a11y)
reflectLocale(locale());

// Keep 'auto' in sync when system theme changes; a theme set outright (a host's) stays.
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (appliedTheme() === 'auto') applyTheme('auto');
});

// iOS zooms the page into any field with text under 16 px and leaves it there. Only there: it
// still lets a pinch zoom past this limit, which Android would not.
if (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
    const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (viewport) viewport.content += ', maximum-scale=1';
}

// Offline support (public/sw.js). Not in dev, where a worker would serve the cached
// build over the one being edited. The host application decides on an embedded one's.
if (import.meta.env.PROD && !embedded && !storageBlocked && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
    });
}

// The built page loads the app's stylesheet without blocking the first paint (appStylesheet,
// vite.config.ts); the app mounts once it applies, so it never shows or measures unstyled.
const styles = (window as { __edentextStyles?: Promise<unknown> }).__edentextStyles;

void Promise.all([presetLook, loadCatalog(locale()), styles]).then(async () => {
    if (await reloading) return;
    // A document a newer version stored loses what this one does not know, once kept whole.
    await settleNewerContent().catch((err) => console.error('[autosave] Could not check the stored document', err));
    // Drop the static crawler copy (index.html) — mount() appends instead of replacing
    document.getElementById('static-intro')?.remove();
    mount(App, { target: document.getElementById('app')! });
});
