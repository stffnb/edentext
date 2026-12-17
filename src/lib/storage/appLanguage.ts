// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The UI language, persisted to localStorage. Distinct from the per-document
// spell-check language (documentLanguage.ts): this drives only the app chrome.

import { isLocale, resolveBrowserLocale, type Locale } from '../i18n/config';
import { prefs } from './prefs';

const KEY = 'edentext-app-language';

export function loadAppLanguage(): Locale {
  const saved = prefs.getItem(KEY);
  return isLocale(saved) ? saved : resolveBrowserLocale();
}

export function saveAppLanguage(locale: Locale): void {
  prefs.setItem(KEY, locale);
}
