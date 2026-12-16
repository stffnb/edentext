// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A LanguageTool server (`POST /v2/check`) as the grammar engine for the languages Harper
// does not know. Only ever the installation's or the user's own server, never a default
// one. Several textblocks of one language go out as one text, their offsets mapped back.

import type { GrammarFix, GrammarLint } from './grammar.svelte';

/** One block to check: its text (document offsets) and LanguageTool's language code. */
export type LtItem = { text: string; lang: string };

// Our document languages (`LANGUAGES`) in LanguageTool's codes; a variant where the server
// has one, since a bare `de` or `pt` skips the rules tied to a country.
const LT_CODES: Record<string, string> = {
  en: 'en-US', 'en-GB': 'en-GB', de: 'de-DE', es: 'es', fr: 'fr', it: 'it', pt: 'pt-PT',
  el: 'el-GR', ru: 'ru-RU', uk: 'uk-UA', pl: 'pl-PL', nl: 'nl', ar: 'ar', fa: 'fa', 'ja-JP': 'ja-JP', 'zh-CN': 'zh-CN',
};

/** LanguageTool's code for a document language, undefined where it has no rules. */
export function ltLanguage(code: string | undefined): string | undefined {
  return code && Object.hasOwn(LT_CODES, code) ? LT_CODES[code] : undefined;
}

/** The check route: a bare address or one ending in `/v2` gets `/v2/check` appended. */
export function checkUrl(address: string): string {
  const base = address.trim().replace(/\/+$/, '');
  if (/\/v2\/check$/.test(base)) return base;
  return /\/v2$/.test(base) ? `${base}/check` : `${base}/v2/check`;
}

// Joins the blocks of one request; no match spans it, and one that would is dropped.
const SEP = '\n\n';
// Hunspell stays the spelling source, as with Harper.
const SPELLING_CATEGORIES = new Set(['TYPOS', 'SPELLING']);
const MAX_FIXES = 5;
const MIN_GAP_MS = 500;
const TIMEOUT_MS = 20_000;
const FIRST_BACKOFF_MS = 2_000;
const MAX_BACKOFF_MS = 60_000;

/** A request that failed, or one not sent because the server asked for a pause. */
export class GrammarServerError extends Error {
  constructor(message: string, readonly retryIn: number, readonly paused = false) { super(message); }
}

type LtMatch = {
  message?: string;
  offset: number;
  length: number;
  replacements?: { value?: string }[];
  rule?: { issueType?: string; category?: { id?: string } };
};

// LanguageTool marks the words it suggests in its message: `<suggestion>runs</suggestion>`.
const plainMessage = (m: unknown) => (typeof m === 'string' ? m.replace(/<\/?suggestion>/g, '"') : '');

function isSpelling(m: LtMatch): boolean {
  return m.rule?.issueType === 'misspelling' || SPELLING_CATEGORIES.has(m.rule?.category?.id ?? '');
}

function toFixes(m: LtMatch): GrammarFix[] {
  if (!Array.isArray(m.replacements)) return [];
  return m.replacements.filter((r) => r && typeof r === 'object').slice(0, MAX_FIXES)
    .map((r) => (r.value && typeof r.value === 'string' ? { kind: 'replace' as const, text: r.value } : { kind: 'remove' as const, text: '' }));
}

/** Splits one reply's matches back onto the blocks, offsets relative to each block. */
export function splitMatches(texts: string[], matches: LtMatch[]): GrammarLint[][] {
  const out: GrammarLint[][] = texts.map(() => []);
  const starts: number[] = [];
  let at = 0;
  for (const text of texts) {
    starts.push(at);
    at += text.length + SEP.length;
  }
  for (const m of matches) {
    // A reply is data from the network: a match without whole-number offsets is no finding.
    if (!m || typeof m !== 'object' || !Number.isSafeInteger(m.offset) || !Number.isSafeInteger(m.length) || m.length <= 0 || m.offset < 0) continue;
    if (isSpelling(m)) continue;
    let i = starts.length - 1;
    while (i > 0 && starts[i] > m.offset) i--;
    const from = m.offset - starts[i];
    const to = from + m.length;
    if (from < 0 || to > texts[i].length) continue;
    out[i].push({ from, to, message: plainMessage(m.message ?? ''), fixes: toFixes(m) });
  }
  return out;
}

/** One server: requests one after another, at least `MIN_GAP_MS` apart, backing off on failure. */
export class LanguageToolClient {
  private nextAt = 0;
  private backoff = 0;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    readonly address: string,
    private readonly fetchImpl: typeof fetch = (...a) => fetch(...a),
    private readonly now: () => number = Date.now,
  ) {}

  /** Findings per item, in the items' order; throws `GrammarServerError` when the server fails. */
  async check(items: LtItem[], maxChars = 4000): Promise<GrammarLint[][]> {
    const out: GrammarLint[][] = items.map(() => []);
    const groups = new Map<string, number[]>();
    items.forEach((item, i) => {
      if (!item.text.trim()) return;
      const g = groups.get(item.lang) ?? [];
      groups.set(item.lang, g);
      g.push(i);
    });
    for (const [lang, indices] of groups) {
      // A long batch is split again, so one request stays a few kB.
      for (let k = 0; k < indices.length;) {
        const part: number[] = [];
        let size = 0;
        while (k < indices.length && (!part.length || size + items[indices[k]].text.length <= maxChars)) {
          size += items[indices[k]].text.length + SEP.length;
          part.push(indices[k++]);
        }
        const texts = part.map((i) => items[i].text);
        const lints = splitMatches(texts, await this.request(texts.join(SEP), lang));
        part.forEach((i, j) => (out[i] = lints[j]));
      }
    }
    return out;
  }

  private request(text: string, language: string): Promise<LtMatch[]> {
    const run = this.chain.then(() => this.send(text, language));
    this.chain = run.catch(() => {});
    return run;
  }

  private async send(text: string, language: string): Promise<LtMatch[]> {
    const wait = this.nextAt - this.now();
    if (this.backoff && wait > 0) throw new GrammarServerError('grammar server paused', wait, true);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    this.nextAt = this.now() + MIN_GAP_MS;
    const body = new URLSearchParams({ text, language, disabledCategories: 'TYPOS' });
    let res: Response;
    try {
      res = await this.fetchImpl(checkUrl(this.address), { method: 'POST', body, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      throw this.fail(`${(err as Error)?.message ?? err} (${this.address})`);
    }
    if (!res.ok) {
      const after = Number(res.headers.get('Retry-After'));
      throw this.fail(`${res.status} ${res.statusText} (${this.address})`, after > 0 ? after * 1000 : 0);
    }
    const reply = await res.json().catch(() => null) as { matches?: LtMatch[] } | null;
    if (!reply || !Array.isArray(reply.matches)) throw this.fail(`no LanguageTool reply (${this.address})`);
    this.backoff = 0;
    return reply.matches;
  }

  private fail(message: string, asked = 0): GrammarServerError {
    this.backoff = Math.min(MAX_BACKOFF_MS, this.backoff ? this.backoff * 2 : FIRST_BACKOFF_MS);
    const pause = Math.max(asked, this.backoff);
    this.nextAt = this.now() + pause;
    return new GrammarServerError(message, pause);
  }
}
