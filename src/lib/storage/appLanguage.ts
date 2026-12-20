// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The UI language, persisted to localStorage. Distinct from the per-document
// spell-check language (documentLanguage.ts): this drives only the app chrome.

import { isLocale, resolveBrowserLocale, type Locale } from '../i18n/config';
import { prefs } from './prefs';
import { hostDefaults } from './hostConfig.svelte';
import { hostStart } from '../embed/mode';

const KEY = 'edentext-app-language';

/** The language to start in: a host's from the frame's address (not stored), else the reader's. */
export function loadAppLanguage(): Locale {
  if (isLocale(hostStart.locale)) return hostStart.locale;
  const saved = prefs.getItem(KEY);
  return isLocale(saved) ? saved : hostDefaults().locale ?? resolveBrowserLocale();
}

/** Whether the user has picked a UI language themselves. */
export const appLanguageStored = (): boolean => isLocale(prefs.getItem(KEY));

export function saveAppLanguage(locale: Locale): void {
  prefs.setItem(KEY, locale);
}
