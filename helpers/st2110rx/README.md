# lz-st2110rx – ST-2110-Empfangshelfer (Linux)

Empfängt die UDP-Pakete eines ST-2110-/ST-2022-6-Flows und gibt jedes RTP-Paket mit Empfangszeitstempel, DSCP und TTL an die Bridge (`server/st2110/rxhelper.mjs`). Bilder setzt weiter `server/st2110/` zusammen. Format der Datensätze: `docs/frame-protocol.de.md`, Abschnitt „ST-2110-Empfangshelfer“. Stufe 2 von #228, Zeitstempel für #229/#231.

- **Nur C und Linux-UAPI.** Keine Abhängigkeit außer glibc; mit libxdp + libbpf (pkg-config) kommt der AF_XDP-Weg dazu, ohne sie wird er weggelassen (`--list` zeigt `"xdp":false`).
- **Sockets-Weg (Standard):** `recvmmsg()` in Stapeln (Standard 64), `SO_TIMESTAMPING` mit Software- und Hardware-Stempeln, `IP_RECVTOS`/`IP_RECVTTL`, `SO_RXQ_OVFL` für Pufferüberläufe, 64 MB Empfangspuffer (`SO_RCVBUFFORCE`, sonst so viel wie `net.core.rmem_max` erlaubt).
- **Hardware-Zeitstempel:** Mit `--iface <IPv4>` (oder `--ifname`) setzt der Helfer den Empfangsfilter der Karte auf `HWTSTAMP_FILTER_ALL` (`SIOCSHWTSTAMP`) und stellt die alte Einstellung beim Beenden wieder her. Ein Filter von ptp4l (nur PTP) wird dabei erweitert, PTP-Pakete bleiben gestempelt. Braucht `CAP_NET_ADMIN`; ohne, oder wenn die Karte nur PTP stempelt, bleibt es bei Software-Stempeln des Kernels. Die Art steht je Paket im Datensatz und in `RXHI.hw.reason`.
- **Zeitbasis:** Hardware-Stempel stammen aus der PTP-Hardware-Uhr (PHC) der Karte. Regelt ptp4l sie, ist das PTP-Zeit (TAI). Läuft sie frei, misst die Bridge den Versatz einmal und zieht ihn ab (`phcSynced: false`): Abstände bleiben hardware-genau, absolute Werte (RTP-Offset, Path Delay) nur so gut wie die Systemuhr.
- **AF_XDP (`--xdp auto|on|off`, Standard auto):** Ein von Hand assembliertes XDP-Programm (kein BPF-Compiler beim Bau) leitet genau die UDP-Pakete der Beine (Zieladresse und -port, IPv4 ohne Optionen) in AF_XDP-Sockets auf allen Empfangsqueues um; alles andere (PTP, ARP, IGMP, andere Flows) geht wie gewohnt an den Kernel. Erst Treibermodus, sonst generischer Modus; ein fremdes XDP-Programm am Interface wird nie ersetzt. Zero-Copy, wo der Treiber es kann. Braucht `CAP_NET_ADMIN`, `CAP_BPF`, `CAP_NET_RAW` (oder root). Zeitstempel auf diesem Weg: Userspace-Zeit des Stapels (Software); Hardware-Stempel über XDP-Metadaten sind nicht eingebaut.
- **Ausgeliefert** wird in der Linux-App der Bau ohne AF_XDP (`LZS_ST2110RX_XDP=0`), damit das Programm keine libxdp braucht. Wer AF_XDP will, baut selbst mit `libxdp-dev libbpf-dev`.

```sh
node scripts/build-helpers.mjs st2110rx        # helpers/bin/lz-st2110rx (Linux)
helpers/bin/lz-st2110rx --list                 # Interfaces mit PHC und Hardware-Stempel-Fähigkeit
helpers/bin/lz-st2110rx --selftest             # 2000 Pakete über 127.0.0.1, alle mit Kernel-Stempel
sudo helpers/bin/lz-st2110rx --selftest-xdp    # dasselbe über AF_XDP auf lo (generischer Modus)
helpers/bin/lz-st2110rx --leg 239.10.20.1:5004 --iface 192.0.2.10    # Datensätze auf stdout
sudo setcap cap_net_admin,cap_net_raw,cap_bpf+ep helpers/bin/lz-st2110rx  # Hardware-Stempel und AF_XDP ohne root
scripts/st2110rx/docker-test.sh                # auf dem Mac: Bau und Tests in einem Linux-Container
```

**Geprüft (01.12.2026, Linux-Container 6.8 auf Apple Silicon, kein echtes 2110-Gerät):** Selbsttest Sockets 2000/2000 mit Kernel-Stempel in Reihenfolge; AF_XDP auf `lo` im generischen Modus 2000/2000 umgeleitet, keiner am Socket vorbei; Generator → Helfer → Empfänger liefert 2110-20-Bilder mit `stamp: kernel`, TTL aus dem IP-Kopf. CI (`ci.yml`, Job check) baut beide Varianten und wiederholt das.

**Grenze:** Der Helfer nimmt dem Node-Prozess das Empfangen ab, nicht das Zusammensetzen. `scripts/st2110rx/consume-bench.mjs` misst, wie viele Pakete der JavaScript-Teil (RTP, 2110-20 → v210, Timing) je Sekunde schafft: auf einem M-Mac rund 90 000/s, 1080p25 braucht 108 000/s. Für 1080p muss das Zusammensetzen mit in den Helfer (offen, #228).

**Nicht geprüft:** Hardware-Stempel an einer Karte, die sie kann (z. B. Intel i210/E810, NVIDIA ConnectX), AF_XDP im Treibermodus und Zero-Copy, echte Multicast-Flows über einen Switch.
