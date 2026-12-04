# Übergabeplan: edentext-Verbesserungsrunden (Stand 2026-12-04)

Ziel: edentext zu einem vollwertigen Textverarbeitungsprogramm machen, das LibreOffice, Word und OnlyOffice in nichts nachsteht. Gearbeitet wird in Runden (r1 …). Jede Runde ist ein Agent in einem eigenen Worktree. Danach laufen alle Test-Schritte nacheinander, und erst wenn sie grün sind, kommt die Runde nach `dev`.
Dieser Ordner (`plan/`) ist nur für die Übergabe gedacht. **Vor dem Merge nach `dev` löschen.**

## Stand der Zweige

- `dev` = `98e5caff`: r1–r18, die 23 Commits der anderen Session und der Firefox-Fix `02081447`. Alle Test-Schritte sind grün, Parität 1092 Ursachen über 91 Dokumente.
- `improve/r19` = `dev` + WIP-Commit `e2f8dd87` (justifyShrink inkrementell) + dieser Plan. **Unfertig**, siehe r19.

Pushen: `git push origin dev improve/r19`

## Arbeitsweise (bewährt)

- Pro Runde arbeitet ein Agent (Opus) nach dem anderen, nie parallel. Der Rechner ist unter paralleler Browser-Last abgestürzt.
- Budget pro Agent ca. 250k Tokens. Spätestens bei 300k abbrechen und mit einem frischen Agenten weitermachen.
- Ablauf einer Runde:
  1. Worktree anlegen: `git worktree add .claude/worktrees/rN -b improve/rN dev` und `node_modules` hineinverlinken.
  2. Der Agent committet.
  3. Den Zweig per `git merge --ff-only` in `improve/integration` übernehmen.
  4. `bash plan/legs.sh --no-cache` laufen lassen.
  5. Bei Grün `dev` per Fast-Forward nachziehen.
- Commits gehen nur mit der privaten Mail (`git config user.email` im Repo prüfen). Keine Attribution-Zeilen. Kein Push durch Agenten.
- Tests generisch halten, nicht auf ein Dokument zuschneiden. Die Test-Schritte sollen nicht langsamer werden.
- **Latenz darf nicht unbemerkt steigen.** Eine Runde, die beim Tippen Arbeit hinzufügt, misst vorher und nachher (siehe r19).
- Keine echten Dokumentnamen in Repo oder Commit-Messages (CLAUDE.md). Unten werden Dokumente deshalb beschrieben statt benannt.

## Testumgebung auf einem neuen Rechner

- **LibreOffice 26.8**: `soffice` muss im PATH sein oder per `LO_PATH` übergeben werden.
- **Lokaler Korpus**: Er liegt in `edentext-testdocs/` neben dem Repo (alternativ `EDENTEXT_TESTDOCS`) und ist privat, also nicht im Git. Separat kopieren, samt `layout-baseline.json`, `lo-pages.json` und `long_documents/`.
- **Testschriften für die Parität**: `node tests/render-parity/georgia-twin.mjs <dir>/ttf`. Dazu `<dir>/fonts.conf` anlegen, das `/etc/fonts/fonts.conf` einbindet und `<dir>/ttf` als `<dir>` dazunimmt. `plan/legs.sh` setzt `FONTCONFIG_FILE` darauf (Standard `edentext-testdocs/.legs/fonts/fonts.conf`).
- **Playwright-Browser**: Chromium und Firefox, WebKit optional.
- **Layout-Vergleichsstand**: `edentext-testdocs/layout-baseline.json`. Neu aufnehmen mit `LAYOUT_UPDATE=1 LAYOUT_PORT=4704 npm run test:layout`, danach `git checkout -- tests/layout/baseline.json`; die Repo-Baseline bleibt nur für darwin. Vorher eine Sicherung `layout-baseline.before-<runde>.json` anlegen.
- **Paritäts-Baseline**: liegt pro Worktree im Git-Dir (`render-parity-baseline.json`). Für einen Vorher-/Nachher-Vergleich `PARITY_BASELINE=<datei>` setzen. Ein Regex-Argument begrenzt die Dokumente.

## Offene Runden in Reihenfolge

### r19: justifyShrink inkrementell (WIP auf `improve/r19`)

**Ursache:** Ein Profil auf 1600 Absätzen im Blocksatz zeigt Folgendes. Fast jede Taste ändert die Wortabstände im getippten Absatz. Die Dispatch des Plugins setzte jedes Mal `FORCE_PAGE_RECALC`. Dadurch lief pro Taste sofort eine volle Paginierung (~60 ms), statt die Tipp-Pause (`EDIT_IDLE_MS`) abzuwarten. Der Gang des Plugins über das ganze Dokument kostete nur ~8 ms.

