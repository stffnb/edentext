// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { LANGUAGES, tagForLanguage } from '../storage/documentLanguage';

export type SpokenLanguage = { tag: string; label: string };

// Spoken but no document language here (no interface, dictionary or grammar): those Chrome
// documents for its speech recognition, by their own names, Latin script first.
export const MORE_SPOKEN: readonly SpokenLanguage[] = [
  { tag: 'ca-ES', label: 'Català' },
  { tag: 'cs-CZ', label: 'Čeština' },
  { tag: 'da-DK', label: 'Dansk' },
  { tag: 'hr-HR', label: 'Hrvatski' },
  { tag: 'hu-HU', label: 'Magyar' },
  { tag: 'nb-NO', label: 'Norsk bokmål' },
  { tag: 'pt-BR', label: 'Português (Brasil)' },
  { tag: 'ro-RO', label: 'Română' },
  { tag: 'sk-SK', label: 'Slovenčina' },
  { tag: 'sl-SI', label: 'Slovenščina' },
  { tag: 'fi-FI', label: 'Suomi' },
  { tag: 'sv-SE', label: 'Svenska' },
  { tag: 'vi-VN', label: 'Tiếng Việt' },
  { tag: 'tr-TR', label: 'Türkçe' },
  { tag: 'bg-BG', label: 'Български' },
  { tag: 'sr-RS', label: 'Српски' },
  { tag: 'ur-PK', label: 'اردو' },
  { tag: 'hi-IN', label: 'हिन्दी' },
  { tag: 'mr-IN', label: 'मराठी' },
  { tag: 'ne-NP', label: 'नेपाली' },
  { tag: 'bn-IN', label: 'বাংলা' },
  { tag: 'gu-IN', label: 'ગુજરાતી' },
  { tag: 'ta-IN', label: 'தமிழ்' },
  { tag: 'te-IN', label: 'తెలుగు' },
  { tag: 'kn-IN', label: 'ಕನ್ನಡ' },
  { tag: 'ml-IN', label: 'മലയാളം' },
  { tag: 'th-TH', label: 'ไทย' },
];

/** The document languages by the tag a recognizer takes. */
export const DOCUMENT_SPOKEN: readonly SpokenLanguage[] = LANGUAGES.map((l) => ({ tag: tagForLanguage(l.code) ?? l.code, label: l.label }));
