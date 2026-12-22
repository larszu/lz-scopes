[Deutsch](frame-protocol.de.md) | **English**

# LZ Scopes – frame protocol

A WebSocket delivers uncompressed frames to the browser. This repo's bridge speaks it (`/stream?url=…`), and any host can implement it, for example lz-camera-bridge under `/scope/<n>`. On the browser side, `Source.connectFrames(wsUrl)` connects.

| Direction | Type | Content |
|---|---|---|
| Server → client | Text | `{"type":"info","width":960,"height":540,"depth":8\|16,"fps":25,"sourceWidth":1920,"sourceHeight":1080,"codec":"h264","transfer":"smpte2084","primaries":"bt2020","matrix":"bt2020nc","range":"tv","decodeMatrix":"bt2020"}` before the first frame |
| Server → client | Binary | one frame: `width × height × 4` samples R, G, B, A, row by row from the top; `depth` 8 → Uint8, 16 → Uint16 LE |
| Server → client | Text | `{"type":"stats","sent":n,"dropped":n}` (optional, 1 Hz) |
| Server → client | Text | `{"type":"tc","tc":"10:00:07:05","tcPts":7.2,"pts":7.4,"first":0.96,"kind":"gop"\|"s12m"}` (optional, at most 25/s): last timecode from the frame side data and the PTS of the newest decoded frame; Resolve: `{"type":"tc","tc":…,"kind":"resolve","fps":25,"df":false}` before every frame |
| Server → client | Text | `{"type":"signal","frame":12,"yMin":16,"yAvg":120.5,"yMax":235,"satAvg":31,"tout":0.0001,"vrep":0,"brng":0.004}` (optional, at most 4/s, `&signal=1`): QC metrics of ffmpeg's `signalstats` on the full Y′CbCr picture before the scaler – temporal outliers, vertical line repetition and the share outside 16–235 (#202, `server/signalstats.mjs`). Costs about 6 ms per 1080p frame in the bridge. |
| Server → client | Text | Resolve only: `{"type":"resolve","state":"playing"\|"paused","played":true,"project":"…"}` – the timeline started playing (the scripting API blocks, no stills until the pause) or paused again; `played` false = it was only a slow export (#88, `server/resolveWatch.mjs`) |
| Server → client | Text | `{"type":"error"\|"end","message":"…","code":"…","params":{…}}`, then the server closes. `message` is English; the interface translates `code`/`params` (optional, `server/messages.mjs`) as `bridge.<code>` and shows unknown codes with `message`. `stats` can carry `message`/`code`/`params` in the same way. |

Values are full-range R′G′B′ (0 = 0 %, maximum = 100 %). The transfer function is left unchanged; PQ and HLG arrive as code values. `transfer`, `matrix` and `primaries` follow the ffprobe names; if they are missing, the client assumes SDR and BT.709 for HD or BT.601 for SD.

ffmpeg command that produces the format (see `server/index.mjs`):

```
ffmpeg -rtsp_transport tcp -i <url> -an -map 0:v:0 \
  -vf scale=960:540:flags=area:in_color_matrix=bt709:in_range=limited \
  -pix_fmt rgba -f rawvideo pipe:1          # rgba64le for 16 bit
```

Always set `in_color_matrix` explicitly, otherwise swscale converts untagged HD streams with BT.601. If the browser cannot keep up, drop frames instead of buffering them (`ws.bufferedAmount`).

## Whole frames, interlace

Every binary message contains exactly one complete frame (bridge: `server/frames.mjs`, test `test/frames.test.ts`). Parts of two frames in one message do not occur; the client replaces the picture only as a whole. For interlaced sources (ffprobe `field_order` tt/bb/tb/bt, or `interlaced` from the DeckLink/NDI helper) a frame contains both fields woven together; the bridge scales field by field (`scale=…:interl=1`) so the fields are not mixed vertically, and reports `"interlaced": true` in `info`. Per source (#219, `server/interlace.mjs`) the query parameter `field=auto|progressive|tff|bff` forces the field order (`progressive` = treat as progressive) and `deint=1` de-interlaces with `bwdif=mode=send_frame` on the full picture before the scaler (one progressive picture per frame, no `interl`). `info` then also carries `"fields": "tff"|"bff"` (field first in time), `"sourceFields"` (what the source reports), `"fieldsForced": true` (set on the card) and `"deinterlaced": true`.

## Unclipped Y′CbCr (`format=yuv`)

Opt-in via `/stream?url=…&format=yuv` (sets `depth` to 16). The bridge then does not convert to R′G′B′ but scales Y′CbCr 4:4:4 without range or matrix conversion. Codes below black and above white (sub-black, super-white, BT.2111 −7 %/109 %) arrive unchanged; the client converts to R′G′B′ (shader) without clipping.

`info` gets three fields:

```json
{"type":"info", "...":"as above", "depth":16, "format":"yuv", "yuvRange":"limited"|"full", "bits":10}
```

- Every pixel: 4 × Uint16 LE in the order **A, Y′, Cb, Cr** (ffmpeg `ayuv64le`), A = 65535.
- n-bit codes left-aligned: value · 2^(16−n), in both ranges (checked with ffmpeg 9.0.1: 10 bit 943 → 60352, 8 bit full 255 → 65280). `bits` is n of the source, from `pix_fmt`.
- Narrow: Y′ = (D − 4096)/56064, Cb/Cr = (D − 32768)/57344. Full: Y′ = D/((2^n − 1)·2^(16−n)), Cb/Cr = (D − 2^(n−1)·2^(16−n))/((2^n − 1)·2^(16−n)) (BT.2100-3 Table 9).
- Matrix: `decodeMatrix` or `matrix` as above; the client uses the matrix of the source (can be overridden manually).
- If the source is R′G′B′ (`gbrp`, `rgb24` …), the bridge answers with `"format":"rgb"`, 16-bit R′G′B′ and a `note`.

```
ffmpeg … -i <url> -map 0:v:0 -an \
  -vf scale=960:540:flags=area:in_color_matrix=bt709:out_color_matrix=bt709:in_range=limited:out_range=limited \
  -pix_fmt ayuv64le -f rawvideo pipe:1
```

Other hosts may produce planar `yuv444p16le` instead of `ayuv64le`, but must then reorder to A, Y′, Cb, Cr before sending.

### Packed v210 (`format=yuv&pack=v210`, #258)

With `pack=v210` as well, a DeckLink/AJA helper source that delivers `v210` goes out **unconverted**, when the requested `width` is 0 or at least the signal width and no recording or ring buffer runs (those need ffmpeg; the bridge then falls back to the path above and sends a new `info`). `info` additionally has `"pack":"v210"`, `bits` 10, `width`/`height` = signal size. Each frame is the helper's v210 picture (6 pixels in 4 LE 32-bit words, rows padded to 48 pixels = 128 bytes), with the 16-byte header in protocol 2. About a third of 16-bit RGBA at the same size. The client keeps the words packed (`src/v210.ts`): the GPU gets them as an R32UI texture (a third of the upload of the unpacked layout) and one shader pass per picture writes the A, Y′, Cb, Cr texture above, which every scope reads; the CPU readers (statistics, probe, R 103, line min/max, timeline) decode the words in place. Odd pixels get the mean chroma of their neighbours, the same integers on both paths. Debug switch `localStorage['lz-scopes.debug'] = '{"v210":"worker"}'`: unpack in the frame worker instead (the path before; for comparison).

## Protocol 2: picture and sound (`audio=1`)

Opt-in via the request: `/stream?url=…&audio=1` (optionally `&video=0` for audio-only sources). Without `audio=1` everything stays as above; hosts that speak only protocol 1 keep working unchanged (the client recognises protocol 2 by `info.proto`).

Files (`url=file:…`) with several sound tracks: `&track=1+2`, `&track=3` or `&track=all` chooses what is measured (write the `+` as `%2B`). Neighbouring mono tracks belong together as a pair; without `track`, or with an unknown value, the first group counts. `info.audio` then also carries `track` (the chosen group) and `groups` (`[{"id":"1+2","channels":2}, …]`).

`info` gets two fields:

```json
{"type":"info", "...":"as above", "proto":2,
 "audio":{"sampleRate":48000,"channels":2,"format":"f32le","layout":"stereo",
          "codec":"aac","sourceSampleRate":48000,"sourceChannels":2}}
```

`"audio": null` if the source has no sound; then no audio packets arrive either. For audio-only sources `width` and `height` are 0.

With `proto: 2`, every binary message starts with a 16-byte header (little endian); the payload stays 4-byte aligned:

| Offset | Type | Picture `LZV1` | Sound `LZA1` |
|---|---|---|---|
| 0 | 4 × ASCII | `LZV1` | `LZA1` |
| 4 | uint32 | frame number since start | number of sample frames n in the packet |
| 8 | float64 | PTS in s (NaN if unknown) | index of the first sample since start (contiguous; a jump = a gap) |
| 16 | … | RGBA as above | n × channels float32, interleaved |

- **Timestamps (PTS)**: if a stream delivers picture and sound from one ffmpeg process, every frame carries its PTS (seconds, source time base after ffmpeg's start offset). The sound gets anchors as a text message `{"type":"apts","index":n,"pts":t}`: sample `index` has time `t`, later samples count on in steps of `1/sampleRate`. A new anchor comes with the first packet, on a jump of more than 5 ms and at least every 5 s. Picture PTS and sound PTS are comparable (A/V offset). In the fallback path with two processes (below) there are no PTS, because two sessions have different time axes. The bridge reads them from ffmpeg's `showinfo`/`ashowinfo` (log level `info`); a frame waits at most 150 ms for its line, otherwise it goes out with NaN. With a frame-rate limit (`fps=`) the PTS sit on the grid of the `fps` filter.
- Audio packets of 20 ms (960 frames at 48 kHz). No sample-rate or channel conversion: rate and layout as in the source.
- **Sound is never dropped.** The drop rule via `bufferedAmount` applies to pictures only.
- `stats` additionally contains `audioSent`, `audioDropped` (always 0), `audioGaps` and `audioSplit` (fallback path active, see below).
- The test patterns `test:*` deliver with `audio=1` a 1 kHz stereo tone with amplitude 1/8 (−18.06 dBFS, alignment level according to EBU R 68).

ffmpeg, one process with two outputs (sound on file descriptor 3):

```
ffmpeg … -i <url> \
  -map 0:v:0 -an -vf scale=… -pix_fmt rgba -f rawvideo pipe:1 \
  -map 0:a:0 -vn -c:a pcm_f32le -f f32le pipe:3
```

Fallback path: if ffmpeg exits within the first seconds with an error about `pipe:3` (possible on Windows when the descriptor is not inherited), the bridge starts a second ffmpeg process for the sound only (`-vn … pipe:1`). It opens a second session to the source; some cameras do not tolerate that. `LZS_AUDIO_SPLIT=1` forces the fallback path.

## Crop and tile pictures (`crop=`, `tiles=`, #217)

For cameras cut out of a multiviewer the bridge crops **before** the scaler, from the full-resolution input:

- `crop=x,y,w,h` (shares 0…1): the analysis picture is this part of the input; `width` then applies to the crop. `info.crop` = `[x, y, w, h]` in source pixels (even values).
- `tiles=x:y:w:h:W:R;…` (up to 16): further pictures from **the same ffmpeg** – the decoded picture goes through `split` into one `crop,scale[,fps]` chain per tile, with its own width `W` (0 = the tile's own size) and rate `R` (0 = the input's). Asking for `tiles` (also empty) switches to protocol 2 and sets `info.tiles: true`.
- Before the first tile picture, and after every change, a text message lists them with the list they answer and a generation number: `{"type":"tiles","spec":"…","gen":2,"tiles":[{"width":960,"height":540,"crop":[x,y,w,h],"fps":25,"depth":8,"format":"rgb"}]}`.
- Tile pictures are binary messages with the 16-byte header: magic `LZT` + the tile index as one byte, uint32 frame number of that tile, float64 the generation (a picture of an earlier list, still on its way, is dropped by it); the payload as for `LZV1` (RGBA 8/16 bit, or A Y′ Cb Cr 16 bit with `format=yuv`).
- `{"type":"tiles","tiles":"x:y:w:h:W:R;…"}` from the page changes the list; ffmpeg restarts with the new graph (a short gap). Not with `codec=h264` and not on the capture-helper inputs (DeckLink, AJA, NDI): there the page crops the scaled picture.

```
ffmpeg … -i <url> \
  -map 0:v:0 -vf scale=960:540… -f rawvideo pipe:1 \
  -filter_complex "[0:v:0]split=2[lzs0][lzs1];[lzs0]crop=960:540:960:0,scale=960:540…[lzt0];[lzs1]crop=…,scale=160:90…,fps=5[lzt1]" \
  -map [lzt0] -f rawvideo pipe:4  -map [lzt1] -f rawvideo pipe:5
```

## Request parameters for devices and conversion

In addition to `url`, `width`, `fps`, `depth`, `transport`, `audio`:

| Parameter | Values | Applies to |
|---|---|---|
| `size` | `1920x1080` | `device:` – device mode (if omitted on macOS: the largest 16:9 mode) |
| `rate` | `50`, `59.94`, `30000/1001` | `device:` – capture rate of the device |
| `pixfmt` | ffmpeg name, e.g. `yuv422p10le`, `uyvy422` | `device:` – raw format (if omitted: the deepest one offered) |
| `pixel` | `8` | `decklink:`, `aja:` – 8-bit UYVY instead of 10-bit v210 |
| `input` | `sdi`, `hdmi` … / `sdi1`, `hdmi1` … | `decklink:` / `aja:` – input connector |
| `matrix` | `bt709`, `bt601`, `bt2020`, `smpte240m` | all – fixed matrix for Y′CbCr → R′G′B′ instead of tag/size rule |
| `range` | `tv`, `pc` | all – fixed value range |

`GET /api/devices/formats?url=device:…` returns `{modes:[{width,height,fpsMin,fpsMax,pixfmt?}], pixfmts:[…], preferred, defaultSize}`, `GET /api/decklink` the state of the DeckLink helper `{available, helper, devices, error}`, `GET /api/aja` that of the AJA helper (same shape, devices with `inputs`, `signals`, `busy`; source `aja:<n>`, `pixel=8`, `input=sdi1|hdmi1…`), `GET /api/ndi` the NDI sources `{available, runtime, version, sources:[{name,url}], error}`; an NDI source is called `ndi:<name>`. `GET /api/folders` lists the released watch folders `[{name,url}]` (`folder:<name>`, released with `--watch-dir`).

## Helper protocol (native capture helpers → bridge)

Devices without a free ffmpeg path (DeckLink, AJA, NDI) run through a separate helper process that the bridge starts. It writes records to stdout:

| Offset | Type | Content |
|---|---|---|
| 0 | 4 × ASCII | tag `INFO`, `FRAM`, `STAT`, `ERR ` |
| 4 | uint32 LE | length n of the payload |
| 8 | n bytes | payload |

- `INFO` (JSON, before the first frame and on every format change): `{"width":1920,"height":1080,"fpsNum":50,"fpsDen":1,"pixel":"v210","matrix":"bt709","range":"tv","transfer":"unknown","primaries":"unknown","name":"1080i50","timecode":"10:00:00:00"}`. Optional `sourceWidth`/`sourceHeight`: size of the signal when the helper has already reduced the picture (NDI `--width`). Optional `interlaced` (both fields woven in one frame) and `fieldOrder` `"tff"`/`"bff"` (DeckLink: `GetFieldDominance`); without `fieldOrder` the bridge assumes lower field first for 480/486 lines, upper field first otherwise.
- `FRAM`: one frame in the format `pixel`, rows without further padding. `pixel` ∈ `v210` (48 pixels per 128 bytes), `uyvy422`, `p216le`, `rgb48le`, `yuv444p16le` (planes Y, Cb, Cr; ST 2110-20 4:4:4), `bgra`, `bgr0`, `rgba`, `rgb0`, `nv12`, `yuv420p`.
- `STAT` (JSON `{"message":"…","code":"…"}`): status, e.g. “no input signal” (`code` optional, see above). `code` `ndi.stats` with `params` `{fps, received, ndiDropped, skipped, queue, connections}` (per second) is read by the bridge as counters.
- Windows screen capture (`lz-wincap`, #204): an HDR display arrives as `rgb48le` with `transfer` `smpte2084`, `primaries` `bt709`, `range` `pc` (scRGB 1.0 = 80 cd/m² averaged in linear light, then PQ-coded); `INFO` also carries `colorSpace` (`scrgb`, `hdr10`, `sdr-srgb`), `maxNits`, `minNits` of the display. An SDR display arrives as `bgra`, `transfer` `iec61966-2-1`. `STAT` `code` `wincap.stats` (`params` `{fps, changes}`) is forwarded as `stats.helper` without text.
- `ERR `: error as JSON `{"message":"…","code":"…","params":{…}}` or as plain text; the helper exits afterwards.
- `TIME` (JSON `{"tc":"10:00:00:00","df":false}`, optional, per frame before `FRAM`): timecode of the source (DeckLink: RP 188). The bridge forwards it as `{"type":"tc","tc":…,"kind":"decklink","fps":…,"df":…}`.
- `VANC` (JSON `{"packets":[{"did":65,"sdid":1,"line":10,"stream":0,"data":"89e92001"}]}`, optional, DeckLink): SDI ancillary packets of the frame, `data` = user data words (lower 8 bits) in hex; sent when the set changes, at most 4 times a second. The bridge forwards it as `{"type":"vanc","packets":[…]}`; the browser decodes it (`src/vanc.ts`, #160).
- `ANCF` (JSON `{"pts":1920,"packets":[…]}`, optional, every frame, DeckLink/AJA): the caption, time code and signalling packets of the frame (DID/SDID 61h/01h CDP, 61h/02h 608, 60h/60h ATC, 41h/07h SCTE 104, 41h/08h ST 2031, 43h/02h OP-47) in the `VANC` layout, `pts` = stream time of the frame in 1/48000 s (same clock as `FPTS`/`AUDI`, `null` if unknown). The bridge forwards it as `{"type":"anc","pts":<s>,"packets":[…]}`; the browser runs the 608/708 decoders, SCTE 104 reassembly, teletext and the ancillary sync on it (`src/ancStream.ts`, #235). An ST 2110-40 flow sends the same message per RTP frame (`pts` null, `rtp` {ts, field}).
- `VBIL` (binary, optional, SD only): int64 LE stream time (1/48000 s), then per VBI line uint16 LE line number, uint16 LE sample count, 8-bit luma samples (625: lines 6–22/318–335, 525: 10–21/272–284). The bridge drops flat lines (swing < 40) and forwards the rest as `{"type":"vbi","pts":<s>,"lines":[{"line":7,"data":"<base64>"}]}`; the browser slices OP-42 teletext from them (`src/vbi.ts`, #235).
- `FPTS` (int64 LE, optional, before `FRAM`): stream time of the picture in 1/48000 s (DeckLink `GetStreamTime`).
- `AUDI` (optional, DeckLink with `--audio n`): int64 LE time of the first sample in 1/48000 s (packet time, same clock as `FPTS`), then interleaved 32-bit integer samples. Rate and channels come from `INFO` `"audio":{"sampleRate":48000,"channels":16,"format":"s32le"}`. When the client asks for `audio=1`, the bridge answers in protocol 2: `FPTS` becomes the PTS in the `LZV1` header, `AUDI` becomes f32 `LZA1` packets of 20 ms, a jump in the packet time becomes a jump in the sample index (gap), and `apts` anchors come with the first packet, after a gap and every 5 s.

For helper sources `stats` additionally contains `phase`: position of frame arrival in the SMPTE ST 2059-1 grid `{periodMs, meanMs, sdMs, driftPpm, n, spanS, ref:"system"|"ptp"}` (server/phase.mjs). `GET /api/decklink/reference?index=n` returns the card's reference/genlock status (`lz-decklink --reference n`, docs/research/genlock.md, German).

`--list` instead prints one JSON line `{"ok":true,"devices":[…]}` or `{"ok":false,"error":"…"}`. The bridge pipes the frames through ffmpeg (`-f v210` or `-f rawvideo -pix_fmt …` from stdin) and the same scaling as for streams; towards the browser, protocol 1 applies. For testing without hardware: `test/fixtures/fake-helper.mjs`.

`pixel` `jpegxs` (ST 2110-22, `server/st2110/jpegxs.mjs`): every `FRAM` is one JPEG XS codestream of varying size; the bridge decodes it with `-f jpegxs_pipe` (ffmpeg with libsvtjpegxs, only in the optional build `LZS_FFMPEG_JPEGXS=1`; without it the bridge reports `st2110.noJpegxsDecoder`).

### ST 2110 receive helper (`lz-st2110rx` → bridge, Linux)

Under Linux the ST 2110 receiver (`server/st2110/receiver.mjs`) starts `helpers/bin/lz-st2110rx` when it is there (`server/st2110/rxhelper.mjs`; `LZS_ST2110_RX=node` forces Node's sockets, `=helper` makes a failing helper an error instead of a fallback). The helper receives the legs of a flow (`--leg group:port[:source]`, up to two for ST 2022-7, `--iface <IPv4>`) and passes every RTP packet on with its receive time stamp; pictures are still assembled in Node. Records, same framing as above:

- `RXHI` (JSON, once): `{"version","path":"sockets"|"xdp","timestamps":"hardware"|"software","ifname","hw":{"wanted","ok","phc","reason"},"xdp":{"built","active","zerocopy","queues","reason"},"legs":[{"group","port","source"?}]}`.
- `PKTS` (binary): consecutive packets, each a 16-byte header plus the UDP payload (the RTP packet):

| Offset | Type | Content |
|---|---|---|
| 0 | int64 LE | receive time in ns since 1970-01-01 in the clock of the kind below |
| 8 | uint16 LE | payload length n |
| 10 | uint8 | leg (0, 1) |
| 11 | uint8 | bits 0–1 kind: 0 user space (`CLOCK_REALTIME` at the batch, AF_XDP), 1 kernel software stamp (`CLOCK_REALTIME`, UTC), 2 hardware stamp of the network card (its PTP hardware clock, TAI when ptp4l disciplines it); bit 7 TOS valid, bit 6 TTL valid |
| 12 | uint8 | IP TOS (DSCP = TOS >> 2) |
| 13 | uint8 | IP TTL |
| 14 | uint16 | 0 |
| 16 | n bytes | UDP payload |

- `RXST` (JSON, once a second): `{"packets","bytes","kernelDrops","truncated","hardware","software","user"}` – totals; `kernelDrops` from `SO_RXQ_OVFL` (socket buffer overflows).
- `ERR ` (JSON `{"message","code"}`): fatal, the helper exits; before `RXHI` the receiver falls back to Node.

The receiver converts the stamps to its TAI time base (software: + TAI − UTC; hardware: as is when the PHC is within 1 s of the system's TAI, otherwise the offset is measured once and removed, `phcSynced: false`). `st2110.stats` then carries `rx` (`path`, `timestamps`, `stamp`, `hw`, `xdp`, `kernelDrops`, `dscp`, `ttl`) and `timing.timestamps`/`dscp`/`ttl` from the helper. Details: `helpers/st2110rx/README.md` (German).

## Timecode (optional)

`info` can contain `timecode` (start timecode of the container, ffprobe tag, e.g. MOV tmcd), `startTime` (s), `frameRate` (`"30000/1001"`) and `sourceFps`. The bridge puts `showinfo=checksum=0` in front of the scaler and reads from it, per source frame, `pts_time` and the side data “GOP timecode” (MPEG-2) or “SMPTE 12-1 timecode” (SEI). The client computes the current timecode as `tc + (pts − tcPts) × fps`, without side data as `timecode + (pts − startTime) × fps`. Turn it off with `&tc=0`. Hosts that send no `tc` remain compatible.

## Clock: `/clock`

WebSocket only from 127.0.0.1, for the UI of the same origin or a web origin released by the user (`GET /allow?origin=…` shows the bridge's release page; `GET /api/clock-access` tells a page whether it is released; file `allowed-origins.json` in the configuration folder, CLI `--allow-origin`, `--config-dir`, `LZS_CONFIG_DIR`). Server → client at 4 Hz `{"type":"ptp", state, domain, gm, rates, offsetNs, meanPathDelayNs, pathDelayIncluded, sm, history, ifaces, rtp}`; client → server `{"type":"config","iface":"","delayReq":false}` and `{"type":"rtp","group":"239.1.1.1","port":5004,"rateNum":25,"rateDen":1}` or `{"type":"rtp","off":true}`. See `server/ptp.mjs` and `docs/research/clock-ptp.md` (German).

## H.264 transport (`codec=h264`)

For remote bridges with little bandwidth: `/stream?url=…&codec=h264` (forces protocol 2). The bridge scales as above but stays in Y′CbCr (matrix of the source, narrow range, 4:2:0) and encodes with libx264 (`ultrafast`, `zerolatency`, no B-frames, GOP 2 s) into FLV on the pipe; `server/flv.mjs` splits that into access units.

- `info` gets `"transport":"h264"`, `depth` is always 8. `format=yuv` is ignored; PTS and `apts` anchors are dropped (no A/V offset).
- Text `{"type":"video","codec":"avc1.42c01f","format":"annexb"}` before the first frame (codec string according to RFC 6381 from the AVCDecoderConfigurationRecord).
- Binary with the 16-byte header: `LZHK` (keyframe, SPS/PPS prepended) or `LZHD` (dependent frame), uint32 frame number, float64 bridge clock in ms; then one access unit in Annex B format (start codes).
- If the browser cannot keep up, the bridge drops up to the next keyframe.
- The browser decodes with WebCodecs in a worker (`src/frameWorker.ts`) and converts Y′CbCr to R′G′B′ itself with `decodeMatrix` (`src/yuv.ts`), not through a colour-managed canvas. Result: 8 bit, lossy – for exact measurements use the raw transport.

## File transport (`file:<name>`)

A file the app released (`file:<name>`, `server/media.mjs`) is played, paused and stepped from the page (`server/clip.mjs`). `info` then carries `"clip":{"duration":12.5,"fps":25,"loop":true}` – `duration` 0 means the length is unknown.

- Client → server: `{"type":"clip","op":"play"|"pause"|"seek"|"step"|"rate"|"loop","pos":<s>,"frames":<n>,"rate":<x>,"loop":<bool>}`. `pos` is a position in seconds (optional: the playhead where it stands), `frames` the step of `step` (negative = back), `rate` 0.1 … 16.
- Server → client: `{"type":"clip","state":"playing"|"paused","pos":<s>,"duration":<s>,"fps":<n>,"rate":<x>,"loop":<bool>}` at every command, at the end of the clip and once a second with the statistics; in between the client runs the playhead on itself.

Every command starts a new ffmpeg: playing `-ss <pos> -readrate <rate>`, paused `-ss <pos>` with `-frames:v 1`, so exactly one picture goes out and stays on the scopes. Commands arriving while one is starting up coalesce. Reverse play is the page's own job (repeated `step`) – ffmpeg decodes forwards only. At the end of the clip the socket stays open: with `loop` it plays again from the start, otherwise it holds on the last frame.

## ST 2110 sources (`st2110:?…`, `st2110:<input>`)

Named network inputs (#228, #240, `server/st2110/inputs.mjs`): `st2110:net1`, `st2110:net2` (picture: ST 2110-20 Y′CbCr 4:2:2 → `v210`, 4:4:4 → `yuv444p16le`, RGB → `rgb48le` full range; ST 2022-6 → `v210`), `st2110:aud1` (sound) and `st2110:anc1` (ancillary data). Each takes its SDP from the HTTP API or an NMOS IS-05 activation; a new SDP switches the running source without a reconnect. Picture inputs run through the helper protocol above and carry `stats.st2110 = { flows: [flow] }` once a second, the same flow shape as the sound/ANC flows below (`essence` `video20`/`sdi226`, `timing`, `dup` for ST 2022-7, `video: {frames, broken, srd, trsErrors, crcErrors}`).

Sound only (`width` 0, protocol 2): `info.audio` as usual plus `channelOrder` (groups after ST 2110-30 `channel-order`), `info.st2110` lists the flows. ANC arrives as `{"type":"vanc","packets":[…],"rtp":{ts,field,lagMs?,gridTicks?,ref?}}`, counters and the ST 2022-7 evaluation in `stats.st2110`. A packet lost on every path is a jump in the sample index.

- Client → server: `{"type":"pcap","cmd":"snapshot","seconds":5,"mb":50}`, `{"type":"pcap","cmd":"ring","mode":"on"|"off","seconds":60,"mb":200}`, `{"type":"pcap","cmd":"save"}`.
- Server → client: `{"type":"pcap","state":"capturing"|"saved"|"ring"|"error","file"?,"packets"?,"bytes"?,"ring"?}`; the file is fetched with `GET /api/st2110/file?name=` (docs/control-api.md).

Every flow carries `timing` (#229, `server/st2110/timing.mjs`): `timestamps` (`"software"` or `"hardware"`), `packets`, `lost`, `reordered`, `duplicates`, `iatUs`, `packetRate`, `bitRate`, `burstiness` (each `{mean,min,max,n}`), `jitterMs` (RFC 3550) and `history` (last 60 s, one entry per second: `packets`, `bits`, `lost`, `iatMaxUs`, `burst`, `jitterMs`, `iat` = 16 inter-arrival classes: < 1 µs, then 2^(k−1) … 2^k µs, the last from 16 ms). Picture flows add the ST 2110-21 values (`npackets`, `model {cmax, vrxFull, troffsetUs, trsNs}`, `cinst`, `vrx`, `latePackets`, `rtpOffsetUs`, `firstPacketMarginUs`, `pathDelayUs`, `verdict {cinst, vrx}`). The panel *Packet timing* (`ipnet`) shows them.

### ST 2110 packets with receive time stamps (for a capture helper)

Node cannot ask the kernel for NIC time stamps (`SO_TIMESTAMPING`), so all times above are software receive times unless a separate capture helper (Linux, kernel bypass or `SO_TIMESTAMPING`) hands them in. Two ways:

1. **The helper receives and assembles itself** and speaks the helper protocol above (`INFO`, `FRAM`, `STAT`). Its `STAT` records with `code` `st2110.stats` carry `params` in the shape of `server/st2110/receiver.mjs` `Receiver.status()` (`frames`, `broken`, `packets`, `timing`, `flow`); with `timing.timestamps: "hardware"` the bridge and the UI show the values as hardware time stamps.
2. **The helper only captures** and pipes the datagrams into `node server/st2110/receiver.mjs --sdp-file <f> --ingest stdin`, which then opens no socket. Records on stdin use the same 8-byte header (tag, uint32 LE length) with the tag `PKT ` and the body:

| Offset | Type | Content |
|---|---|---|
| 0 | uint8 | leg: 0 = primary, 1 = ST 2022-7 second leg |
| 1 | uint8 | flags: bit 0 = hardware (NIC) time stamp |
| 2 | 2 bytes | reserved, 0 |
| 4 | uint32 LE | receive time, TAI seconds since the SMPTE/PTP epoch (1970-01-01 TAI) |
| 8 | uint32 LE | nanoseconds |
| 12 | n bytes | the UDP payload (RTP header and payload) |

In process the same entry point is `Receiver.ingest(leg, datagram, tSec, 'hardware')` (`tSec` relative to `clock.epochSec`). Reference implementation and test: `pktRecord()` / `parsePktRecord()` in `server/st2110/receiver.mjs`, `test/st2110-kern.test.ts`.

The built-in Linux helper `lz-st2110rx` (section *ST 2110 receive helper* above) is a third way: `receiver.mjs` starts it itself, reads its batched `PKTS` records (with DSCP/TTL and the kind of stamp per packet) and feeds them through the same `Receiver.ingest()`.

## iOS app: RTSP direct (loopback)

The iPhone/iPad app serves the same protocol itself for `rtsp://` sources (#90, `ios/LzRtsp/Sources/LzRtsp/FrameServer.swift`): `ws://127.0.0.1:<port>/rtsp?token=…&url=rtsp://…&transport=tcp|udp&width=…&wc=h264,hevc`, loopback only, with a random token per app run, no credentials in the URL (Keychain). Protocol 2 without sound. If the stream's codec is in `wc` (what the WebView's WebCodecs decodes) and 8 bit: `info` with `"transport":"h264"|"hevc"`, then `video` and `LZHK`/`LZHD` as above (HEVC: `hvc1.…` codec string, ISO/IEC 14496-15 Annex E). Otherwise VideoToolbox decodes in the app and `LZV1` R′G′B′A 8-bit frames arrive at `width`. `info.direct` is `"webcodecs"` or `"videotoolbox"`; `stats` carries `rtp` like the bridge's own RTP reception.

## Latency stamp

`scripts/latency-source.mjs` writes the time of day (ms, mod 2³²) and a frame counter as black-and-white blocks into the top two rows of the picture (layout in `server/stamp.mjs`). The app reads them in every frame and shows readings in the panel: stamp → display, and for H.264 additionally source → bridge and bridge → app (bridge clock in the `LZHK`/`LZHD` header; on the raw path the `LZV1` header carries the PTS and there is no split). All values assume the same clock (one computer or NTP); the delay of the monitor is not included.

## Local devices

The bridge reads capture and audio devices of this computer via ffmpeg (list: `GET /api/devices` → `[{name, url, kind: "video"|"audio"}]`):

- `device:avfoundation|dshow|v4l2:<video device>` – picture; with `#audio=<audio device>` also the sound in the same ffmpeg process (macOS `"<video>:<audio>"`, Windows `video=…:audio=…`, Linux a second ALSA input, e.g. `#audio=hw:1,0`).
- `audio:avfoundation|dshow|alsa:<audio device>` – sound only, with all channels the driver delivers. `#ch=<n>` requests `n` channels with DirectShow/ALSA.

Names go to ffmpeg as a single argument, never through a shell. With AVFoundation the name must not contain `:` (separator between picture and sound). Tested on macOS with the camera and microphone of a MacBook; DirectShow, ALSA, multichannel interfaces and Dante Virtual Soundcard are untested.
