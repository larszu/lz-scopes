# ST 2110 im Netz: Empfang 2110-20/2022-6, Paket-Timing, PTP, Generator, NMOS (Epic #225)

Stand 02.12.2026. Betrifft #228, #229, #230, #231, #237, #240. Code: `server/st2110/`, `server/ptp.mjs`.

## Quellen

| Quelle | Wofür | Zugang |
|---|---|---|
| SMPTE ST 2110-10:2022 (pub.smpte.org) | RTP-Takt-Offset 0 zur Epoche, Zeitstempel am Ausrichtungspunkt (abgeschnitten), `ts-refclk`, `mediaclk:direct=0`, Standard UDP Size Limit 1460, 2022-7 als `group:DUP` | frei, geöffnet |
| SMPTE ST 2110-20:2022 | Nutzlastkopf (Extended Sequence Number, SRD Length/F/Row/C/Offset), Marker, 90 kHz, pgroups (Tab. 2), SDP-Parameter §7 (`sampling`, `depth`, `TCS`, `RANGE`, `colorimetry`, `TP`, `MAXUDP`) | frei, geöffnet |
| SMPTE ST 2110-21:2022 | TVD, TRS, TRODEFAULT, RACTIVE, Lesefahrplan gapped/linear/interlaced, Netzwerk-Kompatibilitätsmodell (CINST, CMAX, β = 1,1), virtueller Empfangspuffer (VRX, VRXFULL), Formeln §7.1.2–7.1.4, SDP `TP`, `TROFF`, `CMAX` | frei, geöffnet |
| SMPTE ST 2022-6:2012 | HBRMT-Nutzlastkopf, Codetabellen FRAME/FRATE/SAMPLE, 1376-Byte-Nutzlast, Rahmen beginnt mit EAV vor Zeile 1, Beispiel XYZ 2D8h | frei, geöffnet |
| SMPTE ST 2022-8:2019 | 2022-6 im SDP (`SMPTE2022-6/27000000`) | frei, geöffnet |
| RFC 3550, RFC 4570, RFC 7104, RFC 8331 | RTP-Kopf, Source-Filter, DUP-Gruppe, ANC-Nutzlast (2110-40) | frei |
| AMWA IS-04 v1.3.3, IS-05 v1.1 (GitHub AMWA-TV; Digest `lz-camera-bridge/docs/wissen/nmos.md`) | Ressourcen, Version als TAI „s:ns“, Registrierung, Heartbeat, staged/active, Aktivierungsarten | offen |
| [Wissen] SMPTE ST 274/296/292-1 (nicht frei) | Zeilensummen (PL), aktive Zeilen, C/Y-Verschachtelung, LN-Wörter | nicht geöffnet, im Code markiert |
| [Wissen] IEEE 1588-2008 §7.5.2.2.2 (nicht frei) | EUI-64 aus EUI-48: FF-FE in Oktett 3–4, OUI vorn | nicht geöffnet |
| [Wissen] Linux sysfs (`/sys/class/net/<if>/statistics`, `device/ptp`) | Last je Interface, PTP-Hardware-Uhr vorhanden | Kernel-Doku, nicht geöffnet |

RP 2110-25 ist nicht frei und wurde nicht gelesen. Die drei Werte, die #229 nach RP 2110-25 nennt, sind hier so definiert (Namen wie im VB440):

- **RTP-Offset** (Align Offset): RTP-Zeit des Bildes minus Ausrichtungspunkt N·TFRAME. Ein normgerechter Sender liegt bei 0 bis −11 µs (Abschneiden auf das 90-kHz-Raster).
- **First Packet Margin** (FTP Margin): TVD (= Ausrichtungspunkt + TROFFSET) minus Ankunft des ersten Pakets. Positiv = das erste Paket kam vor seiner Lesezeit.
- **Path Delay** (Path Display): Ankunft des ersten Pakets minus RTP-Zeit. Enthält Senderversatz, Netzlaufzeit und den Fehler der Empfängeruhr.

