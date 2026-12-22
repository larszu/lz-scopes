**Deutsch** | [English](frame-protocol.md)

# LZ Scopes – Frame-Protokoll

Ein WebSocket liefert unkomprimierte Einzelbilder an den Browser. Die Bridge dieses Repos (`/stream?url=…`) spricht es, und jeder Host kann es nachbauen, zum Beispiel lz-camera-bridge unter `/scope/<n>`. Auf der Browserseite verbindet `Source.connectFrames(wsUrl)`.

| Richtung | Typ | Inhalt |
|---|---|---|
| Server → Client | Text | `{"type":"info","width":960,"height":540,"depth":8\|16,"fps":25,"sourceWidth":1920,"sourceHeight":1080,"codec":"h264","transfer":"smpte2084","primaries":"bt2020","matrix":"bt2020nc","range":"tv","decodeMatrix":"bt2020"}` vor dem ersten Bild |
| Server → Client | Binär | ein Bild: `width × height × 4` Samples R, G, B, A, zeilenweise von oben; `depth` 8 → Uint8, 16 → Uint16 LE |
| Server → Client | Text | `{"type":"stats","sent":n,"dropped":n}` (optional, 1 Hz) |
| Server → Client | Text | `{"type":"tc","tc":"10:00:07:05","tcPts":7.2,"pts":7.4,"first":0.96,"kind":"gop"\|"s12m"}` (optional, höchstens 25/s): letzter Timecode aus den Bild-Seitendaten und die PTS des neuesten decodierten Bildes; Resolve: `{"type":"tc","tc":…,"kind":"resolve","fps":25,"df":false}` vor jedem Bild |
| Server → Client | Text | `{"type":"signal","frame":12,"yMin":16,"yAvg":120.5,"yMax":235,"satAvg":31,"tout":0.0001,"vrep":0,"brng":0.004}` (optional, höchstens 4/s, `&signal=1`): QC-Metriken aus ffmpegs `signalstats` auf dem vollen Y′CbCr-Bild vor dem Skalierer – Ausreißer in der Zeit, wiederholte Zeilen und der Anteil außerhalb 16–235 (#202, `server/signalstats.mjs`). Kostet in der Brücke rund 6 ms je 1080p-Bild. |
| Server → Client | Text | `{"type":"error"\|"end","message":"…","code":"…","params":{…}}`, danach schließt der Server. `message` ist englisch; `code`/`params` (optional, `server/messages.mjs`) übersetzt die Oberfläche als `bridge.<code>`, unbekannte Codes zeigt sie mit `message`. `stats` kann ebenso `message`/`code`/`params` tragen. |

Die Werte sind Full-Range-R'G'B' (0 = 0 %, Maximum = 100 %). Die Transferfunktion bleibt unverändert, PQ und HLG kommen als Codewerte an. `transfer`, `matrix` und `primaries` entsprechen den ffprobe-Namen; fehlen sie, setzt der Client SDR und BT.709 bei HD beziehungsweise BT.601 bei SD an.

ffmpeg-Aufruf, der das Format erzeugt (siehe `server/index.mjs`):

```
ffmpeg -rtsp_transport tcp -i <url> -an -map 0:v:0 \
  -vf scale=960:540:flags=area:in_color_matrix=bt709:in_range=limited \
  -pix_fmt rgba -f rawvideo pipe:1          # rgba64le für 16 bit
```

`in_color_matrix` immer explizit setzen, sonst wandelt swscale ungetaggte HD-Streams mit BT.601. Kommt der Browser nicht hinterher, Bilder verwerfen statt puffern (`ws.bufferedAmount`).

## Ganze Bilder, Interlace

Jede Binärnachricht enthält genau ein vollständiges Bild (Bridge: `server/frames.mjs`, Test `test/frames.test.ts`). Teile zweier Bilder in einer Nachricht gibt es nicht; der Client tauscht das Bild nur als Ganzes aus. Bei interlaced Quellen (ffprobe `field_order` tt/bb/tb/bt bzw. DeckLink/NDI-Helfer `interlaced`) enthält ein Bild beide Halbbilder verwoben; die Bridge skaliert feldweise (`scale=…:interl=1`), damit die Halbbilder nicht vertikal vermischt werden, und meldet `"interlaced": true` im `info`. Je Quelle (#219, `server/interlace.mjs`) setzt der Parameter `field=auto|progressive|tff|bff` die Reihenfolge der Halbbilder fest (`progressive` = als progressiv behandeln), `deint=1` deinterlaced mit `bwdif=mode=send_frame` auf dem vollen Bild vor dem Skalierer (ein progressives Bild je Vollbild, kein `interl`). `info` trägt dann zusätzlich `"fields": "tff"|"bff"` (zeitlich erstes Halbbild), `"sourceFields"` (was die Quelle meldet), `"fieldsForced": true` (an der Karte eingestellt) und `"deinterlaced": true`.

## Y′CbCr unbeschnitten (`format=yuv`)

Opt-in über `/stream?url=…&format=yuv` (setzt `depth` auf 16). Die Bridge wandelt dann nicht nach R′G′B′, sondern skaliert Y′CbCr 4:4:4 ohne Range- und Matrixwandlung. Codes unter Schwarz und über Weiß (Sub-Black, Super-White, BT.2111 −7 %/109 %) kommen unverändert an; die Umrechnung nach R′G′B′ macht der Client (Shader), ohne zu begrenzen.

`info` bekommt drei Felder:

```json
{"type":"info", "...":"wie oben", "depth":16, "format":"yuv", "yuvRange":"limited"|"full", "bits":10}
```

- Jedes Pixel: 4 × Uint16 LE in der Reihenfolge **A, Y′, Cb, Cr** (ffmpeg `ayuv64le`), A = 65535.
- n-bit-Codes linksbündig: Wert · 2^(16−n), in beiden Ranges (ffmpeg 9.0.1 geprüft: 10 bit 943 → 60352, 8 bit full 255 → 65280). `bits` ist n der Quelle, aus `pix_fmt`.
- Narrow: Y′ = (D − 4096)/56064, Cb/Cr = (D − 32768)/57344. Full: Y′ = D/((2^n − 1)·2^(16−n)), Cb/Cr = (D − 2^(n−1)·2^(16−n))/((2^n − 1)·2^(16−n)) (BT.2100-3 Tab. 9).
- Matrix: `decodeMatrix` bzw. `matrix` wie oben; der Client nimmt die Matrix der Quelle (manuell überschreibbar).
- Ist die Quelle R′G′B′ (`gbrp`, `rgb24` …), antwortet die Bridge mit `"format":"rgb"`, 16 bit R′G′B′ und einem `note`.

```
ffmpeg … -i <url> -map 0:v:0 -an \
  -vf scale=960:540:flags=area:in_color_matrix=bt709:out_color_matrix=bt709:in_range=limited:out_range=limited \
  -pix_fmt ayuv64le -f rawvideo pipe:1
```

Andere Hosts dürfen statt `ayuv64le` planar `yuv444p16le` erzeugen, müssen dann aber vor dem Senden in A, Y′, Cb, Cr umsortieren.

## Protokoll 2: Bild und Ton (`audio=1`)

Opt-in über die Anfrage: `/stream?url=…&audio=1` (optional `&video=0` für reine Tonquellen). Ohne `audio=1` bleibt alles wie oben; Hosts, die nur Protokoll 1 sprechen, funktionieren unverändert weiter (der Client erkennt Protokoll 2 an `info.proto`).

Dateien (`url=file:…`) mit mehreren Tonspuren: `&track=1+2`, `&track=3` oder `&track=all` wählt, was gemessen wird (das `+` als `%2B`). Benachbarte Mono-Spuren gehören als Paar zusammen; ohne `track` oder bei unbekanntem Wert gilt die erste Gruppe. `info.audio` nennt dann zusätzlich `track` (die gewählte Gruppe) und `groups` (`[{"id":"1+2","channels":2}, …]`).

`info` bekommt zwei Felder:

```json
{"type":"info", "...":"wie oben", "proto":2,
 "audio":{"sampleRate":48000,"channels":2,"format":"f32le","layout":"stereo",
          "codec":"aac","sourceSampleRate":48000,"sourceChannels":2}}
```

`"audio": null`, wenn die Quelle keinen Ton hat; dann kommen auch keine Tonpakete. Bei reinen Tonquellen sind `width` und `height` 0.

Jede Binärnachricht beginnt bei `proto: 2` mit einem 16-Byte-Kopf (Little Endian), die Nutzlast bleibt auf 4 Byte ausgerichtet:

| Offset | Typ | Bild `LZV1` | Ton `LZA1` |
|---|---|---|---|
| 0 | 4 × ASCII | `LZV1` | `LZA1` |
| 4 | uint32 | Bildnummer seit Start | Anzahl Sample-Frames n im Paket |
| 8 | float64 | PTS in s (NaN, wenn unbekannt) | Index des ersten Samples seit Start (lückenlos; ein Sprung = Lücke) |
| 16 | … | RGBA wie oben | n × channels float32, verschachtelt |

- **Zeitstempel (PTS)**: Liefert ein Stream Bild und Ton aus einem ffmpeg-Prozess, trägt jedes Bild seinen PTS (Sekunden, Zeitbasis der Quelle nach ffmpegs Startversatz). Der Ton bekommt Anker als Textnachricht `{"type":"apts","index":n,"pts":t}`: Sample `index` hat die Zeit `t`, spätere Samples zählen mit `1/sampleRate` weiter. Ein neuer Anker kommt beim ersten Paket, bei einem Sprung über 5 ms und spätestens alle 5 s. Bild-PTS und Ton-PTS sind vergleichbar (A/V-Versatz). Im Ersatzweg mit zwei Prozessen (unten) gibt es keine PTS, weil zwei Sitzungen verschiedene Zeitachsen haben. Die Bridge liest sie aus ffmpegs `showinfo`/`ashowinfo` (Log-Stufe `info`); ein Bild wartet höchstens 150 ms auf seine Zeile, sonst geht es mit NaN hinaus. Mit Bildraten-Begrenzung (`fps=`) stehen die PTS auf dem Raster des `fps`-Filters.
- Tonpakete zu 20 ms (960 Frames bei 48 kHz). Keine Abtastraten- oder Kanalwandlung: Rate und Layout wie in der Quelle.
- **Ton wird nie verworfen.** Die Drop-Regel über `bufferedAmount` gilt nur für Bilder.
- `stats` enthält zusätzlich `audioSent`, `audioDropped` (immer 0), `audioGaps` und `audioSplit` (Ersatzweg aktiv, siehe unten).
- Die Testbilder `test:*` liefern mit `audio=1` einen 1-kHz-Ton in Stereo mit Amplitude 1/8 (−18,06 dBFS, Ausrichtungspegel nach EBU R 68).

ffmpeg, ein Prozess mit zwei Ausgängen (Ton auf Dateideskriptor 3):

```
ffmpeg … -i <url> \
  -map 0:v:0 -an -vf scale=… -pix_fmt rgba -f rawvideo pipe:1 \
  -map 0:a:0 -vn -c:a pcm_f32le -f f32le pipe:3
```

Ersatzweg: Beendet sich ffmpeg in den ersten Sekunden mit einem Fehler zu `pipe:3` (möglich unter Windows, wenn der Deskriptor nicht vererbt wird), startet die Bridge einen zweiten ffmpeg-Prozess nur für den Ton (`-vn … pipe:1`). Der öffnet eine zweite Sitzung zur Quelle; manche Kameras vertragen das nicht. Mit `LZS_AUDIO_SPLIT=1` lässt sich der Ersatzweg erzwingen.

## Anfrage-Parameter für Geräte und Wandlung

Zusätzlich zu `url`, `width`, `fps`, `depth`, `transport`, `audio`:

| Parameter | Werte | gilt für |
|---|---|---|
| `size` | `1920x1080` | `device:` – Modus des Geräts (ohne Angabe auf macOS der größte 16:9-Modus) |
| `rate` | `50`, `59.94`, `30000/1001` | `device:` – Aufnahmerate des Geräts |
| `pixfmt` | ffmpeg-Name, z. B. `yuv422p10le`, `uyvy422` | `device:` – Rohformat (ohne Angabe das tiefste angebotene) |
| `pixel` | `8` | `decklink:`, `aja:` – 8 bit UYVY statt 10 bit v210 |
| `input` | `sdi`, `hdmi` … / `sdi1`, `hdmi1` … | `decklink:` / `aja:` – Eingangsbuchse |
| `matrix` | `bt709`, `bt601`, `bt2020`, `smpte240m` | alle – feste Matrix für Y′CbCr → R′G′B′ statt Kennzeichnung/Größenregel |
| `range` | `tv`, `pc` | alle – fester Wertebereich |

`GET /api/devices/formats?url=device:…` liefert `{modes:[{width,height,fpsMin,fpsMax,pixfmt?}], pixfmts:[…], preferred, defaultSize}`, `GET /api/decklink` den Zustand des DeckLink-Helfers `{available, helper, devices, error}`, `GET /api/aja` den des AJA-Helfers (gleiche Form, Geräte mit `inputs`, `signals`, `busy`; Quelle `aja:<n>`, `pixel=8`, `input=sdi1|hdmi1…`), `GET /api/ndi` die NDI-Quellen `{available, runtime, version, sources:[{name,url}], error}`; eine NDI-Quelle heißt `ndi:<Name>`. `GET /api/folders` listet die freigegebenen Watch-Ordner `[{name,url}]` (`folder:<Name>`, freigegeben mit `--watch-dir`).

## Helfer-Protokoll (native Aufnahme-Helfer → Bridge)

Geräte ohne freien ffmpeg-Weg (DeckLink, AJA, NDI) laufen über einen eigenen Helfer-Prozess, den die Bridge startet. Er schreibt auf stdout Datensätze:

| Offset | Typ | Inhalt |
|---|---|---|
| 0 | 4 × ASCII | Kennung `INFO`, `FRAM`, `STAT`, `ERR ` |
| 4 | uint32 LE | Länge n der Nutzlast |
| 8 | n Byte | Nutzlast |

- `INFO` (JSON, vor dem ersten Bild und bei jedem Formatwechsel): `{"width":1920,"height":1080,"fpsNum":50,"fpsDen":1,"pixel":"v210","matrix":"bt709","range":"tv","transfer":"unknown","primaries":"unknown","name":"1080i50","timecode":"10:00:00:00"}`. Optional `sourceWidth`/`sourceHeight`: Größe des Signals, wenn der Helfer das Bild schon verkleinert hat (NDI `--width`). Optional `interlaced` (beide Halbbilder verwoben in einem Bild) und `fieldOrder` `"tff"`/`"bff"` (DeckLink: `GetFieldDominance`); ohne `fieldOrder` nimmt die Bridge bei 480/486 Zeilen unteres, sonst oberes Halbbild zuerst an.
- `FRAM`: ein Bild im Format `pixel`, Zeilen ohne weiteres Padding. `pixel` ∈ `v210` (48 Pixel je 128 Byte), `uyvy422`, `p216le`, `rgb48le`, `yuv444p16le` (Ebenen Y, Cb, Cr; ST 2110-20 4:4:4), `bgra`, `bgr0`, `rgba`, `rgb0`, `nv12`, `yuv420p`.
- `STAT` (JSON `{"message":"…","code":"…"}`): Zustand, z. B. „no input signal“ (`code` optional, siehe oben). `code` `ndi.stats` mit `params` `{fps, received, ndiDropped, skipped, queue, connections}` (je Sekunde) wertet die Bridge als Zähler aus.
- Windows-Bildschirmaufnahme (`lz-wincap`, #204): Ein HDR-Display kommt als `rgb48le` mit `transfer` `smpte2084`, `primaries` `bt709`, `range` `pc` (scRGB 1,0 = 80 cd/m², in linearem Licht gemittelt, dann PQ-kodiert); `INFO` trägt zusätzlich `colorSpace` (`scrgb`, `hdr10`, `sdr-srgb`), `maxNits`, `minNits` des Displays. Ein SDR-Display kommt als `bgra`, `transfer` `iec61966-2-1`. `STAT` mit `code` `wincap.stats` (`params` `{fps, changes}`) geht ohne Text als `stats.helper` weiter.
- `ERR `: Fehler als JSON `{"message":"…","code":"…","params":{…}}` oder als reiner Text; der Helfer beendet sich danach.
- `TIME` (JSON `{"tc":"10:00:00:00","df":false}`, optional, je Bild vor `FRAM`): Timecode der Quelle (DeckLink: RP 188). Die Bridge schickt ihn als `{"type":"tc","tc":…,"kind":"decklink","fps":…,"df":…}` weiter.
- `VANC` (JSON `{"packets":[{"did":65,"sdid":1,"line":10,"stream":0,"data":"89e92001"}]}`, optional, DeckLink): SDI-Zusatzpakete des Bildes, `data` = Nutzdatenwörter (untere 8 Bit) in Hex; gesendet, wenn sich die Menge ändert, höchstens 4-mal pro Sekunde. Die Bridge schickt sie als `{"type":"vanc","packets":[…]}` weiter; der Browser liest sie aus (`src/vanc.ts`, #160).
- `ANCF` (JSON `{"pts":1920,"packets":[…]}`, optional, jedes Bild, DeckLink/AJA): die Untertitel-, Timecode- und Signalisierungspakete des Bildes (DID/SDID 61h/01h CDP, 61h/02h 608, 60h/60h ATC, 41h/07h SCTE 104, 41h/08h ST 2031, 43h/02h OP-47) im Aufbau von `VANC`, `pts` = Stream-Zeit des Bildes in 1/48000 s (dieselbe Uhr wie `FPTS`/`AUDI`, `null` wenn unbekannt). Die Bridge schickt es als `{"type":"anc","pts":<s>,"packets":[…]}` weiter; der Browser lässt 608/708-Decoder, SCTE-104-Zusammensetzen, Videotext und Ancillary-Sync darauf laufen (`src/ancStream.ts`, #235). Ein ST-2110-40-Fluss schickt dieselbe Nachricht je RTP-Bild (`pts` null, `rtp` {ts, field}).
- `VBIL` (binär, optional, nur SD): int64 LE Stream-Zeit (1/48000 s), dann je VBI-Zeile uint16 LE Zeilennummer, uint16 LE Anzahl Abtastwerte, 8-Bit-Luma (625: Zeilen 6–22/318–335, 525: 10–21/272–284). Die Bridge lässt flache Zeilen (Hub < 40) weg und schickt den Rest als `{"type":"vbi","pts":<s>,"lines":[{"line":7,"data":"<base64>"}]}`; der Browser liest daraus Videotext nach OP-42 (`src/vbi.ts`, #235).
- `FPTS` (int64 LE, optional, vor `FRAM`): Stream-Zeit des Bildes in 1/48000 s (DeckLink `GetStreamTime`).
- `AUDI` (optional, DeckLink mit `--audio n`): int64 LE Zeit des ersten Samples in 1/48000 s (Paketzeit, dieselbe Uhr wie `FPTS`), dann verschachtelte 32-bit-Ganzzahl-Samples. Rate und Kanäle stehen in `INFO` `"audio":{"sampleRate":48000,"channels":16,"format":"s32le"}`. Fragt der Client mit `audio=1`, antwortet die Bridge in Protokoll 2: `FPTS` wird zur PTS im `LZV1`-Kopf, `AUDI` zu f32-`LZA1`-Paketen à 20 ms, ein Sprung der Paketzeit zu einem Sprung im Sample-Index (Lücke), und `apts`-Anker kommen mit dem ersten Paket, nach einer Lücke und alle 5 s.

Bei Helfer-Quellen enthält `stats` zusätzlich `phase`: Lage der Bild-Ankunft im SMPTE-ST-2059-1-Raster `{periodMs, meanMs, sdMs, driftPpm, n, spanS, ref:"system"|"ptp"}` (server/phase.mjs). `GET /api/decklink/reference?index=n` liefert den Referenz-/Genlock-Status der Karte (`lz-decklink --reference n`, docs/research/genlock.md).

`--list` gibt stattdessen eine JSON-Zeile `{"ok":true,"devices":[…]}` bzw. `{"ok":false,"error":"…"}` aus. Die Bridge leitet die Bilder durch ffmpeg (`-f v210` bzw. `-f rawvideo -pix_fmt …` von stdin) und dieselbe Skalierung wie bei Streams; Richtung Browser gilt Protokoll 1. Zum Testen ohne Hardware: `test/fixtures/fake-helper.mjs`.

`pixel` `jpegxs` (ST 2110-22, `server/st2110/jpegxs.mjs`): jedes `FRAM` ist ein JPEG-XS-Codestream wechselnder Größe; die Bridge dekodiert ihn mit `-f jpegxs_pipe` (ffmpeg mit libsvtjpegxs, nur im optionalen Bau `LZS_FFMPEG_JPEGXS=1`; ohne ihn meldet die Bridge `st2110.noJpegxsDecoder`).

### ST-2110-Empfangshelfer (`lz-st2110rx` → Bridge, Linux)

Unter Linux startet der ST-2110-Empfänger (`server/st2110/receiver.mjs`) `helpers/bin/lz-st2110rx`, wenn er da ist (`server/st2110/rxhelper.mjs`; `LZS_ST2110_RX=node` erzwingt Nodes Sockets, `=helper` macht einen scheiternden Helfer zum Fehler statt zum Rückfall). Der Helfer empfängt die Beine eines Flows (`--leg gruppe:port[:quelle]`, bis zu zwei für ST 2022-7, `--iface <IPv4>`) und reicht jedes RTP-Paket mit seinem Empfangszeitstempel weiter; die Bilder setzt weiter Node zusammen. Datensätze, gleiche Rahmung wie oben:

- `RXHI` (JSON, einmal): `{"version","path":"sockets"|"xdp","timestamps":"hardware"|"software","ifname","hw":{"wanted","ok","phc","reason"},"xdp":{"built","active","zerocopy","queues","reason"},"legs":[{"group","port","source"?}]}`.
- `PKTS` (binär): Pakete hintereinander, je 16 Byte Kopf plus UDP-Nutzlast (das RTP-Paket):

| Versatz | Typ | Inhalt |
|---|---|---|
| 0 | int64 LE | Empfangszeit in ns seit 1970-01-01 in der Uhr der Art unten |
| 8 | uint16 LE | Länge n der Nutzlast |
| 10 | uint8 | Bein (0, 1) |
| 11 | uint8 | Bits 0–1 Art: 0 Userspace (`CLOCK_REALTIME` beim Stapel, AF_XDP), 1 Software-Stempel des Kernels (`CLOCK_REALTIME`, UTC), 2 Hardware-Stempel der Netzwerkkarte (ihre PTP-Hardware-Uhr, TAI, wenn ptp4l sie regelt); Bit 7 TOS gültig, Bit 6 TTL gültig |
| 12 | uint8 | IP-TOS (DSCP = TOS >> 2) |
| 13 | uint8 | IP-TTL |
| 14 | uint16 | 0 |
| 16 | n Byte | UDP-Nutzlast |

- `RXST` (JSON, einmal je Sekunde): `{"packets","bytes","kernelDrops","truncated","hardware","software","user"}` – Summen; `kernelDrops` aus `SO_RXQ_OVFL` (Überläufe des Socket-Puffers).
- `ERR ` (JSON `{"message","code"}`): fatal, der Helfer endet; vor `RXHI` fällt der Empfänger auf Node zurück.

Der Empfänger rechnet die Stempel in seine TAI-Zeitbasis um (Software: + TAI − UTC; Hardware: unverändert, wenn die PHC höchstens 1 s von der TAI des Systems abweicht, sonst wird der Versatz einmal gemessen und abgezogen, `phcSynced: false`). `st2110.stats` trägt dann `rx` (`path`, `timestamps`, `stamp`, `hw`, `xdp`, `kernelDrops`, `dscp`, `ttl`) sowie `timing.timestamps`/`dscp`/`ttl` vom Helfer. Einzelheiten: `helpers/st2110rx/README.md`.

## Timecode (optional)

`info` kann `timecode` (Start-Timecode des Containers, ffprobe-Tag, z. B. MOV tmcd), `startTime` (s), `frameRate` (`"30000/1001"`) und `sourceFps` enthalten. Die Bridge hängt `showinfo=checksum=0` vor den Skalierer und liest daraus je Quellbild `pts_time` und die Seitendaten „GOP timecode“ (MPEG-2) bzw. „SMPTE 12-1 timecode“ (SEI). Der Client rechnet den aktuellen Timecode als `tc + (pts − tcPts) × fps`, ohne Seitendaten als `timecode + (pts − startTime) × fps`. Abschalten mit `&tc=0`. Hosts, die kein `tc` senden, bleiben kompatibel.

## Uhr: `/clock`

WebSocket nur von 127.0.0.1, für die UI gleicher Herkunft oder eine vom Nutzer freigegebene Web-Herkunft (`GET /allow?origin=…` zeigt die Freigabe-Seite der Bridge; `GET /api/clock-access` sagt einer Seite, ob sie freigegeben ist; Datei `allowed-origins.json` im Konfigurationsordner, CLI `--allow-origin`, `--config-dir`, `LZS_CONFIG_DIR`). Server → Client 4 Hz `{"type":"ptp", state, domain, gm, rates, offsetNs, meanPathDelayNs, pathDelayIncluded, sm, history, ifaces, rtp}`; Client → Server `{"type":"config","iface":"","delayReq":false}` und `{"type":"rtp","group":"239.1.1.1","port":5004,"rateNum":25,"rateDen":1}` bzw. `{"type":"rtp","off":true}`. Siehe `server/ptp.mjs` und `docs/research/clock-ptp.md`.

## H.264-Übertragung (`codec=h264`)

Für entfernte Bridges mit wenig Bandbreite: `/stream?url=…&codec=h264` (erzwingt Protokoll 2). Die Bridge skaliert wie oben, bleibt aber in Y′CbCr (Matrix der Quelle, schmaler Bereich, 4:2:0) und kodiert mit libx264 (`ultrafast`, `zerolatency`, keine B-Frames, GOP 2 s) in FLV auf der Pipe; `server/flv.mjs` zerlegt das in Access Units.

- `info` bekommt `"transport":"h264"`, `depth` ist immer 8. `format=yuv` wird ignoriert, PTS und `apts`-Anker entfallen (kein A/V-Versatz).
- Text `{"type":"video","codec":"avc1.42c01f","format":"annexb"}` vor dem ersten Bild (Codec-String nach RFC 6381 aus dem AVCDecoderConfigurationRecord).
- Binär mit dem 16-Byte-Kopf: `LZHK` (Keyframe, SPS/PPS vorangestellt) oder `LZHD` (abhängiges Bild), uint32 Bildnummer, float64 Bridge-Uhr in ms; danach eine Access Unit im Annex-B-Format (Startcodes).
- Kommt der Browser nicht hinterher, verwirft die Bridge bis zum nächsten Keyframe.
- Der Browser dekodiert mit WebCodecs im Worker (`src/frameWorker.ts`) und wandelt Y′CbCr selbst mit `decodeMatrix` in R′G′B′ (`src/yuv.ts`), nicht über ein Canvas mit Farbmanagement. Ergebnis: 8 bit, verlustbehaftet – für exakte Messungen `roh` verwenden.

## Datei-Transport (`file:<Name>`)

Eine von der App freigegebene Datei (`file:<Name>`, `server/media.mjs`) wird von der Seite abgespielt, angehalten und bildweise bewegt (`server/clip.mjs`). `info` trägt dann `"clip":{"duration":12.5,"fps":25,"loop":true}` – `duration` 0 heißt: Länge unbekannt.

- Client → Server: `{"type":"clip","op":"play"|"pause"|"seek"|"step"|"rate"|"loop","pos":<s>,"frames":<n>,"rate":<x>,"loop":<bool>}`. `pos` ist eine Position in Sekunden (optional: der Abspielkopf, wo er steht), `frames` der Schritt von `step` (negativ = zurück), `rate` 0,1 … 16.
- Server → Client: `{"type":"clip","state":"playing"|"paused","pos":<s>,"duration":<s>,"fps":<n>,"rate":<x>,"loop":<bool>}` bei jedem Befehl, am Ende der Datei und einmal pro Sekunde mit der Statistik; dazwischen führt der Client den Abspielkopf selbst weiter.

Jeder Befehl startet ein neues ffmpeg: spielend `-ss <pos> -readrate <rate>`, angehalten `-ss <pos>` mit `-frames:v 1`, so geht genau ein Bild hinaus und bleibt in den Scopes stehen. Befehle, die während eines Anlaufs eintreffen, fallen zusammen. Rückwärts spielt die Seite selbst (wiederholtes `step`) – ffmpeg decodiert nur vorwärts. Am Ende der Datei bleibt die Verbindung offen: mit `loop` läuft sie von vorn, sonst steht sie auf dem letzten Bild.

## ST-2110-Quellen (`st2110:?…`, `st2110:<Eingang>`)

Benannte Netz-Eingänge (#228, #240, `server/st2110/inputs.mjs`): `st2110:net1`, `st2110:net2` (Bild: ST 2110-20 Y′CbCr 4:2:2 → `v210`, 4:4:4 → `yuv444p16le`, RGB → `rgb48le` voller Bereich; ST 2022-6 → `v210`), `st2110:aud1` (Ton) und `st2110:anc1` (Zusatzdaten). Jeder bekommt sein SDP über die HTTP-API oder eine NMOS-IS-05-Aktivierung; ein neues SDP schaltet die laufende Quelle ohne neue Verbindung um. Bild-Eingänge laufen über das Helfer-Protokoll oben und schicken einmal je Sekunde `stats.st2110 = { flows: [flow] }`, dieselbe Form wie die Ton-/ANC-Flows unten (`essence` `video20`/`sdi226`, `timing`, `dup` für ST 2022-7, `video: {frames, broken, srd, trsErrors, crcErrors}`).

Nur Ton (`width` 0, Protokoll 2): `info.audio` wie sonst, dazu `channelOrder` (Gruppen nach ST 2110-30 `channel-order`), `info.st2110` nennt die Flows. ANC kommt als `{"type":"vanc","packets":[…],"rtp":{ts,field,lagMs?,gridTicks?,ref?}}`, Zähler und ST-2022-7-Auswertung in `stats.st2110`. Ein auf allen Wegen verlorenes Paket ist ein Sprung im Probenindex.

- Client → Server: `{"type":"pcap","cmd":"snapshot","seconds":5,"mb":50}`, `{"type":"pcap","cmd":"ring","mode":"on"|"off","seconds":60,"mb":200}`, `{"type":"pcap","cmd":"save"}`.
- Server → Client: `{"type":"pcap","state":"capturing"|"saved"|"ring"|"error","file"?,"packets"?,"bytes"?,"ring"?}`; die Datei holt `GET /api/st2110/file?name=` (docs/control-api.de.md).

Jeder Flow trägt `timing` (#229, `server/st2110/timing.mjs`): `timestamps` (`"software"` oder `"hardware"`), `packets`, `lost`, `reordered`, `duplicates`, `iatUs`, `packetRate`, `bitRate`, `burstiness` (je `{mean,min,max,n}`), `jitterMs` (RFC 3550) und `history` (letzte 60 s, ein Eintrag je Sekunde: `packets`, `bits`, `lost`, `iatMaxUs`, `burst`, `jitterMs`, `iat` = 16 Abstandsklassen: < 1 µs, dann 2^(k−1) … 2^k µs, die letzte ab 16 ms). Bild-Flows haben dazu die ST-2110-21-Werte (`npackets`, `model {cmax, vrxFull, troffsetUs, trsNs}`, `cinst`, `vrx`, `latePackets`, `rtpOffsetUs`, `firstPacketMarginUs`, `pathDelayUs`, `verdict {cinst, vrx}`). Das Panel *Paket-Timing* (`ipnet`) zeigt sie.

### ST-2110-Pakete mit Empfangszeitstempel (für einen Capture-Helfer)

Node kann vom Kernel keine Zeitstempel der Netzwerkkarte anfordern (`SO_TIMESTAMPING`). Alle Zeiten oben sind darum Software-Empfangszeiten, außer ein eigener Capture-Helfer (Linux, Kernel-Bypass oder `SO_TIMESTAMPING`) reicht sie herein. Zwei Wege:

1. **Der Helfer empfängt und baut selbst zusammen** und spricht das Helfer-Protokoll oben (`INFO`, `FRAM`, `STAT`). Seine `STAT`-Sätze mit `code` `st2110.stats` tragen `params` in der Form von `Receiver.status()` aus `server/st2110/receiver.mjs` (`frames`, `broken`, `packets`, `timing`, `flow`); mit `timing.timestamps: "hardware"` zeigen Bridge und Oberfläche die Werte als Hardware-Zeitstempel.
2. **Der Helfer nimmt nur auf** und leitet die Datagramme in `node server/st2110/receiver.mjs --sdp-file <f> --ingest stdin`, der dann keinen Socket öffnet. Sätze auf stdin haben denselben 8-Byte-Kopf (Tag, uint32 LE Länge) mit dem Tag `PKT ` und dem Inhalt:

| Offset | Typ | Inhalt |
|---|---|---|
| 0 | uint8 | Weg: 0 = primär, 1 = zweiter Weg nach ST 2022-7 |
| 1 | uint8 | Flags: Bit 0 = Hardware-Zeitstempel (Netzwerkkarte) |
| 2 | 2 Byte | reserviert, 0 |
| 4 | uint32 LE | Empfangszeit, TAI-Sekunden seit der SMPTE/PTP-Epoche (1970-01-01 TAI) |
| 8 | uint32 LE | Nanosekunden |
| 12 | n Byte | die UDP-Nutzlast (RTP-Kopf und Nutzlast) |

Im Prozess ist derselbe Einstieg `Receiver.ingest(leg, datagram, tSec, 'hardware')` (`tSec` relativ zu `clock.epochSec`). Referenz und Test: `pktRecord()` / `parsePktRecord()` in `server/st2110/receiver.mjs`, `test/st2110-kern.test.ts`.

Der eingebaute Linux-Helfer `lz-st2110rx` (Abschnitt *ST-2110-Empfangshelfer* oben) ist ein dritter Weg: `receiver.mjs` startet ihn selbst, liest seine gebündelten `PKTS`-Datensätze (mit DSCP/TTL und der Art des Stempels je Paket) und gibt sie über dasselbe `Receiver.ingest()` weiter.

## iOS-App: RTSP direkt (Loopback)

Die iPhone/iPad-App bedient dasselbe Protokoll für `rtsp://`-Quellen selbst (#90, `ios/LzRtsp/Sources/LzRtsp/FrameServer.swift`): `ws://127.0.0.1:<port>/rtsp?token=…&url=rtsp://…&transport=tcp|udp&width=…&wc=h264,hevc`, nur Loopback, mit Zufalls-Token je App-Start, ohne Zugangsdaten in der URL (Schlüsselbund). Protokoll 2 ohne Ton. Steht der Codec des Streams in `wc` (was WebCodecs der WebView dekodiert) und ist er 8 bit: `info` mit `"transport":"h264"|"hevc"`, dann `video` und `LZHK`/`LZHD` wie oben (HEVC: Codec-String `hvc1.…`, ISO/IEC 14496-15 Anhang E). Sonst dekodiert VideoToolbox in der App, und es kommen `LZV1`-Bilder R′G′B′A 8 bit in `width`. `info.direct` ist `"webcodecs"` oder `"videotoolbox"`; `stats` trägt `rtp` wie beim eigenen RTP-Empfang der Bridge.

## Latenz-Stempel

`scripts/latency-source.mjs` schreibt Uhrzeit (ms, mod 2³²) und Bildzähler als Schwarz-Weiß-Blöcke in die obersten zwei Zeilen des Bildes (Aufbau in `server/stamp.mjs`). Die App liest sie in jedem Bild und zeigt im Panel Messwerte: Stempel → Anzeige, bei H.264 zusätzlich Quelle → Bridge und Bridge → App (Bridge-Uhr im Kopf von `LZHK`/`LZHD`; im rohen Weg trägt der `LZV1`-Kopf die PTS, dort gibt es keine Aufteilung). Alle Werte setzen dieselbe Uhr voraus (ein Rechner oder NTP); die Verzögerung des Monitors ist nicht enthalten.

## Lokale Geräte

Die Bridge liest Capture- und Audiogeräte dieses Rechners über ffmpeg (Liste: `GET /api/devices` → `[{name, url, kind: "video"|"audio"}]`):

- `device:avfoundation|dshow|v4l2:<Videogerät>` – Bild; mit `#audio=<Audiogerät>` zusätzlich der Ton im selben ffmpeg-Prozess (macOS `"<Video>:<Audio>"`, Windows `video=…:audio=…`, Linux zweiter Eingang ALSA, z. B. `#audio=hw:1,0`).
- `audio:avfoundation|dshow|alsa:<Audiogerät>` – nur Ton, mit allen Kanälen, die der Treiber liefert. `#ch=<n>` fordert bei DirectShow/ALSA `n` Kanäle an.

Namen gehen als ein Argument an ffmpeg, nie über eine Shell. Bei AVFoundation darf kein `:` im Namen stehen (Trennzeichen zwischen Bild und Ton). Geprüft auf macOS mit Kamera und Mikrofon eines MacBook; DirectShow, ALSA, Mehrkanal-Interfaces und Dante Virtual Soundcard sind ungeprüft.
