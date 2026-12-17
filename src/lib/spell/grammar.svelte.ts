// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Grammar checking through harper.js — a local Rust/WASM prose linter, English only —
// and, for the other languages, an optional LanguageTool server (languageTool.ts).
// A reactive singleton like storage/printMarkup.svelte.ts: the language picker flips it,
// the grammarCheck extension reads it. Off by default; the binary is 16 MB.

import { hasGrammar, NO_LANGUAGE, type DocumentLanguage } from '../storage/documentLanguage';
import { hostDefaults, hostGrammar } from '../storage/hostConfig.svelte';
import { embedded } from '../embed/mode';
import { featureOn } from '../features';
import { reportLoadFailure } from '../utils/loadFailure';
import { t } from '../i18n/i18n.svelte';
import { GrammarServerError, LanguageToolClient, ltLanguage } from './languageTool';
import { prefs } from '../storage/prefs';

const KEY = 'edentext-grammar-check'; // app-wide; missing key = the installation's default, else off
// The user's LanguageTool server and whether it checks English too; absent at the defaults.
const SERVER_KEY = 'edentext-grammar-server';
export type GrammarServerSettings = { server: string; all: boolean };

// A finding as plain data: Harper's Lint/Suggestion hold wasm pointers, and a
// decoration spec has to outlive them.
export type GrammarFix = { kind: 'replace' | 'remove' | 'insertAfter'; text: string };
export type GrammarLint = { from: number; to: number; message: string; fixes: GrammarFix[] };

// Hunspell stays the sole spelling authority — otherwise two waves of squiggles and two
// suggestion lists on the same word (Harper offers "Uber" for "Über").
const DROP = new Set(['spelling', 'typo']);

type Linter = {
  lint(text: string, opts: { language: 'plaintext' }): Promise<unknown[]>;
  setDialect(dialect: number): Promise<void>;
};

const storedChoice = prefs.getItem(KEY);
let chosen = $state<boolean | null>(storedChoice === 'true' ? true : storedChoice === 'false' ? false : null);
const isOn = (): boolean => chosen ?? hostDefaults().grammar ?? false;
let loading = $state(false);
let linter: Linter | null = $state.raw(null);
let code: DocumentLanguage = $state('');

function loadServerSettings(): GrammarServerSettings {
  try {
    const raw = JSON.parse(prefs.getItem(SERVER_KEY) ?? 'null');
    return { server: typeof raw?.server === 'string' ? raw.server : '', all: raw?.all === true };
  } catch {
    return { server: '', all: false };
  }
}
let serverSettings = $state(loadServerSettings());

// Harper's Dialect enum; importing it would pull the 16 MB module into the bundle.
const DIALECT_AMERICAN = 0;
const DIALECT_BRITISH = 1;

function applyDialect(): void {
  void linter?.setDialect(code === 'en-GB' ? DIALECT_BRITISH : DIALECT_AMERICAN);
}

const ignored = new Set<string>(); // session-only "Ignore all"
const subs = new Set<() => void>();

function notify(): void {
  for (const cb of subs) cb();
}

const SETUP_TIMEOUT_MS = 60_000;

let pending: Promise<Linter | null> | null = null;
function load(): Promise<Linter | null> {
  if (!pending) {
    pending = (async () => {
      const [{ WorkerLinter }, { binary }] = await Promise.all([import('harper.js'), import('harper.js/binary')]);
      // A worker, not LocalLinter: one long paragraph costs 50 ms of wasm, which would
      // be a dropped frame in the middle of typing. Findings come back as wasm objects,
      // so the 16 MB binary lands in both threads: one after the other, since Chromium
      // fails one of two parallel fetches of a response a server compresses on the fly.
      await binary.setup();
      const l = new WorkerLinter({ binary });
      // harper.js never rejects when its worker dies (a CSP blocking blob: workers, a
      // failed wasm instantiation), so setup() would hang with no error to report.
      const worker = (l as unknown as { worker: Worker }).worker;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          l.setup(),
          new Promise<never>((_, reject) => {
            worker.addEventListener('error', (e) => reject(e.error ?? new Error(e.message || 'harper.js worker failed')));
            // Fixed timeout; a very slow link fetching 2x16 MB could hit it.
            timer = setTimeout(() => reject(new Error('harper.js setup timed out')), SETUP_TIMEOUT_MS);
          }),
        ]);
      } catch (err) {
        worker.terminate();
        throw err;
      } finally {
        clearTimeout(timer);
      }
      return l as unknown as Linter;
    })().catch((err) => {
      pending = null; // allow a retry
      console.error('[grammar] failed to load harper.js:', err);
      reportLoadFailure(t().dialogs.couldNotLoadGrammar, err);
      return null;
    });
  }
  return pending;
}

// With a server that checks every language, the 16 MB of Harper are never fetched.
const harperNeeded = () => !(serverSettings.all && grammarServer());

function ensureLoaded(): void {
  if (linter || loading || !isOn() || !harperNeeded()) return;
  loading = true;
  void load().then((l) => {
    loading = false;
    linter = l;
    // Nothing to check with: the checkbox goes back off, so the state matches what
    // the user sees and a second click retries.
    if (!l) { chosen = false; notify(); return; }
    applyDialect();
    notify();
  });
}

export function grammarEnabled(): boolean {
  return isOn();
}

export function setGrammarEnabled(on: boolean): void {
  if (on === isOn()) return;
  chosen = on;
  prefs.setItem(KEY, String(on));
  // Switching off stops the checking but does not free the wasm —
  // its memory never shrinks; only a reload gives it back.
  ensureLoaded();
  notify();
}

export function grammarLoading(): boolean {
  return loading;
}

// The document's own language — the fallback for a block that names none.
export function grammarLanguage(): DocumentLanguage {
  return code;
}

