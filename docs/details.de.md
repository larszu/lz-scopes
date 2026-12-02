# LZ Scopes – alles im Einzelnen

[English](details.md) · [zurück zum README](../README.de.md)

Das README sagt, was LZ Scopes ist. Hier steht, was es im Einzelnen kann: jede Quelle, jedes Scope, jede Einstellung, und was davon an echter Hardware geprüft ist und was nicht.

## Inhalt

- [Download und Installation](#download-und-installation)
- [Schnellstart](#schnellstart)
- [Aus dem Quelltext](#aus-dem-quelltext)
- [Quellen](#quellen)
- [Scopes](#scopes)
- [Testbilder](#testbilder)
- [Audio](#audio)
- [Display-Kalibrierung und Verifikation](#display-kalibrierung-und-verifikation)
- [Lichtmesser](#lichtmesser)
- [Uhr und Timecode](#uhr-und-timecode)
- [Touch Shading](#touch-shading)
- [Aufzeichnung](#aufzeichnung)
- [Einbetten](#einbetten)
- [Integration](#integration)
- [Technik](#technik)
- [Desktop-App](#desktop-app)
- [Scope-Hilfe](#scope-hilfe)
- [Feedback](#feedback)
- [Offene Punkte](#offene-punkte)
- [Grenzen](#grenzen)
- [Tests](#tests)

Vorbilder: VMA Scope, Nobe OmniScope, HDRScopes, LiveScopes.tv, openrv-web.

## Download und Installation

Installer im [neuesten Release](https://github.com/larszu/lz-scopes/releases/latest): macOS als Universal-`.dmg`/`.zip` (Apple Silicon und Intel), Windows als Installer und portable `.exe`, Linux x64 und arm64 (Raspberry Pi 5, Jetson) als `.deb` und `.AppImage`. Die Desktop-App bringt Bridge und ein weitergebbares ffmpeg 9.0.2 mit (GPLv3, mit SRT; Lizenzen und Quelltext: [THIRD_PARTY.md](../THIRD_PARTY.md)), RTSP, SRT und andere Netzwerkquellen funktionieren sofort, ohne System-ffmpeg. Welches ffmpeg läuft, steht unter *Bridge*. Die macOS-Builds sind ad-hoc signiert: beim ersten Start Rechtsklick, *Öffnen*.

**Linux** (wegen des mitgelieferten ffmpeg x64 mit glibc 2.38 oder neuer, also Ubuntu 24.04, Debian 13, Fedora 39 oder neuer; arm64 mit glibc 2.35 oder neuer, also Raspberry Pi 5 mit 64-Bit-Raspberry-Pi-OS 12 oder neuer, Jetson mit JetPack 6 oder neuer, Ubuntu 22.04 oder neuer; für arm64 unten `amd64`/`x86_64` durch `arm64` ersetzen):
- **deb** (empfohlen): `sudo apt install ./lz-scopes-<version>-amd64.deb`. Installiert nach `/opt/LZ Scopes`, legt einen Menüeintrag (*Multimedia*) und ein AppArmor-Profil an, damit die Chromium-Sandbox unter Ubuntu 24.04 läuft. Updates: neueres deb installieren.
- **AppImage**: `chmod +x lz-scopes-<version>-x86_64.AppImage`, dann starten. Braucht FUSE 2 (`sudo apt install libfuse2t64` unter Ubuntu 24.04) oder `--appimage-extract-and-run`. Bricht es mit „No usable sandbox“ ab (Ubuntu 24.04 sperrt die Sandbox von AppImages), das deb nehmen oder mit `--no-sandbox` starten. Das AppImage aktualisiert sich im Hintergrund aus dem GitHub-Release und installiert das Update beim Beenden.
- **Capture-Geräte**: Der Benutzer muss in den Gruppen `video` (V4L2-Kameras und Capture-Karten) und `audio` sein: `sudo usermod -aG video,audio $USER`, danach neu anmelden. Geräte, deren Knoten nicht diesen Gruppen gehören, brauchen eine udev-Regel, z. B. `/etc/udev/rules.d/70-lz-scopes.rules` mit `SUBSYSTEM=="video4linux", GROUP="video", MODE="0660"`, dann `sudo udevadm control --reload && sudo udevadm trigger`. DeckLink braucht Blackmagic Desktop Video für Linux (bringt eigene Regeln mit; unter arm64 dessen AArch64-Ausgabe, laut Blackmagic nur auf Jetson AGX Xavier und Clara AGX getestet), NDI die NDI-Runtime (`libndi.so.6`).
- **Was unter Linux anders ist**: Videogeräte über V4L2 durch die Bridge; Audiogeräte mit allen Kanälen über den ALSA-Eingang der Bridge (`audio:alsa:hw:<Karte>,<Gerät>`, gelesen aus `/proc/asound/pcm`; ein Gerät, das PipeWire/PulseAudio belegt, kann besetzt sein) oder in Stereo über Chromium (PulseAudio/PipeWire, höchstens 2 Kanäle). Bildschirmaufnahme unter Wayland läuft über den Portal-Dialog des Systems. Der Opple-Belichtungsmesser (Web Bluetooth) geht unter Linux nur teilweise (BlueZ 5.41+). Das Display-Profil schaltet über colord (`colormgr`) und wirkt nur auf Desktops, die colord-Profile anwenden (GNOME; X11 mit xiccd), nicht unter KDE Plasma 6. Auf echter Hardware ungeprüft: alle diese Geräte, ALSA-Aufnahme, der Opple, der colord-Wechsel, Wayland-Aufnahme, das Selbst-Update des AppImage und die arm64-Pakete auf Raspberry Pi 5 oder Jetson. Die CI baut beide Pakete für x64 und arm64, startet sie und nimmt 8 Kanäle über ALSA auf (`null`-Gerät von alsa-lib, die Runner haben keine Soundkarte); das arm64-ffmpeg kodiert zusätzlich auf einer emulierten ARMv8.0-CPU (QEMU Cortex-A72). Einzelheiten: [docs/research/linux.md](research/linux.md).

**Web-Fassung:** <https://larszu.github.io/lz-scopes/>. Dort gehen Testbilder, Kamera, Bildschirm und Dateien. RTSP, SRT und andere Netzwerkstreams brauchen die Desktop-App oder `npm start`, weil ein Browser sie nicht öffnen kann.

**iPhone und iPad** (`ios/`, Capacitor): dieselbe App in einer nativen Hülle. Die CI baut sie und startet sie im iOS-Simulator; auf echten Geräten ist sie noch ungeprüft, im App Store oder per TestFlight gibt es sie noch nicht (dafür ist ein Apple-Developer-Konto nötig). Möglich sind Kamera, USB-C-Capture-Karten ab iPadOS 17, Dateien und der Opple über CoreBluetooth. RTSP-Kameras empfängt die App direkt (eigener RTSP/RTP-Empfang, WebCodecs/VideoToolbox, Zugangsdaten im Schlüsselbund); andere Netzwerkstreams kommen von einer Bridge auf einem Rechner im selben Netz (`npm start -- --host 0.0.0.0`), die App findet sie per Bonjour. Siehe [docs/ios.de.md](ios.de.md).

**Android** (`android/`, Capacitor): dieselbe App als APK; die CI baut eine unsignierte Debug-APK, auf einem Gerät ist noch nichts geprüft. Bluetooth LE (Opple) mit den Berechtigungen ab Android 12, Kamera, Dateien; Netzwerkstreams kommen von einer Bridge im selben Netz. Siehe [docs/android.de.md](android.de.md).

## Schnellstart

1. App starten. Die erste Quelle ist ein Testbild (SMPTE 75 %, Variante „(LZ)“ – deren Schwarzfeld lohnt einen Blick in die Waveform mit der Schwarz-Lupe), alle Panels folgen ihr.
2. Pro Panel eine andere Quelle wählen: *Testbild*, *Kamera*, *Bildschirm*, *Datei* oder *Stream*.
3. Für einen Stream die URL eintragen (z. B. `rtsp://user:pass@host:554/stream`) und verbinden.
4. Im Bild einen Rahmen ziehen, um nur diesen Bereich zu messen.
5. Fenster per Drag-and-drop anordnen und unter *Datei → Layouts …* speichern.

**Menü und Einstellungen.** Die Desktop-App hat eine native Menüleiste (macOS: in der Systemleiste, App-Menü zuerst; Windows: im Fenster): *Datei, Bearbeiten, Ansicht, Quellen, Scopes, Ausgabe, Fenster, Hilfe*. Im Browser stehen dieselben Menüs links oben in der Kopfleiste (unter 900 px hinter ☰). Alle globalen Einstellungen liegen in einem Fenster, *Einstellungen …* (`Cmd+,` / `Strg+,` oder ⚙ rechts oben): Oberfläche, Display, Scopes, Messpunkt/CST, Latenz, Uhr/Timecode, Bridge/ffmpeg, Audio, Tastatur, Über/Lizenzen. Das ⚙ im Panel-Kopf enthält nur die Optionen dieses Panels. *Hilfe* verlinkt die Anleitungen und zeigt die Tastenkürzel. Begründung: [docs/research/menue.md](research/menue.md).

**Hell, dunkel, jede Bildschirmgröße.** *Einstellungen → Oberfläche → Erscheinungsbild*: Dunkel (Vorgabe), Hell oder wie das System; die Scopes bleiben dunkel. Vom Telefon bis zum Mehrschirm-Arbeitsplatz passt sich das Fenster an: unter 1000 px wandern Vorlagen und Skala ins ⋯, unter 800 px werden die Quellen eine Schublade, unter 640 px werden die Panels Tabs und Menüs öffnen als Bottom Sheet; Touch bekommt 44-px-Flächen. Aufbau der Oberfläche: [docs/architecture/ui.md](architecture/ui.md).

**Sprache.** Deutsch und Englisch. Die App folgt der Systemsprache (alles außer Deutsch zeigt Englisch); *Einstellungen → Oberfläche → Sprache* legt sie fest.

Tasten: `Cmd+,` / `Strg+,` Einstellungen, `1`–`6` Layout, `C` Messpunkt (Signal / nach CST / nach LUT), `Leertaste` Einfrieren bzw. Wiedergabe, `←` / `→` ein Bild, `Umschalt+←/→` eine Sekunde, `J` `K` `L` Shuttle, `Pos1` / `Ende`, `F` Vollbild, `S` PNG, `B` Seitenleiste, `Esc` Solo beenden bzw. Messpunkt löschen, `E` Overlay im Ausgabefenster bearbeiten. Vollständig: *Hilfe → Tastenkürzel*.

## Aus dem Quelltext

```bash
npm install
npm run dev        # UI http://localhost:4191, Bridge auf 4192
# oder Produktion
npm run build && npm start   # alles auf http://127.0.0.1:4192
```

Für Netzwerkquellen ohne Desktop-App: `npm run ffmpeg:fetch` lädt dasselbe ffmpeg, das die App mitliefert (SHA-256-geprüft, nach `vendor/ffmpeg/`); sonst nimmt die Bridge `$FFMPEG` oder ein ffmpeg aus dem `PATH`. Ohne Bridge funktionieren nur Testbilder, Kamera, Bildschirm und Dateien.

## Quellen

Anleitung zu Resolve, Fenster-Capture, Ordnern, Clean Feed und Capture-Karten: [docs/manual/inputs.de.md](manual/inputs.de.md), in der App unter **Hilfe → Anleitung: Eingänge**.

| Quelle | Weg |
|---|---|
| `rtsp://`, `rtsps://`, `rtmp://`, `rtp://`, `udp://`, `srt://`, `tcp://`, `http(s)://` (auch HLS) | Bridge: ffprobe → ffmpeg → rohe RGBA-Frames per WebSocket |
| `test:bars`, `test:ramp`, `test:testsrc`, `test:colors` | Bridge: lavfi-Testbilder |
| Testbild-Generator (siehe unten) | direkt im Browser, auch als Ausgabefenster |
| Kamera, Bildschirm, Datei | direkt im Browser; eine Datei läuft durch `<video>`: nur Codecs, die der Browser kann, immer 8 bit, dafür mit Transport |
| `file:<Name>` – Datei über die Bridge (Desktop-App) | Bridge: ffmpeg decodiert – ProRes, DNxHR, v210, 10-bit-HEVC, 16-bit-TIFF/DPX/EXR in voller Tiefe; nur ausdrücklich freigegebene Dateien (Dateidialog der App, `--media-file <Datei>`); läuft in Schleife, mit Transport: Abspielen, Anhalten, Einzelbild, Positionsschieber, Shuttle |
| `device:` – Capture-Karten, die sich als Systemgerät melden (AVFoundation/DirectShow/V4L2) | Bridge: ffmpeg mit festem Modus, Rohformat (10 bit, wenn angeboten) und wählbarer Matrix; auch am entfernten Bridge-Rechner |
| `decklink:<n>` – kompatibel mit Blackmagic Design DeckLink | Bridge + eigener Helfer ([helpers/decklink](../helpers/decklink/README.md)), in der Desktop-App enthalten (macOS universal, Windows); aktiv nur mit installiertem Treiber Desktop Video, sonst „Desktop Video nicht installiert“; **mit Hardware ungeprüft** |
| `wincap:<Display>` – Bildschirm (HDR, Windows) | Bridge + Helfer [helpers/wincap](../helpers/wincap/README.md): DXGI Desktop Duplication, scRGB FP16 (linear, Rec.709, 1,0 = 80 cd/m²) in linearem Licht verkleinert und nach PQ 16 bit umgerechnet (`smpte2084`, `bt709`); SDR-Displays als 8 bit sRGB; nur Windows, an einem echten HDR-Display ungeprüft |
| `ndi:<Quelle>` – NDI® | Bridge + NDI-Helfer ([helpers/ndi](../helpers/ndi/README.md)), lädt die vom Nutzer installierte NDI-Runtime ([ndi.video](https://ndi.video/)); UYVY bzw. 16 bit P216; nur im Loopback mit eigenem Testsender geprüft |
| `resolve:` – DaVinci Resolve (Studio, externes Scripting „Lokal“) | Bridge: gegradetes Bild über die Scripting-API in 16 bit (Pause), beim Abspielen zugeschnittene Fensteraufnahme des Viewers in 8 bit; ein laufendes Resolve erscheint von selbst in der Quellenleiste („läuft: Projekt / Timeline – Verbinden“) |
| `folder:<Name>` – Watch-Ordner auf dem Bridge-Rechner (Exporte aus Lightroom, Capture One, Resolve) | Bridge: neuestes TIFF/DPX/PNG/JPEG/WebP/EXR in voller Tiefe; Ordner nur ausdrücklich freigegeben (`--watch-dir`, `LZS_WATCH_DIRS`, Desktop-App per Dialog) |

Mehrere Quellen gleichzeitig, jedes Panel wählt seine Quelle. Pro Stream einstellbar sind Analyseauflösung, Bildrate, 8 oder 16 bit (für 10-bit/HDR), RTSP über TCP oder UDP, Transfer, Matrix (709, 2020, 601 525 Zeilen/SMPTE-C, 601 625 Zeilen/EBU) und Gamut. „auto“ übernimmt die Stream-Metadaten (`bt470bg` → 625, `smpte170m` → 525).

- **Transfer**: SDR (BT.1886), PQ, HLG mit wählbarem Display-Spitzenwert Lw (500–10 000 cd/m², Presets nach EBU R 167; Systemgamma nach BT.2100 auf die Luminanz angewandt, mit der Umfeldleuchtdichte des Raums nach BT.2390 §6.2 – *Einstellungen → Display → Umfeldleuchtdichte*, Vorgabe 5 cd/m², ein anderer Wert steht auf der Skala) und die **Kamera-Log-Kurven** ARRI LogC3/LogC4, Sony S-Log3, Panasonic V-Log, Blackmagic Film Gen 5, Canon Log 2/3, RED Log3G10, Fujifilm F-Log2, DJI D-Log, Nikon N-Log und Apple Log. Log wird nicht signalisiert und muss gewählt werden.
- **Gamut**: auto nimmt das Kamera-Gamut der Log-Kurve (AWG3/4, S-Gamut3.Cine, V-Gamut, BMD WG Gen5, Cinema Gamut, REDWideGamutRGB, D-Gamut, BT.2020 für F-/N-/Apple Log), sonst die Primaries der Matrix. S-Gamut3, DaVinci WG, ACES AP0/AP1 und P3 sind wählbar. Unterschiedliche Weißpunkte (ACES) werden per Bradford angepasst.
- **CST und LUTs je Quelle** (Karte „CST / LUT“): Farbraum-Transformation nach Rec.709, Rec.2020 PQ/HLG oder beliebigem Gamut/Transfer mit Bradford-Anpassung und Tone-Mapping (ACES-2.0-Tonescale, BT.2390-EETF, Reinhard erweitert, Clip), Kamera-Presets (Log → Rec.709), danach bis zu zwei LUTs (`.cube`, `.3dl`, `.spi3d`, `.spi1d`, `.csp`, tetraedrisch, per Drag & Drop auf die Karte, Umschalt = LUT 2). Jedes Panel misst wahlweise das Signal, nach der CST oder nach den LUTs (⚙ → Messpunkt, Taste `C` für den Standard); die Stufe steht im Panel-Kopf, auch wenn sie nichts anwendet. Hersteller-LUTs werden nicht mitgeliefert, die App verlinkt die offiziellen Download-Seiten. Die HDR-Produktions-LUTs der BBC (Apache 2.0, Version 1.8, Type I: PQ ↔ HLG, SDR ↔ HLG) lädt *CST / LUT → LUT-Sammlung …* mit einem Klick von GitHub in LUT 1 und stellt den LUT-Ausgang auf ihr Ziel; die HLG-↔-PQ-1000-Rechnung der CST stimmt an den Gitterpunkten bis 1,6·10⁻⁴ mit den BBC-LUTs 1a und 7a überein ([docs/research/lut-cst.md](research/lut-cst.md)).
- **Gamma**: BT.1886, Gamma 2,2/2,6/2,8, sRGB und linear sind wählbar. Erkannt wird die Kurve nur aus den Metadaten; fehlen sie, steht „nicht signalisiert, Annahme“ an der Quelle.
- Log wirkt in der Waveform-Skala „cd/m² / Szene“ (Szene-Reflexion in %, 18 % = Graukarte, Blendenschritte), im CIE-Diagramm, in der Bildansicht und bei den Vectorscope-Zielen (Rec.709-Balken in Kurve und Gamut der Quelle). Die Kurvenwerte gelten als 10-bit-Code/1023 im Narrow-Range-Signal, wie die Hersteller sie angeben.

## Scopes

- **Y′CbCr unbeschnitten und EBU R 103**: Bridge-Modus *16 bit Y′CbCr* liefert Y′CbCr 4:4:4 ohne Range-Wandlung, der Shader rechnet mit der Matrix der Quelle nach R′G′B′, Werte unter 0 % und über 100 % bleiben erhalten. R-103-v3.0-Prüfung mit Messfilter (1/16…1/16 × 1/4-1/2-1/4): Anteil außerhalb −5/105 % und außerhalb 4–1019 im Messwerte-Panel (Meldung ab 1 % der Fläche) und als Bild-Overlay „EBU R 103“. Testbilder BT.2111-3 (HLG narrow, PQ narrow, PQ full) und BT.814-PLUGE mit echten −2 % als 16-bit-Frames.
- **Signal & Darstellung je Panel** (⚙): eigene Skala statt der globalen (ein Waveform in nits, das nächste in %), **Signal glätten** (3×3 oder 5×5 vor der Messung – nimmt Rauschen aus der Spur und einen echten Ausreißer gleich mit) und **Spur glätten** (über mehrere Bilder stehen lassen). Beides steht als Hinweis im Panel, solange es an ist: eine geglättete Messung ist keine Abnahme.
- **CRT-Look** je Scope (⚙ → Darstellung): Spur als analoger Strahl zwischen benachbarten Abtastwerten mit Gaußfleck (nach [woscope](https://github.com/m1el/woscope), MIT), Helligkeit fällt mit der Strahlgeschwindigkeit, Phosphor P31/P1/P7, Nachleuchten bis unendlich, Glow, Strahlbreite ([docs/research/crt-trace.md](research/crt-trace.md)). Nur ein Look – die Pegel sind dieselben wie in der digitalen Darstellung.
- **Waveform** Luma, RGB-Overlay, RGB-, YRGB- und YCbCr-Parade, Bereich −7 … 110 %. Skala in %, 8 bit, 10 bit (Legal-Range-Codes), cd/m² (PQ absolut, HLG bezogen auf das eingestellte Lw, SDR nach BT.1886 mit 100 cd/m², Log als Szene-Reflexion) oder STOP (Blenden zur Graukarte). Marken nach BT.2408 bei HDR (75 % HLG bzw. 58 % PQ Referenzweiß, 38 % Graukarte) und 18 % Grau bei Log; die Grenzen −5/105 % nach EBU R 103 v3.0 lassen sich im ⚙ einblenden
- **Vectorscope** mit 75-%- und 100-%-Zielen passend zur Matrix (bei Log: 709-Balken in Kurve und Gamut der Quelle), Hautton-Linie, Zoom ×1/×2/×5, Spur optional in Bildfarbe
- **Vectorscope nach Tonwert**: dasselbe Bild in drei Kreisen nebeneinander – Tiefen, Mitten, Lichter, je nur die Pixel seines Luma-Bereichs. Grenzen einstellbar (Vorgabe 30 und 70 % Y′; der unterste Bereich reicht unter Schwarz, der oberste über Weiß), ein Kreis auf Wunsch allein und groß. Zeigt den Blaustich in den Tiefen, während die Hauttöne stimmen – in einem einzelnen Vectorscope geht das unter.
- **HLS-Vectorscope**: Farbton (HSL) als Winkel, Sättigung als Abstand zur Mitte – die sechs Grundfarben im Abstand von 60°, Rot an derselben Stelle wie im Vectorscope. Die HSL-Sättigung hängt nicht von der Helligkeit ab: 75-%-Balken liegen wie 100-%-Balken auf dem äußeren Ring.
- **Zoomen und Schwenken mit Gesten** in jedem Scope und im Bild: Rad oder Trackpad-Pinch zoomt um den Mauszeiger (Waveforms senkrecht, mit feinerer Beschriftung). Zwei-Finger-Scroll, mittlere Taste oder ⇧ + ziehen schwenkt, auf dem Touchscreen spreizen und schieben zwei Finger. Doppelklick, Doppeltipp oder der ×-Chip setzt zurück. Bei aktivem Touch Shading gehören die Finger der Kamera ([docs/research/gestures.md](research/gestures.md)).
- **CIE-Diagramm** 1931 xy oder 1976 u′v′ (⚙) mit Spektralzug, Rec.709, P3-D65, Rec.2020, D65, D55, DCI und dem Gamut der Quelle. Der Zielfarbraum wird durchgezogen gezeichnet, darunter steht der **Anteil der Bildpunkte außerhalb** (und der Teil deutlich außerhalb) – dieselbe Regel wie die Gamut-Warnung in der Bildansicht, die genau diese Pixel einfärbt. Der Wert steht auch in der Steuer-API (`outside`)
- **Histogramm** RGB, Luma, getrennt, linear oder log, mit Clipping-Anteil
- **QC-Protokoll und Alarmrahmen**: Viermal je Sekunde werden alle Live-Quellen auf EBU R 103, Clipping, Super-White, Sub-Black, Schwarzbild, Standbild und Stille geprüft; auf Wunsch zusätzlich mit den Metriken aus ffmpegs `signalstats` (je Quelle einzuschalten, rund 6 ms je 1080p-Bild in der Brücke): **TOUT** (einzelne Pixel, die aus der Zeitachse springen – Dropouts, Funkstörungen), **VREP** (wiederholte Zeilen – hängender Decoder) und **BRNG** (Anteil außerhalb 16–235 auf dem Y′CbCr-Signal); jedes Ereignis steht mit Uhrzeit, Timecode, Dauer und schlechtestem Wert im Panel *QC-Protokoll* und lässt sich als CSV sichern. Jedes Panel kann dazu einen **farbigen Rahmen** zeigen (⚙ → Alarmrahmen): rot, solange eine der angehakten Bedingungen gilt, gelb in der einstellbaren Haltezeit danach – ein Blitzer ist vorbei, bevor man hinsieht –, grün wenn sauber. Aus drei Metern sieht man so, welches Signal klemmt.
- **Diamond (Gamut)** nach Tektronix: oben B′+G′ über B′−G′, unten −(R′+G′) über R′−G′; alles Legale liegt in beiden Rauten, ein Überschreiten zeigt sofort, welcher Kanal (Blau nur oben, Rot nur unten, Grün in beiden). Ohne den Tiefpass der Hardware-Geräte, kurze Überschwinger zählen also mit. Auch als CRT-Strahl
- **Zeitverlauf**: Farbe (Movie-Barcode), Farbton, Sättigung und Luma über die letzten 10 s bis 5 min; Nachleuchten (Spur) für Vectorscope, CIE, Diamond und 3D-Würfel
- **Farbziele und Farbabgleich (#55)**: Kunden-CI als Hex, RGB 8/10 bit oder Legal 16–235/64–940, gelesen als Videowert (Grafik-Workflow) oder als sRGB-Licht; aus Messpunkt, Messrahmen oder hochgeladenem Logo gepickt; in benannten Listen mit JSON-Export/-Import. Das Panel *Farbabgleich* vergleicht Messpunkt bzw. Rahmenmittel einer Quelle mit einem Ziel oder mit demselben Objekt in einer zweiten Kamera: Farbfelder nebeneinander fürs Display (sRGB/P3), ΔE00/ΔITP, ΔL/ΔC/ΔH, Farbton und Sättigung, dazu die Korrektur in Worten, Werten und Kamera-Begriffen (Multi-Matrix, Weißabgleich, Resolve). Messreihen für Effektlacke (mehrere Stellen bzw. Winkel). *Waveform Grüntöne*, Grün-Keil und Bild-Overlay für Rasen und Laub (BT.2408-Pegel als Vorgabe). Hex/RGB an jedem Messpunkt. Hintergrund: [docs/research/farbziele.md](research/farbziele.md)
- **Hectorscope (Fläche)**: das Bild als Fläche im Raum (#178): Boden = Bildposition, Höhe = Y′, R′, G′, B′ oder Sättigung; drehen, schieben und zoomen wie beim 3D-Volumen, *von oben* = Falschfarbenbild mit Legende; 64–512 Gitterpunkte quer, damit UHD flüssig bleibt. Verläufe, Vignetten, ungleich ausgeleuchtete Hintergründe und Banding zeigen sich als Gefälle, Dellen und Stufen. Idee aus Nobe OmniScope, eigene Umsetzung (Punktgitter im Scatter-Shader)
- **3D-Farbvolumen und ΔE**: Punktwolke im R′G′B′-Würfel, in CIELAB oder ICtCp mit Achsenskalen, drehbar per Ziehen, Zielgamut als Drahtgitter; ΔE 2000 (SDR) bzw. ΔE ITP (HDR) des Messpunkts gegen den nächsten Farbbalken oder ein eigenes Ziel. Weitere Kurven: Sony S-Log2, ACEScct, ARRI LogC3 für EI 160–1600 (ARRI-Whitepaper)
- **Referenzkamera und Geisterspur**: *Einstellungen → Referenzkamera* macht eine Quelle zur Referenz, live oder eingefroren im Moment des Einfrierens. Waveform Luma/Farbe/RGB, RGB- und YRGB-Parade, Vectorscope, Diamond und Histogramm zeigen ihre Spur in Magenta über der Live-Spur (⚙ → Referenz, Deckkraft einstellbar) und listen Δ = live − Referenz für Schwarz (Mittel der dunkelsten 1 %), Median und Spitzlicht (Mittel der hellsten 1 %) je Y′, R′, G′, B′ in Prozentpunkten ([docs/research/kamera-abgleich.md](research/kamera-abgleich.md))
- **Kacheln (mehrere Kameras)**: derselbe Scope (Bild, Waveforms, Paraden, Vectorscope, HLS, Diamond, CIE, Histogramm) für bis zu acht Quellen in einem Panel, jede Kachel mit Kamera-ID (Nummer in der Quellenliste und Name). Im ⚙ Scope und Quellen wählen; die Einstellungen des Scopes und die Referenzspur gelten für alle Kacheln
- **Blendenskala (STOP)** für jede Kurve (Skala *STOP*): Waveform-Pegel als Blenden zur 18-%-Graukarte, +1 = doppeltes Licht; Kamera-Log, HLG und PQ (Graukarte bei 38 % nach BT.2408) und SDR (über die inverse BT.709-OETF, Graukarte bei 40,9 %). Beim Zoomen Drittelblenden; der Messpunkt zeigt seinen Blendenwert ([docs/research/kamera-messwerkzeuge.md](research/kamera-messwerkzeuge.md))
- **Fokushilfe**: Bild-Overlay *Fokus-Peaking* färbt Kanten über einer einstellbaren Sobel-Schwelle rot, gelb, blau oder weiß; Schärfewert (Effektivwert des Y′-Gradienten) im Messrahmen bzw. mittleren Drittel mit Spitzenwert-Halter und Balken, zum Scharfstellen auf das Maximum
- **Shading-Assistent**: Panel *Shading-Assistent* führt durch Schwarz bei geschlossener Blende → Black Balance → Flare → Graukeil → Weiß → Knie → Matrix, je mit Anleitung, Live-Messung im Messrahmen (Knie: ganzes Bild), Häkchen bei Toleranz und dem Regler zum Drehen (z. B. *Black R ↓*, *Blende ↑*); der Fortschritt steht als Checkliste, *Erledigt · weiter* hakt einen Schritt ab. Der Flare-Schritt vergleicht das bei geschlossener Blende gemerkte Schwarz mit Schwarz bei offener Blende (ΔY′ und Farbverschiebung als Vektor). Dazu die Kameradaten des Touch-Shading-Ziels, wie lz-camera-bridge sie meldet: Tally (PGM/PVW), Blende (Buswert 0–255), Gain-/ND-/Shutter-Index, Farbtemperatur, wo die Kamera sie meldet; dieselben Daten stehen in der Touch-Shading-Leiste. Der Assistent misst und rät, er bewegt nichts. Toleranzen sind gewählt; nur mit synthetischen Bildern geprüft, nicht an einer echten Kamera. Mehr in [docs/research/shading-ablauf.md](research/shading-ablauf.md).
- **Rauschmessung**: Panel *Rauschmessung* misst Y′, R′, G′, B′ im Messrahmen (ohne Rahmen im mittleren Drittel) als σ in %, mVrms (100 % = 700 mV) und dB, dazu S/N; eine angepasste Shading-Fläche wird vorher abgezogen (abschaltbar), die Quantisierungsgrenze des Signalwegs steht dabei
- **White-Shading-Karte**: Panel *White-Shading-Karte* für eine gleichmäßig beleuchtete weiße Fläche: Karte 16 × 9 der Abweichung von Y′, R′, G′ oder B′ vom Mittel der Fläche oder des Farbstichs; je Kanal Saw H/V (rechts − links, unten − oben) und Par H/V (Rand − Mitte) in % aus einer Ausgleichsfläche, dazu die Spanne – die Regler des White-Shading-Menüs einer Kamera
- **Drift-Wächter**: Panel *Drift-Wächter* vergleicht Schwarzboden und Neutralbalance (R′−G′, B′−G′ des Medians) jeder Kamera mit dem Mittel aller und markiert eine Kamera, die die Toleranz verlässt
- **Green Screen**: Panel *Green Screen* (grün oder blau): *Gleichmäßigkeit* als Heatmap des Screens gegen seinen eigenen Median in Blenden oder als Anteil der Sättigung (Grün = innerhalb ¼ des gewählten Vollausschlags), dazu die gefundene Screen-Farbe (Farbton, Sättigung, Y′), Streuung, Wertung und Urteil; *Spill* auf Vordergrund und Kanten (Key-Kanal über den beiden anderen); *Key-Qualität* eines einfachen Chroma-Keyers auf der GPU, halbtransparente Kanten und Lecks im Screen markiert; *Live-Key* über Farbe, Schachbrett, Verlauf oder Bilddatei mit wahlweisem Despill; *Kameras im Vergleich* als Tabelle derselben Zahlen, die beste zuerst. Nur das Prinzip von Green Screener (#283); mit dem synthetischen Testbild *Greenscreen* und Unit-Tests der Zahlen geprüft, nicht mit echtem Studiomaterial. Rechnung: [src/greenscreen/core.ts](../src/greenscreen/core.ts)
- **Social-Safe-Zones, Drittel, Letterbox**: eigene Einträge unter *Bild*: Masken für 9:16, 4:5 und 1:1 (Bedienelemente oben, unten und rechts, Ränder, Untertitelbereich) über dem Mittenausschnitt, den ein Hochkantschnitt behält, dazu Drittel-Raster und Letterbox-Balken (2,39, 2,35, 1,85, 1,78). Die Masken sind die gemeinsame Datei [public/safe-zones.json](../public/safe-zones.json), Format in [safe-zones.de.md](safe-zones.de.md); eigene neutrale Formen, keine Plattform-Grafiken (#284). **Handy-Vorschau:** Die Bridge liefert unter `/phone` das Bild eines Ausgabefensters (*Stream-Name* gesetzt) mit denselben Masken in echter Hochkantgröße; das Panel zeigt den QR-Code dazu. Die Bridge muss im Netz hören (`--host 0.0.0.0`, Desktop-App `LZS_HOST=0.0.0.0`). Auf einem echten Handy nicht ausprobiert
- **Farbtafel-Match**: Panel *Farbtafel-Match* mit einem ColorChecker Classic in jeder Kamera (Ecken geklickt, Messrahmen oder ganzes Bild): ΔE00/ΔITP je Feld × Kamera gegen die Referenz, Mittel/Maximum je Kamera und eine 3×3-Matrix (kleinste Quadrate, lineares Licht) mit ΔE vorher → nachher. Referenz ist wahlweise eine **andere Kamera** oder die **Sollwerte der Tafel** (BabelColor-Mittel über 30 Tafeln, xyY unter D50, Bradford-adaptiert in den Farbraum der Quelle); dann misst auch eine einzelne Kamera gegen den Standard. Die Belichtung wird dabei auf das Weißfeld normiert, sonst misst ΔE die Blende, und Felder, die der Zielfarbraum nicht halten kann, sind markiert – ihr ΔE begrenzt der Farbraum. Sollwerte sind ein Mittel: eine echte Tafel altert und streut. Die A/B-Modi *Ausschnitte nebeneinander* und *Butterfly* (B gespiegelt) im Bild-Panel vergleichen die Messrahmen zweier Kameras, etwa dasselbe Gesicht aus zwei Winkeln. Nur mit synthetischen Bildern und Testbildern geprüft
- **Hautton aller Kameras**: Panel *Hautton aller Kameras* zeigt die Hautpixel von bis zu acht Quellen (Gesichter aus der Gesichtserkennung, sonst Messrahmen oder ganzes Bild) als farbige Wolken in einem Vectorscope, je mit Mitte, Farbton zur Hauttonlinie, Sättigung und ΔH/ΔS gegen die Referenzkamera
- **Simulcast-Abweichung**: Heatmap des ΔE ITP (ITU-R BT.2124) zwischen zwei Messpunkten der Kette einer Quelle, typisch HDR-Signal gegen die SDR-Wandlung per CST/LUT; beide als Displaylicht, SDR mit 100 % = 203 cd/m² (BT.2408) in den HDR-Container zurückgesetzt. Grau unter 1 (gerade sichtbar), Farbe bis zur wählbaren Skala, Mittel, 95. Perzentil, Maximum und Anteil über 1 bzw. einer Grenze. Mit synthetischen Bildern und Testbildern geprüft, nicht gegen einen Simulcast-Wandler. [docs/research/simulcast-map.md](research/simulcast-map.md)
- **Encoder-Konfidenz**: Programm gegen Rücklauf eines Streams (beide als Quelle), live: Verzögerung des Rücklaufs aus bewegtem Inhalt, Blockbildung B/A über die 8-Pixel-Blockgrenzen (Wang/Sheikh/Bovik 2002, nur bei nativer Analysebreite), Banding-Index nach CAMBI (vereinfacht) und die A/V-Verschiebung der Strecke aus dem Blitz/Piep-Messer beider Quellen (BT.1359-1). Nur mit synthetischen Bildern und Testbildern geprüft, nicht mit einem echten Encoder. [docs/research/encoder-confidence.md](research/encoder-confidence.md)
- **Objektiv-Fingerabdruck**: White Shading einer gleichmäßigen Weißfläche (Bild oder Messrahmen) als Säge und Parabel H/V je Kanal in % der Mitte, Mittenfarbe R/G und B/G, Karte der Helligkeit gegen die Mitte; je Objektiv und Zoomstellung speicherbar (JSON-Export/-Import), nach einem Objektivwechsel live verglichen (fest gewählt, gleiches Objektiv mit nächstem Zoom oder ähnlichster Fingerabdruck) mit benannter größter Abweichung. Nur mit synthetischen Flächen geprüft. [docs/research/lens-fingerprint.md](research/lens-fingerprint.md)
- **SDI-Signalinfo**: Zusatzdaten (VANC) eines DeckLink-Eingangs: SMPTE-ST-352-Payload-ID (Schnittstelle, Bildrate, Abtastart, Abtastung, Bittiefe, Farbraum, Übertragung SDR/HLG/PQ), ST-2108-1-HDR-Metadaten (Mastering-Display, MaxCLL/MaxFALL, dynamische Typen), ST-12-2-Timecode (LTC/VITC), ST-2016-3-AFD, ob CEA-708/608 und ST-299-Audiogruppen vorhanden sind, und jedes Paket mit Zeile, DID/SDID und Hex-Daten. Warnt, wenn Übertragung oder Farbraum aus ST 352 nicht zu dem passen, was die Scopes lesen, und bietet das Umschalten an. Parser mit Fixtures aus den Normtabellen geprüft; mit einer Karte ungeprüft (#116). [docs/research/vanc.md](research/vanc.md)
- **A/B-Vergleich und Gamut-Kompression** im Bild-Panel: Split/Wipe (Trennlinie mit der Maus verschiebbar) oder Differenz gegen einen anderen Messpunkt derselben Quelle (Signal / nach CST / nach LUT) oder eine andere Quelle; ACES-1.3-Reference-Gamut-Compression als Vorschau für Bild und Gamut-Warnung
- **Bild** mit Falschfarben (ARRI-Schema, RED „Video Mode“ nach docs.red.com, Sony-Paletten SDR und S-Log3 aus Monitor & Control; bis 12 Bänder; Legende per Drag & Drop verschiebbar), Zebra (zwei Schwellen in den Bild-Einstellungen), Clipping-Anzeige, Luma und **Gamut-Warnung** (Pixel mit negativen Anteilen im Zielgamut 709/P3/2020, abgestuft nach der Distanz (max − c)/max). Ein Klick setzt einen Messpunkt, der zusätzlich in Waveform und Vectorscope markiert wird
- **Messwerte**: Quelle, Codec, Metadaten, Y' min/max/Mittel (bei HDR in cd/m²), Clipping je Kanal, verworfene Frames; bei PQ Content Light Level des Frames sowie **MaxCLL/MaxFALL** nach CTA-861.3 (max(R,G,B) je Pixel, auf den Analysepunkten, nur ganze Bilder, ⚙ setzt zurück)

**Anordnung:** Panels per Drag-and-drop am Tab verschieben, andocken, als Tabs stapeln und mit den Trennern skalieren (dockview, wie das Raster im multicam-planner). Die Vorlagen 1 bis 3×3, 1/1, 1+3 (ein großes Panel oben, drei kleine darunter) und „+ Panel“ dienen als Start; eigene Anordnungen lassen sich unter *Datei → Layouts* mit Namen speichern. Ein Doppelklick oder ⤢ vergrößert ein Panel, `Esc` holt es zurück. **Tablet:** Auf Touch-Bildschirmen ab 641 px Breite liegen die ⚙-Einstellungen als Blatt über dem Panel, das sie ändern; langes Tippen auf ein Panel öffnet sie ebenfalls (beim Loslassen). Die Bedienflächen im Panelkopf sind 44 px groß, die Vorlagen stehen bis 1400 px Breite im „⋯“-Menü. Ein Wischen nach oben am Panelkopf vergrößert das Panel auf Vollbild, ein Wischen nach unten bringt es zurück; Panels zieht man am Tab um (lang drücken, dann ziehen; Zeiger-Drag von dockview). Nur im Browser mit Touch-Emulation geprüft, nicht auf einem echten iPad oder Android-Tablet.

**Einstellungen je Messwerkzeug** über das ⚙ in der Panel-Kopfzeile. **Layout-Konfigurationen** (Anordnung plus Einstellungen aller Scopes) werden unter *▦ Layouts* gespeichert, geladen und als JSON exportiert oder importiert.

**Quellen:** Wird die Quelle in einem Panel umgeschaltet, folgen alle Panels ohne 📌.

**Messrahmen:** Im Bild einen Rahmen ziehen; dieser Bereich leuchtet in allen Scopes hervor, und die Statistik gilt nur für ihn.

**Waveforms:**
- *Waveform Farbe* zeigt die Pixelfarben.
- *Waveform Hauttöne* zeigt Hauttöne in ihrer Quellfarbe, den Rest schwarz-weiß. Den Bereich stellt man ein, indem man die Linien zieht (Mausrad = Farbton-Toleranz) oder ihn „Aus Messrahmen“ übernimmt; das Vectorscope zeigt den Toleranzkeil.
- Parade, YRGB und RGB-Overlay wahlweise mono, in Kanalfarben oder in Bildfarben.

**Display-Farbraum** der Bildansicht wird automatisch erkannt (sRGB/P3, HDR-fähig) oder gewählt; die Scopes messen immer das Signal.

**HDR-Vorschau** (*Einstellungen → Display*): HDR und Log zeigt die Bildansicht auf SDR-Displays per Display-Light-Down-Mapping in BT.2020. *BT.2408 hybrid-linear* (Standard): linear ×0,5 (BT.2408-8 § 5.2, SDR 100 cd/m² ≙ ≈ 203 cd/m²), die Lichter rollt die BT.2390-EETF (§ 5.4, je Kanal in PQ) in die 100-cd/m²-Spitze; HDR-Referenzweiß landet bei ≈ 93 % SDR (§ 7.1.3 nennt 86–95 %). *BT.2446 Methode A* (BT.2446-1 § 4.1, Tab. 2/3): 1000 → 100 cd/m² mit Farbkorrektur; Quellen über 1000 cd/m² bringt vorher die EETF auf 1000. Quellspitze: PQ 1000 cd/m² (Mastering, ohne Metadaten angenommen), HLG das eingestellte Lw, Log das Kurvenende.

**Videodateien** mit Playhead, Timecode, Start/Stopp, Frame ±1 und J/K/L wie in Resolve.

**Ausgaben** (*⧉ Ausgabe*): Gesamtansicht, einzelnes Panel, sauberes Quellbild oder Bild mit Scope-Overlay (auch auf Schwarz für den Luma-Key) auf einem Bildschirm dieses Rechners, optional als MJPEG-Stream (`/out/<name>.mjpeg`) oder per ffmpeg an RTMP/SRT/RTSP/UDP.

**Overlay-Szenen:** Das Overlay zeigt eine Szene aus beliebig vielen Scopes (Waveforms, Paraden, Vectorscope, CIE, Histogramm), jeder mit eigener Position, Größe, Deckkraft, Abdunklung des Bildes dahinter und wahlweise eigener Quelle. Im Ausgabefenster schaltet `E` den Bearbeiten-Modus ein: Scopes ziehen, an den Griffen skalieren, über die Leiste hinzufügen, umstellen oder entfernen (`Entf`), Pfeiltasten verschieben fein. Außerhalb des Bearbeitens gibt es weder Mauszeiger noch Griffe, und der Stream enthält die Bearbeitungsebene nie. Szenen werden im Ausgabe-Menü angelegt, kopiert, gewählt und gelöscht, bleiben gespeichert und sind Teil der Layout-Konfigurationen. Die Stream-Ausgabe eines Fensters zeigt dieselbe Szene.

Einfrieren, PNG-Export, Vollbild. **Einfrieren** hält alle Quellen im selben Moment der Szene an: Jede Bridge-Quelle hält ihre letzten Bilder (bis 0,6 s) vor, und mit gemessener Latenz (gestempelte Testbilder) nimmt jede das Bild, das denselben Augenblick zeigt; Browser-Quellen halten ihr aktuelles Bild.

**Fernsteuerung** (Bitfocus Companion, curl): `POST /api/control` bzw. WebSocket `/control` an der Bridge; das Hauptfenster führt aus und meldet Quelle, Freeze, Clipping, Y′ min/max, Layout, Szene und Ausgaben zurück. Standardmäßig nur von 127.0.0.1, mit `LZS_CONTROL_TOKEN` auch aus dem Netz. Befehle und Beispiele: [docs/control-api.de.md](control-api.de.md). Das Companion-Modul liegt in [`companion/`](../companion).

**Tasten:** `1`–`6` Layout-Vorlage · `C` Messpunkt (Signal / nach CST / nach LUT) · `Leertaste` Play/Pause (Videodatei) bzw. Einfrieren · `←`/`→` Frame · `J`/`K`/`L` Shuttle · `F` Vollbild · `S` PNG · `B` Seitenleiste · `Esc` Vergrößerung beenden bzw. Messpunkt/Rahmen löschen · im Overlay-Ausgabefenster `E` Bearbeiten

## Testbilder

Die Quelle *Testbild* erzeugt die Muster selbst, in 720p bis 2160p oder in freier Auflösung (z. B. Wandauflösung einer LED-Wand). Rampen und Zonenplatte werden pixelgenau geschrieben, damit der Browser sie nicht dithert.

- **Vollfeld** Rot, Grün, Blau, Weiß, Grau 50 %, Grau 18 % (BT.709-OETF: 40,9 %), Schwarz
- **Grau** Verlauf, Verläufe W/R/G/B, 11 Graustufen, Graukeil in TE-165-Anordnung (lineare 10-%-Stufen), wandernder Verlauf, PLUGE nach ITU-R BT.814-4 (Streifen ±2 % = Codes 80/48, Positionen nach Tab. 4/5)
- **Geometrie** Schachbrett, Konvergenzgitter, Fadenkreuz, Kreisraster, Zonenplatte (auch bewegt), sichere Bereiche nach EBU R 95 (Action 3,5 %, Graphics 5 %, 4:3-Caption-Safe)
- **Farbe** SMPTE 75 % und 100 % mit PLUGE −2/0/+2/0/+4 % wie in BT.2111, EBU 100/0/75/0 und 100/0/100/0, Sättigungsverläufe, Farbkreis, ColorChecker (Näherung)
- **Animiert** Farbwechsel, Farbwechsel-Verlauf, dreigeteilt, bewegte Diagonalen, Regenbogenfluss, Chroma-Crawl
- **Testbild** mit Kreis, Balken, Frequenzgittern und Uhr
- **HDR** PQ-Graukeil 0–10 000 cd/m², HLG-Graukeil, PQ-Verlauf mit Referenzweiß 203, PLUGE nach BT.814-4 (Higher level 38,2 %) und Graukarte 38 % (BT.2408) jeweils für HLG und PQ; die Scopes schalten dabei automatisch auf PQ bzw. HLG
- **LZ Displaytest** die 20 Displaytestbilder (1920×1080) aus `Broadcast/displaytest`
- **LED-Wand** Cabinet-Raster mit ID (auch mit Modulraster), Pixel-Mapping (1-px-Gitter, Diagonale, R/G/B/W-Eckpixel je Cabinet), Scroll 1 px/Frame, Vollfeld mit freiem Pegel und Kanalwahl, feine Graustufen und Rampen für Low-Level, Shutter/Genlock mit Frame-Zähler, Moiré, Messfeld mit Patch-Sequenzer (u. a. Unreal-Sätze R/G/B/W und 5×5×5)
- **Eigene Bilder** über *+ Bilder* oder *Quellen → Eigene Testbilder und Logo …*: bleiben im Browser bzw. im Profil der Desktop-App gespeichert (IndexedDB), bis sie gelöscht werden, auch im Ausgabefenster
- **Logo**: ein hochgeladenes Bild als Logo wählen; dann gibt es *Eigenes Logo* (mittig auf Schwarz, höchstens halbe Bildhöhe) und *Testbild mit Kreis und Uhr + Logo*
- **Favoriten**: ☆ neben der Testbild-Auswahl; Favoriten stehen oben in der Liste
- **Testvideos** (*Quellen → Testvideos …*): Big Buck Bunny (CC BY 3.0, Blender Foundation) von 320×180 bis 2160p60 in der Fassung 2008 und der Neuberechnung 2013, dazu die HDR-Fassungen (P3/PQ, 8-bit-H.264) von Cosmos Laundromat und Meridian (CC BY 4.0, Netflix Open Content). Nicht im Programm: Die Desktop-App lädt sie auf Klick vom offiziellen Server, prüft Größe und SHA-256 und behält sie im Profilordner; im Browser verhindern die Server das Laden (kein CORS), dort führt ein Link zur Datei. Lizenz und Namensnennung stehen im Dialog und in [THIRD_PARTY.md](../THIRD_PARTY.md), Recherche in [docs/research/testvideos.md](research/testvideos.md)

Optional lässt sich eine Kennung einblenden. *⧉ Ausgeben* öffnet das Muster in einem eigenen Fenster (`?out=<id>&w=&h=&label=`) für Monitor, Beamer oder Capture: `←`/`→` wechseln, `F` Vollbild, `L` Label. In nativer Auflösung und im Vollbild wird 1:1 ausgegeben.

Grenze: Canvas arbeitet in Full-Range-RGB, deshalb gibt es keine Pegel unter 0 %. Die PLUGE-Stufen −2 % liegen dadurch auf 0 %.

### LED-Wand

*▦ LED-Wand* in der Kopfleiste: Wand- und Cabinet-Konfiguration (Cabinet-Pixel, Spalten/Reihen, Modulraster, Versatz, Zählung zeilen-/spaltenweise oder als Schlange; speicherbar), die LED-Testbilder in Wandauflösung und eine **relative Prüfung mit der Kamera**: Wandecken im Kamerabild anklicken, 4-Punkt-Entzerrung (Homographie), je Cabinet Median, Streuung und Farbabweichung (ΔCb/ΔCr) zum Wandmedian als Heatmap, Nahtprofile mit Kontrast je Cabinetgrenze, Mittelung mehrerer Bilder, Vorher/Nachher, Blickwinkelserie, Scan-Linien-Index (Zeilenprofil-Varianz zum Vergleich von Shutter und Genlock-Phase), Shutter-/Scanraten-Finder (Zeilenprofil über aufeinanderfolgende Bilder: Alias und Laufrichtung der Bänder, Bandabstand, Zeilen- und Auslesezeit, Pumpen, stehende Bänder; Shuttervorschläge mit ganzen Flimmerzyklen T = n/f und Restflimmern des eingestellten Winkels), Moiré-Messer (Frequenz des LED-Rasters pro Aufnahmepixel aus der Entzerrung, Einordnung aufgelöst / Farbmoiré / Moiré nach den Nyquist-Grenzen, 2D-Spektrum von Luma und R−B im Wandbereich mit erwartetem Alias), Suche nach toten/hängenden Pixeln, Bericht als CSV und PNG. Dazu die 3×3-Kameramatrix nach dem Unreal-Verfahren (R/G/B/W-Felder, OCIO-Matrix). Mit dem Opple Light Master (siehe Lichtmesser) misst der Dialog außerdem je Cabinet über den Patch-Sequenzer (manuell bestätigt oder automatisch mit Einschwingzeit): Helligkeit, Δu′v′ und CCT zum Referenz-Cabinet als Karte, Weißpunkt Ist/Soll/Δ gegen D65, D50 oder eine Farbtemperatur mit Korrekturhinweisen je Prozessor (NovaLCT, NovaStar VX, Brompton Tessera mit Farbtemperatur-Vorschlag, DynaCal und OSCA) und Angleich-Werten je Cabinet an ein Referenz-Cabinet (aus gemessenen oder eingegebenen Primärvalenzen, mit Additivitätsprüfung) und Flimmern (Light Master 4); Bericht als gemeinsame CSV und PNG mit der Kamera-Auswertung. Der Light Master ist dabei ein Trendmessgerät, kein Kolorimeter für schmalbandige LEDs, und ohne Gerät ungeprüft (Recherche Teil C). Kalibriert wird die Wand im LED-Prozessor (Brompton, NovaStar, Colorlight); LZ Scopes schreibt keine Korrekturwerte, und eine Videokamera ist kein Kolorimeter. Die Auswertung ist mit synthetischen Bildern getestet, an einer echten Wand noch nicht erprobt. Recherche: [docs/research/led-wall-und-messgeraete.md](research/led-wall-und-messgeraete.md).

## Audio

Messkern in `src/audio/dsp` (reines TypeScript, ohne DOM, in vitest gegen die Normtests geprüft). Normwerte und Quellen: [docs/research/audio.md](research/audio.md).

**Quellen mit Ton**
- *RTSP / Netz*: Die Bridge liefert den Ton des Streams mit (Auswahl „Ton“ an der Quelle, [Protokoll 2](frame-protocol.de.md)). Bild und Ton kommen aus demselben ffmpeg-Prozess, ohne Umrechnung von Abtastrate und Kanälen. Die Testbilder `test:*` bringen einen 1-kHz-Ton mit −18 dBFS mit.
- *Datei* (Video): Der Ton der Datei wird mitgemessen und ist nur mit 🎧 hörbar.
- *Audio*: Audiogerät im Browser (Echounterdrückung, Rauschunterdrückung und automatische Pegelregelung aus, Gerät wählbar: HDMI-Ton einer USB-Capture-Karte, Laptop-Mikrofon, USB-Interface, Dante Virtual Soundcard/Dante Via als Systemgerät – Chromium liefert höchstens 2 Kanäle), Audiogerät über die Bridge (ffmpeg liest alle Kanäle: `audio:avfoundation|dshow|alsa:<Name>`), Audiodatei (mit „Ganze Datei messen“, schneller als Echtzeit) oder der Generator als Rückweg.
- *Capture-Gerät (Bridge)*: Capture-Gerät über die Bridge, auf Wunsch mit Ton (`device:…#audio=<Name>`), Bild und Ton dann aus einem ffmpeg-Prozess.
- *Dante*: kein eigenes Dante-Protokoll (proprietär). Dante Virtual Soundcard oder Dante Via stellen Dante-Kanäle als normales Audiogerät bereit; Mehrkanal über den Bridge-Eingang. Mit echter Dante-Hardware ungeprüft.

Jede Quelle mit Ton zeigt eine ♪-Zeile: Abtastrate, Kanäle, I/LRA anhalten und zurücksetzen (gemeinsam mit Max M, Max S und Max TP, wie Tech 3341 verlangt), Protokoll als CSV oder PNG, Mithören. Bridge-Ton wird über einen Ringpuffer mit Taktausgleich (AudioWorklet) abgehört, Ausgabegerät und Kanalpaar wählbar. Steuer-API/Companion: `audio.reset`, `audio.pause`, `generator`.

**Audio-Scopes** (im Panel-Menü, im Dock und in Layout-Konfigurationen wie alle anderen, Einstellungen über ⚙)
- *Audio Pegel & Lautheit*: Sample-Peak je Kanal (Balken über 100 ms), True Peak (weiße Marke, 4-fach überabgetastet mit dem FIR aus BS.1770-5 Annex 2), Peak-Hold 3 s, Übersteuerungszähler, Marken bei −18 dBFS (R 68) und −1 dBTP (R 128). Dazu M, S und I auf der Skala EBU +9 oder EBU +18, absolut in LUFS oder relativ in LU, und die Kennwerte I, LRA (in den ersten 60 s als „unstabil“ markiert), Max M, Max S, Max TP, PLR, PSR. Zielwerte R 128, R 128 s1 (Max S ≤ −18 LUFS) und R 128 s2. Die Einstellung *Anzeige* des Pegelmessers bietet neben Sample-/True-Peak auch Zeigerinstrument-Ballistik: **VU** (IEC 60268-17: mittelwertbildend, 99 % eines 1-kHz-Tons nach 300 ms, Überschwingen 1–1,5 %, 0 VU = −18 dBFS) und **PPM** Typ I (DIN) und Typ IIa (BBC/EBU) (IEC 60268-10: Quasi-Spitze, 10 ms Integration, Rücklauf 20 dB in 1,5 s bzw. 24 dB in 2,8 s). Die Normtexte sind nicht frei verfügbar; umgesetzt sind die zitierten Kennzahlen (**Einschätzung**): VU zweiter Ordnung mit der Eigenfrequenz so gelöst, dass die Sprungantwort bei 300 ms genau 0,99 erreicht; PPM-Anstieg so gelöst, dass ein 10-ms-Tonburst bei 5 kHz 80 % (−2 dB) des Dauerwerts anzeigt, linearer Rücklauf in dB. Mit Tonbursts in `test/ballistics.test.ts` gegen diese Kennzahlen geprüft, nicht gegen ein Hardware-Messgerät. Die *Kanalzuordnung* (Pegelmesser und Surround-Stern) legt fest, welcher Streamkanal an welcher Stelle des Layouts erscheint, z. B. `1,2,5,6,3,4`; sie wird mit dem Panel im Projekt gespeichert.
- *Audio Lautheitsverlauf*: M und S der letzten 1 bis 60 min mit Zielband ±1 LU, True-Peak-Marken (> −1 dBTP).
- *Audio Ident & A/V-Versatz*: erkennt EBU-Stereo-Ident (R 49), GLITS, BLITS, EBU-Mehrkanal-Ident (Tech 3304) und den eigenen Kanal-Ident; meldet „L/R vertauscht“, „Polarität invertiert“, „Kanal fehlt“, falsche Kanalfolge und den Pegel gegen −18 dBFS. Misst den A/V-Versatz zwischen Blitz und Piep mit den Zeitstempeln der Bridge und bewertet ihn nach ITU-R BT.1359-1.
- *A/V-Versatz aus Clip* (Menü Scopes → „A/V-Versatz aus Clip …“): Testbild „A/V-Sync“ mit laufendem „A/V-Sync-Piep“ z. B. mit dem Handy filmen und das Video ablegen. Die App ermittelt die Bildrate aus der Datei, sagt, ob der Ton zu früh oder zu spät kommt, und zeigt den Versatz in Bildern und Millisekunden samt Korrektur. Nur mit synthetischen Signalen und einem per ffmpeg erzeugten Clip geprüft, noch nicht mit echten Handy-Aufnahmen; der eigene Kamera/Mikrofon-Versatz des Handys steckt im Ergebnis.
- *Bild*: kompakter Pegelbalken am rechten Rand, wenn die Quelle Ton hat (⚙ → Ton).
- *Audio Spektrum*: FFT 1024 bis 32768, logarithmische Frequenzachse, Neigung 0/3/4,5 dB/Okt., Linie oder Terzbänder, L/R, Mitte oder einzeln.
- *Audio Goniometer*: M/S-Darstellung (Mono senkrecht, L links oben, R rechts oben), Korrelationsgradmesser mit wählbarem Fenster, Polaritätsanzeige beim Polaritätstest.

Lautheit nach ITU-R BS.1770-5 und EBU Tech 3341: K-Filter für jede Abtastrate, M (0,4 s) und S (3 s) in 10-ms-Schritten, I mit absolutem (−70 LUFS) und relativem Gate (−10 LU), LRA nach Tech 3342. Kanalgewichte nach BS.1770-5 Tabelle 3, über 5.1 nach Annex 3 Tabelle 4/5 (LFE wird nicht gemessen); unbekannte Layouts mit Gewicht 1,0 und Hinweis.

**Tongenerator** (Seitenleiste): Sinus, Rechteck, Dreieck, Sägezahn (bandbegrenzt), weißes und rosa Rauschen (auch 500–2000 Hz für Tech 3343), Log-Sweep, Stufen-Sweep auf Terzmitten, EBU-Stereo-Ident, GLITS, BLITS und EBU-Mehrkanal-Ident (Tech 3304), Kanal-Ident L/R, Polaritätstest und A/V-Sync-Piep. Stereo, 5.1 oder 7.1. Pegel als Spitzenpegel in dBFS mit Schnellwahl −18 (R 68), −20, −23, −9, 0; über −6 dBFS nur nach Rückfrage. Je Kanal an/aus, Polarität und Pegel, Schnellwahl L, R, L+R, L−R. Ein- und Ausblenden in 10 ms. Ausgabegerät per `AudioContext.setSinkId`. Beim Sinus zeigt er an, was ein Messgerät anzeigen muss (dBTP und LUFS). „→ als Messquelle“ schleift den Generator ohne Soundkarte in den Analyser.

**A/V-Sync**: Das Testbild „A/V-Sync“ blitzt zu jeder vollen Sekunde 80 ms weiß, der Generator piept mit „A/V-Sync-Piep“ zu denselben Zeitpunkten (gemeinsame Uhr aller Fenster). Den Piep legt der Browser mit seiner eigenen Schätzung der Ausgabelatenz (`getOutputTimestamp`/`outputLatency`) auf die volle Sekunde; für das Bild gibt es keinen solchen Wert. Deshalb ist die Bildausgabe **ohne Kalibrierung nicht garantiert synchron**: einmal über dieselbe Strecke messen (z. B. HDMI dieses Rechners → Capture-Karte → Bridge) und im Generator „Messwert übernehmen“. Danach bleiben etwa ±½ Bildwechsel der Anzeige und ±½ Bild der Capture. Details: [docs/research/audio.md](research/audio.md), Abschnitt h.

**Selbsttest** (im Generator): schickt die erzeugbaren Testsignale aus EBU Tech 3341 (#1–#6, #9–#23) und Tech 3342 (#1–#4) durch den Messkern und zeigt Soll und Ist.

Eigene Festlegungen (nicht genormt): Kanal-Ident L/R (L ein Ton, R zwei Töne, Zyklus 3 s), Polaritätstest (positiver Halbsinus-Puls, 1 ms alle 20 ms), Rauschen mit dem Effektivwert eines Sinus gleichen Spitzenpegels, Korrelationsfenster Standard 600 ms. GLITS-Zeitplan nur nach Sekundärquelle.

## Display-Kalibrierung und Verifikation

*Einstellungen → Display → Kalibrierung / Verifikation …*. Die Abläufe folgen DisplayCAL, der Code ist eigen. Details: [docs/research/display-kalibrierung.md](research/display-kalibrierung.md).

- **Messfeld-Sequenzer**: Das Testbild-Ausgabefenster (`?out=`) zeigt die Messfelder. Einstellbar sind Feldgröße, konstanter APL-Hintergrund und Vollbild-Einschub gegen ABL. Der Sequenzer (`src/patchSequencer.ts`) ist auch für die LED-Wand-Werkzeuge gedacht.
- **Messgerät**: ArgyllCMS `spotread` läuft als eigener Prozess über die Bridge (Desktop-App oder `npm start`), mit CCMX/CCSS-Korrektur und Displaytyp. ArgyllCMS wird nicht mitgeliefert. Fehlt es, meldet der Dialog „ArgyllCMS nicht gefunden“ und nimmt XYZ oder xyY von Hand an. *Mit echtem Messgerät noch nicht geprüft.*
- **Eigene Testfeldsätze**: Graukeil 21, Video 47, Video 81, HDR PQ bis zur gewählten Spitze. Untethered-Modus für externe Generatoren: neues Feld bei ΔE00 > 1,5, zweimal bestätigt.
- **Bericht**: ΔE00 und ΔITP (Mittel, Median, 95. Perzentil, Max) gegen BT.1886 mit gemessenem Schwarz, Gamma, sRGB oder PQ. Dazu Graukurve mit effektivem Gamma, CCT und Duv, Kontrast. Export als CSV und HTML, Druck als PDF.
- **Uniformität** 3×3 bis 9×9 in 100/75/50/25 %: ΔE00 zum Mittelfeld (≤ 4 / ≤ 2, ISO 14861 wie von DisplayCAL zitiert) und Kontrastabweichung.
- **3D-LUT** `.cube` 33/65 aus einem Matrix/Shaper-Modell der Messungen. Sie entsteht nur, wenn das Modell die gemessenen Felder gut genug vorhersagt, und nur für SDR.
- **Systemprofil (Desktop-App)**: *Einstellungen → Display → Systemprofil mitschalten* setzt das Display-Profil des Betriebssystems passend zum gewählten Display-Farbraum (sRGB, Display P3 oder Rec.709, das Profil je Farbraum ist wählbar). Das vorherige Profil wird vorher gesichert und zurückgesetzt: beim Beenden, mit *Zurücksetzen* und nach einem Absturz beim nächsten Start. Unter macOS läuft das über einen kleinen Swift-Helfer auf der öffentlichen ColorSync-API (`npm run build:helpers`, am eingebauten Display geprüft). Unter Windows läuft es über mscms (ungeprüft). Monitor-Preset und Helligkeit per DDC/CI (VCP 0x14 / 0x10) gehen, wo ein Werkzeug vorhanden ist, ebenfalls ungeprüft. Im Browser nicht verfügbar ([docs/research/systemprofil.md](research/systemprofil.md)).

## Lichtmesser

*Lichtmesser (Opple)* in der Seitenleiste verbindet einen oder mehrere Opple Light Master 3 oder 4 per Web Bluetooth (Chrome/Edge oder Desktop-App) und zeigt Beleuchtungsstärke, CCT, Duv und xy, mit Verlauf und CSV-Export. **Keine Kopplung nötig**, das Gerät erscheint nicht in den Bluetooth-Einstellungen des Systems: einschalten, *Light Master suchen …*, in der Liste anklicken. Geräte bekommen einen Namen und werden gemerkt (*Verbinden* ohne erneute Auswahl). *▦ Licht-Ansichten* legt ein eigenes Layout an: Farbort (CIE 1976/1931 mit Planck-Kurve, Isothermen, Duv-Linien, Spur und Messpunkten), Vectorscope des Lichts (Farbton und Sättigung nach CIELUV um ein Zielweiß, Mired und CTO/CTB-Folienvorschlag), Filterkanäle (6 bzw. 8 Stützstellen, kein Spektrum), Zeitverlauf (Lux, CCT, Duv mit Streuung) und Messfeld (Punkte nacheinander in ein Raster aufnehmen: Gleichmäßigkeit, Δu′v′, Vergleich zweier Lichter mit Mired und Grün/Magenta-Richtung). Der Light Master misst einen Wert an einer Stelle, kein Bild. Die Werte rechnet LZ Scopes aus den Rohkanälen des Filtersensors; für LED-Primärfarben und Displays nur ein Trendmesser, zur Display-Kalibrierung nicht geeignet. **Geprüft** mit einem Light Master 3 in der Desktop-App (Geräteliste, Verbinden, Wiederverbinden, Messung); Light Master 4, Flimmern und mehrere Geräte gleichzeitig ohne zweites Gerät ungeprüft. Dazu: *Licht: Farbfläche* zeigt den gemessenen Farbort mit Duv auf dem Display (sRGB/P3, außerhalb des Gamuts schraffiert), *Licht: Wellenlängen* beim Opple die Filterkanäle (kein Spektrum), bei Spektrometern das echte Spektrum. *Weitere Messgeräte* bindet Spektrometer und Kolorimeter über ArgyllCMS `spotread` an der Bridge an (Spektrum, CRI/TLCI/TM-30 so, wie ArgyllCMS sie berechnet; ungeprüft) und lädt Spektrum-Dateien (Argyll .sp, CSV). Folienvorschläge nach Lee- und Rosco-Herstellerangaben, Grün/Magenta mit Lee Plus/Minus Green. Messpunkte tragen Zeit, Ort und Notiz und sind durchsuchbar; zwei Punkte nebeneinander ergeben Δu′v′, ΔCCT und den Helligkeitsunterschied; neben Lux steht EV (ISO 100, C = 250 nach ISO 2720). Ein Punkt kann das **Ziel** sein (★ oder *Als Ziel messen*): Das Panel zeigt, wie weit die laufende Messung davon weg ist, und andere Werkzeuge lesen es über die Steuer-Schnittstelle (`state.light`) oder als JSON (#184). Nachgeregelt wird in light-planner (Leuchten) und camera-bridge (Kamera-Farbabgleich). Details: [docs/research/opple-light-master.md](research/opple-light-master.md).

## Uhr und Timecode

Panel-Typ **Uhr / Timecode**, dazu wahlweise eine Einblendung im Bild-Panel (⚙ → Uhr). Quellen und Befunde: [docs/research/clock-ptp.md](research/clock-ptp.md).

Panel-Typ **Referenz / Genlock**: Haustakt am Referenzeingang einer DeckLink. Es zeigt, ob die Referenz gelockt ist, das erkannte Format (Black Burst bei SD, Tri-Level bei HD), den eingestellten Genlock-Offset und den Eingangsstatus, alles aus dem DeckLink-SDK. Den Zeitversatz zwischen Eingang und Referenz meldet das SDK nicht, deshalb zeigt das Panel keinen an. Dazu kommen die Lage des Bildtakts von DeckLink-/NDI-Quellen im SMPTE-ST-2059-1-Raster (Systemuhr oder PTP; Lage, Streuung, Drift in ppm) und der Timecode der Karte. Mit Hardware ungeprüft. Recherche: [docs/research/genlock.md](research/genlock.md).

- **Über 30 fps** zählt der Timecode 0…49/59 wie Schnittprogramme und FFmpeg; Frame-Paare nach ST 12-1 als Option. LTC läuft dort mit 25/30 Codewörtern (Paare).
- **Tageszeit** nach SMPTE ST 2059-1: Systemzeit → TAI (IERS Bulletin C 72, TAI − UTC = 37 s) → Timecode mit Daily Jam, 23,98 … 60 fps, DF/NDF, Frame-Phase zur SMPTE-Epoche. Gekennzeichnet als „Systemuhr – keine Referenz“, solange kein PTP die Uhr korrigiert.
- **Quell-Timecode**: Start-Timecode des Containers (ffprobe-Tag), GOP-/SEI-Timecode je Bild (ffmpeg `showinfo`), Timeline-Timecode aus DaVinci Resolve, Videodateien im Browser aus `currentTime`; Differenz zur Tageszeit in Frames.
- **LTC** aus dem Ton jeder Quelle: eigener Biphase-Mark-Leser (24–30 fps, vorwärts und rückwärts).
- **PTP-Monitor** in der Bridge (eigener Code, UDP 319/320, 224.0.1.129): Grandmaster, Domain, clockClass, Nachrichtenraten, SMPTE-SM-TLV (Lock, Lokal-Offset, nächster Jam), Offset und auf Wunsch Mean Path Delay – als Schätzung mit Software-Zeitstempeln. Ohne PTP im Netz: „kein PTP empfangen“. Die UI aus Bridge oder Desktop-App darf das direkt; eine andere Web-Oberfläche (z. B. GitHub Pages) erst nach Freigabe auf der Seite `/allow` der Bridge (⚙ → „In der Bridge zulassen …“).
- **ST-2110-RTP-Prüfung**: RTP-Zeitstempel (90 kHz, Offset 0 zur Epoche) gegen Ankunftszeit und Frame-Raster.
- **ST 2110 aus dem Netz** (Quellkarte *RTSP / Netz* → *ST 2110…*): Ton nach 2110-30 (AES67, L16/L24) und 2110-31 (AM824) in die Tonmessung, Zusatzdaten nach 2110-40 (RFC 8331) in die VANC-Anzeige, 2110-41 gezählt; SDP oder von Hand, Kanalfolge aus `channel-order`; zweiter Weg nach ST 2022-7 mit Wegversatz, Paketen nur auf einem Weg, Puffertiefe und Klasse; pcap-Schnappschuss und Ringpuffer. Software-Empfangszeiten, nur mit erzeugten Paketen über Loopback geprüft. Recherche: [docs/research/st2110-empfang.md](research/st2110-empfang.md).

## Touch Shading

**Scopes → Touch Shading** steuert eine Kamera direkt an den Scopes:
- **Parade:** Kanal unten greifen = Black R/G/B, oben = White R/G/B.
- **Luma-Waveform:** Schatten = Master Black, Mitten = Master Gamma, Lichter = White.
- **Vectorscope:** radial = Sättigung, drehen = Hue (nur im Simulator).
- **An Referenz angleichen:** geschlossene Schleife gegen die Referenzkamera – Schwarz R/G/B, White R/G/B und Master Gamma in begrenzten Schritten, nach jedem Schritt neu gemessen, bis die Pegel auf 0,5 % übereinstimmen; jeder Schritt ist rückgängig zu machen. Jede Paint-Änderung (Geste, Schleife, Rückgängig, Stopp) landet in der Begleitdatei laufender Aufnahmen. Nur gegen den Simulator und synthetische Kameras geprüft, nicht an echter Kamera.

**Kamera verbinden.** Die Kommandos gehen über [lz-camera-bridge](https://github.com/larszu/lz-camera-bridge), in deren Vokabular.
- In der Desktop-App ist die Kamera-Bridge eingebaut (`ws://localhost:9700`). Sie startet, sobald Touch Shading oder **Scopes → Kameras …** geöffnet wird, und beim App-Start, wenn schon Kameras angelegt sind. Läuft auf Port 9700 bereits eine LZ Camera Bridge, wird diese benutzt.
- **Scopes → Kameras …** legt Kameras an: Protokoll (HTTP-CGI für Sony SRG/BRC und Vissonic/PTZOptics, VISCA over IP, VISCA seriell, Panasonic AW, BirdDog, JVC, Blackmagic, Canon CCAPI, Lumix, Z CAM, CCU über TCP/seriell, Demo-Kamera) und Adresse. Der Dialog zeigt je Kamera den Verbindungsstatus und, welche Regler Touch Shading für das Protokoll hat; „Diese shaden“ setzt sie als Ziel.
- Sony über USB oder WLAN (PTP), Gimbals, das B4-Objektiv und USB-Bedienpulte brauchen die eigene LZ-Camera-Bridge-App; dort angelegte Kameras erscheinen auch hier.
- Im Browser (GitHub Pages) zeigt die Leiste die Schritte: LZ Camera Bridge installieren, Kamera anlegen, Adresse prüfen. Die Bridge ist im Netzwerk erreichbar (Tablets, Companion); beim ersten Start kann die Firewall fragen.
- Ohne Haken bei *Shading aktiv* und ohne gewähltes Ziel bewegt sich nichts.
- Jede Änderung ist in der Schrittweite begrenzt.
- **■ Ausgangswerte** (Esc) stellt die Werte vom Sitzungsbeginn wieder her.

Ein Simulator läuft ohne Kamera. An einer Sony SRG-A40 steuert die Bridge über HTTP-CGI R- und B-Gain des Weißabgleichs (gemessen). Hue, Schwarz und Gamma gibt es dort nicht. Mehr in [docs/research/touch-shading.md](research/touch-shading.md).

## Aufzeichnung

Jede Quelle lässt sich lokal mitschneiden, um einen Kamera-Abgleich nachträglich zu prüfen (vorher/nachher, Drift über die Show) oder als Beleg. **Aufnahme** in der Quellenkarte schneidet eine Quelle mit, **Alle aufnehmen** in der Kopfleiste (Taste `R`) alle Quellen in eine gemeinsame Aufnahme; `M` setzt einen Marker in alle laufenden Aufnahmen.

- **In der Bridge, im selben ffmpeg-Prozess** wie das Analysebild (zweiter Ausgang): Capture-Geräte lassen sich nicht zweimal öffnen, Netzwerkkameras bekommen keine zweite Sitzung. Start und Stopp starten das ffmpeg der Quelle neu; das Analysebild setzt dafür kurz aus.
- **Netzwerkquellen** (RTSP, SRT, RTMP, UDP, RTP, HTTP) werden unverändert kopiert (`-c copy`), auch im RTP-Eigenempfang (die Access Units laufen unverändert vom Matroska-Strom in die Datei); Ton mit, soweit die Quelle ihn hat.
- **Unkomprimierte Quellen** (Testbilder, Capture-Geräte, DeckLink, NDI) in der vollen Quellauflösung, wählbar unter **Einstellungen → Aufnahme**: ProRes 422 HQ, DNxHR HQX (10 bit, schnittfähig), HEVC 10 bit mit Hardware-Encoder (VideoToolbox, NVENC, Quick Sync; sonst libx265) oder FFV1 (verlustfrei im Quellformat, auch Sub-Black/Super-White). Ton als PCM 24 bit.
- **Browser-Quellen** (Kamera, Bildschirm, Videodatei, Testbild-Generator) mit MediaRecorder (8 bit, WebM bzw. MP4); die Seite schickt die Daten an die Bridge, die sie in denselben Ordner schreibt.
- **Dateien:** Matroska oder MOV in Segmenten (Standard 5 min, einstellbar); stürzt etwas ab, fehlt höchstens das gerade geschriebene Segment. Je Aufnahme ein Unterordner `<Datum-Uhrzeit>/`, darin je Quelle `<Name>_000.mkv`, `<Name>_001.mkv` … und eine Begleitdatei `<Name>.json`: Quelleneinstellungen (Transfer, Matrix, Gamut, CST/LUT), Wanduhr- und PTP-Zeit des ersten Bildes, Timecode der Quelle, gemessene Latenz, Segmente mit Startzeit, Marker und Ereignisse (für die Paint-Änderungen des späteren geschlossenen Abgleichs).
- **Zielordner:** nur freigegebene Ordner – in der Desktop-App *Filme/Videos › LZ Scopes* und unter **Einstellungen → Aufnahme → Ordner wählen …** gewählte, mit `npm start` die mit `--record-dir <Ordner>` (mehrfach) oder `LZS_RECORD_DIRS` angegebenen. Die Seite nennt einen Ordner nur beim Namen, nie mit Pfad; Aufnahmen startet nur die lokale App gleicher Herkunft oder ein Client mit Steuer-Token.
- **Platz:** Vor dem Start muss Platz für zwei Segmente plus 1 GB frei sein; die Quellenkarte zeigt die restlichen Minuten, unter 1 GB endet die Aufnahme. Richtwerte: ProRes 422 HQ 1080p50 ≈ 2,7 GB je Minute, H.264 mit 10 Mbit/s ≈ 75 MB.
- **Ringpuffer** („die letzten 60 s sichern“): **Ring** in der Quellenkarte hält für Bridge-Quellen die letzten Sekunden auf der Platte (Segmente von 2 s, reihum überschrieben, im Ordner `.lzs-ring` des Aufnahme-Ordners). **Ring sichern** in der Kopfleiste (Taste `P`) schreibt alle Ringe mit derselben Zeitmarke in eine eigene Aufnahme `<Datum-Uhrzeit>-ring/`, ohne Neukodierung, ab dem letzten Keyframe vor „jetzt − Länge“, optional mit Nachlauf; das Fenster jeder Quelle ist um ihre gemessene Latenz verschoben, die Begleitdatei trägt das Fenster und die Marker darin. Länge und Nachlauf unter **Einstellungen → Aufnahme**.
- **Wiedergabe:** **Aufnahme …** unter den Quellen öffnet eine ganze Aufnahme oder einzelne Dateien daraus als Quellen (`rec:<Ordner>/<Aufnahme>/<Name>`), auch gesicherte Ringpuffer. Alle geöffneten Aufnahmen laufen an einer gemeinsamen Uhr im aufgezeichneten Moment (Startzeit aus der Begleitdatei, um die gemessene Latenz verschoben); die Bridge taktet die Bilder selbst gegen die Wanduhr. Damit funktionieren Geisterspur, A/B und alle Scopes auch nachträglich. Die Leiste *Wiedergabe* über den Quellen zeigt Position und Uhrzeit des Moments; `Leertaste` spielt und hält an, `←`/`→` gehen bildweise, `Umschalt+←/→` fünf Sekunden, die Steuer-API `transport` wirkt auf die Aufnahmen, solange keine Videodatei gezeigt wird.
- **Steuer-API und Companion:** `record`, `record.mark`, `record.event`, `ring`, `ring.save` ([docs/control-api.de.md](control-api.de.md)); Companion-Aktionen *Record*, *Marker*, *Ring buffer* und *Save ring buffers*, Feedbacks *Recording* und *Ring buffer running*, Variablen `recording` und `recording_time`.

Hintergrund und Messwerte: [docs/research/aufzeichnung.md](research/aufzeichnung.md).

## Einbetten

`src/index.ts` exportiert `ScopeView`: ein WebGL-Canvas mit wählbaren Scopes, ohne Framework.

```ts
import { ScopeView, Source } from 'lz-scopes/src';
const view = new ScopeView(el, { scopes: ['wf-luma', 'vector', 'parade', 'hist'] });
const src = new Source('stream', 'Kamera 1');
src.connectFrames('ws://bridge/scope/1');  // Frame-Protokoll: docs/frame-protocol.de.md
view.setSource(src);
```

## Integration

- **lz-camera-bridge** (Nachfolger von av-control-center): Scopes an den RTSP-Kacheln der Ansicht *Video*, Bridge-Endpunkt `/scope/<n>`
- **cable-planner**: Konzept in [docs/cable-planner-integration.de.md](cable-planner-integration.de.md), Scopes am Gerät im Canvas, Frames per Electron-IPC (`Source.pushFrame`)

## Technik

- Die **Bridge** (`server/index.mjs`) ermittelt mit ffprobe Auflösung und Farbmetadaten und startet dann ffmpeg: Skalierung auf die Analysebreite, Ausgabe `rgba` oder `rgba64le` als Rohdaten. Hinkt der Browser hinterher, verwirft sie Frames, statt eine Warteschlange aufzubauen. Die Y'CbCr-Matrix gibt sie ffmpeg explizit vor, weil swscale bei ungetaggten Streams sonst BT.601 annimmt und HD-Kameras verfälscht. Die Transferfunktion bleibt unangetastet, PQ- und HLG-Codewerte kommen also unverändert an.
- **Empfang und Latenz** (#16): Der WebSocket eines Streams läuft in einem Worker (`src/frameWorker.ts`), der nur das jeweils neueste Bild weitergibt. Für entfernte Bridges gibt es H.264 als Übertragung (Quellenkarte: `H.264 · 8 bit`; etwa 1/50 der Datenrate, aber 8 bit 4:2:0 und verlustbehaftet, dekodiert per WebCodecs). Histogramm und Clip-Anteile von im Browser dekodiertem Video rechnet die GPU (`src/gpuStats.ts`). `node scripts/latency-source.mjs rtsp://…` sendet ein Testbild mit Zeitstempel; das Panel Messwerte zeigt dann die Latenz. Messwerte: [docs/research/latency.md](research/latency.md). **Low Latency** (je Quelle in der Quellenkarte oder global unter Einstellungen), jeder Teil einstellbar: Obergrenze der Analysebreite (320–960 px oder nativ), Zeichnen bei Bildankunft, eigener RTP-Empfang der Bridge für `rtsp://` (H.264/HEVC über TCP oder UDP; ein Bild endet am RTP-Markerbit statt ein Bild später im Parser von ffmpeg; ffmpeg bleibt Rückfall) und die Statistik-Rate. Der Panel-Kopf zeigt `Low Latency · … ms`; [docs/research/rtp-eigenempfang.md](research/rtp-eigenempfang.md). Die Rohbild-Ausgabe von ffmpeg läuft ohne Encoder-Frame-Threads (`-threads 1`, alle Quellen) und gibt jedes Bild sofort weiter. `node scripts/latency-bench.mjs` vergleicht ffmpeg-Varianten. Messwerte und priorisierte Vorschläge: [docs/research/low-latency.md](research/low-latency.md).
- Der **Renderer** (`src/renderer.ts`) ist ein einziger WebGL2-Kontext hinter allen Panels. Jeder abgetastete Pixel wird als Punkt additiv in ein Float-Target gestreut (bis 4 Mio. Punkte pro Scope und Frame) und danach per `1 − e^(−k·x)` dargestellt. 16-bit-Frames liegen als `RGBA16UI`-Textur vor.
- Die Bridge lauscht standardmäßig nur auf `127.0.0.1` und akzeptiert ausschließlich Netzwerk-URLs, die Testbilder, lokale Capture-/Audiogeräte und das, was die App ausdrücklich freigegeben hat (Watch-Ordner, Aufnahme-Ordner, einzelne Dateien als `file:<Name>`): keine Pfade aus der Seite, keine ffmpeg-Optionen, keine Shell. Für Zugriff aus dem Netz gibt es `--host 0.0.0.0`.

Konfiguration: `--port`/`PORT` (4192; nicht 4190 – steht auf der Sperrliste des Fetch-Standards), `--host`/`HOST`, `--control-token`/`LZS_CONTROL_TOKEN`, `FFMPEG`, `FFPROBE`. Die Desktop-App nimmt Port 4192, wenn er frei ist (feste Adresse für Companion), sonst einen freien; `LZS_PORT`, `LZS_HOST` und `LZS_CONTROL_TOKEN` überschreiben das.

## Desktop-App

`npm run dist:mac`, `npm run dist:win` bzw. `npm run dist:linux` baut die App mit eingebetteter Bridge und mitgeliefertem ffmpeg (Mac: Universal; Linux für die Architektur des Build-Rechners, x64 oder arm64). Release: Tag `v*` → `release.yml` baut Windows, macOS und Linux (AppImage, deb; x64 und arm64), prüft das ffmpeg im Paket und hängt Installer und ffmpeg-Quelltext ans Release; `workflow_dispatch` ist ein Probelauf. Das mitgelieferte ffmpeg ist GPLv3 ohne nonfree-Teile, siehe [THIRD_PARTY.md](../THIRD_PARTY.md) und [docs/research/ffmpeg-lizenz.md](research/ffmpeg-lizenz.md).

## Scope-Hilfe

**Hilfe → Scope-Hilfe einblenden** setzt ein „?“ in jeden Panelkopf. Es öffnet eine kurze Karte: was der Scope zeigt, wofür man ihn beim Shading, Matching oder bei der Legalitätsprüfung braucht, wie man ihn liest, eine kleine Aufgabe mit dem eingebauten Testbild samt Erfolgskriterium zum Abhaken und ein typischer Fehler. Die Texte sind gegen BT.709/BT.2100/BT.1886, EBU R 103/R 128, ITU-R BS.1770 und Tektronix-, Sony- und BBC-Unterlagen geprüft, die Aussagen über die App gegen den Code; Quellen und Widersprüche zwischen den Quellen stehen in [docs/research/scope-hilfe.md](research/scope-hilfe.md). Ausschalten über denselben Menüpunkt.

## Feedback

**Hilfe → Feedback senden …** öffnet einen Bericht mit Beschreibung, System (Betriebssystem und Version, Prozessor, Arbeitsspeicher), Grafik und Bildschirmen, Leistung (Anzeige-fps, je Quelle Auflösung, fps, verworfene Bilder) und den letzten Warnungen. Jeder Teil lässt sich abwählen; der angezeigte Text ist genau das, was gesendet wird. Nie enthalten: Bilder, Quellennamen und -adressen, Dateipfade, Benutzer- und Rechnernamen; Adressen, IPs und E-Mail-Adressen in Meldungen werden ersetzt. Senden per E-Mail an scopes@zumpelars.de (privat) oder als GitHub-Issue (öffentlich).

## Offene Punkte

Siehe [Issues](https://github.com/larszu/lz-scopes/issues) und die Recherchen in [docs/research](research). Zum Online-Stellen: [docs/PUBLISHING.md](PUBLISHING.md).

## Grenzen

- Sub-Black und Super-White bleiben nur im Bridge-Modus *16 bit Y′CbCr* und bei den 16-bit-Testbildern erhalten. R′G′B′-Streams (8/16 bit) und Browser-Quellen sind auf 0–100 % beschnitten; die R-103-Prüfung weist dann darauf hin.
- Die R-103-Prüfung misst am Analysebild. Bei skalierter Analysebreite ist sie nicht normgerecht (Breite „nativ“ wählen).
- Die Ausgabefenster rechnen über 8 bit, wo der Browser es erlaubt (Testbilder: float16-Canvas mit exakten 10-bit-Codes, `R` wechselt zwischen Pegel 0–100 % und Codes 1:1 für einen Monitor in Limited Range; Scope-Fenster: WebGL-Puffer RGBA16F). Das Fenster zeigt, was die Pipeline liefert; ob die Verbindung zum Monitor 10 bit trägt, ist unbekannt – Prüfmuster *10-bit-Rampe* oder Capture-Karte. Ein 10-bit-Stream (`codec=hevc10|hevc422|v210|prores`, v210 bit-exakt) läuft über die Bridge. Siehe [docs/research/10bit-ausgabe.md](research/10bit-ausgabe.md).
- Kein AJA. NDI nur mit installierter NDI-Runtime, ohne Ton, mit echten Quellen im Netz ungeprüft. DeckLink nur über den eigenen Helfer (ffmpegs eigener DeckLink-Weg ist „nonfree“ und nicht weitergebbar); der Helfer ist in der Desktop-App enthalten, lief aber noch nie mit Hardware, der Windows-Helfer ist nur kompiliert.
- Audio: Browser liefern über `getUserMedia` höchstens 2 Kanäle; Mehrkanal kommt nur über die Bridge. Ungeprüft: Mehrkanal-Interfaces und Dante mit echter Hardware, die Bridge unter Windows (Ersatzweg für `pipe:3`, DirectShow-Ton), der A/V-Versatz gegen eine echte Kamera.
- Browser-Quellen (Kamera, Bildschirm, Datei auf dem Browser-Weg) liefern immer 8 bit und durchlaufen das Farbmanagement des Browsers. Eine Datei über die Bridge (`file:<Name>`, Desktop-App) kommt dagegen in ihrer eigenen Tiefe an; sie spielt, hält an und geht bildweise wie der Browser-Weg, rückwärts aber nur so schnell, wie sie sich decodieren lässt (Einzelbild-Codecs sofort, Langzeit-GOP ein Decoder-Anlauf pro Bild).
- Aufzeichnung: geprüft mit lavfi-Testbildern (ProRes, HEVC über VideoToolbox), Netzwerk-Kopie über UDP/MPEG-TS und MediaRecorder in der Desktop-App. Ungeprüft: NVENC, Quick Sync und VAAPI, DeckLink- und NDI-Aufnahme mit echter Hardware, die Bridge unter Windows (Segmentliste per Datei, Stopp ohne SIGINT). NDI kommt über den Helfer dekodiert an und wird daher neu kodiert, nicht kopiert. Im RTP-Eigenempfang und mit getrenntem Tonprozess zeichnet die Bridge nur das Bild auf. Den Ringpuffer gibt es nur für Bridge-Quellen. Die Wiedergabe zeigt nur das Bild; Browser-Aufnahmen (WebM ohne feste Bildrate) laufen mit angenommenen 30 fps.

## Tests

```bash
npm test        # Farbmathematik (PQ, HLG, Matrizen, XYZ), Statistik, Bridge-Eingabeprüfung, Steuerbefehle, Overlay-Szenen
                # Audio: K-Filter, Tech 3341/3342 bei 44,1 und 48 kHz, Generator, Bridge-Protokoll 2
npm run typecheck
npm run lang:check  # deutsch wirkende Texte außerhalb von src/i18n (UI-Texte nur über t(), src/i18n)
npm run test:e2e  # Desktop-App per Playwright: Waveform-Pixel, RTSP über mediamtx, Ausgabefenster/MJPEG, Layouts, CST/LUT-Messpunkte
npm --prefix companion ci && npm run companion:test && npm run companion:build   # Companion-Modul
```

Die Kamera-Bridge ist in der Desktop-App eingebaut; ihr Quelltext liegt im privaten Repository [lz-camera-bridge](https://github.com/larszu/lz-camera-bridge) (`packages/bridge`, Tag festgelegt in `scripts/camera-bridge.json`). Lokal nimmt `scripts/build-camera-bridge.mjs` `$LZS_CAMERA_BRIDGE_DIR`, `vendor/lz-camera-bridge` oder einen Klon neben diesem Repository; ohne Quelle baut und startet die App ohne eingebaute Bridge und sagt das. In den Workflows braucht der Checkout das Repository-Secret `CAMERA_BRIDGE_TOKEN` (feingranularer PAT, *contents: read*): `ci.yml` baut ohne die Bridge weiter, wenn es fehlt (der Bridge-E2E-Test überspringt sich dann selbst), `release.yml` bricht sofort ab – ein Release liefert sie mit.

Die CI (`ci.yml`) prüft bei jedem PR und Push auf main Typen, Unit-Tests, Build und E2E (Electron unter Xvfb), testet die mitgelieferten ffmpeg-Builds auf macOS und Windows (Lizenz, SRT, 10-bit-Push) und baut die Linux-App für x64 und arm64 und startet AppImage und installiertes deb (`scripts/linux-smoke.sh`); die RTSP-/SRT-Empfangstests werden ohne `mediamtx` übersprungen.

Zum Ausprobieren mit echtem RTSP: `brew install mediamtx`, dann `mediamtx` starten und z. B. `ffmpeg -re -f lavfi -i testsrc2=size=1920x1080:rate=25 -c:v libx264 -f rtsp rtsp://127.0.0.1:8554/test` veröffentlichen.

