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

const KEY = 'edentext-autocorrect';

export const DEFAULT_AUTOCORRECT: AutoCorrectOptions = {
  quotes: true, dashes: true, replacements: true, capitalize: true, twoInitials: true, urls: true,
  lists: true, emphasis: true,
};

export const AUTOCORRECT_KEYS = Object.keys(DEFAULT_AUTOCORRECT) as (keyof AutoCorrectOptions)[];

export function loadAutoCorrect(): AutoCorrectOptions {
  try {
    const raw = localStorage.getItem(KEY);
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
  localStorage.setItem(KEY, JSON.stringify(opts));
}

const ENTRIES_KEY = 'edentext-autocorrect-entries';

export function loadAutoCorrectEntries(): AutoCorrectEntry[] {
  try {
    const data = JSON.parse(localStorage.getItem(ENTRIES_KEY) ?? '[]') as unknown;
    return Array.isArray(data)
      ? data.filter((e): e is AutoCorrectEntry => typeof e?.from === 'string' && typeof e?.to === 'string')
      : [];
  } catch {
    return [];
  }
}

export function saveAutoCorrectEntries(entries: AutoCorrectEntry[]): void {
  localStorage.setItem(ENTRIES_KEY, JSON.stringify(entries));
}
