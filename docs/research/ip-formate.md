# Komprimierte IP-Formate: JPEG XS, IPMX, ProRes, IP10 (#233)

Stand 25.11.2026, JPEG XS/IPMX ergänzt 01.12.2026. Frage aus dem VB440-Vergleich (#225): Welche komprimierten IP-Formate kann lz-scopes dekodieren?

## Was die Bridge heute meldet

`/api/health` enthält je ffmpeg `formats` (aus `ffmpeg -decoders` und `-demuxers`, `server/ffmpeg.mjs` `BROADCAST_FORMATS`). Die Einstellungen zeigen das unter *Bridge* als „liest … · nicht …“. Geprüft mit dem mitgelieferten Build `ffmpeg-9.0.2-lzs2` (darwin-arm64):

| Format | Decoder im Build | Weg in lz-scopes |
|---|---|---|
| Apple ProRes (422, 4444, RAW) | `prores`, `prores_raw` | Datei, MXF, MOV; MPEG-TS/RTP nur, wenn ffmpeg den Strom erkennt |
| JPEG 2000 (z. B. VSF TR-01 im TS) | `jpeg2000` | Datei, MPEG-TS |
| DNxHD/HR | `dnxhd` | Datei |
| JPEG XS | **nein** im Standardbau; nur im optionalen Bau mit `LZS_FFMPEG_JPEGXS=1` (libsvtjpegxs) | `jpegxs_pipe`, MPEG-TS (TR-07), ST 2110-22 über den eigenen Depacketizer |
| SMPTE 302M (PCM im TS) | `s302m` | MPEG-TS |
| Dolby E | `dolby_e` + Demuxer `s337m` | siehe `ton-sendeniveau.md` |
| AC-3 / E-AC-3 | `ac3`, `eac3` | dekodiert ffmpeg direkt; Atmos-Objekte (JOC) nicht |
| SDP/RTP | Demuxer `sdp`, `rtp` | ST 2110-30 heute; -20/-22 siehe unten |

## JPEG XS

**Decoder – nur optional:** `scripts/ffmpeg-build/build.sh` baut SVT-JPEG-XS 0.10.0 nur mit `LZS_FFMPEG_JPEGXS=1` mit (`--enable-libsvtjpegxs`, Revision mit Endung `jxs`; ffmpeg 9.0 verlangt `SvtJpegxs >= 0.10.0`). Der Standard- und Releasebau bleibt `lzs2` ohne JPEG XS, solange die Patentfrage unten offen ist. `ffmpeg-build.yml` hat dafür den Eingang `jpegxs` (Testbau aller fünf Ziele, `test/jpegxs.test.ts` mit `LZS_JPEGXS_REQUIRED=1`, wird nie veröffentlicht). Lizenz BSD-2-Clause-Patent, auf x86 dazu Googles cpuinfo (BSD-2-Clause); Texte in `licenses/ffmpeg/`, Einordnung in `ffmpeg-lizenz.md`. Ohne Decoder erkennt die Bridge -22-Flüsse trotzdem (SDP, Depacketizer, Paket-Timing) und meldet beim Öffnen „JPEG XS empfangen, aber der Decoder ist nicht in diesem ffmpeg-Bau“ (`st2110.noJpegxsDecoder`); `/api/health` zeigt JPEG XS als „nicht lesbar“.

**ST 2110-22 (RFC 9134):** `server/st2110/jpegxs.mjs`, eigener Depacketizer – ffmpegs `rtpdec` kennt `jxsv` nicht (im Quelltext von 9.0.2 nachgesehen).
- SDP: `a=rtpmap:<pt> jxsv/90000` mit `packetmode`, `transmode`, `width`, `height`, `exactframerate`, `sampling`, `depth`, `colorimetry`, `TCS`, `RANGE`, `TP` (RFC 9134 §6, ST 2110-22). Ein Netz-Eingang mit einem solchen SDP öffnet den Depacketizer statt der 2110-20-Annahme (`receiver.mjs`).
- Nutzlastkopf (RFC 9134 §4.3): T, K, L, I, F-, SEP- und P-Zähler. Codestream-Modus (K=0): P zählt die Pakete, SEP erweitert ihn über 2048. Slice-Modus (K=1): SEP = Slice, P = Paket im Slice. Beide werden nach (SEP, P) sortiert, also auch `transmode=0` (Pakete außer der Reihe).
- Ein Codestream endet mit dem Marker-Bit (Bild bzw. Halbbild). Fehlt ein Paket (RTP-Sequenz), fehlt SOC `FF10`/EOC `FF11` oder kommt ein neuer Zeitstempel vor dem Marker, wird der Codestream verworfen und als `broken` gezählt.
- Weg zur Anzeige: jeder Codestream geht als `FRAM` mit `pixel: "jpegxs"` an die Bridge, die ihn mit `-f jpegxs_pipe` an ffmpeg gibt (libsvtjpegxs). Paket-Timing wie bei Ton/ANC (`FlowStats`); die 2110-21-Modelle für -22 (CBR, `TP`) sind nicht eingebaut.
- Geprüft mit erzeugten Paketen (Reihenfolge, Durchmischung, >2048 Pakete, Verlust, Halbbilder). Das Dekodieren des zurückgewonnenen Codestreams (bitgleich zum Original) prüft der Test nur mit dem optionalen Bau. **Nicht geprüft:** ein echter -22-Sender (Slice-Modus nur mit erzeugten Paketen), 4:4:4/RGB-Profile, Halbbild-Zusammenführung bei 1080i (die Bridge bekommt bei Zeilensprung je Halbbild einen Codestream).

**VSF TR-07 (JPEG XS im MPEG-TS):** ffmpegs `mpegts`-Demuxer ordnet `stream_type` 0x32 JPEG XS zu, liest den JPEG-XS-Video-Deskriptor (Erweiterungsdeskriptor 0x3F, Tag 0x14: Größe, Bildrate, Zeilensprung, Farbe) und entfernt den `jxes`-Kopf vor jedem Codestream in PES auf `private_stream_1` (im Quelltext von libavformat/mpegts.c 9.0.2 gelesen). `test/jpegxs.test.ts` schreibt dazu eine eigene TS-Datei (`test/tr07.ts`) und prüft ffprobe-Erkennung und bitgleiches Dekodieren – **dieser Teil läuft nur mit dem optionalen Bau** (ein echter Codestream braucht den Encoder) und ist bis zu einem solchen Lauf ungeprüft. Ein TR-07-Strom ginge dann über den normalen Stream-Weg (`udp://`, `srt://`). Ein Muxer für JPEG XS im TS fehlt in ffmpeg; Material von einem echten TR-07-Encoder gibt es nicht.

**Patente:** Die Patentlizenz von BSD-2-Clause-Patent deckt nur Patente der Beitragenden (Intel) an ihrem eigenen Code. Für JPEG XS gibt es einen Patentpool [Wissen, nicht nachgesehen]; ob ein reiner Decoder in einem Messwerkzeug dort lizenzpflichtig ist, ist ungeklärt – **Lars entscheidet, bevor JPEG XS in den Releasebau kommt** (siehe `ffmpeg-lizenz.md`).

## IPMX (VSF TR-10) – Grundannahme

IPMX ist kein eigener Codec, sondern ein Profil über bekannte Bausteine [Wissen, TR-10-Dokumente nicht geöffnet]: Video als ST 2110-20 (unkomprimiert) oder ST 2110-22 mit JPEG XS, Ton ST 2110-30, Zusatzdaten ST 2110-40, Verwaltung über NMOS IS-04/IS-05 (plus IS-11 für EDID/Formate), dazu **asynchrone Quellen ohne PTP** (Medientakt aus RTCP-Sender-Reports) und Inhaltsschutz über HDCP (PEP).

lz-scopes geht davon aus: **Ein IPMX-Videofluss ist für den Empfänger ein 2110-20- oder 2110-22-Fluss.** Die Annahme setzt Pakete nach RTP-Zeitstempel und Marker zusammen und braucht dafür kein PTP; ein asynchroner IPMX-Sender wird also empfangen. Die 2110-21-Auswertung (RTP-Offset, VRX, CINST gegen das Bildraster) setzt dagegen eine PTP-gerastete Quelle voraus und ist bei asynchronen Sendern ohne Aussage. RTCP-Sender-Reports wertet die Bridge nicht aus. NMOS IS-04/IS-05 kann der Knoten (`nmos.mjs`), IS-11 nicht. Nicht geprüft: jedes echte IPMX-Gerät.

## Begründet nicht machbar

- **HDCP / PEP (IPMX-Inhaltsschutz):** HDCP-2.x-Schlüssel und -Spezifikation gibt es nur mit Lizenzvertrag der Digital Content Protection LLC. Deren Regeln verlangen außerdem, dass entschlüsselte Bilder nur über geschützte Wege ausgegeben werden; ein Messwerkzeug, das Pixel offen weiterverarbeitet und im Browser zeigt, kann das nicht erfüllen [Wissen]. Geschützte Flüsse bleiben für lz-scopes verschlüsselt und damit unlesbar; erkennbar sind sie nur an Paketzahl und Timing.
- **Blackmagic IP10:** Blackmagics eigenes Format der IP-Konverter; keine öffentliche Spezifikation, kein Decoder in ffmpeg, ohne Spezifikation kein eigener Depacketizer. Die Geräte sprechen auch ST 2110-20/-30 – darüber gehen sie in lz-scopes.
- **ProRes über IP:** Es gibt kein genormtes RTP-Nutzlastformat für ProRes (weder SMPTE noch IETF) und keinen `stream_type` für ProRes im MPEG-TS; ffmpeg 9.0.2 kennt ProRes weder im `mpegts`-Demuxer noch -Muxer (Quelltext durchsucht). Eine herstellereigene Kapselung (wie beim VB440) wäre nur mit deren Unterlagen nachbaubar. ProRes in Dateien, MOV und MXF dekodiert ffmpeg wie bisher.

## Was in Lars' Anlagen vorkommt

Nicht erhoben – offene Frage an Lars. Bevor JPEG XS gebaut wird, sollte feststehen, ob ein Gerät in den Anlagen ihn überhaupt sendet.
