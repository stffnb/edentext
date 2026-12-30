// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { prefs } from './prefs';

// LibreOffice's Tools ▸ AutoCorrect Options ▸ Options / Localized Options, on by
// default as they are there. `urls` gates the Link extension's autolink, the rest
// the rules in editor/extensions/autoCorrect.ts.

export type AutoCorrectOptions = {
  quotes: boolean;
  dashes: boolean;
  replacements: boolean;
  capitalize: boolean;
  twoInitials: boolean;
  urls: boolean;
  // Numbered and bulleted lists from a typed `1.`/`-`/`*` once Enter ends the paragraph.
  lists: boolean;
  // `*bold*` and `_italic_` (and Markdown's doubled forms) as real formatting.
  emphasis: boolean;
};

/** One of the user's own replacements, applied once the word is finished. */
export type AutoCorrectEntry = { from: string; to: string };

// LibreOffice's symbol entries of the replacement table. Each fires on the character that
// closes it (the fractions once the number is finished); an own entry with the same `from`
// changes what it becomes, and `removed` switches it off.
export const BUILTIN_REPLACEMENTS: readonly AutoCorrectEntry[] = [
  { from: '<==>', to: '⇔' }, { from: '<-->', to: '↔' }, { from: '-->', to: '→' }, { from: '<--', to: '←' },
  { from: '==>', to: '⇒' }, { from: '<==', to: '⇐' }, { from: '(C)', to: '©' }, { from: '(R)', to: '®' },
  { from: '(TM)', to: '™' }, { from: '+/-', to: '±' }, { from: '...', to: '…' }, { from: '->', to: '→' },
  { from: '1/2', to: '½' }, { from: '1/4', to: '¼' }, { from: '3/4', to: '¾' },
];

/**
 * The editable lists beside the options: the symbol entries switched off, LibreOffice's
 * exceptions — abbreviations after which the next word keeps its small letter, and words
 * whose TWo INitials stay.
 */
export type AutoCorrectLists = { removed: string[]; abbreviations: string[]; twoInitials: string[] };

// LibreOffice's exception lists for the UI languages, kept short; matched without case
// and without the final full stop, whatever the text's language.
export const DEFAULT_AUTOCORRECT_LISTS: AutoCorrectLists = {
  removed: [],
  abbreviations: [
    'e.g.', 'i.e.', 'etc.', 'vs.', 'cf.', 'Mr.', 'Mrs.', 'Ms.', 'Dr.', 'Prof.', 'No.', 'Fig.', 'Vol.',
    'z.B.', 'd.h.', 'bzw.', 'ca.', 'usw.', 'ggf.', 'evtl.', 'Nr.', 'bspw.', 'inkl.', 'vgl.', 'u.a.', 'Abb.',
    'zzgl.', 'abzgl.', 'exkl.', 'Tel.', 'Str.',
    'т.д.', 'т.е.', 'т.п.', 'и.о.', 'др.', 'рис.', 'см.', 'стр.', 'тыс.', 'руб.', 'напр.',
  ],
  twoInitials: ['CDs', 'IDs', 'PCs', 'TVs', 'DJs', 'MPs', 'MHz', 'GHz', 'THz', 'MSc', 'BSc', 'MPhil', 'DPhil', 'MEng', 'BEng', 'USt', 'VSt'],
};

const KEY = 'edentext-autocorrect';

export const DEFAULT_AUTOCORRECT: AutoCorrectOptions = {
  quotes: true, dashes: true, replacements: true, capitalize: true, twoInitials: true, urls: true,
  lists: true, emphasis: true,
};

export const AUTOCORRECT_KEYS = Object.keys(DEFAULT_AUTOCORRECT) as (keyof AutoCorrectOptions)[];

/** Whether the user has set the options; until then the installation's default holds. */
export function autoCorrectStored(): boolean {
  try { return prefs.getItem(KEY) !== null; } catch { return false; }
}

export function loadAutoCorrect(): AutoCorrectOptions {
  try {
    const raw = prefs.getItem(KEY);
    if (!raw) return { ...DEFAULT_AUTOCORRECT };
    const data = JSON.parse(raw) as Partial<AutoCorrectOptions>;
    const out = { ...DEFAULT_AUTOCORRECT };
    for (const key of AUTOCORRECT_KEYS) if (typeof data[key] === 'boolean') out[key] = data[key];
    return out;
  } catch {
    return { ...DEFAULT_AUTOCORRECT };
  }
}

export function saveAutoCorrect(opts: AutoCorrectOptions): void {
  prefs.setItem(KEY, JSON.stringify(opts));
}

const ENTRIES_KEY = 'edentext-autocorrect-entries';

export function loadAutoCorrectEntries(): AutoCorrectEntry[] {
  try {
    const data = JSON.parse(prefs.getItem(ENTRIES_KEY) ?? '[]') as unknown;
    return Array.isArray(data)
      ? data.filter((e): e is AutoCorrectEntry => typeof e?.from === 'string' && typeof e?.to === 'string')
      : [];
  } catch {
    return [];
  }
}

export function saveAutoCorrectEntries(entries: AutoCorrectEntry[]): void {
  prefs.keep(ENTRIES_KEY, JSON.stringify(entries));
}

const LISTS_KEY = 'edentext-autocorrect-lists';

const strings = (v: unknown): string[] | null =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null;

export function loadAutoCorrectLists(): AutoCorrectLists {
  try {
    const data = JSON.parse(prefs.getItem(LISTS_KEY) ?? '{}') as Record<string, unknown>;
    return {
      removed: strings(data.removed) ?? [],
      abbreviations: strings(data.abbreviations) ?? [...DEFAULT_AUTOCORRECT_LISTS.abbreviations],
      twoInitials: strings(data.twoInitials) ?? [...DEFAULT_AUTOCORRECT_LISTS.twoInitials],
    };
  } catch {
    return structuredClone(DEFAULT_AUTOCORRECT_LISTS);
  }
}

export function saveAutoCorrectLists(lists: AutoCorrectLists): void {
  prefs.keep(LISTS_KEY, JSON.stringify(lists));
}
