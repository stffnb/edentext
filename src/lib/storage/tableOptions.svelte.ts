// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// LibreOffice's Table ▸ Number Recognition, **off** by default there (its
// Writer/Table/Input/NumberRecognition schema default) and so here. The locale a
// cell's number is read and written in is the document's language, as it is there.

import { loadDocumentLanguage, NO_LANGUAGE } from './documentLanguage';
import { numberLocale, type NumberLocale } from '../utils/tableFormula';
import { locale } from '../i18n/i18n.svelte';
import { localeTag } from '../utils/dateTime';
import { prefs, onRestored } from './prefs';

const KEY = 'edentext-number-recognition';

let recognize = $state(prefs.getItem(KEY) === 'true');
let lang = $state(loadDocumentLanguage());
const loc = $derived(numberLocale(tableLanguage()));

export function numberRecognition(): boolean {
  return recognize;
}

export function setNumberRecognition(on: boolean): void {
  recognize = on;
  if (on) prefs.setItem(KEY, 'true');
  else prefs.removeItem(KEY);
}

export function setTableLanguage(code: string): void {
  lang = code;
}

// A document that names no language reads its numbers in the language the app speaks —
// a Chinese UI would otherwise go on computing in US conventions.
export function tableLanguage(): string {
  return lang === NO_LANGUAGE ? localeTag(locale()) : lang;
}

export function tableNumberLocale(): NumberLocale {
  return loc;
}

onRestored(KEY, () => { recognize = prefs.getItem(KEY) === 'true'; });
