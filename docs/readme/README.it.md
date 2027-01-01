<p align="center">
  <img src="../../public/favicon.svg" width="80" alt="">
</p>

<h1 align="center">
  <img src="../../public/EdenText.png" height="40" alt="EdenText">
</h1>

<p align="center">
  <strong>Un elaboratore di testi completo, direttamente nel browser</strong><br>
  Gratuito · Open source · Private by Design
</p>

<p align="center">
  <a href="https://github.com/stffnb/edentext/actions/workflows/ci.yml"><img src="https://github.com/stffnb/edentext/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue" alt="Licenza: AGPL-3.0"></a>
  <a href="../../CHANGELOG.md"><img src="https://img.shields.io/github/package-json/v/stffnb/edentext" alt="Versione"></a>
  <img src="https://img.shields.io/badge/status-beta-orange" alt="Stato: beta">
</p>

<p align="center">
  <a href="https://edentext.app"><strong>▶ Apri EdenText</strong></a> · <a href="https://edentext.app/about/">Informazioni su EdenText</a>
</p>

<p align="center">
  <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.de.md">Deutsch</a> · <a href="../../README.md">English</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <b>Italiano</b> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <a href="README.pt.md">Português</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <a href="README.fa.md">فارسی</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../hero-dark.webp">
  <img src="../hero-light.webp" alt="EdenText mentre modifica una newsletter su due colonne, con le funzioni evidenziate">
</picture>

---

EdenText è un elaboratore di testi gratuito e open source che funziona nel browser. Apre e salva file Word e OpenDocument e permette di scrivere insieme in tempo reale tramite un link con crittografia end-to-end. Non serve un account, e i tuoi documenti restano sul tuo computer finché non li condividi. Basta aprire il link, oppure installarlo come app e lavorare offline. Per la maggior parte delle lingue il primo download è di circa 3 MB; dizionari e caratteri vengono caricati quando servono[^1]. L'interfaccia è disponibile in indonesiano, tedesco, inglese, spagnolo, francese, italiano, olandese, polacco, portoghese, greco, russo, ucraino, arabo, persiano, giapponese, coreano e cinese (semplificato e tradizionale).

