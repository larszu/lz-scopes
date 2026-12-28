<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/lzm_hauptlogo_offwhite.svg" />
    <img src="docs/brand/lzm_hauptlogo_navy.svg" alt="Lars Zumpe Medienproduktion" width="220" />
  </picture>
</p>

<h1 align="center">LZ Scopes</h1>

<p align="center">
  <b>Software-Messtechnik im Browser: Waveform, Parade, Vectorscope, Histogramm, CIE-Diagramm, Falschfarben und Messwerte, auch für RTSP-Streams.</b><br />
  Für macOS, Windows und Linux als Desktop-App oder direkt im Browser.
</p>

<p align="center">
  <a href="https://github.com/larszu/lz-scopes/releases/latest">
    <img src="https://img.shields.io/badge/Download-macOS%20%7C%20Windows%20%7C%20Linux-1D324F?style=for-the-badge&logo=github&logoColor=white" alt="LZ Scopes für macOS, Windows und Linux herunterladen" height="40" />
  </a>
  &nbsp;
  <a href="https://larszu.github.io/lz-scopes/">
    <img src="https://img.shields.io/badge/Im%20Browser%20%C3%B6ffnen-Web--Fassung-5C6B85?style=for-the-badge" alt="Web-Fassung öffnen" height="40" />
  </a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Plattform-macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20Web-1D324F" alt="Plattformen" />
  <img src="https://img.shields.io/badge/Lizenz-propriet%C3%A4r%2C%20kostenlos%20nutzbar-5C6B85" alt="Lizenz" />
  <img src="https://img.shields.io/badge/node-%E2%89%A520-132040" alt="Node 20+" />
</p>

<p align="center"><sub><a href="README.md">English version</a></sub></p>

<p align="center">
  <img src="docs/screenshots/hero.png" alt="LZ Scopes: Bild, Luma-Waveform, Vectorscope, RGB-Parade, Histogramm und CIE-Diagramm in einem Fenster" width="860" />
</p>

Scopes, die messen statt schätzen: Waveform, Parade, Vectorscope, Histogramm, CIE-Diagramm, Falschfarben und Messwerte – für Kamera, Capture-Karte, NDI, RTSP/SRT, DaVinci Resolve oder eine Datei. Bis 16 bit, Y′CbCr unbeschnitten, HDR und Log inklusive.

## Screenshots

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/screenshots/colorchecker.png" alt="Vier Panels mit ColorChecker" width="420" /><br /><b>ColorChecker, 2×2</b></td>
    <td width="50%" align="center"><img src="docs/screenshots/hdr-pq.png" alt="PQ-Graukeil mit Waveform in cd/m²" width="420" /><br /><b>HDR: PQ-Graukeil in cd/m²</b></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/screenshots/lz-displaytest.png" alt="LZ Displaytestbild Gamma" width="420" /><br /><b>LZ Displaytestbilder</b></td>
    <td width="50%" align="center"><img src="docs/screenshots/gradbars.png" alt="Sättigungsverläufe im Vectorscope" width="420" /><br /><b>Sättigungsverläufe</b></td>
  </tr>
</table>

## Installieren

