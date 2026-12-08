# Grammar check

The blue waves beside the spelling ones. Two engines, picked per textblock by its language
(`grammarEngine` in `spell/grammar.svelte.ts`):

- **Harper** (harper.js, Rust/WASM, in a worker) for English (`LanguageDef.grammar`), local,
  16 MB downloaded once. The plugin and its idle queue are in `extensions/CLAUDE.md`
  (`grammarCheck.ts`).
- **A LanguageTool server** (`spell/languageTool.ts`, the open-source server's
  `POST /v2/check`) for every other language it has rules for, once a server is set; with
  "Use it for English too" also for English, and Harper is then never fetched.

Hunspell stays the only spelling source: Harper's Spelling/Typo findings and LanguageTool's
`TYPOS` category (sent as `disabledCategories`, filtered again by category and by
`issueType: misspelling`) are dropped. "No spell check" and a block in a language neither
engine covers report no findings.

## The server

Never a default one. It comes from, in this order:

1. the installation: `grammar: { server, locked }` in `edentext.config.json` or the embed
   option (`storage/hostConfig.svelte.ts`; a relative address is the page's own server,
   only `http(s)`). `locked` keeps it over the user's own;
2. the user's own address in Settings ▸ Editing (`edentext-grammar-server`,
   `{server, all}`, absent at the defaults; in embed mode for the page only).

Settings names the host the text goes to in one line under the field, and the status bar
toggle's tooltip says it again for a language the server checks. Entering an address is
the consent; the grammar switch itself stays off by default. The server must allow the
page's origin (CORS) as for the speech server (`dictation-local.md`); LanguageTool's
`--allow-origin '*'` does.

```sh
docker run --rm -p 8081:8010 erikvl87/languagetool   # address http://localhost:8081
java -cp languagetool-server.jar org.languagetool.server.HTTPServer --port 8081 --allow-origin '*'
```

## Requests

- **Batched**: the plugin takes queued blocks up to ~4000 characters per idle tick (Harper's
  blocks ride along); the client groups them by language and sends each group as one text,
  blocks joined by a blank line, and splits a group past 4000 characters. Matches are mapped
  back by the blocks' start offsets; one crossing a block boundary is dropped. LanguageTool
  counts in Java chars, UTF-16 code units, the same units as the document.
- **Language**: our codes to LanguageTool's (`ltLanguage`): `de` → `de-DE`, `pt` → `pt-PT`,
  `en-GB` stays, …; Korean, Indonesian and Traditional Chinese have none and stay unchecked.
- **Findings**: `message` (its `<suggestion>` tags as quotes), up to five `replacements` as
  fixes (an empty one is Delete), so the context menu, Ignore and the fixes work as for
  Harper. The rule category only filters; the finding shape has no field for it.
- **Stale answers** are dropped, not mapped, as for Harper: the document changed, the
  language or the switch changed (generation), or the view is gone.
- **Pacing**: one request at a time, 0.5 s apart; a failure (no answer in 20 s, CORS, an
  HTTP error, a reply without `matches`) pauses the server for 2 s, doubling to 1 min, or
  for its `Retry-After`. The blocks of that tick go back to the front of the queue and
  nothing is dispatched, so the dirty ranges still name them after an edit. The first
  failure of an outage is reported through `utils/loadFailure.ts`; the checkbox stays on.

## Limits

- While the server is down, the whole queue waits for the retry, Harper's blocks behind a
  failed batch included.
- A block's language picks the variant: a `de-AT` or `pt-BR` paragraph is checked as
  `de-DE` or `pt-PT`, since the check reads our language codes, not the tag.
- No per-rule "ignore" on the server: Ignore hides that message for that text, for the session.