> [!NOTE]
> EdenText è ancora in **beta** ed è in pieno sviluppo. Test automatici e prove di
> round-trip tra i formati ne verificano il funzionamento; in questa fase però
> non si possono escludere errori, quindi conserva una copia dei documenti importanti.
> Il browser conserva inoltre le ultime tre versioni del documento aperto, nel caso
> in cui non si riesca più a caricarlo.
>
> **Hai trovato un bug o un documento che non viene visualizzato bene?**
> [Apri una segnalazione](https://github.com/stffnb/edentext/issues): ogni segnalazione è utile.
> Sono particolarmente graditi i documenti che EdenText mostra in modo diverso da Word,
> LibreOffice o WPS Office: allega il file (o una copia ridotta all'essenziale) e
> diventerà un caso di test.

<a href="https://edentext.app"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="../showcase/thesis-dark.png">
  <img src="../showcase/thesis.png" alt="EdenText mentre modifica una tesi: capitoli numerati, formule e intestazione di pagina">
</picture></a>

## Funzionalità

- **Vero layout di pagina**: pagine A4/Letter, margini, intestazioni e piè di pagina,
  note a piè di pagina, colonne, numerazione di pagine e righe, filigrane; per i libri
  margini simmetrici e capitoli che iniziano su una pagina destra
- **Apre e salva `.odt` e `.docx`** ed esporta in PDF (anche PDF/A), testo semplice, Markdown, HTML, RTF ed EPUB; apre anche `.rtf`, `.txt`, `.md` e `.html`; modelli (`.ott`/`.dotx`)
  e una raccolta di lettere (DIN 5008); file protetti da password in entrambi i formati
- **Compatibile con Word, LibreOffice e WPS Office**: i documenti mantengono il loro
  layout, e test automatici di round-trip e di impaginazione lo verificano con LibreOffice
- **Stili e tipografia**: stili di paragrafo, di carattere, di tabella e di elenco con ereditarietà,
  numerazione dei capitoli, capolettera e funzionalità tipografiche OpenType
- **Tabelle** con stili, ordinamento e formule come in un foglio di calcolo
- **Immagini e layout di pagina**: ritagliare, ruotare e regolare le immagini, far scorrere il testo
  intorno; sezioni con colonne, margini e numerazione delle pagine propri
- **Tutto ciò che serve per una tesi**: sommario, didascalie, riferimenti incrociati,
  citazioni e bibliografia, indice analitico, campi, formule (LaTeX)
- **Moduli, stampa e accessibilità**: caselle di controllo, elenchi a discesa e campi di selezione data
  che Word e LibreOffice riconoscono; anteprima di stampa con intervalli di pagine, esportazione in PDF
  con segnalibri e link, verifica dell'accessibilità
- **Si adatta al tuo modo di lavorare**: testo automatico con cartelle e ricerca, una barra di accesso
  rapido e una scheda Preferiti con i comandi che scegli tu, e i tuoi modelli personali;
  un riquadro laterale tiene testi e modelli a portata di mano; un unico file di backup li porta,
  insieme alle impostazioni, su un altro computer
- **Strumenti di revisione**: revisioni e commenti con risposte nelle aree commenti a margine,
  confronto e unione con un altro file, stampa delle revisioni, controllo ortografico
  (indonesiano, tedesco, inglese, spagnolo, francese, italiano, olandese, polacco, portoghese, greco, russo, ucraino, arabo, persiano e coreano),
  sinonimi (in tutte queste lingue tranne l'olandese, il greco, il persiano e il coreano), controllo grammaticale (inglese)
- **Collaborazione in tempo reale**: più persone modificano insieme lo stesso documento
  tramite un link: ciascuno vede il cursore degli altri, c'è una chat della sessione e un link
  in sola lettura per chi deve solo seguire. Crittografia end-to-end, quindi il server
  intermedio non può leggere il documento. Pronta all'uso su edentext.app; un'installazione
  propria richiede un server relay, vedi [Collaborazione](#collaborazione)
- **Assistente IA facoltativo**: con il provider che preferisci o con un modello locale;
  risponde a domande sul documento e lo modifica sotto forma di revisioni. Si può
  disattivare; le richieste vanno direttamente al provider, senza passare da un server EdenText
- **Dettatura**: ciò che dici appare al cursore, tramite il riconoscimento vocale del browser
  o il tuo server vocale, ad es. Whisper
- **Private by design**: i documenti non lasciano mai il computer e tutta
  l'elaborazione avviene in locale; installato come app funziona anche offline.
  L'editor non invia nulla, a meno che non si attivi l'assistente IA, che invia i dati al provider scelto. In una sessione condivisa il documento arriva cifrato agli altri partecipanti passando per il relay. Per la dettatura il browser può inviare l’audio al suo servizio vocale. Quando si incolla da una pagina web, le sue immagini vengono scaricate una volta dai rispettivi server e salvate nel documento.
  I documenti vengono salvati automaticamente nel browser; in Documenti recenti si può
  scegliere di eliminare quelli chiusi all'avvio successivo o di non conservarli affatto,
  e una finestra privata non lascia traccia una volta chiusa
- **Qualsiasi browser recente**: in Chrome ed Edge, Salva scrive direttamente nel file
  aperto, e lo stesso vale per Brave dopo aver attivato `brave://flags/#file-system-access-api`;
  negli altri casi ogni salvataggio è un download, quindi conviene attivare
  “Chiedi dove salvare ciascun file” nelle impostazioni del browser per scegliere la posizione

I casi in cui il browser impedisce a EdenText di riprodurre esattamente Word o
LibreOffice sono descritti in [Known limitations](../../CHANGELOG.md#known-limitations).

## Galleria

I documenti mostrati in queste immagini si trovano in [`docs/showcase/`](../showcase/) in formato
`.odt` e `.docx`, pronti da aprire in EdenText, LibreOffice o Word. Vengono generati da
`scripts/showcase/run.mjs`; le fotografie sono della NASA e il libro è di Lewis Carroll,
entrambi di pubblico dominio.

<table>
<tr>
<td width="50%" valign="top"><a href="../showcase/thesis-review.png"><img src="../showcase/thesis-review.png" alt="Revisioni e commenti" width="100%"></a><br><b>Revisione</b>: revisioni, commenti con risposte a margine, filigrana di bozza</td>
<td width="50%" valign="top"><a href="../showcase/book-spread.png"><img src="../showcase/book-spread.png" alt="Un libro su pagine affiancate" width="100%"></a><br><b>Libro</b>: formato A5 con margini simmetrici. Ogni capitolo inizia su una pagina destra, l'intestazione riporta il titolo del libro sulle pagine sinistre e quello del capitolo sulle pagine destre, e la numerazione delle pagine parte dal primo capitolo</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="../showcase/newsletter.png"><img src="../showcase/newsletter.png" alt="Una newsletter su due colonne" width="100%"></a><br><b>Newsletter</b>: colonne, immagini con didascalia, un riquadro laterale</td>
<td width="50%" valign="top"><a href="../showcase/newsletter-tables.png"><img src="../showcase/newsletter-tables.png" alt="Tabelle con formule" width="100%"></a><br><b>Tabelle</b>: stili tabella e formule come in un foglio di calcolo</td>
</tr>
</table>

## Collaborazione

**File → Collabora…** avvia una sessione per il documento aperto e ti dà due link, uno per
modificare e uno in sola lettura. Chi apre un link riceve il documento nel proprio browser e
vede ogni modifica nel momento in cui avviene. Non servono account né installazioni.

- Vedi dove si trovano gli altri (cursore e selezione, con il loro nome), puoi raggiungere
  qualcuno o seguirlo, menzionare persone nei commenti e scrivere nella chat della sessione.
- Il comando Annulla toglie solo le tue modifiche; commenti e modifiche registrate riportano
  il nome di chi li ha fatti.
- Una sessione dura finché qualcuno la tiene aperta e accoglie fino a sei persone, salvo che
  il gestore imposti un altro limite. Solo chi l'ha avviata salva il documento; gli altri
  possono tenerne una copia quando escono.
- Tutti i partecipanti a una sessione dovrebbero usare la stessa versione di EdenText.

**Crittografia.** La chiave è la parte del link dopo `#`, che un browser non invia mai a un
server. Ogni browser cifra ciò che invia (AES-GCM), quindi il relay inoltra dati che non può
leggere e non ne conserva nessuno. Vede però indirizzi di rete, orari, dimensioni dei
messaggi e quante persone partecipano a una sessione. Chiunque abbia il link di modifica può
cambiare il documento, quindi condividilo con la stessa cura del documento stesso.

**Dove funziona.** Le sessioni richiedono un relay, un piccolo server in [`relay/`](../../relay)
pubblicato con ogni release come `ghcr.io/stffnb/edentext-relay`. Il comando Collabora
compare solo dove l'app ne trova uno:

- **Kubernetes:** il [chart Helm](../../charts/edentext) avvia il relay per impostazione predefinita.
- **Docker:** avvia l'immagine del relay accanto a quella dell'app e imposta
  `EDENTEXT_RELAY_UPSTREAM=http://relay:4390` nel container dell'app, che poi inoltra da sé `/relay`
  al relay. Un esempio di compose è in [`docs/self-hosting.md#collaboration`](../self-hosting.md#collaboration) (in inglese).
- **Server proprio:** avvia l'immagine del relay (porta 4390) e configura il web server che
  sta davanti perché gli inoltri `/relay` sull'host dell'app, come WebSocket. L'immagine
  container dell'app cerca il relay lì; una build propria fa lo stesso con
  `VITE_COLLAB_RELAY=same-origin npm run build`, mentre
  `VITE_COLLAB_RELAY=wss://relay.example.org/relay` indica un relay su un altro host. I limiti
  del relay sono variabili d'ambiente, elencate in [`relay/CLAUDE.md`](../../relay/CLAUDE.md)
  (in inglese).
- **Sviluppo:** `npm run relay` accanto a `npm run dev`.

L'immagine container dell'app senza `EDENTEXT_RELAY_UPSTREAM` né un proxy proprio e l'archivio della release
non offrono sessioni. Su [edentext.app](https://edentext.app) funzionano subito, tramite il relay su
`relay.edentext.app`, gestito dal maintainer del progetto su un server in
Germania (netcup). È il relay di [`relay/`](../../relay)
senza modifiche, quindi inoltra solo dati cifrati e non ne conserva nulla.

## App desktop

Ogni release include anche programmi di installazione desktop non firmati, realizzati con Electron:

- **macOS**: `EdenText-<version>-arm64.dmg` (Apple Silicon) o `EdenText-<version>.dmg` (Intel).
  Trascina l'app in Applicazioni. Poiché non è firmata, la prima volta aprila con
  clic destro → Apri, oppure esegui `xattr -d com.apple.quarantine /Applications/EdenText.app`.
- **Windows**: `EdenText-Setup-<version>.exe`. SmartScreen avvisa che l'editore è
  sconosciuto: Ulteriori informazioni → Esegui comunque.
- **Linux**: `EdenText-<version>.AppImage` (`chmod +x`, poi avvialo) oppure il pacchetto `.deb`
  (`sudo apt install ./edentext_*.deb`).

L'app desktop apre i documenti dal file manager e salva le modifiche direttamente nello
stesso file, crea i PDF senza passare dalla finestra di stampa e all'avvio avvisa quando
è disponibile una versione più recente.

## Sviluppo

```bash
npm install
npm run dev      # server di sviluppo con ricaricamento automatico
npm run relay    # relay di collaborazione per le sessioni condivise sul server di sviluppo
npm test         # suite di test
npm run build    # build di produzione → dist/
cd desktop && npm install && npm start   # app desktop sulla stessa build
```

Realizzato con Svelte 5, TypeScript, Vite e TipTap 3 (ProseMirror).

## Self-hosting

EdenText non ha bisogno di un backend e non salva nulla sul server; i documenti restano nel browser.
Per ogni release viene pubblicata un'immagine container (amd64 e arm64):

```bash
docker run -p 8080:80 ghcr.io/stffnb/edentext
```

In alternativa, ogni release contiene `edentext-<tag>.zip` con l'app già compilata, e
`npm run build` crea gli stessi file in `dist/`. Qualsiasi server web può ospitare questa cartella.
L'immagine container si può anche creare in locale con `docker build -t edentext .`.
Un chart Helm per Kubernetes, mantenuto dalla comunità, si trova in [`charts/edentext`](../../charts/edentext).
Come configurare l’assistente IA, la dettatura e i modelli di documento per tutti gli utenti è spiegato in [`docs/self-hosting.md`](../self-hosting.md) (in inglese).

Per un aggiornamento, copia i nuovi file sopra quelli vecchi invece di svuotare prima la cartella.
Le schede aperte prima dell'aggiornamento continuano a caricare i file della propria versione
finché non vengono ricaricate. Il server dovrebbe rispondere alle richieste di file mancanti con
404 e non con `index.html`, così che queste schede possano chiedere di essere ricaricate.

Consigliamo di servire EdenText tramite HTTPS. L'editor funziona anche con il semplice HTTP,
ma in quel caso i browser disattivano alcune funzioni: l'uso offline, l'installazione come app,
il salvataggio diretto nel file aperto (che viene invece scaricato) e i pulsanti per copiare.
Su localhost tutto funziona come con HTTPS.

Su [edentext.app](https://edentext.app) c'è una versione ospitata su GitHub Pages,
liberamente accessibile a tutti (conta le visite in forma anonima con GoatCounter,
ospitato nell'UE, senza cookie né indirizzi IP salvati; l'app desktop, l'immagine
container, il download della release e le copie compilate in proprio non contengono alcun contatore).

## Incorporamento

Un'altra applicazione web può mostrare EdenText in un iframe e gestire da sé il documento.
Con `?embed=1` l'editor rinuncia alla propria gestione dei file. Lo script `embed.js`,
fornito da ogni istanza, vi carica i file e li restituisce in formato ODT, DOCX o PDF;
vedi [docs/architecture/embed.md](../architecture/embed.md).
L'applicazione ospitante può anche impostare lingua, tema e colore principale e disattivare l'assistente IA.
In modalità incorporata l'editor
mostra il logo di EdenText e la dicitura “Powered by EdenText”, che i termini della AGPL
impongono di mantenere ([NOTICE.md](../../NOTICE.md)); solo la
[licenza commerciale](../../LICENSE.commercial.md) consente di ometterli.

Per servire l’editor dal proprio server bastano i due pacchetti npm. `@edentext/app`
contiene l’editor già compilato e lo copia tra i file statici (in alternativa c’è un plugin per
Vite); `@edentext/embed` è lo script di supporto, insieme a un elemento `<eden-text>` e a un
componente React.

```sh
npm install @edentext/app @edentext/embed
npx edentext-copy public/edentext --languages en,de
```

## Architettura

```mermaid
flowchart TD
  Browser[Browser: app locale, utilizzabile offline] --> App[Shell dell'app e interfaccia Svelte]
  App --> Editor[Editor TipTap / ProseMirror]
  Editor <--> Document[Documento strutturato ed estensioni dell'editor]
  Document --> Layout[Stili, layout di pagina, impaginazione e cornici]
  Document <--> Storage[localStorage: documenti, impostazioni e copie di ripristino]
  Document <--> Interchange[Importazione/esportazione ODT e DOCX]
  Interchange --> Files[API dei file del browser, download e modelli]
  Editor --> Tools[Controllo ortografico, grammatica, formule e strumenti di revisione]
  Editor <--> Session[Sessione condivisa: Yjs, cifrata nel browser]
  Session <-.-> Relay[Server relay: relay/ o relay.edentext.app]
  Layout --> Render[Pagine modificabili nel browser]
```

EdenText funziona interamente nel browser: `App.svelte` costruisce l'interfaccia attorno
al modello di documento di TipTap e alle estensioni dell'editor. Stili e layout trasformano
questo modello in pagine modificabili; l'archiviazione conserva lo stato locale e le copie
di ripristino. Importazione ed esportazione traducono lo stesso modello in ODT e DOCX, mentre
le API dei file del browser salvano o scaricano i file risultanti. Le
[guide all'architettura](../architecture/) descrivono le invarianti di formato e di layout.

Una sessione condivisa invia le sue modifiche cifrate attraverso il relay, l'unica parte su un server, che si limita a inoltrarle e non conserva nulla.

## Contribuire

I contributi sono benvenuti: vedi [CONTRIBUTING.md](../../CONTRIBUTING.md). Per il merge
è necessario firmare il [CLA](../../CLA.md), verificato automaticamente a ogni pull request.

### Collaboratori

Grazie a tutti coloro che hanno dato una mano con idee, segnalazioni di bug, test e commenti.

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

Grazie anche a Patrick R.

## Licenza

Copyright © 2026 Steffen Becker · Made in Germany

[AGPL-3.0](../../LICENSE), con clausole aggiuntive ai sensi della sezione 7 sull'attribuzione dell'autore e sulle
versioni modificate ([NOTICE.md](../../NOTICE.md)). Per i casi d'uso a cui la AGPL non si
adatta è disponibile una [licenza commerciale](../../LICENSE.commercial.md); la [pagina delle licenze](https://edentext.app/license) spiega quando serve. I caratteri e
i dati linguistici inclusi mantengono le proprie licenze: vedi
[THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md).
Lo script di supporto e gli strumenti npm sono sotto licenza MIT, quindi una pagina host
può usarli qualunque sia la propria licenza ([NOTICE.md](../../NOTICE.md)).

*EdenText è un progetto indipendente, non affiliato a Microsoft né a The Document
Foundation. I formati `.docx` e `.odt` sono supportati per garantire l'interoperabilità.*

[^1]: Trasferiti in forma compressa: circa 1,8 MB di codice dell'app, il resto è il
    correttore ortografico con il dizionario per la lingua del browser e i caratteri
    usati nella pagina; i dizionari greco e ucraino aggiungono circa 2,5 e 1,5 MB.
    Tutto il resto viene scaricato e conservato per l'uso offline la prima volta che
    serve; tutti i caratteri, i dizionari e i thesauri insieme occupano circa 24 MB,
    o circa 32 MB con il controllo grammaticale per l'inglese.