[Neuestes Release](https://github.com/larszu/lz-scopes/releases/latest) für macOS, Windows und Linux (x64 und arm64). Die Desktop-App bringt alles mit, auch ffmpeg – RTSP und SRT laufen sofort. Ohne Installation: [Web-Fassung](https://larszu.github.io/lz-scopes/) (Testbilder, Kamera, Bildschirm, Dateien).

Linux-Pakete, iPhone/iPad, Android und die Feinheiten: [Einzelheiten → Installation](docs/details.de.md#download-und-installation).

Windows-Installer und portable Versionen erscheinen vorerst ohne Authenticode-Signatur. SmartScreen kann eine Warnung anzeigen.

Die Desktop-App wiederholt einen vorübergehend fehlgeschlagenen Start der lokalen Oberfläche automatisch. Bleibt der Fehler bestehen, nennt die Meldung die lokale HTTP-Prüfung und Browserroute, ohne Proxy- oder Firewall-Einstellungen zu ändern. Gib diese Angaben bei einer Fehlermeldung mit an.

## Systemanforderungen

| | Anforderung |
|---|---|
| macOS | 13 Ventura oder neuer, Apple Silicon oder Intel (eine Universal-App). Electron 44, auf dem die App läuft, braucht macOS 13. |
| Windows | 10 oder 11, x64. Für Windows auf ARM gibt es keinen Build. |
| Linux x64 | glibc 2.38 oder neuer (Ubuntu 24.04, Debian 13, Fedora 39 oder neuer), wegen des mitgelieferten ffmpeg |
| Linux arm64 | glibc 2.35 oder neuer (Raspberry Pi 5 mit 64-Bit-Raspberry-Pi-OS 12, Jetson mit JetPack 6, Ubuntu 22.04 oder neuer) |
| Grafik | WebGL2 mit Float-Render-Targets (`EXT_color_buffer_float` oder `EXT_color_buffer_half_float`); fehlen sie, meldet die App das, statt Scopes zu zeichnen |
| Prozessor, Arbeitsspeicher | Ein Minimum ist nicht gemessen. *Hilfe → Leistungstest* prüft Anzeige, Grafikkarte, Prozessor und ffmpeg auf dem eigenen Rechner und gibt ein Urteil. |
| Web-Fassung | Ein aktueller Browser mit WebGL2 (Testbilder, Kamera, Bildschirm, Dateien) |

Optionale Hardware und die Software, die sie braucht (nicht mitgeliefert, selbst zu installieren):

| Gerät | Braucht | Geprüft |
|---|---|---|
| Blackmagic DeckLink / UltraStudio | Blackmagic Desktop Video | mit Hardware nicht geprüft; der Windows-Helfer ist nur kompiliert |
| AJA KONA, Io, U-TAP | AJA-Treiber | mit Hardware nicht geprüft |
| NDI®-Quellen | NDI-Runtime 6 | mit echten Quellen im Netz nicht geprüft |
| Kameras, Capture-Karten (UVC, V4L2), Bildschirme | die Treiber des Systems | Windows und Linux auf echter Hardware: nicht geprüft |

Die CI baut die App für macOS, Windows und Linux (x64 und arm64) und führt unter Linux die End-to-End-Tests und einen Starttest aus. Die offenen Hardware-Prüfungen sammelt [Issue #116](https://github.com/larszu/lz-scopes/issues/116).

## Schnellstart

1. App starten – die erste Quelle ist ein Testbild. Erkannte DeckLink-, AJA- und NDI-Eingänge stehen oben unter *Gefunden* und sind mit einem Klick angelegt.
2. *+ Quelle* (Geräte · Netz · Dateien & dieser Rechner · Test & Ton) für weitere Quellen. Jedes Panel misst seine eigene Quelle; *Alle Panels: …* im Quellenmenü des Panels schaltet alle um.
3. Für einen Stream die URL eintragen, z. B. `rtsp://user:pass@host:554/stream`.
4. Im Bild einen Rahmen ziehen, um nur diesen Bereich zu messen.
5. Fenster per Drag-and-drop anordnen, unter *Datei → Layouts …* speichern.

Tasten: `1`–`6` Layout · `Leertaste` Einfrieren bzw. Wiedergabe · `←`/`→` ein Bild · `J`/`K`/`L` Shuttle · `C` Messpunkt · `F` Vollbild · `S` PNG. Vollständig unter *Hilfe → Tastenkürzel*.

## Was es kann

- **Scopes**: Waveform (Luma, Farbe, RGB; Filter Flat, Flat rekonstruiert (sin(x)/x) oder Tiefpass wie Tektronix), RGB-/YRGB-/YCbCr-Parade, Vectorscope (auch nach Tonwert getrennt, festes Mittenquadrat), HLS, CIE, Diamond (Lupe, Split Diamond), 3D-Farbvolumen, Hectorscope (Pegel als Relief), Histogramm, Bildhistorie (Standbilder mit Wellenform), Sättigung über Luma, Kanal-Plot, Messwerte. Die Liste ist nach Gruppen geordnet; Falschfarben, Zebra und Fokus-Peaking stehen unter *Bild*.
- **Mehrere Signale gleichzeitig**: jedes Panel mit eigener Quelle, Kennfarbe je Quelle (Karte, Panelkopf, Tab), ⌥1…⌥9 schaltet alle Panels um. Kameras aus dem Multiviewer-Bild (in der Bridge vor dem Skalieren geschnitten, ein Dekoder je Eingang), Kamera-Leiste mit Tasten 1–9, Ansichten Vergleich und Übersicht, „Dem Mischer folgen“; der A/B-Split als eigene Quelle. Arbeitsplätze als Reiter, Share-Links und einbettbare Widgets; Tablet-Layout mit langem Tippen. Verzögerung je Quelle *schnellstmöglich* oder *fest* (100–500 ms, immer gleich).
- **Eingänge**: Kamera, Bildschirm, Datei (über die Brücke bis 16 bit, mit Transport), Ordner, RTSP, SRT, RTMP, NDI, der Windows-Bildschirm in HDR, DeckLink/UltraStudio, AJA (KONA, Io, U-TAP), SDI-VANC (SCTE 104, CEA-608/708 mit Untertiteln im Bild, Videotext OP-47/OP-42, EDH), ST 2110-20/-22 (JPEG XS)/-30/-40 und 2022-6/-7 als Software-Empfang, unter Linux mit Kernel- oder Hardware-Zeitstempeln (RGB/4:4:4/UHD; mit pcap, Paket-Timing-Panel, Generator, NMOS), DaVinci Resolve. Interlaced-Quellen mit Halbbild-Reihenfolge und Deinterlacing je Quelle.
- **Richtig messen**: Y′CbCr unbeschnitten (Sub-Black, Super-White; DeckLink/AJA bei nativer Breite als v210 ohne ffmpeg), EBU R 103, PQ/HLG in cd/m², Log-Kurven der Hersteller, CST und LUTs je Quelle, Skala in %, 8/10 bit, nits oder Blenden.
- **Lampen angleichen**: Kamera auf das Frontlicht weißabgleichen, *Color Match* klicken, und LZ Scopes stellt die übrigen Lampen über das Lichtpult nach (grandMA3 oder ETC Eos per OSC), bis sie auf der Kamera gleich aussehen. Lässt sich auch per Makro am Pult starten. Nötig ist grandMA3 1.9.7 oder neuer. An echten Pulten noch ungeprüft. [Anleitung](docs/research/lampen-abgleich.md)
- **Kameras abgleichen**: Referenzkamera mit Geisterspur, Farbtafel-Match mit ΔE und Matrixvorschlag, Hautton aller Kameras in einem Vectorscope, Drift-Wächter, Green-Screen-Prüfung (Gleichmäßigkeit, Spill, Key-Qualität, Live-Key), Touch Shading über die [LZ Camera Bridge](https://github.com/larszu/lz-camera-bridge) oder ein selbst installiertes Bitfocus-Companion-Modul. Kamera-Farbabgleich, der die Kamera selbst nachstellt (Blackmagic REST, Panasonic- und Sony-CGI, Sony VISCA over IP in der Desktop-App, Bridge oder Anleitung), gegen eingebaute oder importierte Kartendefinitionen (JSON, lokal gespeichert).
- **Shading-Simulator** ([im Browser öffnen](https://larszu.github.io/lz-scopes/simulator.html?view=2d)): ein Spiel rund ums Kamera-Shading, ganz ohne Kamera. Du arbeitest in einem kleinen Sendehaus: Regie, Durchgang und ein Studio, in dem eine Talkshow beleuchtet und gedreht wird. Vier Studiokameras mit eigenen Plätzen und Brennweiten sehen dieselbe Szene, und jeder Monitor zeigt ihre laufenden Bilder. **Gelaufen** wird mit WASD und Maus, von hinten oder aus den eigenen Augen (**V**), **E** bedient und setzt dich hin; ein Gamepad geht auch. Am Shading-Platz fährst du Blende, Schwarz, Weiß, Gamma und Knee aller vier Kameras; ein **Druck auf den Blendenhebel** legt die Kamera auf deinen Monitor und auf die Scopes. Der **Bildmischer** hat Sendung, Vorschau, Schnitt, Automatik, Überblendhebel, Wischblende, Bauchbinde und Schwarzblende, die **Kreuzschiene** legt jede Quelle auf jedes Ziel, die Tallylampen laufen mit. Der **Laptop** auf dem Pult führt das echte LZ Scopes mit dem geschalteten Signal aus. Beim Sitzen drehst du den Kopf durch Ziehen auf eine freie Fläche oder per Rechtsklick; die Ansicht lässt sich per Schaltfläche zurücksetzen. Am Shading-Pult verschiebst du den Laptop mit den Pfeilen oder ziehst den Griff am Gehäuse; **Bild + Scopes** zeigt beide Anzeigen zugleich. Im freien Üben kannst du einen Kaffee vom Studio ans Pult tragen. Wenn du ihn verschüttest, setzt du das virtuelle Pult per Schaltfläche zurück. **Zehn Missionen** führen vom ersten Tag über Einpegeln, Weißabgleich, Schwarz bei geschlossenem Deckel, das Angleichen zweier Kameras, Schneiden, Verteilen und ein Fenster im Rücken bis zu zwei Live-Sendungen, in denen eine Lampe nachlässt, die Sonne herauskommt oder ein Kabel ausfällt; dazu kommt freies Üben. **2D-Übungen** im Menü öffnet die einfache Seite mit neun kurzen Aufgaben, auch für Geräte ohne WebGL 2. In der Konzertaufgabe dort übst du mit deinem eigenen Licht: **Showfile laden** liest die Lampen aus einer MVR-Datei (grandMA3, Vectorworks, Capture, LZ Light Planner) und Kameranamen aus LZ MultiCam Planner; Helligkeit und Farben sind vorgegeben, weil in einer MVR-Datei keine Cues stehen. Hochgeladen wird nichts. Die Kameras sind ein gerechnetes Modell, kein bestimmtes Produkt. Als einzelne Offline-Datei hängt `shading-simulator.html` an jedem Release, selbst gebaut mit `npm run build:simulator`. In der App steht er unter *Hilfe → Üben: Shading-Simulator* und öffnet sich in einem eigenen Fenster. Der Browser-Link startet mit den 2D-Übungen. Von dort kannst du das 3D-Spiel mit reduzierter Grafiklast öffnen.
  - **Bonusmission 11 „Regie auf Sendung“** wird nach der Kreuzschienenübung freigeschaltet. Lege die Vorschau auf SHADING, CLEAN auf REC und PGM auf TX. Sperre TX, behebe den Kabelausfall im Studio und folge den Regieansagen mit Vorschau und CUT. Im freien Üben wählst du Einzelruf oder Gruppe und schaltest den Empfang unabhängig vom Sprechen. Im Konzertsaal verkürzt sich die Frist nach acht Schnitten jeweils um eine Sekunde bis auf fünf Sekunden.
  - [3D-Studio mit Filmlicht öffnen](https://larszu.github.io/lz-scopes/simulator.html?view=3d&quality=full). Auf Rechnern mit Grafikchip kannst du im Menü zwischen Filmlicht und einfacher Grafik wechseln. An den Kameragriffen siehst du Bildausschnitt, Fokus und Schärfentiefe. Die Lichtstreuung und warmen Lichtränder in der Spieleransicht beeinflussen die Messsignale nicht. Alle Bedienhandlungen bleiben in der Simulation.
  Im 3D-Spiel wertet **Prüfen** die Messwerte aus. Am Laptop gibt es Hilfe zur RGB-Parade und Chart-Auswahl. Die LED-Wand zeigt einen animierten Hintergrund.
- **Auf ein iPad teilen** (*Ausgabe → Auf iPad teilen …*): ein Schalter, ein QR-Code, und ein iPad im selben WLAN wird zweiter Bildschirm (die Scopes mit eigenem Layout), Bildmonitor mit den Mess-Overlays oder Bedienfeld für Quellen, Kameras, Layouts, Einfrieren und Aufnahme. Auf dem iPad nichts zu installieren, keine Adresse zu tippen; der Kopplungs-Token lebt nur, solange geteilt wird. [docs/ipad-share.de.md](docs/ipad-share.de.md)
- **Im Betrieb**: Alarmrahmen je Panel mit Haltezeit, QC-Protokoll als CSV, HTML-/PDF-Bericht und SQLite-Datei, Aufzeichnung mit Ringpuffer und synchroner Wiedergabe, Ausgabefenster für den zweiten Schirm, Steuerung über Companion.
- **Dazu**: *Hilfe → Leistungstest* (Darstellung, Grafikkarte, Prozessor, ffmpeg je Bild – mit Befund), Testbilder (SMPTE, PLUGE, Zonenplatte, HDR, LED-Wand), Display-Kalibrierung, Lichtmesser, Uhr und Timecode, Audio mit Lautheit, Surround-Stern, Stereofeld je Band, Schallpegel (dBA/dBC, Leq), RTA, ST 337 (Dolby E dekodieren, AC-3, E-AC-3 + JOC), Raum-Meter 7.1.4/9.1.6/22.2, A/V-Versatz über 24 h mit Sekundenzähler, Ereignisprotokoll (SNMP-Traps, automatisches pcap bei Ereignissen) und Prometheus-Metriken der Bridge.

Jede Funktion im Einzelnen, mit dem, was an echter Hardware geprüft ist: **[docs/details.de.md](docs/details.de.md)**.

## Weiterlesen

| | |
|---|---|
| [Einzelheiten](docs/details.de.md) | alle Funktionen, Installation, Grenzen, Tests |
| [Anleitung: Eingänge](docs/manual/inputs.de.md) | Resolve, Fenster, Ordner, Capture-Karten, Dateien |
| [Steuer-API](docs/control-api.de.md) | HTTP und WebSocket, Companion-Modul |
| [Auf ein iPad teilen](docs/ipad-share.de.md) | zweiter Bildschirm, Bild mit Overlays, Fernbedienung |
| [Frame-Protokoll](docs/frame-protocol.de.md) | eigene Quellen an die Scopes anschließen |
| [docs/research](docs/research) | Messverfahren, Normen, Quellen |

## Autor

Von **Lars Zumpe**, Lars Zumpe Medienproduktion.

## Häufige Fragen

**Ist LZ Scopes kostenlos?**  
Ja. Die Nutzung der veröffentlichten Builds ist kostenlos. Die Lizenz ist proprietär, nicht Open Source: Der Quelltext ist öffentlich lesbar, Weiterverbreitung und abgeleitete Werke sind nicht erlaubt.

**Welche Eingänge werden unterstützt?**  
Kamera, Bildschirm, Videodateien und Ordner, RTSP, SRT, RTMP, NDI (mit installierter NDI-Runtime), Blackmagic-DeckLink-/UltraStudio- und AJA-Karten über native Helfer, ST 2110 und 2022-6/-7 als Software-Empfang, DaVinci Resolve und etwa 40 eingebaute Testbilder. Was an echter Hardware geprüft ist, steht in docs/details.de.md.

**Läuft es im Browser?**  
Ja. Die Web-Fassung unter https://larszu.github.io/lz-scopes/ arbeitet mit Testbildern, Kamera, Bildschirm und Dateien. RTSP, SRT und andere Netzwerk-Streams brauchen die Desktop-App, weil ein Browser sie nicht öffnen kann.

**Kann ein Software-Waveform-Monitor ein Hardware-Scope ersetzen?**  
LZ Scopes misst das dekodierte Bild in Software, auch unbeschnittenes Y′CbCr (Sub-Black, Super-White) bis 16 bit, HDR (PQ/HLG in cd/m²) und Log-Kurven. Was es zeigt, hängt von Quelle und Aufnahmeweg ab, und nicht jeder Eingang ist an echter Hardware bestätigt. Vor dem Einsatz an einer bestimmten Signalkette den Prüfstand in docs/details.de.md ansehen.

## Bedienung und KI-Shading ab Version 1.20

- **Ab 1.20.4** laufen bei DeckLink und UltraStudio die Scopes während der Aufnahme weiter. Der direkte Aufnahmeweg speichert Video ohne eingebetteten Ton. Wenn Encoder oder Laufwerk zu langsam sind, stoppt die betroffene Aufnahme mit einer Meldung.
- Unter **Scopes → Touch Shading** öffnet **Kamera hinzufügen** das Formular. Wähle anschließend **Diese shaden** und schalte **Shading aktiv** ein. Zum Ausprobieren genügt **Simulator starten**. Ziehe die Titelleiste, um das Fenster zu verschieben. Ein Doppelklick setzt die Position zurück.
- Alle Fenster und ältere Layouts verwenden festes Neutralgrau. Oben in den **Einstellungen** kannst du nach einem Bereich suchen. Esc leert die Suche. Bei DeckLink steht das Aufnahmeformat zwischen **Ringpuffer** und **Aufnahme** über den Einstellungen für die Vorschau. Schmale Panels zeigen die Quellennummer. Den Namen siehst du beim Darüberfahren oder in der Liste. Bei wenig Platz findest du „Quelle anheften“ und „Quellengruppe“ unter dem Zahnrad. Im CIE-Diagramm steht der Anteil außerhalb des Zielfarbraums unterhalb der Achsenbeschriftung.
- Ziehe ein Panel am freien Teil der Kopfzeile. In der Mitte eines anderen Panels tauschen beide den Platz. Am Rand teilst du die Fläche. Esc bricht den Vorgang ab.
- **1080i50** liefert 50 Halbbilder pro Sekunde. **25p** erzeugt ein Bild pro Halbbildpaar, **50p · Jedes Halbbild** nutzt beide Bewegungsphasen. Die Aufnahme und der Ringpuffer übernehmen die Auswahl in Quellauflösung. Das fps-Limit der Vorschau wirkt sich auf beide nicht aus. **Aus · Original** erhält die Halbbilder.

- Unter **Bildinfos** schaltet **Technische Messwerte rechts einblenden** die Werte je Bildpanel um. Die Markierungen bleiben sichtbar. Bis zu neun Messpunkte können Namen tragen. Eine Farbmaske lässt sich mit einer gezeichneten Fläche kombinieren.
- **Touch Shading** kann einen gewählten Eingang für [die lokale MCP-Anbindung](docs/ki-shading.md) freigeben. Die KI erhält erst mit **KI darf shaden** Schreibzugriff. Für den ersten Versuch eignet sich der Simulator.
- Das schwebende Overlay lässt sich mit **⌘/Strg + Alt + O** ausblenden und mit **⌘/Strg + Alt + P** für Klicks durchlässig machen. NDI® gibt bei Bedarf ein sauberes Bild und das Messlayout getrennt aus.
- Das enthaltene FFmpeg unterstützt RIST Simple und Main. Mit dem [RIST-Testsender](scripts/rist-test-sender.mjs) kannst du den Eingang lokal prüfen. Details zur Aufnahme, zu QC-Schwarzbalken, Alpha und den noch offenen Geräteprüfungen stehen im [Prüfbericht](docs/pruefbericht.md).

## Lizenz

Proprietär, © 2026 Lars Zumpe, alle Rechte vorbehalten. Nutzung der veröffentlichten Builds ist kostenlos; Weiterverbreitung und abgeleitete Werke sind es nicht ([LICENSE](LICENSE)). Kein Open Source: der Code ist öffentlich zum Lesen. Fremdkomponenten behalten ihre Lizenzen ([THIRD_PARTY.md](THIRD_PARTY.md)); jeder Installer enthält die vollständige Liste als `THIRD_PARTY_NOTICES.md` ([erzeugt](THIRD_PARTY_NOTICES.md) mit `npm run notices`). Logo und Signet sind Marke und nicht frei verwendbar.

**Edition (Free / Pro):** Free umfasst RTSP- und RTMP-Eingänge mit Waveform, Parade, Vektorskop und Histogramm. Alle anderen Eingänge (Kamera, Bildschirm, Dateien, SRT, Testbilder, SDI, NDI®, DeckLink, AJA, ST 2110), alle Funktionen der LZ Camera Bridge, HDR, CIE, Log/LUT, Kamera-Abgleich, QC-Log, Aufnahme und Fernsteuerung (Steuer-API, Companion) gehören zu Pro; Pro-Funktionen tragen ein leises Etikett „Pro“. **Die Lizenzpflicht ist noch aus: Bis zum Verkaufsstart läuft jede Funktion ohne Freischaltung.** Die Lizenzprüfung läuft offline (signierte Lizenzdatei, *Hilfe → Lizenz …*, kein Konto, keine Telemetrie); die Bridge prüft dieselben Funktionen wie die Oberfläche. Vorschau des späteren Verhaltens: `LZ_LIZENZPFLICHT=1` für Bridge/Desktop-App, `?lizenzpflicht=1` in der Seite. Die Web-Fassung lässt die Lizenzpflicht aus. Updates, Absturzverhalten und die Lizenzseite des Installers: [Einzelheiten → Updates, Abstürze, Lizenz](docs/details.de.md#updates-abstürze-lizenz).

NDI® is a registered trademark of Vizrt NDI AB.

### Direkter ColorChecker-Abgleich

Scopes → Touch Shading → ColorChecker-Abgleich. Zwei Bildquellen und die
verbundene Zielkamera auswählen. Classic 24 mit der Graureihe unten und Weiß
links filmen. Die Pfeiltaste vertauscht beide Bilder. Steuerung vor jedem
Start prüfen. Bei fehlender Erkennung die Ecken setzen. Abbrechen fordert
die Ausgangswerte wieder an. Die Wirkung am Livebild prüfen.

### Ein Eingang und gespeicherter Screenshot

Im ColorChecker-Abgleich „1 Eingang · Screenshot“ wählen. Capture-Eingang, Referenzkamera und optional die Lichtstimmung angeben. Der Screenshot mit 24 Messwerten, Farbraum, Bittiefe und Zeit bleibt lokal im Profil. PNG exportiert nur das Bild. Den AUX jeweils auf die nächste Kamera schalten, Livebild und Bridge-Ziel bestätigen und automatisch abgleichen. „Nächste Kamera“ behält die Referenz. Die AUX-Belegung wird nicht erkannt.