export function grammarReady(): boolean {
  // A server checks its languages while Harper is still loading; English follows once it is in.
  return isOn() && (linter !== null || grammarServer() !== null);
}

/** The LanguageTool server in use: the installation's when it locks it, else the user's own, else the installation's. */
export function grammarServer(): { address: string; installation: boolean } | null {
  // Hidden, English is checked by Harper alone (`features.ts`).
  if (!featureOn('languageTool')) return null;
  const host = hostGrammar();
  const own = serverSettings.server.trim();
  if (own && !host.locked) return { address: own, installation: false };
  return host.server ? { address: host.server, installation: true } : null;
}

/** The server's host as the notices name it, e.g. `lt.example.org` or `localhost:8081`. */
export function grammarServerHost(): string {
  const address = grammarServer()?.address ?? '';
  try { return new URL(address, document.baseURI).host || address; } catch { return address; }
}

export function grammarServerSettings(): GrammarServerSettings {
  return serverSettings;
}

export function setGrammarServer(patch: Partial<GrammarServerSettings>): void {
  serverSettings = { ...serverSettings, ...patch, server: (patch.server ?? serverSettings.server).trim() };
  if (!embedded) {
    if (!serverSettings.server && !serverSettings.all) prefs.removeItem(SERVER_KEY);
    else prefs.setItem(SERVER_KEY, JSON.stringify(serverSettings));
  }
  ensureLoaded();
  notify();
}

/** An embedding host changed the installation's server: check again with it. */
export function hostGrammarChanged(): void {
  ensureLoaded();
  notify();
}

/** Which engine checks a language: 'harper', LanguageTool's language code, or null for none. */
export function grammarEngine(lang: DocumentLanguage | undefined): string | null {
  if (!lang || lang === NO_LANGUAGE) return null;
  const remote = grammarServer() ? ltLanguage(lang) : undefined;
  if (hasGrammar(lang) && !(remote && serverSettings.all)) return 'harper';
  return remote ?? null;
}

/** Whether the grammar check can work on this language at all, for the toggles. */
export function grammarAvailable(lang: DocumentLanguage): boolean {
  return grammarEngine(lang) !== null;
}

let client: LanguageToolClient | null = null;
let outageReported = false;

/** The findings for several blocks, each with its engine key from `grammarEngine`.
 *  Throws `GrammarServerError` while the server fails; the caller retries later. */
export async function lintBlocks(items: { text: string; engine: string | null }[]): Promise<GrammarLint[][]> {
  const out: GrammarLint[][] = items.map(() => []);
  const remote: number[] = [];
  for (let i = 0; i < items.length; i++) {
    const { text, engine } = items[i];
    if (engine === 'harper') out[i] = await lintText(text);
    else if (engine) remote.push(i);
  }
  const server = grammarServer();
  if (!remote.length || !server || !isOn()) return out;
  if (client?.address !== server.address) client = new LanguageToolClient(server.address);
  try {
    const found = await client.check(remote.map((i) => ({ text: items[i].text, lang: items[i].engine! })));
    outageReported = false;
    remote.forEach((i, j) => (out[i] = found[j].filter((l) => !ignored.has(`${l.message}\0${items[i].text.slice(l.from, l.to)}`))));
  } catch (err) {
    // One message per outage, not one per retry; a pause the server asked for is none.
    if (!outageReported && !(err instanceof GrammarServerError && err.paused)) {
      outageReported = true;
      console.error('[grammar] LanguageTool server failed:', err);
      void reportLoadFailure(t().dialogs.grammarServerFailed, err);
    }
    throw err instanceof GrammarServerError ? err : new GrammarServerError(String(err), 5000);
  }
  return out;
}

export function setGrammarLanguage(next: DocumentLanguage): void {
  if (next === code) return;
  code = next;
  ensureLoaded();
  applyDialect();
  notify();
}

export async function lintText(text: string): Promise<GrammarLint[]> {
  if (!isOn() || !linter) return [];
  // Harper reads its input as markdown unless told otherwise, and takes a no-break
  // space for part of a word; one code unit each way, so the spans still line up.
  const plain = text.replace(/[   ]/g, ' ');
  const lints = (await linter!.lint(plain, { language: 'plaintext' })) as HarperLint[];
  const out: GrammarLint[] = [];
  for (const lint of lints) {
    try {
      if (DROP.has(lint.lint_kind().toLowerCase())) continue;
      const message = lint.message();
      const problem = lint.get_problem_text();
      if (ignored.has(`${message}\0${problem}`)) continue;
      // Spans are UTF-16 offsets, the same units ProseMirror counts in.
      const span = lint.span();
      out.push({
        from: span.start,
        to: span.end,
        message,
        fixes: lint.suggestions().map(toFix),
      });
    } finally {
      lint.free?.();
    }
  }
  return out;
}

export function ignoreGrammar(message: string, text: string): void {
  ignored.add(`${message}\0${text}`);
  notify();
}

export function subscribeGrammar(cb: () => void): () => void {
  subs.add(cb);
  return () => subs.delete(cb);
}

// The wasm-backed shapes we touch — the only place a Harper object is read.
type HarperSuggestion = { kind(): number; get_replacement_text(): string };
type HarperLint = {
  lint_kind(): string;
  message(): string;
  get_problem_text(): string;
  span(): { start: number; end: number };
  suggestions(): HarperSuggestion[];
  free?(): void;
};

// SuggestionKind: 0 Replace, 1 Remove, 2 InsertAfter.
const FIX_KINDS = ['replace', 'remove', 'insertAfter'] as const;

function toFix(s: HarperSuggestion): GrammarFix {
  return { kind: FIX_KINDS[s.kind()] ?? 'replace', text: s.get_replacement_text() };
}
