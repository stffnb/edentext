// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The document's language: a main one, persisted to localStorage and round-tripped
// through the default paragraph style, plus the other slot's tag (western or asian).
// 'none' disables checking.

import { resolveBrowserLocale } from '../i18n/config';
import { docKey, docStore } from './docScope';

export const NO_LANGUAGE = 'none';

export type DocumentLanguage = string;

export interface LanguageDef {
  code: string;
  label: string;
  // Dictionary assets live at public/dictionaries/<code>/<code>.{aff,dic}.
  odf: { language: string; country: string };
  // harper.js, the local grammar engine, only knows English; a LanguageTool server does the rest.
  grammar?: true;
  // A language the document can be in without a bundled dictionary: the picker offers
  // it so the file names its language, spell-checking simply stays off.
  noDict?: true;
  // A dictionary without synonym data under public/thesaurus/.
  noThesaurus?: true;
}

// The languages a document can be in. Most carry a bundled Hunspell dictionary — add one
// by dropping a folder in public/dictionaries/<code>/ and appending an entry here; a
// `noDict` entry names its language for the file without checking it. A code has to be a valid
// BCP-47 tag: it reaches Intl as the number locale, which throws on anything else.
// Ordered as the pickers show them: labels in Latin script by alphabet, then the other scripts;
// of one language's regions the default comes first.
export const LANGUAGES: LanguageDef[] = [
  { code: 'id', label: 'Bahasa Indonesia', odf: { language: 'id', country: 'ID' } },
  { code: 'de', label: 'Deutsch', odf: { language: 'de', country: 'DE' } },
  { code: 'en', label: 'English (US)', odf: { language: 'en', country: 'US' }, grammar: true },
  { code: 'en-GB', label: 'English (UK)', odf: { language: 'en', country: 'GB' }, grammar: true },
  { code: 'es', label: 'Español (España)', odf: { language: 'es', country: 'ES' } },
  { code: 'fr', label: 'Français', odf: { language: 'fr', country: 'FR' } },
  { code: 'it', label: 'Italiano', odf: { language: 'it', country: 'IT' } },
  { code: 'nl', label: 'Nederlands', odf: { language: 'nl', country: 'NL' }, noThesaurus: true },
  { code: 'pl', label: 'Polski', odf: { language: 'pl', country: 'PL' } },
  { code: 'pt', label: 'Português (Portugal)', odf: { language: 'pt', country: 'PT' } },
  { code: 'el', label: 'Ελληνικά', odf: { language: 'el', country: 'GR' } },
  { code: 'ru', label: 'Русский', odf: { language: 'ru', country: 'RU' } },
  { code: 'uk', label: 'Українська', odf: { language: 'uk', country: 'UA' } },
  { code: 'ar', label: 'العربية', odf: { language: 'ar', country: 'SA' } },
  { code: 'fa', label: 'فارسی', odf: { language: 'fa', country: 'IR' }, noThesaurus: true },
  { code: 'ja-JP', label: '日本語', odf: { language: 'ja', country: 'JP' }, noDict: true },
  { code: 'ko-KR', label: '한국어', odf: { language: 'ko', country: 'KR' }, noThesaurus: true },
  { code: 'zh-CN', label: '中文（简体）', odf: { language: 'zh', country: 'CN' }, noDict: true },
  { code: 'zh-TW', label: '中文（繁體）', odf: { language: 'zh', country: 'TW' }, noDict: true },
];

const KEY = docKey('edentext-doc-language');
const OTHER_KEY = docKey('edentext-doc-language-other');
const TAG_KEY = docKey('edentext-doc-language-tag');

export function findLanguage(code: DocumentLanguage): LanguageDef | undefined {
  return LANGUAGES.find((l) => l.code === code);
}

export function hasGrammar(code: DocumentLanguage): boolean {
  return findLanguage(code)?.grammar === true;
}

