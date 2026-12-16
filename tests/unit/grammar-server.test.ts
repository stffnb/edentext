// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The LanguageTool server as grammar engine, against a mocked fetch: one request for several
// blocks with the offsets mapped back, spelling left to Hunspell, the language codes, the
// backoff after a failure, and which engine checks which language.
import { describe, it, expect, vi } from 'vitest';
import { checkUrl, GrammarServerError, LanguageToolClient, ltLanguage } from '../../src/lib/spell/languageTool';

const { reported } = vi.hoisted(() => ({ reported: [] as unknown[] }));
vi.mock('../../src/lib/utils/loadFailure', () => ({
  reportLoadFailure: (_what: string, err: unknown) => reported.push(err),
}));

type Sent = { url: string; text: string; language: string };

function server(reply: (sent: Sent) => Response | Promise<Response>) {
  const sent: Sent[] = [];
  const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const body = init!.body as URLSearchParams;
    const s = { url: String(url), text: body.get('text')!, language: body.get('language')! };
    sent.push(s);
    return reply(s);
  });
  return { sent, fetchImpl: fetchImpl as unknown as typeof fetch };
}

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });
const match = (text: string, word: string, extra: object = {}) => ({
  offset: text.indexOf(word), length: word.length, message: 'Use <suggestion>läuft</suggestion> here.',
  replacements: [{ value: 'läuft' }, { value: '' }], rule: { issueType: 'grammar', category: { id: 'GRAMMAR' } }, ...extra,
});

