# Kameras aus einem Multiviewer (#217) und der Split als Quelle (#177)

## Stand

- **Kamera = Eingang oder Ausschnitt davon** (`src/cameras.ts`, `src/derived.ts` `CameraSource`).
  Eine Kamera ist eine eigene Quelle und taucht in jeder Quellenauswahl auf (Panels, Kacheln,
  Referenz, Farbtafel, Steuer-API). Farbe, Matrix und CST/LUT-Kette teilt sie mit dem Eingang:
  eine Kachel ist dasselbe Signal.
- **„Aufteilen …“** an jeder Videoquelle: Vorlagen 2×2, 3×3, 4×4, 2 + 8, 1 + 5, Kachel per Klick
  weglassen, Namen im Raster, Rand abziehen (Vorgabe 10 % der Kachelhöhe je Seite).
  Erneutes Aufteilen nutzt die vorhandenen Kameras der Reihe nach weiter, Panels behalten ihre Kamera.
- **Raster ziehen**: Jede innere Rasterlinie lässt sich im Dialog verschieben (Multiviewer mit Lücken,
  ungleiche Quadranten). Die Kameras behalten ihre eigenen Ausschnitte, der Dialog zeigt sie beim
  nächsten Öffnen wieder so.
- **Fugen erkennen** (`seamProfiles`, `guessLayout`, `fitTiles` in `src/cameras.ts`): aus dem
  Vorschaubild (640 px, 8 bit) je Spalte der mittlere waagerechte Helligkeitssprung über die ganze
  Höhe, je Zeile der senkrechte, geteilt durch den Median. Eine Kachelgrenze (Linie oder zwei
  verschiedene Bilder) ist in jeder Zeile an derselben Stelle ein Sprung und ragt heraus; Bildinhalt
  mittelt sich weg. Die Vorlage wird gewählt, wenn **jede** ihrer Kachelseiten – nur entlang ihrer
  eigenen Länge geprüft – mindestens das 3-Fache des Medians erreicht; bei mehreren gewinnt die mit
  den meisten Seiten. So gilt 2 + 8 nicht als 4 × 4 (die Viertel-Linien fehlen oben). Danach rasten
  die Linien auf das Profilmaximum im Fenster ± 6 % ein, bei einer Randlinie auf deren Mitte.
  Gemessen wird gegen mindestens 1 % Luma je Schritt: Sonst gälte in einer sauberen 8-bit-Rampe jede
  Codestufe als Fuge.
- **OCR der Kachel-Labels: bewusst weggelassen.** Brauchbare Texterkennung im Browser heißt
  Tesseract.js (WASM-Kern ≈ 3 MB plus Sprachdaten ≈ 2–10 MB je Sprache) oder ein eigenes Modell.
  Das ist eine schwere neue Abhängigkeit für einen Namen, den man einmal tippt. Multiviewer-Labels
  sind zudem klein, oft halbtransparent und je Hersteller anders gesetzt – die Erkennungsrate wäre
  ohne echtes Material nicht belegbar.
- **Abzeichen** an Karte und Panelkopf: „aus Multiviewer · B×H“ (Ausschnitt aus dem skalierten Bild)
  bzw. „in der Bridge geschnitten · B×H“ (Kachelbild der Bridge, siehe unten).