## Was gebaut ist

### Empfang (#228, Stufe 1)

`server/st2110/receiver.mjs` ist ein Software-Empfänger mit normalen UDP-Sockets (Node). Er läuft als Helfer-Prozess (Protokoll wie DeckLink/AJA/NDI, `docs/frame-protocol.md`). Damit geht das Bild denselben Weg wie bei SDI-Karten, auch die v210-Durchreichung ohne ffmpeg.

- 2110-20 Y′CbCr 4:2:2 mit 8, 10 und 12 bit → v210 (12 bit auf 10 gekürzt).
- 2110-20 Y′CbCr 4:4:4 mit 8/10/12 bit → `yuv444p16le` (Ebenen Y, Cb, Cr, Codewerte nach oben geschoben, Bereich bleibt wie im SDP).
- 2110-20 RGB mit 8/10/12 bit → `rgb48le` voller Bereich; schmaler Bereich (RANGE=NARROW) wird 64…940 → 0…65535 umgerechnet, Werte außerhalb werden abgeschnitten (rgb48le hat keinen Platz dafür).
- pgroups nach ST 2110-20 Tab. 2/3: 4:4:4/RGB 3 Oktette/1 Pixel (8 bit), 15/4 (10 bit), 9/2 (12 bit). In allen Fällen sind die Proben ein MSB-first-Bitstrom; ein Entpacker je Bittiefe reicht.
- UHD: Pakete mit 2–3 SRD-Köpfen (Zeilenende und -anfang im selben Paket, wie Block-Packing-Sender), Zeilen bis 9600 Oktette (3840 px 10 bit 4:2:2), 32-Bit-Sequenz (Extended Sequence Number). Im Unit-Test kommt ein 2160p-Bild aus 14 552 Paketen vollständig an.
- 2022-6: HD/3G 10 bit 4:2:2 (1080i/p, PsF, 720p). TRS-Prüfung je Zeile, Zeilen-CRC (CRC-18 nach ST 292-1, unten) wird geprüft und gezählt.
- 2022-7 für Video (#230): beide Wege durch dieselbe Auswertung wie Ton/Anc (`DupEvaluator` aus `server/st2110.mjs`, Fenster 500 ms): Wegversatz, PD, Klasse, Pakete nur auf einem Weg; das erste Exemplar geht weiter.
- Format aus dem SDP: `colorimetry` → Matrix/Primärfarben, `TCS` → Transfer (PQ, HLG …), `RANGE` → Bereich.
- Eingänge: `st2110:net1`, `net2` (Bild), `aud1` (Ton, 2110-30/-31), `anc1` (Zusatzdaten, 2110-40). Jeder ist eine SDP-Datei im Konfigurationsordner; Bild-Eingänge beobachtet der Empfänger, Ton/Anc-Eingänge öffnen den Empfangsweg aus `server/st2110stream.mjs` und schalten bei neuem SDP auf derselben Verbindung um.

Grenzen: Ein Node-Thread schafft kleine Bilder und Teststreams. 1080p50 sind rund 216 000 Pakete/s, das schafft er nicht verlustfrei. Kernel-Bypass (Stufe 2) baut ein eigener nativer Helfer (Branch `wip/native-helfer`).

**Schnittstelle für Hardware-Zeitstempel:** in `docs/frame-protocol.md` beschrieben. Entweder spricht der Helfer selbst das Helfer-Protokoll und meldet `timing.timestamps: "hardware"`, oder er leitet Datagramme mit Zeitstempel als `PKT `-Sätze in `receiver.mjs --ingest stdin` (Weg, Flag Hardware, TAI-Sekunden, Nanosekunden, Datagramm).

### Empfangshelfer unter Linux (#228 Stufe 2, Zeitstempel für #229/#231)

`helpers/st2110rx/lz-st2110rx.c` (C, ohne SDK) empfängt mit `recvmmsg()` und `SO_TIMESTAMPING` und reicht jedes RTP-Paket mit Zeitstempel, DSCP und TTL an `receiver.mjs` (über `server/st2110/rxhelper.mjs`; Format in `docs/frame-protocol.de.md`). Die Bridge nimmt ihn unter Linux von selbst, wenn er gebaut ist, sonst wie bisher Nodes Sockets.
- **Zeitstempel:** Hardware, wenn die Karte `HWTSTAMP_FILTER_ALL` kann und der Helfer `CAP_NET_ADMIN` hat, sonst der Software-Stempel des Kernels (beim Eintreffen im Netzstapel, nicht erst im JavaScript-Rückruf). Die Art steht je Paket dabei; `timing.timestamps` zeigt `hardware` oder `software`, `rx.stamp` unterscheidet `kernel`/`user`.
- **DSCP und TTL** kommen über `IP_RECVTOS`/`IP_RECVTTL` und stehen jetzt in `timing.dscp`/`timing.ttl` (nur mit dem Helfer).
- **AF_XDP** (wenn libxdp/libbpf beim Bau da sind): ein von Hand assembliertes XDP-Programm leitet nur die Pakete des Flows um, alles andere geht an den Kernel. Zeitstempel dort Userspace (Software).
- **Gemessen (01.12.2026):** Der JavaScript-Teil (RTP lesen, 2110-20 → v210, Timing) schafft auf einem M-Mac rund 90 000 Pakete/s auf einem Thread (`scripts/st2110rx/consume-bench.mjs`); 1080p25 braucht 108 000/s, 1080p50 216 000/s. Der Helfer nimmt Node das Empfangen ab, für 1080p muss aber auch das Zusammensetzen in C laufen. Der eigene Generator (Node) schafft im Container 1080p nicht einmal im Senden (`scripts/st2110rx/bench.mjs`: alle Pakete zu spät) und taugt dafür nicht als Last.

### Paket-Timing (#229)

`server/st2110/timing.mjs`, je Flow:

- ST 2110-21: NPACKETS aus dem Flow gelernt, Modell aus SDP (`TP`, `TROFF`, `CMAX`, `MAXUDP`). CINST nach §6.6.1, VRX nach §6.6.2 gegen den signalisierten Lesefahrplan und gegen den späteren Start, den ein Empfänger mindestens bräuchte. Urteil: CINST ≤ CMAX, VRX ≤ VRXFULL ohne Unterlauf.
- RP-2110-25-Werte wie oben, je Bild; Mittel, Min, Max.
- IAT, Paketrate, Bitrate, Burstiness, Verlust, Umordnung, Doppelte, Jitter nach RFC 3550; Verlauf je Sekunde (60 s) mit 16 IAT-Klassen (< 1 µs, dann 2^(k−1)…2^k µs, ab 16 ms).
- Dieselben Werte (ohne 2110-21-Modell) für Ton- und Anc-Flows (`FlowReceiver` in `server/st2110.mjs`), gemessen am zusammengeführten Flow (erstes Exemplar bei 2022-7).
- Anzeige: Panel *Paket-Timing* (`ipnet`, `src/st2110Timing.ts`): Urteil grün/rot, Zahlen, darunter Wasserfall der letzten 60 s (neueste Sekunde oben): Verlust, IAT-Verteilung, Jitter-Balken.

**Alle Werte stammen aus Software-Zeitstempeln**, solange kein Capture-Helfer Hardware-Zeitstempel liefert, und tragen `timestamps: 'software'`. DSCP und TTL liefert Node nicht (kein IP_RECVTOS/IP_RECVTTL).

### PTP-Monitor (#231)

`server/ptp.mjs`:

- Liste aller Leader aller Domains mit Klasse, Genauigkeit, Prioritäten, Zeitquelle, OUI und **Herstellername** (`vendorOf()` in `server/st2110/netif.mjs`) und Zeitdifferenz ihres Sync zum gewählten Grandmaster der Domain.
- Herstellerliste: `server/st2110/oui-data.mjs`, erzeugt von `scripts/oui-subset.mjs` aus den öffentlichen Listen der IEEE Registration Authority (standards-oui.ieee.org: `oui/oui.txt` MA-L, `oui28/mam.txt` MA-M, `oui36/oui36.txt` MA-S; gelesen 01.12.2026). Nur 46 ausgewählte Hersteller (Grandmaster und Zeit: Meinberg, Oscilloquartz, Microchip/Microsemi/Symmetricom, Tekron, Trimble, Telestream, Tektronix, Leader, Phabrix, Bridge Technologies; Broadcast-Geräte; Switches und Netzwerkkarten: Arista, Cisco, Juniper, Mellanox/NVIDIA, Intel, Broadcom …), 2566 Blöcke, nicht die ganze Liste (≈ 40 000 MA-L). Suche nach längstem Präfix (36, 28, 24 bit). Die CSV-Fassung der IEEE-Liste lehnte Skripte ab („Request Rejected“), die .txt-Dateien laden.
- Grandmaster-Wechsel als Ereignis, nur der gewählte Leader steuert den Offset, unter Linux PHC und Empfangslast je Interface.

Hardware-Zeitstempel werden hier **nicht** genutzt (Node kann `SO_TIMESTAMPING` nicht anfordern); siehe Schnittstelle oben.

### Testsignal-Generator (#237)

`server/st2110/generator.mjs`:

- 2110-20: Farbbalken 100/0/75/0 und Rampe, Y′CbCr 4:2:2, Y′CbCr 4:4:4 oder RGB, 8/10/12 bit, BT.709/BT.2020, 1080i/p, 720p, 2160p (25/50/59,94); Paketierung `row` (ein SRD je Paket) oder `block` (Pakete über Zeilengrenzen, bis 3 SRD).
- 2110-30: L24, 1–64 Kanäle, `signal` Ton (Standard 1 kHz −18 dBFS), **GLITS** (auf jedem Kanalpaar) oder **BLITS** (5.1-Reihenfolge auf den ersten sechs Kanälen, SDP `channel-order=SMPTE2110.(51)`). GLITS und BLITS kommen aus `server/idents.mjs`, demselben Code wie der Tongenerator der Oberfläche (`src/audio/dsp/signals.ts`); die Zeit zählt ab der SMPTE-Epoche.
- 2110-40: ATC (LTC-Typ) aus der PTP-Zeit, ganzzahlige Raten und **Drop Frame** für 29,97/59,94 (ST 12-1: Bildnummern 00 und 01 fallen zu jeder Minute weg außer jeder zehnten; bei 59,94 Bildpaare mit Kennbit; DF-Bit in Bit 10). Zählung ab Mitternacht UTC mit der echten Rate, also ein täglicher Neubeginn wie ein Daily Jam. [Wissen] ST 12-1 nicht geöffnet, die Regel ist die bekannte.
- 2022-6: 720p/1080p-HD-SDI-Rahmen mit **echter Zeilen-CRC**: CRC-18 mit Generator x^18 + x^5 + x^4 + 1, getrennt für Y- und C-Wortstrom, Startwert 0, LSB zuerst, über das aktive Bild nach SAV bis einschließlich EAV und LN1, eingesetzt direkt nach LN (CR0 = Bits 0–8, CR1 = Bits 9–17, b9 = NICHT b8). [Wissen] ST 292-1 nicht geöffnet. Da der 2022-6-Rahmen mit EAV beginnt, deckt die CRC eines Zeilenblocks das aktive Bild des Blocks davor ab. Nur gegen den eigenen Empfänger geprüft.
- 2022-7: dieselben Pakete an zwei Ziele.
- Steuerung: HTTP `/api/st2110/generators`, NMOS-Sender, **Control API** `st2110.gen.start` / `.stop` / `.list` (führt die Bridge selbst aus, kein Hauptfenster nötig; `state.st2110gen` für Feedbacks), **Companion**-Aktionen „ST 2110 test signal: start/stop“ und Feedback „running“, Dialog *2110-Testsignal…* in der Oberfläche.

**Takt (gemessen 02.12.2026, MacBook M1 Pro, macOS, Last 45–65 durch andere Prozesse, `node scripts/st2110-pacing.mjs`, Empfänger in eigenem Prozess, Software-Zeitstempel):**

| Format | Taktung | CINST max (CMAX 4) | Burstiness Mittel | Sender-Verzug Mittel / Max |
|---|---|---|---|---|
| klein 192×108p25, 108 Pakete/Bild | `timer` (Standard) | 17 … 43 | 2,6 … 6,8 | 15 … 107 µs / 4,8 … 14 ms |
| klein 192×108p25 | `spin` (Busy-Loop) | 87 … 292 | 15 … 18 | 208 … 555 µs / 30 … 60 ms |
| 720p50 | beide | – (Empfänger bekam kein Bild zusammen) | – | ≈ 0,5 s, Sender läuft hinterher |

Das mittlere IAT liegt mit 370 µs genau bei TRS, aber der Software-Sender hält CINST ≤ CMAX nicht ein. Die Feinplanung mit Busy-Loop war schlechter als der Timer: libuv übergibt die Datagramme beim nächsten Durchlauf der Ereignisschleife an den Kernel, also kommen sie nach dem Warten doch gebündelt heraus. Standard ist darum `timer`; `spin` bleibt zum Vergleich. 720p50 und größer schafft ein Node-Prozess nicht in Echtzeit. Fazit wie vorher: Für Empfangstests reicht der Generator, als Timing-Referenz taugt er nicht. Ein sauber getakteter Sender braucht Kernel-Pacing (SO_TXTIME/ETF) oder Hardware-Pacing der Karte.

### NMOS (#240)

`server/st2110/nmos.mjs`, nur mit `--nmos-port <n>` (oder `LZS_NMOS_PORT`):

- IS-04 Node API v1.3: self, devices, sources, flows, senders, receivers. **Receiver je Eingang**: Bild (`video/raw`, `video/SMPTE2022-6`), Ton (`audio/L24`, `L16`, `AM824`), Zusatzdaten (`video/smpte291`). Generator-Flows als Source/Flow/Sender (4:4:4/RGB mit vollen Komponenten).
- Registrierung: Registry fest (`--nmos-registry`) oder per DNS-SD `_nmos-register._tcp`, beste Priorität zuerst; **Failover**: antwortet die Registry mit 5xx oder gar nicht, geht der Knoten zur nächsten nach Priorität und schickt dort zuerst einen Heartbeat (Registries eines Clusters teilen ihre Daten), erst bei 404 meldet er sich neu an. Heartbeat direkt nach der Anmeldung, dann alle 5 s. Solange angemeldet, keine `_nmos-node._tcp`-Bekanntgabe (v1.3).
- IS-05 v1.1: staged/active/constraints für Receiver und Sender, `auto` in /active aufgelöst (Interface-Adresse, Port aus dem SDP oder 5004), sofortige, absolut und relativ geplante Aktivierung für beide, unbekannte Felder → 400. **Bulk-Aktivierung** `POST /bulk/receivers` und `/bulk/senders` (je Eintrag eigener Status). Das deprecated `PUT /receivers/{id}/target` antwortet 501.

Nicht gebaut, mit Grund:

- **IS-10 / BCP-003-01 (Autorisierung, TLS):** nicht klein. Es braucht einen Autorisierungsserver (oder dessen Attrappe), Token-Prüfung mit JWKS auf allen Endpunkten, TLS-Zertifikate mit eigener CA und deren Verteilung, dazu `testssl.sh` und die Zertifikats-Fixtures von nmos-testing für die Prüfung. Die üblichen Test- und Studioaufbauten fahren NMOS ohne beides. Wenn es gebraucht wird, gehört es als eigenes Paket zusammen mit der Bridge (lz-camera-bridge#291), die eine Registry betreibt.
- BCP-004-01 (Receiver Capabilities), BCP-002-01/-02 (Gruppen-, Asset-Tags), `attached_network_device`: optional, nmos-testing meldet sie als „Not Implemented“.

**AMWA nmos-testing** (`node scripts/nmos-testing.mjs`, Python-venv, Lauf 02.12.2026 auf dem Mac, mDNS im LAN, Knoten mit vier Receivern und zwei Generator-Sendern):

| Suite | Pass | Fail | Warning | Not Implemented | Not Applicable / Disabled / Manual |
|---|---|---|---|---|---|
| IS-04-01 (Node API v1.3) | 47 | 0 | 0 | 13 | 3 / 10 / 1 |
| IS-05-01 (Connection API v1.1) | 61 | 0 | 0 | 0 | 12 / 8 / 0 |

Der erste Lauf (01.12.) hatte IS-04-01 4 Fail (Registry-Failover, `/target`-PUT) und IS-05-01 16 Fail (`auto` in staged/active, Aktivierung ohne SDP, Sender ohne Planung, unbekannte Felder angenommen); beides ist behoben. „Disabled“ sind Tests, die IS-10/BCP-003 oder Interaktion brauchen. SDPoker (SDP-Prüfung) und testssl.sh waren nicht installiert.

**Gegenprobe mit lz-camera-bridge (#240, #225), nur beschrieben, nicht gelaufen:** Die Bridge betreibt eine IS-04-Registry (lz-camera-bridge#291) und schaltet per IS-05 (#293). Ablauf: LZ Scopes mit `--nmos-port 8780 --nmos-registry http://<bridge>:<port>` starten; in der Bridge müssen Knoten, Gerät, vier Receiver und die Generator-Sender erscheinen; dann aus der Bridge per IS-05 einen Generator-Sender (`transportfile`) auf `net1` (Bild) und den Ton-Sender auf `aud1` schalten, einmal sofort und einmal `/bulk/receivers` mit beiden; erwartet: Quellen `st2110:net1` / `st2110:aud1` zeigen Bild bzw. Pegel, `/active` und die IS-04-`subscription` folgen. Danach die Registry der Bridge stoppen: der Knoten muss sich nach Neustart per Heartbeat/404 wieder anmelden.

## Prüfung

- `test/st2110.test.ts`, `test/st2110-video.test.ts`: SDP, Pakete → v210, 2022-6, 2110-21-Formeln, Timing mit erzeugten Ankunftszeiten, ATC, Loopback.
- `test/st2110-kern.test.ts`: RGB und 4:4:4 mit 8/10/12 bit bitgenau, Block-Packing und 2160p mit Extended Sequence, 2022-7 für Video, `PKT`-Sätze mit Hardware-Kennung, IAT-Klassen und Jitter, Timing für Ton, Panel-Zeilen, OUI-Hersteller, GLITS/BLITS, Drop Frame, 2022-6-CRC (auch ein verfälschtes Wort wird gefunden), Generator-Befehle.
- `test/st2110-nmos.test.ts`: Node API mit Ton/Anc-Receivern, IS-05 inkl. Bulk, Registrierung, Failover.
- `e2e/st2110-kern.spec.ts`: Generator über die Control API starten, im Dialog sehen, über *ST 2110…* empfangen, Panel *Paket-Timing* zeigt die Werte, Stopp über die Control API.
- `companion/test/module.test.ts`: Aktionen und Feedback der Generator-Befehle gegen die Validierung der Bridge.

**Nicht geprüft:** jede echte 2110-Quelle und jedes echte Empfangsgerät (auch RGB/4:4:4/UHD und die 2022-6-CRC gegen ein fremdes Gerät), Multicast über einen Switch (IGMP), 2022-7 mit zwei Netzen, 1080p und größer im Software-Empfänger und -Sender, Hardware-Zeitstempel (Schnittstelle ohne Gegenstück), NMOS gegen eine echte Registry oder die Bridge, der Helfer in der gepackten App.
