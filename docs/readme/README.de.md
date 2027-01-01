<p align="center">
  <img src="../../public/favicon.svg" width="80" alt="">
</p>

<h1 align="center">
  <img src="../../public/EdenText.png" height="40" alt="EdenText">
</h1>

<p align="center">
  <strong>Vollwertige Textverarbeitung direkt im Browser</strong><br>
  Kostenlos · Open Source · Private by Design
</p>

<p align="center">
  <a href="https://github.com/stffnb/edentext/actions/workflows/ci.yml"><img src="https://github.com/stffnb/edentext/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue" alt="Lizenz: AGPL-3.0"></a>
  <a href="../../CHANGELOG.md"><img src="https://img.shields.io/github/package-json/v/stffnb/edentext" alt="Version"></a>
  <img src="https://img.shields.io/badge/status-beta-orange" alt="Status: Beta">
</p>

<p align="center">
  <a href="https://edentext.app"><strong>▶ EdenText öffnen</strong></a> · <a href="https://edentext.app/about/">Über EdenText</a>
</p>

<p align="center">
  <a href="README.id.md">Bahasa Indonesia</a> · <b>Deutsch</b> · <a href="../../README.md">English</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <a href="README.pt.md">Português</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <a href="README.fa.md">فارسی</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../hero-dark.webp">
  <img src="../hero-light.webp" alt="Ein zweispaltiger Newsletter in EdenText, die Funktionen sind markiert">
</picture>

---

EdenText ist eine kostenlose, quelloffene Textverarbeitung im Browser. Sie öffnet und speichert Word- und OpenDocument-Dateien, und über einen Ende-zu-Ende-verschlüsselten Link schreiben mehrere Personen in Echtzeit am selben Dokument. Ein Konto ist nicht nötig, und Dokumente bleiben auf dem eigenen Rechner, solange man sie nicht teilt. Einfach den Link öffnen oder EdenText als App installieren und offline nutzen. Der erste Download ist für die meisten Sprachen etwa 3 MB groß; Wörterbücher und Schriften werden erst bei Bedarf geladen[^1]. Die Oberfläche gibt es auf Indonesisch, Deutsch, Englisch, Spanisch, Französisch, Italienisch, Niederländisch, Polnisch, Portugiesisch, Griechisch, Russisch, Ukrainisch, Arabisch, Persisch, Japanisch, Koreanisch und Chinesisch (vereinfacht und traditionell).