// True where the language is known but has no bundled dictionary, so nothing is fetched
// and no importer warns about a dictionary it was never going to find.
export function hasDictionary(code: DocumentLanguage): boolean {
  const def = findLanguage(code);
  return !!def && def.noDict !== true;
}

// Synonym data exists for every dictionary but the ones that say otherwise.
export function hasThesaurus(code: DocumentLanguage): boolean {
  return hasDictionary(code) && findLanguage(code)?.noThesaurus !== true;
}

// East Asian text: both formats keep its language in their own asian slot, and both word
// processors read it only from there. The complex slot (Hebrew, Arabic) is separate.
export function isAsianTag(tag: string): boolean {
  return /^(zh|ja|ko)\b/i.test(tag.trim());
}

// Complex-script languages: both formats keep theirs in a third slot (w:lang w:bidi,
// style:language-complex), the only one either word processor reads such text from.
export function isComplexTag(tag: string): boolean {
  return /^(ar|he|fa|ur|ps|sd|ug|yi|dv|ckb|th|lo|km|hi|bn|ta|te|kn|ml|gu|pa|or|as|mr|ne|si)\b/i.test(tag.trim());
}

// Languages written from right to left: a new document in one starts with such a page.
export function isRtlTag(tag: string): boolean {
  return /^(ar|he|fa|ur|ps|sd|ug|yi|dv|ckb)\b/i.test(tag.trim());
}

// The slot of the file a tag is written to and read from.
export type LangSlot = 'west' | 'asian' | 'complex';
export function langSlot(tag: string): LangSlot {
  return isAsianTag(tag) ? 'asian' : isComplexTag(tag) ? 'complex' : 'west';
}

// Languages written in Arabic script, which number lists in its digits and letters.
export function isArabicTag(tag: string): boolean {
  return /^(ar|fa|ur|ps|sd|ug|ckb)\b/i.test(tag.trim());
}

export function isCyrillicTag(tag: string): boolean {
  return /^(ru|uk|be|bg|sr|mk)\b/i.test(tag.trim());
}

// The scripts whose list numbering the menus offer: the UI's and the document's.
export function numberingScripts(main: DocumentLanguage, other: string | null, uiLocale: string): { cjk: boolean; cyrillic: boolean; arabic: boolean; korean: boolean } {
  const tags = [tagForLanguage(main) ?? '', other ?? '', uiLocale];
  const korean = tags.some((t) => /^ko\b/i.test(t.trim()));
  return { cjk: tags.some(isAsianTag), cyrillic: tags.some(isCyrillicTag), arabic: tags.some(isArabicTag), korean };
}

// A tag's slot: a paragraph or a run carries a western and an asian language, and a tag
// in the wrong one (an older document's asian `lang`) counts for its own script.
export const westLang = (tag: unknown): string | null =>
  typeof tag === 'string' && tag && !isAsianTag(tag) ? tag : null;
export const asianLang = (tag: unknown): string | null =>
  typeof tag === 'string' && tag && isAsianTag(tag) ? tag : null;

// The document's western and asian language: its main one and the other slot's tag.
export function documentLangs(main: DocumentLanguage, other: string | null): { west: string | null; asian: string | null } {
  const tags = [tagForLanguage(main), other];
  return { west: tags.map(westLang).find(Boolean) ?? null, asian: tags.map(asianLang).find(Boolean) ?? null };
}

// The dictionary for text outside East Asian script: an East Asian document checks it
// in its western language, where it has one.
export function westernCode(main: DocumentLanguage, other: string | null): DocumentLanguage {
  const tag = tagForLanguage(main);
  if (!tag || !isAsianTag(tag)) return main;
  const west = westLang(other);
  return (west && codeForTag(west)) || main;
}

