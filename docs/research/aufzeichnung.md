# Lokale Aufzeichnung der Quellen

Stand 10.10.2026. Umsetzung von Schritt 5 aus [kamera-abgleich.md](kamera-abgleich.md) (Issue #140). Zweck: einen Kamera-Abgleich nachträglich prüfen (vorher/nachher, Drift über die Show), Kameras ohne Live-Zugriff vergleichen, Belege für Kunden.

## Architektur

```
Quelle ──► ffmpeg der Quelle ──► Ausgang 1: Analysebild (rawvideo/H.264 → WebSocket)
                              └► Ausgang 2: Segment-Muxer (Kopie oder ProRes/DNxHR/HEVC/FFV1)
                                     └► Segmentliste (CSV) ──► Bridge: Begleitdatei (JSON)
```

- **FFmpeg-Quellen** erhalten beim Aufnahmestart einen zweiten Ausgang im selben Prozess. Das vermeidet einen zweiten Zugriff auf die Kamera. FFmpeg startet dafür neu. Der WebSocket bleibt offen, die Segmentnummern laufen weiter.
- **Native Helfer** für DeckLink, AJA und NDI liefern die Bilder einmal. Die Bridge gibt sie unabhängig an Vorschau, Recorder und Ringpuffer weiter. Der Recorder erhält auch bei reduzierter Vorschau die volle Bildrate.
- **Segment-Muxer** mit `-reset_timestamps 1`, Container Matroska oder MOV. Jedes fertige Segment meldet ffmpeg als CSV-Zeile `datei,start,ende` auf `pipe:4` (POSIX; mit `-segment_list_size 0` hängt ffmpeg an und spült nach jeder Zeile, die Liste wird nicht neu geschrieben). Unter Windows schreibt ffmpeg die Liste in eine Datei, die Bridge liest sie alle 100 ms nach.
- **Netzwerkquellen** `-map 0:v:0 -map 0:a:0? -c copy` (MOV: Ton als PCM, HEVC mit `hvc1`-Tag). Im RTP-Eigenempfang liest ffmpeg die Access Units als Matroska von stdin (`server/mkv.mjs`) und kopiert sie unverändert in die Datei.
- **Unkomprimierte Quellen** in der vollen Quellauflösung (der Analyse-Ausgang skaliert für sich):

| Wahl | ffmpeg | Bemerkung |
|---|---|---|
| ProRes 422 HQ | `prores_ks -profile:v 3 -vendor apl0 -pix_fmt yuv422p10le` | Standard, intra |
| DNxHR HQX | `dnxhd -profile:v dnxhr_hqx -pix_fmt yuv422p10le` | intra |
| HEVC 10 bit | `hevc_videotoolbox` / `hevc_nvenc` / `hevc_qsv` / `hevc_amf` / `hevc_vaapi`, `-profile:v main10 -pix_fmt p010le`, ≈ 0,5 bit je Pixel und Bild (1080p50 ≈ 52 Mbit/s) | Rückfall libx265 (`-crf 16`), sonst ProRes |
| FFV1 | `ffv1 -level 3 -g 1 -slices 16 -slicecrc 1`, Pixelformat der Quelle | verlustfrei, immer Matroska |

  Der HEVC-Encoder wird je ffmpeg einmal mit einer kurzen Testkodierung ausgewählt (`pickHevcEncoder`): ein gelisteter Hardware-Encoder kann ohne GPU oder Treiber trotzdem scheitern.
- **Browser-Quellen** (`src/record/browser.ts`): MediaRecorder (WebM VP9/VP8 bzw. MP4), Teile je Segmentlänge über `ws://…/record-upload`. Der Testbild-Generator zeichnet in eine Canvas außerhalb des Dokuments; `canvas.captureStream()` liefert dafür keine Bilder (Chromium erfasst nur gemalte Canvas). Die Quelle füttert deshalb einen `MediaStreamTrackGenerator` Bild für Bild mit `VideoFrame`s.

## Stereoton und Synchronität (#357)

Vor dem Start auf der Quellenkarte den Ton wählen. Die Wahl gilt für diese Quelle und auch für „Alle aufnehmen“. Der Ringpuffer behält seine eigenen Einstellungen.

| Auswahl | Was in der Datei landet |
|---|---|
| Automatisch | Bisheriges Verhalten, bei nativen Helfern nur Bild. Ein Netzwerkstream kann seine ursprüngliche Tonspur behalten. |
| Ohne Ton | Nur Bild. |
| Sendeton | Eingebettetes Stereopaar 1/2 der Quelle. |
| Messton | An einer Bridge-Quelle das gewählte Kanalpaar vor dem Abhörmix. Bei Browserkamera und Bildschirm die Stereospur einer bereits aktiven Messquelle vom Typ Audiogerät. |

Für DeckLink oder AJA den Ton der Quelle einschalten. Die Bridge liefert 24-bit-PCM in zwei Kanälen. Sie vergleicht Bildzeit `FPTS` und Paketzeit `AUDI` auf der 48-kHz-Uhr der Karte und schreibt nur vollständig mit Ton belegte Bilder. Bei 29,97 fps folgen die Samplegrenzen der kumulierten Bilddauer. Lücken, fehlende Zeitstempel und Formatwechsel stoppen die Aufnahme. Im JSON stehen unter `audio.alignment` erster Takt, Anzahl der Eingabebilder und Samples, größte Abweichung vom Bildraster in Takten und eventuell ausgelassene Schlussbilder. Diese Werte prüfen die Zeitbasis. Die Lippensynchronität im angelieferten Programm lässt sich daraus allein nicht ablesen.

Bei FFmpeg-Eingängen übernimmt der Recorder die Zeitstempel der beiden Spuren aus demselben Prozess. Die explizite Stereowahl braucht eine gemeinsame Zeitbasis. NDI und getrennte ST-2110-Ströme liefern dem Recorder aktuell keine solche Spur. Ein separates Web-Audio-Gerät lässt sich nicht an eine SDI-Uhr koppeln. Bei Browserkameras versieht MediaRecorder die Spuren mit Zeitstempeln. Der physische Geräteversatz bleibt unbekannt und steht als `null` in der Begleitdatei.

**Prüfung mit Blitz und Piep**

Das A/V-Testsignal durch die gewünschte Strecke schicken und mindestens fünf Sekunden aufnehmen. Das fertige Segment über die Bridge als Videodatei mit Ton laden und „Audio Ident & A/V-Versatz“ öffnen. Ein positiver Wert bedeutet Ton vor Bild. Die Bildauflösung der Messung und die Eingangslatenzen berücksichtigen. Die gemeinsame Wiedergabe über `rec:` zeigt weiterhin nur Bilder.

`test/recordAudio.test.ts` prüft die Helfer mit simuliertem DeckLink- und AJA-Signal. Der Test dekodiert außerdem zwei 5-s-Aufnahmen mit Blitz und Piep, misst den Versatz mit dem A/V-Messer aus #236 und prüft einen absichtlich um 80 ms verzögerten Ton. Die Tests ersetzen keine Messung mit einer realen Karte.

## Ringpuffer

`server/ring.mjs`, dritter Ausgang desselben ffmpeg (nur Bridge-Quellen):

- `-f segment -segment_time 2 -segment_wrap N -reset_timestamps 1`, Matroska, in `<Aufnahme-Ordner>/.lzs-ring/<Quelle>-<Zufall>/ring<Start>_%03d.mkv`. N = ⌈(Länge + Nachlauf + 10 s) / 2⌉ + 2: die 10 s Reserve halten die älteste benötigte Datei vom Überschreiben fern, solange sie kopiert wird. Jeder ffmpeg-Start (Aufnahme an/aus) bekommt eigene Dateinamen; Dateien früherer Starts fallen mit der Zeit aus dem Fenster und werden gelöscht. Beim Abschalten löscht die Bridge den Ordner.
- Jedes Segment beginnt mit einem Keyframe: Kopie schneidet der Segment-Muxer an Keyframes, ProRes/DNxHR/FFV1 sind intra, HEVC bekommt `-force_key_frames expr:gte(t,n_forced*2)`.
- Die Segmentzeile gibt jedem Segment seine Wanduhrzeit (wie oben). Eine neue Zeile für Datei *k* macht den alten Eintrag für *k* und für *k + 1* (wird als nächstes überschrieben) ungültig.
- **Sichern** (`ring.save`, Taste `P`): ein Druck schickt allen Quellen dieselbe Zeitmarke `at` (Wanduhr der App; die Bridge nimmt ihre eigene, wenn beide mehr als 5 s auseinanderliegen). Fenster je Quelle in Ankunftszeit: [at − Länge + Latenz, at + Nachlauf + Latenz]. Die Bridge wartet, bis das Segment mit dem Fensterende fertig ist, kopiert die beteiligten Segmente beiseite (`copyFile` mit `COPYFILE_FICLONE`: auf APFS/Btrfs ein Klon ohne Datenkopie), sucht per ffprobe den letzten Keyframe vor dem Fensteranfang im ersten Segment und fügt mit dem concat-Demuxer zusammen (`inpoint` = dieser Keyframe, `outpoint` = Fensterende, `-c copy`).
- Ergebnis: `<Datum-Uhrzeit>-ring/<Name>_ring.mkv` und `<Name>_ring.json` mit `kind: "ring"`, `window` (Zeitmarke, Länge, Nachlauf, Fenster in Wanduhr, `complete` = Ring reichte zurück bis zum Fensteranfang), Startzeit des ersten Bildes (= Keyframe) und den Markern im Fenster.
- Platz: vor dem Start Platz für das ganze Fenster plus 1 GB. Richtwerte für 60 s: ProRes 422 HQ 1080p50 ≈ 3,2 GB mit Reserve, H.264 10 Mbit/s ≈ 90 MB.

## Wiedergabe an einer gemeinsamen Uhr

`server/playback.mjs`, `src/record/playback.ts`:

- Eine Aufnahme ist eine Stream-Quelle `rec:<Ordner>/<Aufnahme>/<Name>`; die Bridge löst sie nur in freigegebenen Ordnern auf und spielt die Segmente der Begleitdatei über den concat-Demuxer. `/api/recordings` listet die Aufnahmen (nur Namen).
- **Szenenzeit** T (Wanduhr des aufgezeichneten Augenblicks): Medienposition = (T − Startzeit + Latenz) / 1000. Die Seite hält eine Uhr (T₀ bei Wanduhr a₀) und schickt jeder Aufnahme `{type:'play', t: T₀, at: a₀}`, `pause` oder `seek`. Bild n nach dem Start an Position p₀ ist fällig bei a₀ + (Szenenzeit(p₀ + n/fps) − T₀) / Rate.
- Die Bridge dekodiert ohne `-re` ab `-ss p₀`, liest höchstens ein paar Bilder voraus (stdout pausiert) und schickt jedes Bild zu seiner Fälligkeit; mehr als zwei Bilder zu spät wird übersprungen. Alle Aufnahmen hängen so an derselben Wanduhr statt an je eigenen ffmpeg-Startzeiten.
- Pause und Sprung dekodieren genau ein Bild an der neuen Stelle.
- Gemessen (Test `test/sync.test.ts`): zwei Aufnahmen, Szenenstart 1 s auseinander, gemeinsamer Start: erstes Bild der zweiten 1 s nach dem der ersten (± 120 ms Toleranz im Test), 25 fps getaktet.

## Gleichzeitig einfrieren (Schritt 2)

- Jede Bridge-Quelle hält ihre letzten Rohbilder mit Ankunftszeit vor (`FrameHistory`, bis 0,6 s bzw. 24 Bilder; die Puffer gehören ohnehin der Quelle, es wird nichts kopiert).
- Gemeinsamer Augenblick = jetzt − größte gemessene Latenz (der jüngste Moment, den alle Quellen schon gezeigt haben). Jede Quelle nimmt das Bild, dessen Ankunft − Latenz am nächsten daran liegt (`pickFrame`).
- Latenz = gemessene Latenz aus `src/latency.ts` (gestempelte Testbilder); ohne Messung zählt sie 0, dann frieren alle im selben Augenblick ihrer Ankunft ein. Browser-Quellen halten ihr aktuelles Bild.

## Zeitbezug

- Die Segmentzeile kommt, wenn ffmpeg das nächste Segment beginnt, also wenn das Bild am Segmentende ankam. Wanduhr des Segmentanfangs = Zeitpunkt der Zeile − (Ende − Anfang). Der erste Wert ist der Start der Aufnahme (`start.utcMs`), dazu die PTP-Zeit desselben Augenblicks aus dem PTP-Monitor der Bridge (`start.ptp`, `start.clock` = `ptp` oder `system`).
- Bei Testbildern mit `-re` liest ffmpeg die ersten 0,5 s auf einmal (`-readrate_initial_burst`), die Zeit liegt dort bis 0,5 s zu früh; bei Live-Quellen entfällt das. Hardware-HEVC verzögert um einige Bilder.
- Timecode: der erste nach dem Start gefundene Timecode der Quelle (showinfo: GOP-Header bzw. SEI) in `start.timecode`.
- Latenz: die vom Analysepfad gemessene Latenz (gestempelte Testbilder, `src/latency.ts`) in `latencyMs`, sonst `null`.

## Begleitdatei

`<Name>.json` neben den Segmenten, atomar geschrieben (temporäre Datei + Umbenennen) bei Start, jedem Segment, Marker, Ereignis und Stopp:

```json
{
  "format": "lz-scopes-recording", "version": 1, "take": "20261010-213005",
  "source": { "name": "Kamera 1", "url": "rtsp://10.0.0.5/stream1" },
  "settings": { "transfer": "auto", "colorspace": "auto", "chain": { "lut1": "…" }, "effective": { "transfer": "sdr", "colorspace": "709", "gamut": "709" } },
  "latencyMs": 84,
  "video": { "mode": "copy", "codec": "copy (h264)", "encoder": null, "container": "mkv", "width": 1920, "height": 1080, "fps": 50, "audio": true, "segmentSeconds": 300 },
  "start": { "requestedUtcMs": 1791662672553, "utcMs": 1791662672518, "utc": "2026-10-10T20:04:32.518Z", "ptp": 1791662709.518, "clock": "system", "timecode": "10:00:00:00" },
  "segments": [{ "file": "Kamera_1_000.mkv", "start": 0, "end": 300, "utcMs": 1791662672518, "bytes": 375000000 }],
  "markers": [{ "t": 2.5, "utcMs": 1791662675053, "label": "M1" }],
  "events": [{ "t": 12.0, "utcMs": 1791662684518, "kind": "paint", "data": { "black": -0.5 } }],
  "end": { "utcMs": 1791662685054, "utc": "2026-10-10T20:04:45.054Z", "reason": "user" }
}
```

Zugangsdaten werden aus der URL entfernt. `t` ist in Sekunden ab dem ersten Bild. `events` nimmt über `record.event` (Steuer-API) bzw. die WebSocket-Nachricht `{type:"event", kind, data}` beliebige Ereignisse auf; Schritt 4 (Schleife über lz-camera-bridge) schreibt dort die Paint-Änderungen hinein.

## Sicherheit

- Zielordner wie die Watch-Ordner (`server/folder.mjs`): nur freigegebene (`--record-dir`, `LZS_RECORD_DIRS`, in der Desktop-App *Filme/Videos › LZ Scopes* und per nativem Dialog gewählte). Der Client nennt den Ordner beim Namen, Aufnahme- und Quellname werden bereinigt, das Ergebnis muss im freigegebenen Ordner liegen.
- Aufnahmen schreiben Dateien: Die Befehle auf `/stream` und `/record-upload` nimmt die Bridge nur von der lokalen App gleicher Herkunft (Loopback + Origin) oder mit Steuer-Token an.
- Größe begrenzt durch die Platzprüfung: Start nur mit Platz für zwei Segmente plus 1 GB, alle 5 s Prüfung, unter 1 GB endet die Aufnahme.

## Gemessen (MacBook, Apple Silicon, ffmpeg 9.0.2-lzs1)

| Fall | Ergebnis |
|---|---|
| `test:bars` → ProRes 422 HQ, 10-s-Segmente, 12,96 s | 2 Segmente, 250 + 74 Bilder (= 25 fps), PCM 24 bit, ffprobe liest beide |
| UDP/MPEG-TS H.264 + AAC → Kopie | 250 + 23 Bilder, AAC kopiert, keine Neukodierung |
| `test:testsrc` → HEVC 10 bit | `hevc_videotoolbox`, Main 10, `yuv420p10le` |
| ffmpeg mit SIGKILL mitten im 4. Segment (MOV) | Segmente 1–3 vollständig lesbar, Bildzahl = Dauer × 25 |
| Desktop-App: Testbild-Generator per MediaRecorder | WebM, ffprobe liest es |
| Ring 6 s + 2 s Nachlauf, `test:testsrc` → ProRes | 201 Bilder (8 s × 25 + 1), Beginn 9 ms vor dem Fensteranfang, Ring-Ordner danach leer |
| Kopie H.264, Keyframe jede Sekunde, Fenster ab 1,3 s | Datei beginnt am Keyframe 1,0 s, 100 Bilder bis 5,0 s |

Tests: `test/record.test.ts` (Zielordner, Argumente, Segmentliste, Begleitdatei, Platzprüfung, Steuerbefehle; mit dem mitgelieferten ffmpeg: Absturz kostet höchstens ein Segment, Bridge-Aufnahme mit lückenlosen Segmenten), `test/sync.test.ts` (Einfrieren mit Latenzausgleich, Uhr, Medienposition, `rec:`-Auflösung; mit ffmpeg: zwei Aufnahmen an einer Uhr), `test/ring.test.ts` (Fenster mit Latenz, Segmentauswahl, Keyframe-Suche, concat-Liste, Überschreiben; mit ffmpeg: Kopie ab Keyframe, Bridge-Ring mit Nachlauf), `e2e/record.spec.ts` (Knopf der Quellenkarte, `record`/`record.mark`/`ring`/`ring.save` über die Steuer-API, Browser-Quelle).

## Ungeprüft

- NVENC, Quick Sync, AMF und VAAPI (keine Hardware am Prüfplatz); die Auswahl per Testkodierung fällt dort auf libx265 bzw. ProRes zurück.
- DeckLink- und NDI-Aufnahme mit echter Hardware bzw. echten Quellen im Netz. NDI kommt über den Helfer dekodiert an und wird neu kodiert; ein Kopieren von NDI|HX gibt es nicht.
- Die Bridge unter Windows (Segmentliste per Datei, Stopp ohne SIGINT: das letzte MOV-Segment kann dort fehlen, Matroska bleibt lesbar).
- Ringpuffer für Browser-Quellen (MediaRecorder) gibt es nicht.
- Wiedergabe ohne Ton; Browser-Aufnahmen (WebM von MediaRecorder ohne feste Bildrate) laufen mit angenommenen 30 fps.
- Latenzausgleich beim Einfrieren und in der Wiedergabe nur so gut wie die Latenzmessung; ohne gestempelte Testbilder gibt es keinen Messwert.
- RTP-Eigenempfang und getrennter Tonprozess (`LZS_AUDIO_SPLIT`, Windows-Ersatzweg): Aufnahme nur mit Bild, weil der Ton in einem anderen Prozess liegt.
