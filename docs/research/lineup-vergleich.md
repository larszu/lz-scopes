# Line-up und Weißabgleich: Abgleich mit Lehrvideos und „Broadcast Monitor“ (#211)

Stand 01.12.2026. Vergleich der Abläufe aus #211 mit dem, was LZ Scopes kann (Shading-Assistent [shading-ablauf.md](shading-ablauf.md), Kamera-Abgleich [kamera-abgleich.md](kamera-abgleich.md)).

**Grundlage.** Die automatischen Untertitel von drei Videos sind gelesen (yt-dlp `--write-auto-subs --skip-download`): Tektronix, Sold out Media, Broadcast Monitor. Die beiden Q3-Media-Clips (30 s und 48 s) haben weder Untertitel noch automatische Untertitel – vermutlich ohne Sprache; für sie bleiben Titel und Beschreibung. Bilder der Videos sind nicht angesehen; was unten über das Gezeigte steht, ist gesprochen worden.

## Quellen

| Video | Kanal | Länge | Grundlage |
|---|---|---|---|
| [Introducing Broadcast Monitor](https://www.youtube.com/watch?v=Wa0bFtfdg4A) | Doug Johnson Productions | 28:09 | Untertitel |
| [Camera Line up – Auto](https://www.youtube.com/watch?v=New5QihhJl0) | Q3 Media Training (Birmingham City University, 11/2020) | 0:30 | nur Titel (keine Untertitel) |
| [Camera Line up – Manual YCrCb](https://www.youtube.com/watch?v=Z2DhCidKqYA) | Q3 Media Training | 0:48 | nur Titel (keine Untertitel) |
| [White Balance – Color Correction for Broadcast](https://www.youtube.com/watch?v=yxceiOl5VJ4) | Sold out Media | 16:54 | Untertitel |
| [Multi-camera Set Up for High End Production](https://www.youtube.com/watch?v=dnT-zRhWVK4) | Tektronix (George Palmer, WFM5200) | 11:57 | Untertitel |

## Reihenfolge

| Tektronix | Sold out Media | Shading-Assistent |
|---|---|---|
| – | – | 1 Auto-Setup an der CCU (ABB/AWB), danach Kontrolle – nach dem Titel des Q3-Clips |
| Blende zu („wie das Fundament eines Hauses“), Schwarz R/B auf die Grundlinie der RGB-Parade, Punkt in die Mitte des Spearhead | Zuerst Schwarz, „sonst stimmt Weiß nie“; Blende zu | 2 Schwarz, 3 Black Balance |
| Weiß: Grün als Bezug, Blende auf 100 % (700 mV) an der Testtafel, Gain R/B | Weißkarte, Fokus ganz heraus, Blende bis nahe 100 („vielleicht 90, 97“), Gain R/B am Vectorscope | 6 Weiß (90 % ± 3 %) |
| Flare: **nach** Weiß, 1–1,5 Blenden überbelichten, Flare-Regler bringt die Schwarzpunkte zurück auf die Senkrechte; danach Blende zu und Schwarz nachziehen, Flare und Schwarz wirken aufeinander | – | 4 Flare (nach der Black Balance, weil er deren Messung bei geschlossener Blende braucht) |
| Kontrolle: Blende auf und zu – die Graustufenpunkte bleiben senkrecht übereinander | Split-Screen am Mischer zum Angleichen | Graukeil (5), Kamera-Abgleich |
| Gamma, Matrix, Knie, Black Gamma erst nach dem Grundabgleich | Knie/Clip für Spitzen über 100 | 7 Knie, 8 Matrix |

**Ergebnis.** Die Reihenfolge Schwarz → Black Balance → Weiß → Knie/Matrix ist in beiden Videos dieselbe wie im Assistenten. Flare sitzt bei Tektronix nach dem Weiß und wird mit überbelichtetem Bild eingestellt; der Assistent behält den Platz nach der Black Balance (er misst Schwarz zu gegen Schwarz offen), sagt aber jetzt dazu, um wie viel überbelichtet wird und dass danach Schwarz nachzuziehen ist. Ein eigener Schritt „Blende auf/zu, Linie bleibt senkrecht“ fehlt; der Graukeil-Schritt prüft dasselbe an einer Stelle.

## Toleranzen und Begriffe

| Größe | Videos | Assistent | Bewertung |
|---|---|---|---|
| Schwarzpegel | „2 oder 3 IRE“, „knapp über null“; Sony braucht etwas Luft, sonst wirkt Schwarz zerdrückt | Y′ 0,5–3,5 % | passt |
| Schwarzbalance | Punkt in der Vectorscope-Mitte; Schwarz dafür kurz anheben, damit der Punkt sichtbar wird | R′−G′, B′−G′ ≤ 0,5 %, dazu Cb/Cr | passt; der Tipp „kurz anheben“ steht nicht im Text |
| Weißpegel | Tektronix 100 % an der Testtafel, Sold out Media 90–97 an der Weißkarte | 90 % ± 3 % an der Weißkarte | passt zur Weißkarte; an einer Tafel mit 100-%-Feld wäre 100 % das Ziel |
| Spitzen | Warnung bei 97 IRE, nichts über 100 („legal levels“) | Knie: ≤ 0,2 % bei 100 %, keine Spitze über 105 % | Assistent lässt 5 % Überschwinger zu (Superweiß bis 109 % ist im Studiopegel erlaubt); kein Grund zu ändern |
| Gesicht | „um 75 IRE“ | – | kein Schritt; Hautton-Werkzeuge (Hautlinie, Hautton-Panel) zeigen es |
| Begriffe | IRE, Pedestal/Master Black, Black/White Balance, Flare, Spearhead | % statt IRE, Master Black, Black Balance, Flare | gleich gemeint; IRE = % bei 0 % Setup |

## Umgesetzt (#211)

- Schritt **Auto-Setup an der CCU** als erster Schritt: *Auto Black* und *Auto White* lösen am Touch-Shading-Ziel den Schwarz- bzw. Weißabgleich aus – über die Bridge (`autoBlackBalance`, `autoWhiteBalance`) oder über ein Companion-Modul ([companion-module-host.md](companion-module-host.md)). Die folgenden Schritte sind die Kontrolle. Der Assistent zeigt, wann gesendet wurde.
- **Cb/Cr der Abweichung** neben R′−G′ und B′−G′ in allen Messschritten, für das manuelle Line-up an einer Y′CbCr-Parade (Cb und Cr auf 0). Matrix des Farbraums der Quelle (BT.709/BT.2020/BT.601).
- Flare-Text: 1–1,5 Blenden über dem Weißpegel, danach Schwarz nachziehen (Tektronix).

## „Broadcast Monitor“

| Funktion (laut Video) | LZ Scopes |
|---|---|
| Bild, Waveform, Vectorscope (mit Hautlinie), Histogramm, Y′CbCr-/RGB-/YRGB-Parade | ja |
| Bildansicht je Kanal (R, G, B, Alpha, Luma, Hue, Cb, Cr), False Color, Detail/Peaking, Zebra hoch und tief | Falschfarbe, Zebra, Peaking, Luma ja; Einzelkanal- und Cb/Cr-Bildansicht nein |
| Belichtungsband (ein Pegelbereich wird markiert) | nein (Zebra mit unterer Schwelle kommt nahe) |
| Pegel, Phase, RTA, Wasserfall | Pegel, Goniometer, RTA ja; Wasserfall nein |
| Datei-Wiedergabe als Quelle | ja |
| Ganzes Layout über SDI (UltraStudio) oder NDI ausgeben, z. B. in den Multiviewer | Ausgabefenster und 10-bit-Stream über die Bridge; ob DeckLink-/NDI-Ausgabe des ganzen Layouts geht, nicht geprüft |
| Uhr | ja |
| nur Windows 10+ | macOS, Windows, Linux, Browser, iPad |

Tipp aus dem Video: den Preview-Bus des Mischers auf die Scopes legen, dann ist die Quellenwahl der Preview-Knopf.

## Offen

- Q3-Clips ohne Untertitel: Bild ansehen, ob „Manual YCrCb“ Toleranzen zeigt.
- Einzelkanal-/Cb-Cr-Bildansicht, Belichtungsband, Audio-Wasserfall: Kandidaten, nicht beauftragt.
- An einer echten Kamera: Auto Black/White über Bridge und Companion-Modul (#116).
