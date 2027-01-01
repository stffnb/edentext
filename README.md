<p align="center">
  <img src="public/favicon.svg" width="80" alt="">
</p>

<h1 align="center">
  <img src="public/EdenText.png" height="40" alt="EdenText">
</h1>

<p align="center">
  <strong>Full-featured word processor, right in the browser</strong><br>
  Free · Open Source · Private by Design
</p>

<p align="center">
  <a href="https://github.com/stffnb/edentext/actions/workflows/ci.yml"><img src="https://github.com/stffnb/edentext/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue" alt="License: AGPL-3.0"></a>
  <a href="CHANGELOG.md"><img src="https://img.shields.io/github/package-json/v/stffnb/edentext" alt="Version"></a>
  <img src="https://img.shields.io/badge/status-beta-orange" alt="Status: beta">
</p>

<p align="center">
  <a href="https://edentext.app"><strong>▶ Open EdenText</strong></a> · <a href="https://edentext.app/about/">About EdenText</a>
</p>

<p align="center">
  <a href="docs/readme/README.id.md">Bahasa Indonesia</a> · <a href="docs/readme/README.de.md">Deutsch</a> · <b>English</b> · <a href="docs/readme/README.es.md">Español</a> · <a href="docs/readme/README.fr.md">Français</a> · <a href="docs/readme/README.it.md">Italiano</a> · <a href="docs/readme/README.nl.md">Nederlands</a> · <a href="docs/readme/README.pl.md">Polski</a> · <a href="docs/readme/README.pt.md">Português</a> · <a href="docs/readme/README.el.md">Ελληνικά</a> · <a href="docs/readme/README.ru.md">Русский</a> · <a href="docs/readme/README.uk.md">Українська</a> · <a href="docs/readme/README.ar.md">العربية</a> · <a href="docs/readme/README.fa.md">فارسی</a> · <a href="docs/readme/README.ja.md">日本語</a> · <a href="docs/readme/README.ko.md">한국어</a> · <a href="docs/readme/README.zh-CN.md">简体中文</a> · <a href="docs/readme/README.zh-TW.md">繁體中文</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.webp">
  <img src="docs/hero-light.webp" alt="EdenText editing a two-column newsletter, with its features marked">
</picture>

---

EdenText is a free, open-source word processor that runs in your browser. Open and save Word and OpenDocument files, and write together in real time over an end-to-end encrypted link. No account needed, and your documents stay on your computer unless you share them. Open the link, or install it as an app and work offline. For most languages the first download is about 3 MB; dictionaries and fonts load as needed[^1]. The interface comes in Indonesian, German, English, Spanish, French, Italian, Dutch, Polish, Portuguese, Greek, Russian, Ukrainian, Arabic, Persian, Japanese, Korean and Chinese (simplified and traditional).

