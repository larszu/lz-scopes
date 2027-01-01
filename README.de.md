# LZ Scopes

LZ Scopes misst Helligkeit und Farbe mit Waveform, RGB-Parade, Vektorskop und Histogramm. Kameraabgleich im Shading-Simulator ohne Kamera üben.

[Free und Pro](https://scopes.zumpelars.de/#lz-downloads) · [Pro kaufen · 49 €](https://lizenz.zumpelars.de/kaufen/lz-scopes?sprache=de) · [Meine Downloads](https://lizenz.zumpelars.de/konto?sprache=de)

Einmaliger Kauf mit zwölf Monaten Updates. Weitere zwölf Monate kosten optional 39 €. Öffne **Hilfe → Lizenz … → Lizenzdatei einspielen …** und wähle deine `.lzlizenz`-Datei. [Kameraabgleich im Simulator üben](https://scopes.zumpelars.de/simulator.html).

Free unterstützt RTSP und RTMP. Pro ergänzt unter anderem SDI, NDI, HDR und Kameraabgleich.

## Live-Regie mit acht Kameras

1. **Multiview aufteilen.** Wähle am Eingang **Aufteilen …** und für einen ATEM-Multiview mit zwei großen und acht kleinen Bildern **2 + 8**. Klicke Program und Preview ab, benenne die acht Kameras und ziehe mit **Rand abziehen** störende Tally-Rahmen und Schrift aus dem Messbereich.
2. **Kameras abgleichen.** In der **Übersicht** siehst du Nummer und Namen jeder Kamera. Wähle eine Referenzkamera, um Abweichungen bei Pegel und Farbe per Ampel zu sehen. Im **Vergleich** kannst du zwischen aktivem Bild und Referenz wischen. Mit Tally von der LZ Camera Bridge kann die Auswahl Program oder Preview folgen.
3. **Zwei NDI-Signale senden.** In der lokalen Desktop-App mit NDI-Unterstützung kannst du unter **NDI · 25p** das saubere Quellbild und die Gesamtansicht oder ein einzelnes Panel gleichzeitig senden. Vergib zwei verschiedene Sendernamen. Die Auflösung ist je Sender bis 1920 × 1080 einstellbar.

Die Raster 2×2, 3×3, 4×4, 2 + 8 und 1 + 5 zerlegen ein vorhandenes Multiview-Signal in bis zu 16 Messbereiche. Jeder Ausschnitt hat nur die Auflösung seiner Kachel. Für Schärfe und Rauschen nutze das direkte Kamerasignal.

**SDI und NDI.** DeckLink, UltraStudio und AJA dienen hier der Aufnahme von SDI-Signalen. Für einen SDI-Monitor am NDI-Ausgang brauchst du einen passenden NDI-zu-SDI-Wandler. Die Kameraübersicht dient dem Abgleich und ist kein eigener SDI-Ausgang.

**DaVinci Resolve.** Mit aktiviertem lokalem Scripting kann LZ Scopes bei pausierter Timeline das gegradete 16-Bit-Standbild abrufen. Bei laufender Wiedergabe dient die optionale 8-Bit-Fensteraufnahme der Orientierung. Beurteile Farben am Standbild oder am direkten Signal.

[Multiview-Aufteilung](src/cameras.ts) · [Kameraübersicht](src/cameraStrip.ts) · [NDI-Sender](server/ndi-output.mjs) · [Vergleich mit Nobe OmniScope](https://scopes.zumpelars.de/nobe-omniscope-alternative/)

[English](README.md)

Proprietär, © 2026 Lars Zumpe, alle Rechte vorbehalten. Weiterverbreitung und abgeleitete Werke sind nicht gestattet ([LICENSE](LICENSE)). Kein Open Source: der Code ist öffentlich zum Lesen. Fremdkomponenten behalten ihre Lizenzen ([THIRD_PARTY.md](THIRD_PARTY.md)); jeder Installer enthält die vollständige Liste als `THIRD_PARTY_NOTICES.md` ([erzeugt](THIRD_PARTY_NOTICES.md) mit `npm run notices`). Logo und Signet sind Marke und nicht frei verwendbar.

[Technische Details im bisherigen README (Archiv)](https://github.com/larszu/lz-scopes/blob/48ee1f5f47296a36c409603d6a327af95264ec40/README.de.md)