**Umgesetzt (`e2f8dd87`):**
- `apply` sammelt die Bereiche, die eine Änderung berührt hat. Der Durchgang misst nur die betroffenen Top-Level-Blöcke und flickt das Set per remove/add.
- Den vollen Gang gibt es nur noch beim ersten Lauf, bei erzwungener Neuberechnung, bei einem ersetzten State und beim Einschalten.
- `FORCE_PAGE_RECALC` wird nur gesetzt, wenn keine Paginierung ansteht (`!isPaginating(view)`).

**Messung** (`plan/typing-shrink.mjs`, Production-Build, 4×25 Tasten; die Last schwankte stark, belastbar sind nur abwechselnde Läufe):

| Variante | Mittel |
|---|---|
| vorher, Shrink an | ~120 ms |
| nachher, Shrink an | ~56 ms |
| Blocksatz ohne Shrink | ~38 ms |
| Shrink aus, ohne Blocksatz | 17.8 ms (p90 21.8) |

Mit Shrink bleiben pro Taste ~15 ms mehr als ohne. Die verteilen sich so:
- ~4.5 ms für die Messung des Absatzes
- eine zweite View-Aktualisierung durch die eigene Dispatch
- `DecorationSet.forChild` in ProseMirror, linear über ~2400 Inline-Decorations

**Offen:**
1. Den Paritätslauf „nachher“ mit derselben Auswahl wie vorher laufen lassen und pro Dokument vergleichen; die Zahlen müssen gleich sein. Vorher (dev-HEAD, `--no-cache`, 19 Dokumente): **causes 1726, issues 4174**. Die Auswahl umfasst die lokalen Dokumente mit Blocksatz in DOCX mit compatibilityMode ≥ 15 oder ODT mit JustifyLinesWithShrinking, außerdem die Korpus-Fixtures `02-blocks|05-breaks|06-calibri|13-images`. Den Regex aus den Dateinamen des lokalen Korpus bilden. Ist kein Vorher-Lauf mehr da, `e2f8dd87^` als Vorher nehmen.
2. `npm run check`, `npm test`, `test:dom` mit Chromium und Firefox, `test:layout`. Es darf keine neuen Fehler geben.
3. Die Doku-Notiz in `docs/architecture/formatting.md` an die Messwerte anpassen und „WIP:“ aus dem Commit nehmen (amend oder neuer Commit). Dann `plan/` löschen und den Zweig in die Integration übernehmen.
4. Optional, eine Designentscheidung: die restlichen ~15 ms durch weniger Decorations senken (eine Decoration pro Absatz statt pro Zeile?) oder die zweite Dispatch zusammenlegen.

### r20: Seitenversatz in der 49-seitigen Abschlussarbeit (DOCX + ODT)

Gemeint ist das größte Einzelproblem der Parität: LibreOffice 49 Seiten, Editor 48. Der Versatz beginnt ungefähr ab Seite 24, je Format ~165–183 Ursachen. Die Layout-Test-Meldung „p24 starts …“ ist ein bekannter Fall.
- Eine allgemeine Regel suchen: Zeilenhöhe, Abstand oder Umbruch-Rundung über viele Seiten.
- r18 (Zeilenrundung nach LibreOffice) hat auf den betroffenen Dokumenten 5 pageBreak-Ursachen mehr gebracht (117 → 122), aber 84 Abweichungen weniger. Das mit prüfen.

### r21 und folgende: kleinere Parität-Themen, je eine Runde

- Zeilenrundung bei Caladea und bei Festbreitenschrift; prüfen, ob die Regel für Festbreitenschriften (`MONO_NAME`) stimmt.
- y-Position eingebetteter Gruppenelemente; braucht einen Durchlauf nach dem Layout.
- `TabOverMargin` im ODT-Export.
- Umgebungsthemen: Calibri Light fällt auf Noto Serif zurück; Playfair-Schrift.

### Danach: Richtung neu bestimmen

Die Parität bringt pro Runde immer weniger (10745 → 1092 Ursachen). Ein Agent sollte einen Abgleich der Funktionen gegen LibreOffice, Word und OnlyOffice machen, zum Beispiel:
- Felder und Verzeichnisse
- Serienbrief
- Dialoge für Formatvorlagen
- Barrierefreiheit
- Drucklayout

Daraus eine priorisierte Liste neuer Runden ableiten.

## Werkzeuge in diesem Ordner

- `plan/legs.sh`: alle Test-Schritte nacheinander (check, test, build, smoke, dom mit Chromium und Firefox, lo, monkey, layout, parity), Logs in `edentext-testdocs/.legs/int-*.log`.
- `plan/typing-shrink.mjs`: Tipp-Latenz auf 1600 Absätzen.
  - Aufruf: `npm run build -- --outDir dist-x`, danach `OUTDIR=dist-x PORT=4720 JUSTIFY=1 SHRINK=1 node plan/typing-shrink.mjs`.
  - `PROFILE=1` gibt ein CPU-Profil aus, `TRACE=1` die Timeline.
  - Daneben das Repo-eigene `tests/perf/keystroke.mjs` (siehe `docs/architecture/perf.md`).