> [!NOTE]
> EdenText ist noch in der **Beta**-Phase und wird laufend weiterentwickelt. Tests und
> Round-Trip-Prüfungen sichern die Funktion ab; trotzdem lassen sich Fehler in dieser
> Phase nicht ausschließen. Von wichtigen Dokumenten daher bitte Sicherungskopien
> aufbewahren. Im Browser hebt EdenText außerdem die letzten drei Fassungen
> des geöffneten Dokuments auf, falls es sich einmal nicht laden lässt.
>
> **Einen Fehler gefunden oder ein Dokument, das falsch aussieht?** Bitte
> [ein Issue erstellen](https://github.com/stffnb/edentext/issues), jede Meldung hilft.
> Besonders willkommen sind Dokumente, die in EdenText anders aussehen als in Word,
> LibreOffice oder WPS Office. Mit der Datei (oder einer gekürzten Kopie) im Anhang wird
> daraus ein Testfall.

<a href="https://edentext.app"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="../showcase/thesis-dark.png">
  <img src="../showcase/thesis.png" alt="Eine Abschlussarbeit in EdenText: nummerierte Kapitel, Formeln und eine Kopfzeile">
</picture></a>

## Funktionen

- **Echtes Seitenlayout** – A4- und Letter-Seiten, Ränder, Kopf- und Fußzeilen, Fußnoten,
  Spalten, Seiten- und Zeilennummerierung, Wasserzeichen; für Bücher gespiegelte Ränder
  und Kapitel, die auf einer rechten Seite beginnen
- **Öffnet und speichert `.odt` und `.docx`**, exportiert PDF (auch PDF/A), Text, Markdown, HTML, RTF und EPUB; öffnet auch `.rtf`, `.txt`, `.md` und `.html`; Vorlagen (`.ott`/`.dotx`)
  und eine Galerie mit Briefvorlagen nach DIN 5008; passwortgeschützte Dateien in beiden Formaten
- **Kompatibel mit Word, LibreOffice und WPS Office** – Dokumente behalten ihr Layout;
  automatisierte Round-Trip- und Layouttests prüfen das gegen LibreOffice
- **Formatvorlagen und Typografie** – Absatz-, Zeichen-, Tabellen- und Listenvorlagen mit Vererbung,
  Kapitelnummerierung, Initialen und OpenType-Schriftartfunktionen
- **Tabellen** mit Tabellenvorlagen, Sortierung und Formeln wie in einer Tabellenkalkulation
- **Bilder und Seitenlayout** – Bilder zuschneiden, drehen und anpassen, Text um sie herumfließen lassen;
  Abschnitte mit eigenen Spalten, Seitenrändern und Seitenzahlen
- **Alles für die Abschlussarbeit** – Inhaltsverzeichnis, Beschriftungen, Querverweise,
  Zitate und Literaturverzeichnis, Stichwortverzeichnis, Felder, Formeln (LaTeX)
- **Formulare, Drucken und Barrierefreiheit** – Kontrollkästchen, Dropdown-Listen und Felder mit
  Datumsauswahl, die Word und LibreOffice verstehen; Druckvorschau mit Seitenbereichen, PDF-Export
  mit Lesezeichen und Links, eine Prüfung der Barrierefreiheit
- **Passt zur eigenen Arbeitsweise** – AutoText mit Ordnern und Suche, eine Schnellzugriffsleiste
  und ein Reiter „Favoriten“ mit eigenen Befehlen, dazu eigene Vorlagen; eine Seitenleiste
  hält Einträge und Vorlagen griffbereit; eine Sicherungsdatei nimmt sie samt
  Einstellungen auf einen anderen Computer mit
- **Überarbeiten** – Änderungsverfolgung und Kommentar-Threads in Sprechblasen am Rand,
  Vergleichen und Zusammenführen mit einer anderen Datei,
  druckbares Markup, Rechtschreibprüfung (Indonesisch, Deutsch, Englisch, Spanisch, Französisch,
  Italienisch, Niederländisch, Polnisch, Portugiesisch, Griechisch, Russisch, Ukrainisch, Arabisch, Persisch und Koreanisch), Synonyme (dieselben Sprachen
  ohne Niederländisch, Griechisch, Persisch und Koreanisch), Grammatikprüfung (Englisch)
- **Zusammenarbeit in Echtzeit** – mehrere Personen bearbeiten über einen Link gleichzeitig
  dasselbe Dokument: Jeder sieht den Cursor der anderen, dazu gibt es einen Sitzungschat und einen
  Link nur zum Lesen für alle, die bloß mitlesen sollen. Ende-zu-Ende-verschlüsselt, sodass der
  Server dazwischen das Dokument nicht lesen kann. Auf edentext.app sofort nutzbar; eine eigene Installation braucht ein Relay, siehe [Zusammenarbeit](#zusammenarbeit)
- **Optionaler KI-Assistent** – mit einem frei wählbaren Anbieter oder einem lokalen Modell;
  beantwortet Fragen zum Dokument und bearbeitet es mit Änderungsverfolgung. Lässt sich
  abschalten; Anfragen gehen direkt an den Anbieter, ohne Umweg über einen EdenText-Server
- **Diktieren** – Gesprochenes erscheint am Cursor, über die Spracherkennung des Browsers
  oder einen eigenen Spracherkennungsserver, etwa Whisper
- **Private by Design** – Dokumente verlassen nie den Rechner, alles läuft lokal; als
  installierte App auch offline. Der Editor selbst sendet nichts, außer bei eingeschaltetem
  KI-Assistenten an den gewählten Anbieter. In einer gemeinsamen Sitzung geht das Dokument verschlüsselt über das Relay an die anderen Teilnehmer. Beim Diktieren kann der Browser den Ton an seinen Sprachdienst schicken. Beim Einfügen aus einer Webseite werden deren Bilder einmal von ihren Servern geholt und im Dokument gespeichert. Dokumente werden automatisch im Browser
  gesichert; unter „Zuletzt verwendete Dokumente“ lässt sich einstellen, dass geschlossene
  Dokumente beim nächsten Start gelöscht oder gar nicht erst gespeichert werden. Ein
  privates Fenster hinterlässt nach dem Schließen keine Spuren
- **Jeder aktuelle Browser** – in Chrome und Edge schreibt „Speichern“ zurück in die
  geöffnete Datei, in Brave ebenso, sobald `brave://flags/#file-system-access-api`
  aktiviert ist. Sonst ist jedes Speichern ein Download; wer den Speicherort selbst wählen
  will, stellt in den Browsereinstellungen ein, dass vor jedem Download nachgefragt wird

Wo EdenText wegen des Browsers nicht exakt wie Word oder LibreOffice aussehen kann, steht
unter [Known limitations](../../CHANGELOG.md#known-limitations) (englisch).

## Galerie

Die Dokumente zu diesen Bildern liegen als `.odt` und `.docx` in [`docs/showcase/`](../showcase/)
und lassen sich direkt in EdenText, LibreOffice oder Word öffnen. Erzeugt werden sie von
`scripts/showcase/run.mjs`; die Fotos stammen von der NASA, das Buch von Lewis Carroll –
beides gemeinfrei.

<table>
<tr>
<td width="50%" valign="top"><a href="../showcase/thesis-review.png"><img src="../showcase/thesis-review.png" alt="Änderungsverfolgung und Kommentare" width="100%"></a><br><b>Überarbeiten</b> – Änderungsverfolgung, Kommentar-Threads am Rand, Wasserzeichen „Entwurf“</td>
<td width="50%" valign="top"><a href="../showcase/book-spread.png"><img src="../showcase/book-spread.png" alt="Ein Buch als Doppelseite" width="100%"></a><br><b>Buch</b> – A5 mit gespiegelten Rändern. Jedes Kapitel beginnt auf einer rechten Seite, die Kopfzeile zeigt auf den linken Seiten den Buchtitel und auf den rechten den Kapiteltitel, und die Seitenzählung beginnt mit dem ersten Kapitel</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="../showcase/newsletter.png"><img src="../showcase/newsletter.png" alt="Ein zweispaltiger Newsletter" width="100%"></a><br><b>Newsletter</b> – Spalten, Bilder mit Beschriftung, ein Infokasten</td>
<td width="50%" valign="top"><a href="../showcase/newsletter-tables.png"><img src="../showcase/newsletter-tables.png" alt="Tabellen mit Formeln" width="100%"></a><br><b>Tabellen</b> – Tabellenvorlagen und Formeln wie in einer Tabellenkalkulation</td>
</tr>
</table>

## Zusammenarbeit

**Datei → Zusammenarbeiten…** startet eine Sitzung für das geöffnete Dokument und liefert
zwei Links: einen zum Bearbeiten und einen nur zum Lesen. Wer einen Link öffnet, bekommt
das Dokument in den eigenen Browser und sieht jede Änderung, sobald sie passiert. Ein Konto
oder eine Installation braucht niemand.

- Man sieht, wo die anderen gerade sind (Cursor und Auswahl, mit Namen), kann zu jemandem
  springen oder ihm folgen, in Kommentaren Personen erwähnen und im Sitzungschat schreiben.
- „Rückgängig“ nimmt nur die eigenen Änderungen zurück; Kommentare und aufgezeichnete
  Änderungen tragen jeweils den Namen ihres Verfassers.
- Eine Sitzung besteht, solange jemand sie geöffnet hat, und fasst bis zu sechs Personen,
  sofern der Betreiber kein anderes Limit setzt. Nur wer sie gestartet hat, speichert das
  Dokument; die anderen können beim Verlassen eine Kopie behalten.
- Alle in einer Sitzung sollten dieselbe EdenText-Version verwenden.

**Verschlüsselung.** Der Schlüssel ist der Teil des Links nach `#`, den ein Browser nie an
einen Server schickt. Jeder Browser verschlüsselt, was er sendet (AES-GCM); das Relay leitet
also Daten weiter, die es nicht lesen kann, und speichert nichts davon. Es sieht allerdings
Netzwerkadressen, Zeitpunkte, Nachrichtengrößen und wie viele Personen an einer Sitzung
teilnehmen. Wer den Bearbeitungslink hat, kann das Dokument ändern; daher sollte man ihn so
sorgfältig weitergeben wie das Dokument selbst.

**Wo es funktioniert.** Sitzungen brauchen ein Relay, einen kleinen Server in
[`relay/`](../../relay), der mit jedem Release als `ghcr.io/stffnb/edentext-relay`
veröffentlicht wird. Der Befehl „Zusammenarbeiten“ erscheint nur, wo die App eines findet:

- **Kubernetes:** Das [Helm-Chart](../../charts/edentext) bringt das Relay standardmäßig mit.
- **Docker:** Das Relay-Image neben dem Container-Image der App starten und im App-Container
  `EDENTEXT_RELAY_UPSTREAM=http://relay:4390` setzen; dann leitet die App `/relay` selbst weiter.
  Ein Compose-Beispiel steht in [`docs/self-hosting.md#collaboration`](../self-hosting.md#collaboration) (englisch).
- **Eigener Server:** Das Relay-Image starten (Port 4390) und den vorgeschalteten Webserver
  `/relay` auf dem Host der App als WebSocket dorthin weiterleiten lassen. Das Container-Image
  der App sucht das Relay dort; ein eigener Build tut das mit
  `VITE_COLLAB_RELAY=same-origin npm run build`, und
  `VITE_COLLAB_RELAY=wss://relay.example.org/relay` gibt ein Relay auf einem anderen Host an.
  Die Limits des Relays sind Umgebungsvariablen, aufgeführt in
  [`relay/CLAUDE.md`](../../relay/CLAUDE.md) (englisch).
- **Entwicklung:** `npm run relay` neben `npm run dev`.

Das Container-Image der App ohne `EDENTEXT_RELAY_UPSTREAM` oder einen eigenen Proxy und das Release-Archiv
bieten keine Sitzungen an. Auf [edentext.app](https://edentext.app) funktionieren sie sofort, über das Relay unter
`relay.edentext.app`, das der Maintainer auf einem Server in Deutschland (netcup) betreibt. Es ist das unveränderte
Relay aus [`relay/`](../../relay), reicht also nur verschlüsselte Daten weiter und speichert nichts davon.

## Desktop-App

Zu jedem Release gibt es außerdem unsignierte Desktop-Installer (Electron):

- **macOS** – `EdenText-<version>-arm64.dmg` (Apple Silicon) oder `EdenText-<version>.dmg` (Intel).
  Die App in den Ordner „Programme“ ziehen. Weil sie nicht signiert ist, beim ersten Mal per
  Rechtsklick → Öffnen starten oder `xattr -d com.apple.quarantine /Applications/EdenText.app` ausführen.
- **Windows** – `EdenText-Setup-<version>.exe`. SmartScreen warnt vor einem unbekannten
  Herausgeber: Weitere Informationen → Trotzdem ausführen.
- **Linux** – `EdenText-<version>.AppImage` (`chmod +x`, dann starten) oder das `.deb`
  (`sudo apt install ./edentext_*.deb`).

Die Desktop-App öffnet Dokumente aus dem Dateimanager und speichert Änderungen in dieselbe
Datei zurück, schreibt PDFs direkt ohne Druckdialog und meldet beim Start, wenn es eine
neuere Version gibt.

## Entwicklung

```bash
npm install
npm run dev      # Entwicklungsserver mit Hot-Reload
npm run relay    # Relay für gemeinsame Sitzungen auf dem Entwicklungsserver
npm test         # Testsuite
npm run build    # Produktions-Build → dist/
cd desktop && npm install && npm start   # Desktop-App auf demselben Build
```

Gebaut mit Svelte 5, TypeScript, Vite und TipTap 3 (ProseMirror).

## Selbst hosten

EdenText braucht kein Backend und speichert nichts auf dem Server; die Dokumente bleiben
im Browser. Zu jedem Release wird ein Container-Image veröffentlicht (amd64 und arm64):

```bash
docker run -p 8080:80 ghcr.io/stffnb/edentext
```

Alternativ enthält jedes Release die Datei `edentext-<tag>.zip` mit der fertigen App;
`npm run build` erzeugt dieselben Dateien in `dist/`. Dieser Ordner lässt sich mit jedem
Webserver bereitstellen. Das Container-Image kann auch lokal mit
`docker build -t edentext .` gebaut werden.
Für Kubernetes gibt es in [`charts/edentext`](../../charts/edentext) ein von der Community gepflegtes Helm-Chart.
Wie man den KI-Assistenten, das Diktat und die Dokumentvorlagen für alle Nutzer vorab einrichtet, steht in [`docs/self-hosting.md`](../self-hosting.md) (englisch).

Für ein Update empfiehlt es sich, die neuen Dateien über die alten zu kopieren, statt den
Ordner vorher zu leeren. Tabs, die vor dem Update geöffnet wurden, laden bis zum Neuladen
weiterhin die Dateien ihrer Version. Fehlende Dateien sollte der Server mit 404
beantworten und nicht mit `index.html`, damit diese Tabs zum Neuladen auffordern können.

Wir empfehlen, EdenText über HTTPS bereitzustellen. Über einfaches HTTP funktioniert der
Editor zwar auch, die Browser schalten dann aber einige Funktionen ab: die
Offline-Nutzung, die Installation als App, das direkte Speichern in die geöffnete Datei
(sie wird stattdessen heruntergeladen) und die Kopieren-Schaltflächen. Unter localhost
steht alles wie bei HTTPS zur Verfügung.

Unter [edentext.app](https://edentext.app) gibt es eine auf GitHub Pages gehostete
Version, die für alle frei verfügbar ist (sie zählt Besuche anonym mit GoatCounter, in der
EU gehostet, ohne Cookies und ohne gespeicherte IP-Adressen; Desktop-App, Container-Image,
Release-Download und eigene Builds enthalten keinen Zähler).

## In andere Anwendungen einbinden

Andere Webanwendungen können EdenText in einem iframe anzeigen und das Dokument selbst
verwalten. Mit `?embed=1` blendet der Editor seine eigene Dateiverwaltung aus. Das Hilfsskript
`embed.js`, das jede Instanz mitliefert, lädt Dateien hinein und holt sie als ODT, DOCX
oder PDF zurück; siehe [docs/architecture/embed.md](../../docs/architecture/embed.md).
Die einbettende Anwendung kann außerdem Sprache, Theme und Akzentfarbe festlegen und den KI-Assistenten abschalten.
Im Embed-Modus zeigt der Editor das EdenText-Logo und den Hinweis „Powered by EdenText“.
Beides muss nach den AGPL-Bedingungen erhalten bleiben ([NOTICE.md](../../NOTICE.md)); nur
die [kommerzielle Lizenz](../../LICENSE.commercial.md) erlaubt, es wegzulassen.

Wer den Editor vom eigenen Server ausliefern will, installiert die beiden npm-Pakete.
`@edentext/app` enthält den fertig gebauten Editor und kopiert ihn zu den statischen Dateien
(alternativ per Vite-Plugin); `@edentext/embed` ist das Hilfsskript, dazu ein Element
`<eden-text>` und eine React-Komponente.

```sh
npm install @edentext/app @edentext/embed
npx edentext-copy public/edentext --languages en,de
```

## Architektur

```mermaid
flowchart TD
  Browser[Browser: lokale, offlinefähige App] --> App[App-Gerüst und Svelte-Oberfläche]
  App --> Editor[TipTap-/ProseMirror-Editor]
  Editor <--> Document[Strukturiertes Dokument und Editor-Erweiterungen]
  Document --> Layout[Formatvorlagen, Seitenlayout, Seitenumbruch und Rahmen]
  Document <--> Storage[localStorage: Dokumente, Einstellungen und Wiederherstellungskopien]
  Document <--> Interchange[ODT- und DOCX-Import/-Export]
  Interchange --> Files[Datei-APIs des Browsers, Downloads und Vorlagen]
  Editor --> Tools[Rechtschreibung, Grammatik, Formeln und Überarbeiten]
  Editor <--> Session[Gemeinsame Sitzung: Yjs, im Browser verschlüsselt]
  Session <-.-> Relay[Relay-Server: relay/ oder relay.edentext.app]
  Layout --> Render[Bearbeitbare Seiten im Browser]
```

EdenText läuft vollständig im Browser: `App.svelte` setzt die Oberfläche um das
TipTap-Dokumentmodell und seine Editor-Erweiterungen zusammen. Formatvorlagen und Layout
machen aus diesem Modell bearbeitbare Seiten; die Speicherschicht hält den lokalen Zustand
und die Wiederherstellungskopien. Import und Export übersetzen dasselbe Modell nach ODT und
DOCX, die Datei-APIs des Browsers speichern die Ergebnisse oder laden sie herunter. Die
Details zu Formaten und Layout stehen in der [Architektur-Dokumentation](../architecture/) (englisch).

Eine gemeinsame Sitzung schickt ihre Änderungen verschlüsselt über das Relay, den einzigen Serverteil, der sie nur weiterreicht und nichts behält.

## Mitmachen

Beiträge sind willkommen – siehe [CONTRIBUTING.md](../../CONTRIBUTING.md) (englisch). Zum Mergen
ist ein unterschriebenes [CLA](../../CLA.md) nötig; das wird bei jedem Pull Request automatisch geprüft.

### Mitwirkende

Danke an alle, die mit Ideen, Fehlerberichten, Tests und Rückmeldungen geholfen haben.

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

Dank auch an Patrick R.

## Lizenz

Copyright © 2026 Steffen Becker · Made in Germany

[AGPL-3.0](../../LICENSE), mit Zusatzbedingungen nach deren Abschnitt 7 zu Urhebervermerken und geänderten Fassungen ([NOTICE.md](../../NOTICE.md)). Wo die AGPL nicht passt, gibt es eine
[kommerzielle Lizenz](../../LICENSE.commercial.md); wann man sie braucht, erklärt die [Lizenzseite](https://edentext.app/license). Mitgelieferte Schriften und Sprachdaten
behalten ihre eigenen Lizenzen – siehe [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md).
Das Hilfsskript und die npm-Werkzeuge stehen unter der MIT-Lizenz, eine Host-Seite kann
sie also unabhängig von ihrer eigenen Lizenz nutzen ([NOTICE.md](../../NOTICE.md)).

*EdenText ist ein unabhängiges Projekt und weder mit Microsoft noch mit The Document
Foundation verbunden. `.docx` und `.odt` werden aus Gründen der Interoperabilität unterstützt.*

*Dies ist eine Übersetzung der englischen [README](../../README.md); maßgeblich ist die englische Fassung.*

[^1]: Komprimiert übertragen: ~1,8 MB App-Code, der Rest ist die Rechtschreibprüfung mit
    dem Wörterbuch für die Sprache des Browsers und die Schriften der angezeigten Seite.
    Das griechische Wörterbuch bringt ~2,5 MB zusätzlich mit, das ukrainische ~1,5 MB.
    Alles andere wird erst bei Bedarf geladen und danach für die Offline-Nutzung gespeichert; alle
    Schriften, Wörterbücher und Thesauri zusammen sind ~24 MB groß, mit der englischen
    Grammatikprüfung ~32 MB.
