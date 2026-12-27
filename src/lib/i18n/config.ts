// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// UI locale configuration. Plain module (no runes), safe to import anywhere —
// keeps appLanguage.ts and i18n.svelte.ts free of circular runes imports.

// In the order the pickers show them: names in Latin script by alphabet, then the other scripts.
export const LOCALES = ['id', 'de', 'en', 'es', 'fr', 'it', 'nl', 'pl', 'pt', 'el', 'ru', 'uk', 'ar', 'fa', 'ja', 'ko', 'zh-Hans', 'zh-Hant'] as const;
export type Locale = (typeof LOCALES)[number];

export const LOCALE_LABELS: Record<Locale, string> = {
  id: 'Bahasa Indonesia',
  de: 'Deutsch',
  en: 'English',
  es: 'Español (España)',
  fr: 'Français',
  it: 'Italiano',
  nl: 'Nederlands',
  pl: 'Polski',
  pt: 'Português (Portugal)',
  el: 'Ελληνικά',
  ru: 'Русский',
  uk: 'Українська',
  ar: 'العربية',
  fa: 'فارسی',
  ja: '日本語',
  ko: '한국어',
  'zh-Hans': '简体中文',
  'zh-Hant': '繁體中文',
};

// Languages written right to left: the interface mirrors for them. The page does not —
// a document's direction is its own (`pageRtl`, a block's `dir`).
export const RTL_LOCALES: readonly Locale[] = ['ar', 'fa'];

export function isRtlLocale(locale: string): boolean {
  return (RTL_LOCALES as readonly string[]).includes(locale);
}

/** Names the UI language and its direction on `<html>`. */
export function reflectLocale(locale: Locale): void {
  document.documentElement.lang = locale;
  document.documentElement.dir = isRtlLocale(locale) ? 'rtl' : 'ltr';
}

export function isLocale(value: string | null): value is Locale {
  return !!value && (LOCALES as readonly string[]).includes(value);
}

// Chinese is the one locale split by script rather than by language: the browser reports
// a region ('zh-CN', 'zh-TW', 'zh-Hant-HK'), and Hong Kong and Macau write traditional.
const ZH_TRADITIONAL = /^zh-(hant|tw|hk|mo)\b/;

// navigator.language ('de-AT', 'en-GB', 'zh-TW', …) → a supported locale, default 'en'.
export const resolveBrowserLocale = (): Locale => localeOfTag(navigator.language || 'en');

function localeOfTag(lang: string): Locale {
  const tag = lang.toLowerCase();
  if (tag === 'zh' || tag.startsWith('zh-')) return ZH_TRADITIONAL.test(tag) ? 'zh-Hant' : 'zh-Hans';
  const base = tag.slice(0, 2);
  return isLocale(base) ? base : 'en';
}

/** The tag that says which region the interface's reader is in: the browser's own where the
 *  interface is in its language, else one it lists for that language in the same region (a
 *  German's list ends in en-US without a US reader behind it), else the bare language. */
export function regionTag(ui: Locale): string {
  if (typeof navigator === 'undefined') return ui;
  const { language = '', languages = [] } = navigator, region = (tag: string) => /-([a-z]{2})$/i.exec(tag)?.[1];
  return [language, ...languages.filter((tag) => region(tag) === region(language))].find((tag) => tag && localeOfTag(tag) === ui) ?? ui;
}