- **„Ersetzen durch Eingang …“** hängt eine Kamera auf einen anderen Eingang um (ganzes Bild), Name und Platz bleiben.
- **Split als Quelle (#177)**: Ein Bild-Panel mit A/B-Split liefert die Quelle „Split Panel N“
  (`SplitSource`): links der Linie A, rechts B auf A skaliert (nächstes Pixel, wie im Bild).

### Kachelbilder in der Bridge: ein Dekoder je Eingang

`server/tiles.mjs`, Protokoll in `docs/frame-protocol.md` („Crop and tile pictures“).

- `&crop=x,y,w,h` schneidet das Analysebild **vor** dem Skalierer aus dem vollen Eingang.
- `&tiles=x:y:w:h:B:R;…` hängt an **denselben** ffmpeg weitere Ausgänge: das dekodierte Bild geht
  per `split` in je eine Kette `crop,scale[,fps]`, mit eigener Breite B (0 = eigene Größe der Kachel)
  und Rate R (0 = die des Eingangs). Dekodiert wird einmal; die Kachelbilder kommen als `LZT<k>`-Rahmen
  auf demselben WebSocket. Eine geänderte Liste (`{type:'tiles'}`) startet ffmpeg mit dem neuen Graphen neu.
- **Gegendruck**: Der Frame-Worker reicht je Kachel nur das neueste Bild weiter und immer nur eins
  zugleich an die Seite (Quittung `tileAck`, wie beim Hauptbild). Ohne das lief die Nachrichten-Warteschlange
  einer ausgelasteten Seite mit mehreren MB je Kachelbild voll, bis sie nicht mehr antwortete
  (gefunden im E2E-Test unter Last).
- **Generation**: Jede Kachelliste hat eine Nummer (`gen` im `tiles`-Text, Kopfwert der `LZT`-Rahmen).
  Bilder der alten Liste, die nach einer Änderung noch unterwegs sind, gelten so nie für die neue.
- Die Seite fragt Kachelbilder nur für die Kameras an, die gerade **gezeigt** werden (Panels,
  Referenz, Übersicht). Eine 2×2-Kachel eines 1080p-Multiviewers hat so 960 × 540 statt 480 × 270.
  Breite und Rate je Kamera stehen auf ihrer Karte (eigene Größe/1920/960/480, Eingang/25/10/5 fps).
- Ohne Kachelbild (Browser-Quellen, H.264-Transport, die Capture-Helfer DeckLink/AJA/NDI, die ersten
  Bilder nach einer Änderung) schneidet die Seite weiter aus dem skalierten Bild. Bei DeckLink/AJA
  in nativer Breite verliert das nichts.
- Geprüft: Graph und Größen im Unit-Test, ein echter ffmpeg mit `test:bars` (Hauptbild + zwei Kacheln,
  Wechsel der Liste) in `test/tiles.test.ts`, die App mit `test:ramp` in `e2e/camstrip.spec.ts`.

### Kamera-Leiste, aktive Kamera, Ansichten

`src/cameraStrip.ts`.

- Sobald es Kameras gibt, steht über den Panels die **Kamera-Leiste**: je Kamera ein Vorschaubild mit
  Nummer und Namen, die **aktive** Kamera umrandet. Aktiv ist die Kamera, die die meisten nicht
  angepinnten Panels zeigen; Wählen schaltet alle nicht angepinnten Panels um (wie ⌥1…9).
- Wählen: Klick, Tasten **1–9**, **←/→** (rundum; ein Clip zum Steppen hat Vorrang), Wischen auf der
  Leiste (Touch, nach links = nächste), Steuer-API `camera.select` / `camera.next`. Solange die Leiste
  zu sehen ist, liegen die Layout-Vorlagen auf **⇧1–⇧6**.
- **Gestaffelte Last**: Vorschaubilder werden aus dem CPU-Bild des Eingangs gemalt (keine Kopie der
  Kamera), eins pro Animationsbild und jedes höchstens 5-mal pro Sekunde. Nicht gezeigte Kameras
  kopieren ihren Ausschnitt höchstens 5-mal pro Sekunde; gezeigte jedes Bild und mit Kachelbild.
- **Vergleich**: Die Referenzkamera (Einstellungen › Referenzkamera; ohne Wahl die nächste Kamera)
  liegt als Geist über der aktiven Kamera: Scopes mit Referenzspur (`src/ghost.ts`) schalten sie ein,
  Bild-Panels wischen zwischen Kamera und Referenz. „Einzeln“ nimmt genau das wieder zurück.
- **Übersicht**: alle Kameras groß, jede mit **Ampel** gegen die Referenz – Y′-Pegeldifferenz (größte
  von Schwarz/Median/Spitze, `traceLevels`/`levelDeltas` aus `src/ghost.ts`) und ΔE00/ΔITP der
  Medianfarbe (`src/deltae.ts`). Grün bis 2 % und ΔE 2, rot über 5 % oder ΔE 5, gelb dazwischen.
  Gemessen wird eine Kamera nach der anderen, viermal pro Sekunde. Klick auf eine Karte = aktiv + Einzeln.

### Dem Mischer folgen

- Gelesen in der eingebetteten lz-camera-bridge (Stand `scripts/camera-bridge.json`, v2.6.0) über
  ihre Spur in diesem Repo: Die Bridge meldet **kein Programmbus-Signal mit Eingangsnummer**, aber je
  Kamera ein **Tally** (`cameraTally` auf dem Bridge-WebSocket, `{tally: {<Kameranummer>: 'program' |
  'preview' | 'off'}}`, bzw. `LzTally` über NMOS IS-12). LZ Scopes liest es schon für den
  Shading-Assistenten (`src/shading/bridge.ts`, `src/shading/is12.ts`).
- „Program folgen“ / „Preview folgen“ in der Leiste: Die aktive Kamera wird die Kamera, deren
  Tally auf dem Bus steht. Zuordnung über die **Mischer-Nr.** auf der Kamerakarte (Vorgabe: Platz in der
  Leiste). Umgeschaltet wird nur, wenn der Bus wechselt – eine Wahl von Hand hält bis zum nächsten Schnitt.
- Genutzt wird die Verbindung von Touch Shading (Scopes › Touch Shading); ist sie aus, baut „Folgen“ sie zur dort
  eingestellten Bridge auf. Ohne Verbindung oder ohne Tally sagt die Leiste das.
- **Nicht geprüft**: mit einer echten lz-camera-bridge und einem Mischer (ATEM o. ä.). Getestet ist die
  Zuordnung (`followCamera`) im Unit-Test.

### Kamera-Set im Layout

- Layout-Konfigurationen (Speichern unter, Datei, Arbeitsplatz-Link) enthalten die Kameras: je Kamera
  der **Name des Eingangs** (keine Adresse), Ausschnitt, Rand, Kachel, Breite/Rate, Mischer-Nr., dazu je
  Panel der Name der gezeigten Kamera und Ansicht/Folgen. Beim Laden bekommt jeder genannte Eingang
  genau diese Kameras (vorhandene der Reihe nach weiterverwendet), Panels finden ihre Kamera über den Namen.

### Ebenen Kamera / Eingang (#262 Punkt 3)

- Segment **Alle · Kameras · Eingänge** in der Kopfleiste, nur wenn es Kameras gibt; Steuer-API
  `sources.level`. „Kameras“: Kachel-Kameras plus jeder Eingang, der nicht aufgeteilt ist (ein
  ganzer Eingang ist eine Kamera). „Eingänge“: alles außer den Kameras. Die Quelle des eigenen Panels
  bleibt immer in seiner Auswahl.

## Warum die Vorlagen so aussehen

Kacheln behalten das Seitenverhältnis des Gesamtbildes (Breiten- und Höhenanteil gleich). ATEM-Multiviews
bestehen aus Quadranten, die entweder eine große Kachel oder vier kleine sind; daraus 2×2, 4×4 und 2 + 8
(Voreinstellung mit Preview/Program oben). Das im Issue genannte „1 groß + 6“ lässt sich mit
seitenrichtigen Kacheln nicht lückenlos legen; stattdessen 1 + 5 (große Kachel = 2×2 Zellen eines 3×3-Rasters).

## Grenzen (ehrlich)

- Ein Multiviewer-Bild bleibt ein Multiviewer-Bild: skaliert, oft 8 bit, mit Einblendungen. Pegel,
  Schwarzwert, Farbabgleich und Clipping ja; Schärfe, Rauschen und Fokus-Peaking nicht.
- Kachelbilder gibt es nur auf dem ffmpeg-Weg der Bridge (Netz, Dateien, Capture-Geräte `device:`),
  nicht über H.264-Transport und nicht über die Capture-Helfer (DeckLink, AJA, NDI).
- Eine geänderte Kachelliste startet ffmpeg neu (kurze Lücke im Bild des Eingangs).
- Fugenerkennung nur an synthetischen Bildern geprüft; echte Multiviewer mit weichen Rändern,
  Labels über der Fuge oder schwarzen Kacheln können sie täuschen – dann von Hand ziehen.
- Der Split setzt A und B nur zusammen, wenn beide im selben Format ankommen.
- Nicht geprüft mit einem echten Multiviewer (ATEM, Videohub, Decimator), mit DeckLink/AJA und mit
  einem echten Mischer-Tally.
