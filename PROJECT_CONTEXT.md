# PROJECT_CONTEXT – lz-scopes

Stand 2026-12-16 · erzeugt aus Issues, PRs, Doku, git log, Memory (keine Chats) · Verifikationsstatus je Punkt: getestet / nur gebaut / unklar

## Zweck, Zielgruppe, Reife, Version
- Software-Waveform-Monitor, Vectorscope, Histogramm, CIE-Diagramm, Falschfarben; Quellen: Kamera, Capture-Karten (DeckLink, AJA), NDI, RTSP/SRT, Datei, Resolve, Testbild (README, Repo-Beschreibung).
- Plattformen: Browser (GitHub Pages), Desktop-App (Electron: macOS, Windows, Linux x64/arm64), iOS/Android als Capacitor-Hüllen (README, docs/details.md; iOS nur im Simulator durch CI getestet, nicht auf Gerät: docs/details.md).
- Code öffentlich einsehbar, Lizenz proprietär, kostenlos nutzbar (LICENSE "All rights reserved", README-Badge; Memory: lz-scope).
- Zielgruppe: Kamera-/Broadcast-Techniker, Profi-Feedback aus der Praxis (Memory: lz-scopes-profi-feedback-11).
- Aktuelle Version: v1.19.1, veröffentlicht 2026-12-16 (Release "LZ Scopes 1.19.1", gh release). Vorher v1.19.0 (2026-12-10), v1.18.x (2026-12-09).
- Reife: produktiv genutzt, im Dauerumbau; viele Funktionen Hardware-ungeprüft (siehe Verifikation und #116).

## Entscheidungen (Datum, Quelle, wer)
- 2026-10-08: Ports Bridge 4192, Vite 4191, weil 4190 ein Chrome-"bad port" ist (Memory: lz-scope; KI/Nutzer-Rahmen unbelegt).
- 2026-10-08: Lizenz- und Opple-Fragen "später entscheiden", geparkt in #124 (Nutzer: Lars; #124).
- 2026-10-28: Datei wahlweise über Bridge (bis 16 bit) oder Browser-`<video>` (8 bit) (PR #189, #192; Nutzerwunsch Lukas Dahm laut Memory: lz-scopes-dateiweg-8bit; Umsetzung KI).
- 2026-10-28: CI holt die private lz-camera-bridge per Secret CAMERA_BRIDGE_TOKEN; ohne Secret kein Release (PR #192, #190; Memory: lz-scopes-ci-camera-bridge).
- 2026-11-15/18: Profi-Feedback umgesetzt: Latenzmodus, Tek-Filter Flat/Tiefpass, Split Diamond, Quellen je Panel (PR #253, #263; Nutzer-Auftrag, KI-Umsetzung).
- 2026-12-01 bis 12-09: Alle Issues über Integrationsbranch, Sammel-Merges v1.17 (PR #282) und v1.18 (PR #297); danach nur noch main, wip-Branches als archiv/*-Tags (Memory: lz-scopes-durchlauf-12-2026; Nutzer-Auftrag).
- 2026-12-09: Quellenleiste: Geräte nur über "+ Quelle" und "Gefunden" (PR #268, #221); Gruppen als Dropdowns (PR #307, v1.19.0).
- 2026-12-16: Opple-Messwerte, BLE-Protokoll und LM3/LM4-Matrizen entfernt, weil sie aus der dekompilierten OPPLE-Smart-App stammen (PR #318; ausdrücklich "Entscheidung Lars 16.12."). Sicherung: Tag archiv/opple-vor-entfernung und privates Repo lz-scopes-opple-archiv; Historie nicht umgeschrieben, alte Releases bis v1.19.0 enthalten das Material weiter.
- 2026-12-16: Release-Signierung (Developer ID, Notarisierung, Azure Artifact Signing) per Secrets, sobald gesetzt (PR #321; KI-Umsetzung, Secrets sind Nutzeraufgabe).
- Falls Open Source: AGPL-3.0 (kompatibel mit ArgyllCMS und GPL-3-ffmpeg), CLA bei Fremdbeiträgen; nur als Option notiert, nicht beschlossen (#124).

## Abgelehnt oder verworfen (mit Grund)
- Opple-Light-Master-Anbindung: entfernt wegen unklarer Herkunft der Matrizen (PR #318). Eigene Messung/Wizard als saubere Alternative nur erwogen (#124), nicht umgesetzt.
- Release ohne eingebaute Kamera-Bridge: bewusst nicht zulässig, Tag scheitert absichtlich ohne Secret (Memory: lz-scopes-ci-camera-bridge).
- Blackmagic-Treiber und NDI-Runtime nie mitliefern (Lizenz, #124).
- JPEG XS: Patentpool-Frage liegt bei Lars, nicht entschieden (#124; Memory: lz-scopes-durchlauf-12-2026).
- Geschlossene Issues mit Grund "not planned"/wontfix: keine gefunden (gh issue list, nur COMPLETED).

## Bekannte Bugs und Grenzen
- #308 (offen, Nutzerbericht 1.19.0): ruckelnde Vorschau bei einer DeckLink-Quelle unter Windows 10 (GTX 1080); Ursache unbelegt.
- Formaterkennung flattert bei 1080p25 über SDI zwischen p und PsF (Memory: lz-scopes-decklink-ultrastudio; PR #215 mit Fix).
- Geräte braucht 1 bis 4 s bis Bild nach Eingangswechsel; kurze Tests melden falsch "kein Signal" (Memory: lz-scopes-decklink-ultrastudio).
- Grenze Windows: 30-fps-Thema (#127) und Windows-HDR (#204) ohne Testgerät; Stand heute unklar.
- 8-bit-Weg zeigt sich als Dreifach-Gitter im Vectorscope (Memory: lz-scopes-dateiweg-8bit).
- HTTP-Dateien für ffmpeg brauchen `-movflags +faststart`, sonst fällt die Bittiefe still auf 8 (ebd.).
- CI-Fallen: zu große Shader führen in SwiftShader zum Kontextverlust; Linux-Schriften breiter (Kopfleiste 375/1280 px) (Memory: lz-scopes-profi-feedback-11).
- Secret per `gh secret set` ohne `--body` im `!`-Modus speichert leer (Memory: lz-scopes-durchlauf-12-2026).

## Verifikationsstand je Kernfunktion
| Funktion | Stand | Beleg |
|---|---|---|
| Scopes (Waveform, Parade, Vectorscope, CIE, Histogramm), Unit-Tests | getestet | 871 Unit-Tests Stand 10/2026 (Memory: lz-scopes-stand-10-2026); Tests unter test/ |
| Browser-/Electron-e2e | getestet, aktuell teils rot | CI-Lauf auf main am 2026-12-16 (Run 49820371230): e2e (1) und e2e (4) failure; Pages-Deploy grün |
| DeckLink UltraStudio Recorder 3G (SDI/HDMI, MacBook) | getestet (Mac, Hardware) | PR #215, Probe-Skript scripts/decklink/probe.mjs |
| DeckLink Windows, RGB 4:4:4, HDR, Referenz | unklar (ungeprüft) | #116 |
| AJA-Karten (lz-aja) | nur gebaut | PR #216, Memory: lz-scope ("ungeprüft"), #116 |
| NDI-Eingang, späte Quellen | getestet nur teilweise | PR #298; Ursache bei Anwender nur vermutet (Memory) |
| Datei über Bridge bis 16 bit | getestet | PR #189/#192, e2e |
| v210-Transport 4:2:2 | getestet (CI) | #258, PR #282 (e2e-Fixes) |
| ST-2110-Generator, NMOS-Receiver, Event-Log, Prometheus | getestet in CI, Anlage unbelegt | #237, #239, #240 geschlossen; Memory: durchlauf-12-2026 |
| Touch Shading als NMOS-IS-12-Controller | nur gebaut/CI | PR #223, #241 |
| Social-Safe-Zones, Green-Screen-Werkzeuge, Shading | getestet (CI) | #284, #283, #274 |
| LED-Wand-Check | unklar: laut Doku nicht an echter Wand erprobt | docs/details.md |
| ArgyllCMS-Lichtmesser, CRI/TLCI/TM-30 | unklar: laut Doku ungetestet | docs/details.md, #116 |
| Opple Light Master | entfernt | PR #318 |
| iOS / Android | nur gebaut (Simulator) | docs/details.md, ios.yml |
| Windows-Installer auf echtem Windows, Linux-ALSA | unklar | #116 |
| Release-Signierung | nur gebaut (Workflow), Secrets nicht belegt gesetzt | PR #321 |

## Abhängigkeiten zu anderen LZ-Repos
- lz-camera-bridge (privat): in die App eingebettet, Checkout per CAMERA_BRIDGE_TOKEN; v2.6.0 (PR #242; Memory: lz-scopes-ci-camera-bridge).
- cable-planner: Integration dokumentiert in docs/cable-planner-integration.md.
- lz-multicam-planner: Querverweis (PR #300, SEO).
- lz-aja (Helfer, libajantv2) im Repo (PR #216); lz-scopes-opple-archiv (privat, Sicherung).
- Tally/Bridge-Leitstand-Epic betrifft Scopes indirekt: unbelegt.

## Offene Punkte (Issues)
- #116 Hardware-Tests (Windows, DeckLink/UltraStudio, Audio-Interfaces; Opple-Punkte sind seit #318 obsolet).
- #124 geparkte Lizenz-/Opple-Fragen (inzwischen teilweise erledigt durch #318; Issue nicht aktualisiert).
- #301 Alphakanal messen; #302 schwebendes Overlay; #303 QC-Bericht PDF/HTML, SQLite; #304 RIST-Eingang; #305 mehrere Messpunkte; #306 NDI-Timecode/XML; #309 Histogramm plus Maske; #310 Schwarzbalken als QC-Ereignisse; #311 Quellbild und Messlayout getrennt über NDI.
- #308 Ruckeln DeckLink Windows (Nutzerfeedback).
- Offener PR #320 (Dependabot, node-gyp 13 passend zu tar 8).
- Main-CI e2e (1) und (4) rot am 2026-12-16 (Run 49820371230) – Ursache nicht untersucht.

## Widersprüche Doku/Code
- package.json "version": "0.1.0", Release/Tag v1.19.1 (package.json).
- docs/details.md (Zeilen zur LED-Wand, Linux, iOS) nennt weiter Opple-Funktionen ("With the Opple Light Master ...", "Opple via CoreBluetooth"), obwohl PR #318 sie entfernte; ebenso docs/releases/v1.19.0.md "Lichtmesser (Opple)" (historisch korrekt).
- README-Badge "platform macOS | Windows | web", Text nennt zusätzlich Linux.
- #124 und #116 beschreiben Opple-Matrizen/-Tests als offen, obwohl entfernt.