// The dictionary for the Latin words of a complex-script document: its other slot's, else
// the UI language where that is a western one with a dictionary, else English — as
// LibreOffice's western default follows the locale. Only checked with, never saved.
export function spellAltCode(main: DocumentLanguage, other: string | null, uiLocale: string): DocumentLanguage | null {
  // An East Asian document checks in its western language first: its own is the other one.
  if (isAsianTag(tagForLanguage(main) ?? '')) return westernCode(main, other) === main ? null : main;
  if (main === NO_LANGUAGE || !isComplexTag(tagForLanguage(main) ?? main)) return codeForTag(other ?? '');
  const own = other && langSlot(other) === 'west' ? codeForTag(other) : null;
  if (own) return own;
  const ui = codeForTag(uiLocale) ?? uiLocale;
  return hasDictionary(ui) && langSlot(ui) === 'west' ? ui : 'en';
}

// A file's main language from its three defaults. Both word processors write an asian and
// a complex default into every file whatever it is written in, so one of those leads only
// where most of the text is in its script, or where there is no western one. The other
// slot keeps the default of the script the text also holds.
export function mainOfSlots(
  langs: { west: string | null; asian: string | null; complex: string | null },
  script: 'asian' | 'complex' | null,
  hasComplexText = script === 'complex',
): { main: string | null; other: string | null } {
  const { west, asian, complex } = langs;
  if (asian && (script === 'asian' || (!west && !complex))) return { main: asian, other: west };
  if (complex && (script === 'complex' || !west)) return { main: complex, other: west ?? asian };
  return { main: west, other: (hasComplexText && complex) || asian };
}

// "For all text": the pick becomes the main language, and a main language of another
// slot moves to the other slot, so the text in that script keeps its language. No
// language clears both slots, as LibreOffice's "None" does.
export function pickDocumentLanguage(main: DocumentLanguage, other: string | null, code: DocumentLanguage): { main: DocumentLanguage; other: string | null } {
  if (code === NO_LANGUAGE) return { main: code, other: null };
  const was = tagForLanguage(main);
  const next = tagForLanguage(code);
  return { main: code, other: was && next && langSlot(was) !== langSlot(next) ? was : other };
}

// The Han font an East Asian document defaults to, by region; null for any other language.
const CJK_DOC_FONT: Record<string, string> = { TW: 'PMingLiU', HK: 'PMingLiU', MO: 'PMingLiU', JP: 'Yu Mincho', KR: 'Malgun Gothic' };
export function cjkDocFont(tag: string): string | null {
  if (!isAsianTag(tag)) return null;
  return CJK_DOC_FONT[odfFromTag(tag)?.country ?? ''] ?? 'SimSun';
}

function isValid(code: string): boolean {
  return code === NO_LANGUAGE || !!findLanguage(code);
}

export function loadDocumentLanguage(): DocumentLanguage {
  const code = docStore.getItem(KEY);
  return code && isValid(code) ? code : defaultDocumentLanguage();
}

// A new document's language follows the browser's, by full tag first so en-GB picks the
// British dictionary rather than the US one; resolveBrowserLocale covers the rest. A tag
// no entry claims leaves checking off rather than guessing.
export function defaultDocumentLanguage(): DocumentLanguage {
  const fromTag = codeForTag(navigator.language ?? '');
  if (fromTag) return fromTag;
  const ui = resolveBrowserLocale();
  return isValid(ui) ? ui : NO_LANGUAGE;
}

export function saveDocumentLanguage(code: DocumentLanguage): void {
  docStore.setItem(KEY, code);
}

// The main language's tag as the opened file named it (loadDocumentLanguageTag), kept while the
// document's language is still the file's: it can be one no code stands for (sv-SE, en-AU).
export function exportLanguageOf(main: DocumentLanguage, other: string | null, fileTag: string | null): ExportLanguage | null {
  const own = fileTag && (codeForTag(fileTag) ?? NO_LANGUAGE) === main ? odfFromTag(fileTag) : null;
  const odf = own ?? odfFromLanguage(main);
  return odf && { ...odf, other };
}