> [!NOTE]
> EdenText is still in **beta** and actively developed. Tests and round-trip
> checks verify that it works; even so, bugs can't be ruled out at this stage, so
> keep backups of documents you care about. The browser also keeps the last three
> versions of the open document, in case it ever fails to load.
>
> **Found a bug, or a document that doesn't look right?** Please
> [open an issue](https://github.com/stffnb/edentext/issues) — every report helps.
> Documents that EdenText displays differently from Word, LibreOffice or WPS Office are
> especially welcome: attach the file (or a stripped-down copy) and it becomes a
> test case.

<a href="https://edentext.app"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/showcase/thesis-dark.png">
  <img src="docs/showcase/thesis.png" alt="EdenText editing a thesis: numbered chapters, formulas and a page header">
</picture></a>

## Features

- **Real page layout** — A4/Letter pages, margins, headers & footers, footnotes,
  columns, page and line numbering, watermarks; mirrored margins and chapters
  opening on a right-hand page for books
- **Opens and saves `.odt` and `.docx`**, exports PDF (also PDF/A), plain text, Markdown, HTML, RTF and EPUB;
  also opens `.rtf`, `.txt`, `.md` and `.html`; templates (`.ott`/`.dotx`)
  and a letter gallery (DIN 5008); password-protected files in both formats
- **Compatible with Word, LibreOffice and WPS Office** — documents keep their layout;
  automated round-trip and layout tests check this against LibreOffice
- **Styles and typography** — paragraph, character, table and list styles with inheritance,
  chapter numbering, drop caps and OpenType font features
- **Tables** with styles, sorting and spreadsheet-style formulas
- **Pictures and page layout** — crop, rotate and adjust pictures, wrap text around them;
  sections with their own columns, margins and page numbering
- **Everything a thesis needs** — table of contents, captions, cross-references,
  citations & bibliography, alphabetical index, fields, formulas (LaTeX)
- **Forms, printing and accessibility** — checkboxes, drop-down lists and date fields that
  Word and LibreOffice understand; print preview with page ranges, PDF export with
  bookmarks and links, an accessibility check
- **Fits the way you work** — AutoText in folders with search, a quick access toolbar
  and a Favorites tab with your own commands, and your own templates; a side
  pane keeps the entries and templates in view; one backup file carries them and
  your settings to another computer
- **Review tools** — track changes and threaded comments with margin balloons,
  comparing and merging with another file,
  printable markup, spell check (Indonesian, German, English, Spanish, French, Italian,
  Dutch, Polish, Portuguese, Greek, Russian, Ukrainian, Arabic, Persian and Korean), synonyms (all of these but Dutch, Greek, Persian and Korean), grammar check
  (English)
- **Real-time collaboration** — several people edit one document at the same time through a
  link: each other’s cursors, a session chat and a read-only link for those who should only
  follow along. End-to-end encrypted, so the server in between cannot read the document.
  Ready to use on edentext.app; a copy of your own needs a relay, see [Collaboration](#collaboration)
- **Optional AI assistant** — with your own provider or a local model;
  answers questions about the document and edits it as tracked changes. Can be
  switched off; requests go directly to the provider, without an EdenText server
- **Dictation** — speak and the text appears at the cursor, through the browser’s speech
  recognition or your own speech server, e.g. Whisper
- **Private by design** — your documents never leave your computer, all
  processing runs locally; works offline as an installable app. The editor sends nothing,
  unless you switch on the AI assistant, which sends to the provider you chose. A shared session sends the document, encrypted, through the relay to the others in it. Dictation uses the browser’s speech recognition, which may send the audio to its speech service. Pasting from a web page fetches the pictures in it once from their sites, to store them in the document.
  Documents are autosaved in the browser; Recent documents can be set to delete
  closed ones at the next start or not keep them at all, and a private window
  leaves nothing behind once it is closed
- **Any current browser** — in Chrome and Edge, Save writes back to the opened
  file, and so does Brave once `brave://flags/#file-system-access-api` is
  enabled; otherwise each save is a download, so turn on "Always ask where to
  save" in the browser settings to pick the location

Where the browser keeps EdenText from matching Word or LibreOffice exactly is
described under [Known limitations](CHANGELOG.md#known-limitations).

## Gallery

The documents behind these pictures are in [`docs/showcase/`](docs/showcase/) as `.odt`
and `.docx`, ready to open in EdenText, LibreOffice or Word. They are built by
`scripts/showcase/run.mjs`; the photographs are NASA's and the book is Lewis Carroll's,
both public domain.

<table>
<tr>
<td width="50%" valign="top"><a href="docs/showcase/thesis-review.png"><img src="docs/showcase/thesis-review.png" alt="Tracked changes and comments" width="100%"></a><br><b>Review</b> — tracked changes, threaded comments in the margin, a draft watermark</td>
<td width="50%" valign="top"><a href="docs/showcase/book-spread.png"><img src="docs/showcase/book-spread.png" alt="A book on facing pages" width="100%"></a><br><b>Book</b> — A5 with mirrored margins. Each chapter starts on a right-hand page, the header shows the book title on left-hand pages and the chapter title on right-hand pages, and page numbering starts with the first chapter</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="docs/showcase/newsletter.png"><img src="docs/showcase/newsletter.png" alt="A newsletter in two columns" width="100%"></a><br><b>Newsletter</b> — columns, pictures with captions, a sidebar box</td>
<td width="50%" valign="top"><a href="docs/showcase/newsletter-tables.png"><img src="docs/showcase/newsletter-tables.png" alt="Tables with formulas" width="100%"></a><br><b>Tables</b> — table styles and spreadsheet-style formulas</td>
</tr>
</table>

## Collaboration

**File → Collaborate…** starts a session for the open document and gives you two links, one
to edit and one to read only. Whoever opens a link gets the document in their browser and
sees every change as it happens. Nobody needs an account or an installation.

- You see where the others are (cursor and selection, with their names), can jump to
  someone or follow them, mention people in comments and write in the session chat.
- Undo takes back only your own edits; comments and tracked changes carry each author’s name.
- A session lasts as long as someone has it open, with up to six people unless the operator
  sets another limit. Only the person who started it saves the document; the others can
  keep a copy when they leave.
- Everyone in a session should use the same EdenText version.

**Encryption.** The key is the part of the link after `#`, which a browser never sends to a
server. Each browser encrypts what it sends (AES-GCM), so the relay passes on data it
cannot read, and it stores none of it. It does see network addresses, times, message sizes
and how many people share a session. Anyone who has the edit link can change the
document, so pass it on as carefully as the document itself.

**Where it works.** Sessions need a relay, a small server in [`relay/`](relay) that is
published as `ghcr.io/stffnb/edentext-relay` with each release. The Collaborate command
only appears where the app finds one:

- **Kubernetes:** the [Helm chart](charts/edentext) runs the relay by default.
- **Docker:** run the relay image beside the app image and set
  `EDENTEXT_RELAY_UPSTREAM=http://relay:4390` on the app container, which then forwards
  `/relay` to it; the compose example is in [`docs/self-hosting.md#collaboration`](docs/self-hosting.md#collaboration).
- **Your own server:** run the relay image (port 4390) and let the web server in front pass
  `/relay` on the app’s host to it, as a WebSocket. The app image looks for the relay there;
  a build of your own does with `VITE_COLLAB_RELAY=same-origin npm run build`, and
  `VITE_COLLAB_RELAY=wss://relay.example.org/relay` names a relay on another host. The
  relay’s limits are environment variables, listed in [`relay/CLAUDE.md`](relay/CLAUDE.md).
- **Development:** `npm run relay` beside `npm run dev`.

The app image without `EDENTEXT_RELAY_UPSTREAM` or a proxy of your own and the release
archive do not offer sessions. On [edentext.app](https://edentext.app) they work right away, through the
relay at `relay.edentext.app`, which the maintainer runs on a server in Germany (netcup). It is the relay from
[`relay/`](relay) unchanged, so it passes on only encrypted data and keeps none of it.

## Desktop app

Each release also carries unsigned desktop installers built with Electron:

- **macOS** — `EdenText-<version>-arm64.dmg` (Apple silicon) or `EdenText-<version>.dmg` (Intel).
  Drag the app into Applications. As it is unsigned, open it the first time via
  right-click → Open, or run `xattr -d com.apple.quarantine /Applications/EdenText.app`.
- **Windows** — `EdenText-Setup-<version>.exe`. SmartScreen warns about an unknown
  publisher: More info → Run anyway.
- **Linux** — `EdenText-<version>.AppImage` (`chmod +x`, then run it) or the `.deb`
  (`sudo apt install ./edentext_*.deb`).

The desktop app opens documents from the file manager and saves changes straight back to
the same file, writes PDFs directly without the print dialog and tells you at start when a
newer version is out.

## Development

```bash
npm install
npm run dev      # dev server with hot-reload
npm run relay    # collaboration relay for shared sessions on the dev server
npm test         # test suite
npm run build    # production build → dist/
cd desktop && npm install && npm start   # desktop app on the same build
```

Built with Svelte 5, TypeScript, Vite and TipTap 3 (ProseMirror).

## Self-hosting

EdenText needs no backend and stores nothing on the server; documents stay in the browser.
A container image is published for each release (amd64 and arm64):

```bash
docker run -p 8080:80 ghcr.io/stffnb/edentext
```

Alternatively, each release includes `edentext-<tag>.zip` with the built app, and
`npm run build` creates the same files in `dist/`. Any web server can host this folder.
The container image can also be built locally with `docker build -t edentext .`.
A community-maintained Helm chart for Kubernetes is in [`charts/edentext`](charts/edentext).
How to set up the AI assistant, dictation and document templates for all users is in [`docs/self-hosting.md`](docs/self-hosting.md).

For an update, copy the new files over the old ones instead of emptying the folder first.
Tabs opened before the update keep loading the files of their own version until they are
reloaded. The server should answer requests for missing files with 404 rather than
`index.html`, so that these tabs can ask to be reloaded.

We recommend serving EdenText over HTTPS. The editor also works over plain HTTP, but
browsers then turn off a few features: offline use, installing it as an app, saving
straight back to the opened file (it is downloaded instead) and the copy buttons. On
localhost everything works as it does over HTTPS.

A version hosted on GitHub Pages is freely available to everyone at
[edentext.app](https://edentext.app) (it counts visits anonymously with GoatCounter,
EU-hosted, without cookies or stored IP addresses; the desktop app, the container image,
the release download and self-built copies contain no counter).

## Embedding

Another web application can show EdenText in an iframe and keep the document itself.
With `?embed=1` the editor leaves out its own file management. The `embed.js` helper,
served by every instance, loads files into it and gets them back as ODT, DOCX or PDF;
see [docs/architecture/embed.md](docs/architecture/embed.md).
The host can also set the language, theme and accent color, and switch the AI assistant off.
In embed mode the editor
shows the EdenText logo and a “Powered by EdenText” notice, which the AGPL terms require
to stay ([NOTICE.md](NOTICE.md)); only the [commercial license](LICENSE.commercial.md)
permits leaving them out.

To run the editor from your own server, install the two npm packages. `@edentext/app`
holds the built editor and copies it into your static files, with a Vite plugin as an
alternative; `@edentext/embed` is the helper, along with an `<eden-text>` element and a
React component.

```sh
npm install @edentext/app @edentext/embed
npx edentext-copy public/edentext --languages en,de
```

## Architecture

```mermaid
flowchart TD
  Browser[Browser: local, offline-capable app] --> App[App shell and Svelte UI]
  App --> Editor[TipTap / ProseMirror editor]
  Editor <--> Document[Structured document and editor extensions]
  Document --> Layout[Styles, page layout, pagination and frames]
  Document <--> Storage[localStorage: documents, settings and recovery copies]
  Document <--> Interchange[ODT and DOCX import/export]
  Interchange --> Files[Browser file APIs, downloads and templates]
  Editor --> Tools[Spell check, grammar, formulas and review tools]
  Editor <--> Session[Shared session: Yjs, encrypted in the browser]
  Session <-.-> Relay[Relay server: relay/ or relay.edentext.app]
  Layout --> Render[Editable browser pages]
```

EdenText runs entirely in the browser: `App.svelte` composes the interface around
the TipTap document model and its editor extensions. Styles and layout turn that
model into editable pages; storage keeps local state and recovery copies. Import
and export translate the same model to ODT and DOCX, while browser file APIs save
or download the resulting files. See the [architecture guides](docs/architecture/)
for format and layout invariants.

A shared session sends its edits, encrypted, through the relay, the only server part, which passes them on and keeps nothing.

## Contributing

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Merging
requires a signed [CLA](CLA.md), checked automatically on every pull request.

### Contributors

Thanks to everyone who helped — with ideas, bug reports, testing and feedback.

<p>
<a href="https://github.com/stffnb"><img src="https://github.com/stffnb.png?size=96" width="48" alt="@stffnb"/></a>
<a href="https://github.com/Camthalion77"><img src="https://github.com/Camthalion77.png?size=96" width="48" alt="@Camthalion77"/></a>
<a href="https://github.com/ehrensperger-niklas"><img src="https://github.com/ehrensperger-niklas.png?size=96" width="48" alt="@ehrensperger-niklas"/></a>
<a href="https://github.com/farragoo"><img src="https://github.com/farragoo.png?size=96" width="48" alt="@farragoo"/></a>
<a href="https://github.com/blairhoddinott"><img src="https://github.com/blairhoddinott.png?size=96" width="48" alt="@blairhoddinott"/></a>
<a href="https://github.com/Deleh"><img src="https://github.com/Deleh.png?size=96" width="48" alt="@Deleh"/></a>
<a href="https://github.com/lukasmwerner"><img src="https://github.com/lukasmwerner.png?size=96" width="48" alt="@lukasmwerner"/></a>
<a href="https://github.com/JinJieBeWater"><img src="https://github.com/JinJieBeWater.png?size=96" width="48" alt="@JinJieBeWater"/></a>
<a href="https://github.com/sbvelinga"><img src="https://github.com/sbvelinga.png?size=96" width="48" alt="@sbvelinga"/></a>
<a href="https://github.com/heiwing"><img src="https://github.com/heiwing.png?size=96" width="48" alt="@heiwing"/></a>
<a href="https://github.com/theserialhobbyist"><img src="https://github.com/theserialhobbyist.png?size=96" width="48" alt="@theserialhobbyist"/></a>
<a href="https://github.com/x9t9"><img src="https://github.com/x9t9.png?size=96" width="48" alt="@x9t9"/></a>
<a href="https://github.com/rkeemink"><img src="https://github.com/rkeemink.png?size=96" width="48" alt="@rkeemink"/></a>
<a href="https://github.com/arthrod"><img src="https://github.com/arthrod.png?size=96" width="48" alt="@arthrod"/></a>
<a href="https://github.com/aparnakiranadvocates-ui"><img src="https://github.com/aparnakiranadvocates-ui.png?size=96" width="48" alt="@aparnakiranadvocates-ui"/></a>
</p>

Thanks also to Patrick R.

<!-- Append each person as an avatar link; someone without a GitHub account is named
     in the sentence above. -->


## License

Copyright © 2026 Steffen Becker · Made in Germany

[AGPL-3.0](LICENSE), with additional terms under its section 7 on author attributions
and modified versions ([NOTICE.md](NOTICE.md)). A [commercial license](LICENSE.commercial.md) is available
for use cases the AGPL does not fit; the [licensing page](https://edentext.app/license) explains when you need one. Bundled fonts and language data keep their
own licenses — see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
The embed helper and the npm tooling are under the MIT License, so a host page can use
them whatever its own license ([NOTICE.md](NOTICE.md)).

*EdenText is an independent project, not affiliated with Microsoft or The
Document Foundation. `.docx` and `.odt` are supported for interoperability.*

[^1]: Over the wire, compressed: ~1.8 MB of app code, the rest the spell checker with
    the dictionary for the browser's language and the fonts a page shows; the Greek and
    Ukrainian dictionaries add ~2.5 and ~1.5 MB. Everything else is fetched and kept for
    offline use once it is needed; all fonts, dictionaries and thesauri together are
    ~24 MB, or ~32 MB with the English grammar check.