describe('LanguageTool client', () => {
  it('batches blocks of one language into one request and maps the offsets back', async () => {
    const { sent, fetchImpl } = server(({ text }) => json({ matches: [
      match(text, 'laufen'),
      match(text, 'Hnud', { rule: { issueType: 'misspelling', category: { id: 'TYPOS' } } }),
      match(text, 'gehen'),
    ] }));
    let clock = 0;
    const client = new LanguageToolClient('http://localhost:8081', fetchImpl, () => (clock += 1000));
    const found = await client.check([
      { text: 'Der Hnud laufen.', lang: 'de-DE' },
      { text: 'Kurz.', lang: 'de-DE' },
      { text: 'Wir gehen.', lang: 'de-DE' },
    ]);
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe('http://localhost:8081/v2/check');
    expect(sent[0].language).toBe('de-DE');
    // The misspelling is dropped; the others land in their own block at their own offsets.
    expect(found[0]).toEqual([{ from: 9, to: 15, message: 'Use "läuft" here.', fixes: [{ kind: 'replace', text: 'läuft' }, { kind: 'remove', text: '' }] }]);
    expect(found[1]).toEqual([]);
    expect(found[2].map((l) => [l.from, l.to])).toEqual([[4, 9]]);
  });

  it('sends one request per language and splits a long batch', async () => {
    const { sent, fetchImpl } = server(() => json({ matches: [] }));
    let clock = 0;
    const client = new LanguageToolClient('https://lt.example/v2', fetchImpl, () => (clock += 1000));
    await client.check([
      { text: 'a'.repeat(30), lang: 'fr' },
      { text: 'b'.repeat(30), lang: 'de-DE' },
      { text: 'c'.repeat(30), lang: 'fr' },
    ], 40);
    expect(sent.map((s) => [s.language, s.text.length])).toEqual([['fr', 30], ['fr', 30], ['de-DE', 30]]);
    expect(sent[0].url).toBe('https://lt.example/v2/check');
  });

  it('backs off after a failure and asks nothing until the pause is over', async () => {
    let fail = true;
    const { sent, fetchImpl } = server(() => (fail ? new Response('busy', { status: 503 }) : json({ matches: [] })));
    let now = 0;
    const client = new LanguageToolClient('http://localhost:8081', fetchImpl, () => now);
    const item = [{ text: 'Ein Satz.', lang: 'de-DE' }];
    const err = await client.check(item).catch((e) => e);
    expect(err).toBeInstanceOf(GrammarServerError);
    expect(err.retryIn).toBeGreaterThan(0);
    // Within the pause no request goes out.
    const paused = await client.check(item).catch((e) => e);
    expect(paused.paused).toBe(true);
    expect(sent).toHaveLength(1);
    now += err.retryIn;
    fail = false;
    await expect(client.check(item)).resolves.toEqual([[]]);
    expect(sent).toHaveLength(2);
  });

  it.each([
    ['offline', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['timeout', () => Promise.reject(new DOMException('signal timed out', 'TimeoutError'))],
    ['not JSON', () => new Response('<html>proxy error</html>', { status: 200 })],
    ['matches not a list', () => json({ matches: 'none' })],
  ])('fails cleanly when the server is %s', async (_name, reply) => {
    const client = new LanguageToolClient('http://localhost:8081', vi.fn(reply) as unknown as typeof fetch, () => 0);
    const err = await client.check([{ text: 'Ein Satz.', lang: 'de-DE' }]).catch((e) => e);
    expect(err).toBeInstanceOf(GrammarServerError);
    expect(err.retryIn).toBeGreaterThan(0);
  });

  it('drops malformed matches and keeps the good ones, offsets in UTF-16 units', async () => {
    // An emoji is two code units, as in Java and ProseMirror alike.
    const texts = ['Ein 😀 Satz laufen.', 'Zwei.'];
    const good = match(texts[0], 'laufen');
    const { fetchImpl } = server(() => json({ matches: [
      null, 5, { offset: '3', length: 2 }, { offset: 1.5, length: 2 }, { offset: -4, length: 2 }, { offset: 0, length: Infinity },
      { offset: 0, length: 3, message: { html: 1 }, replacements: [null, 7, { value: 9 }] },
      { offset: texts[0].length - 2, length: 6, message: 'spans the join' },
      { offset: 0, length: 3, rule: null, replacements: 'x' },
      good,
    ] }));
    const client = new LanguageToolClient('http://localhost:8081', fetchImpl, () => 0);
    const [first, second] = await client.check(texts.map((text) => ({ text, lang: 'de-DE' })));
    expect(first.map((l) => [l.from, l.to])).toEqual([[0, 3], [0, 3], [good.offset, good.offset + 6]]);
    expect(first[0]).toEqual({ from: 0, to: 3, message: '', fixes: [{ kind: 'remove', text: '' }] });
    expect(first[1].fixes).toEqual([]);
    expect(texts[0].slice(first[2].from, first[2].to)).toBe('laufen');
    expect(second).toEqual([]);
  });

  it('treats a reply without matches as a failure', async () => {
    const { fetchImpl } = server(() => json({ nothing: true }));
    const client = new LanguageToolClient('http://localhost:8081', fetchImpl, () => 0);
    await expect(client.check([{ text: 'Ein Satz.', lang: 'de-DE' }])).rejects.toBeInstanceOf(GrammarServerError);
  });

  it('maps the document languages and builds the route', () => {
    expect(ltLanguage('de')).toBe('de-DE');
    expect(ltLanguage('en-GB')).toBe('en-GB');
    expect(ltLanguage('pt')).toBe('pt-PT');
    expect(ltLanguage('ko-KR')).toBeUndefined();
    expect(ltLanguage('none')).toBeUndefined();
    expect(checkUrl('http://h:8081/')).toBe('http://h:8081/v2/check');
    expect(checkUrl('/lt')).toBe('/lt/v2/check');
    expect(checkUrl('http://h/v2/check')).toBe('http://h/v2/check');
  });
});

describe('grammar engine per language', () => {
  it('sends only the languages Harper lacks to the server, unless told to send all', async () => {
    const g = await import('../../src/lib/spell/grammar.svelte');
    expect(g.grammarEngine('de')).toBeNull();
    expect(g.grammarEngine('en')).toBe('harper');
    g.setGrammarServer({ server: 'http://localhost:8081' });
    expect(g.grammarEngine('de')).toBe('de-DE');
    expect(g.grammarEngine('en')).toBe('harper');
    expect(g.grammarEngine('ko-KR')).toBeNull();
    expect(g.grammarEngine('none')).toBeNull();
    g.setGrammarServer({ all: true });
    expect(g.grammarEngine('en-GB')).toBe('en-GB');
    expect(g.grammarReady()).toBe(false); // switched off
    g.setGrammarEnabled(true);
    // With every language on the server, Harper's 16 MB are not needed.
    expect(g.grammarReady()).toBe(true);
    expect(g.grammarLoading()).toBe(false);
    g.setGrammarServer({ server: '', all: false });
    expect(localStorage.getItem('edentext-grammar-server')).toBeNull();
    g.setGrammarEnabled(false);
  });

  it('takes the installation\'s server, which a lock keeps over the user\'s own', async () => {
    const g = await import('../../src/lib/spell/grammar.svelte');
    const { setEmbedHostConfig } = await import('../../src/lib/storage/hostConfig.svelte');
    setEmbedHostConfig('grammar', { server: '/lt', locked: false, extra: 1 });
    expect(g.grammarServer()).toEqual({ address: new URL('/lt', document.baseURI).href, installation: true });
    g.setGrammarServer({ server: 'http://localhost:8081' });
    expect(g.grammarServer()?.installation).toBe(false);
    setEmbedHostConfig('grammar', { server: 'ftp://nope', locked: true });
    expect(g.grammarServer()).toBeNull();
    setEmbedHostConfig('grammar', { server: 'https://lt.example/', locked: true });
    expect(g.grammarServer()).toEqual({ address: 'https://lt.example/', installation: true });
    expect(g.grammarServerHost()).toBe('lt.example');
    setEmbedHostConfig('grammar', true);
    g.setGrammarServer({ server: '' });
  });

  it('reports a failing server once and keeps the findings of other engines apart', async () => {
    const g = await import('../../src/lib/spell/grammar.svelte');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    g.setGrammarServer({ server: 'http://localhost:8082', all: true });
    g.setGrammarEnabled(true);
    const items = [{ text: 'Ein Satz.', engine: 'de-DE' }, { text: '', engine: null }];
    await expect(g.lintBlocks(items)).rejects.toBeInstanceOf(GrammarServerError);
    await expect(g.lintBlocks(items)).rejects.toBeInstanceOf(GrammarServerError);
    expect(reported).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    g.setGrammarEnabled(false);
    g.setGrammarServer({ server: '', all: false });
  });
});