export function loadDocumentLanguageTag(): string | null {
  const tag = docStore.getItem(TAG_KEY);
  return tag && odfFromTag(tag) ? tag : null;
}

export function saveDocumentLanguageTag(tag: string | null): void {
  if (tag) docStore.setItem(TAG_KEY, tag);
  else docStore.removeItem(TAG_KEY);
}

export function loadDocumentLanguageOther(): string | null {
  const tag = docStore.getItem(OTHER_KEY);
  return tag && odfFromTag(tag) ? tag : null;
}

export function saveDocumentLanguageOther(tag: string | null): void {
  if (tag) docStore.setItem(OTHER_KEY, tag);
  else docStore.removeItem(OTHER_KEY);
}

// → ODF fo:language/fo:country for export; null when checking is off.
export function odfFromLanguage(code: DocumentLanguage): { language: string; country: string } | null {
  return findLanguage(code)?.odf ?? null;
}

// The document's language as the exporters take it: the main one split for ODF, plus
// the other slot's tag.
export type ExportLanguage = OdfLanguage & { other?: string | null };

/** A tag's parts: `script` ('Latn') and `variant` ('valencia') only where the tag has them. */
export type OdfLanguage = { language: string; country: string; script?: string; variant?: string };

// A full language tag ('en-US', 'sr-Latn-RS') ↔ ODF's split fo:language/fo:script/fo:country. The tag is
// what a paragraph and a run carry, so a document in a language we have no dictionary for
// still saves the one it came with.
export function odfFromTag(tag: string): OdfLanguage | null {
  const m = /^([a-z]{2,3})(?:[-_]([a-z]{4}))?(?:[-_]([a-z]{2}|\d{3}))?((?:[-_](?:[a-z\d]{5,8}|\d[a-z\d]{3}))*)$/i.exec(tag.trim());
  if (!m) return null;
  const out: OdfLanguage = { language: m[1].toLowerCase(), country: (m[3] ?? '').toUpperCase() };
  if (m[2]) out.script = m[2][0].toUpperCase() + m[2].slice(1).toLowerCase();
  if (m[4]) out.variant = m[4].slice(1).replaceAll('_', '-');
  return out;
}

// The ODF attributes of a tag's parts per slot: language, script, country, and the whole
// tag, which a file adds where the three cannot say it.
export const LANG_ATTRS = {
  west: ['fo:language', 'fo:script', 'fo:country', 'style:rfc-language-tag'],
  asian: ['style:language-asian', 'style:script-asian', 'style:country-asian', 'style:rfc-language-tag-asian'],
  complex: ['style:language-complex', 'style:script-complex', 'style:country-complex', 'style:rfc-language-tag-complex'],
} as const;

export const tagOfOdf = (l: OdfLanguage): string =>
  [l.language.toLowerCase(), l.script, l.country.toUpperCase(), l.variant].filter(Boolean).join('-');

// The dictionary code a language tag maps onto, null where we have no dictionary for it.
export function codeForTag(tag: string): DocumentLanguage | null {
  const odf = odfFromTag(tag);
  return odf ? languageFromOdf(odf.language, odf.country) : null;
}

// The tag a dictionary code stands for, for the language picker's own entries.
export function tagForLanguage(code: DocumentLanguage): string | null {
  const odf = odfFromLanguage(code);
  return odf ? tagOfOdf(odf) : null;
}

// ODF fo:language(/country) → a known code, else null (caller maps to 'none').
// Matches on language first, preferring an exact country match when present.
export function languageFromOdf(language: string, country?: string): DocumentLanguage | null {
  const lang = language.toLowerCase();
  const ctry = country?.toUpperCase();
  const byLang = LANGUAGES.filter((l) => l.odf.language.toLowerCase() === lang);
  if (!byLang.length) return null;
  if (ctry) {
    const exact = byLang.find((l) => l.odf.country.toUpperCase() === ctry);
    if (exact) return exact.code;
  }
  return byLang[0].code;
}
