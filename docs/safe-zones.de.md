# safe-zones.json

[`public/safe-zones.json`](../public/safe-zones.json) enthält die Masken der Social-Safe-Zone-Overlays von LZ Scopes (#284) und der Handy-Seite der Bridge. Dieselbe Datei ist für [larszu/lz-resolve-tools#2](https://github.com/larszu/lz-resolve-tools/issues/2) gedacht, damit Resolve und Scopes dieselben Werte zeigen. Die Formen sind eigene und neutral; sie sind keine Kopien der Oberfläche irgendeiner Plattform.

```json
{
  "version": 1,
  "formats": {
    "9:16": {
      "aspect": [9, 16],
      "rects": [
        { "id": "top", "kind": "ui", "x": 0, "y": 0, "w": 1, "h": 0.1 },
        { "id": "captions", "kind": "caption", "x": 0.05, "y": 0.62, "w": 0.77, "h": 0.15 }
      ]
    }
  },
  "thirds": { "lines": [0.3333333333, 0.6666666667] },
  "letterbox": { "ratios": [2.39, 2.35, 1.85, 1.78] }
}
```

- `version`: 1. Ein Leser lehnt andere Versionen ab.
- `formats`: Schlüssel = Name des Zielformats (`9:16`, `4:5`, `1:1`); `aspect` = Breite, Höhe.
- `rects`: Rechtecke in **Bruchteilen des Zielbildes** (0 = links/oben, 1 = rechts/unten; `x + w` und `y + h` höchstens 1). `kind`:
  - `ui`: Bedienelemente der Plattform (Leiste oben, Textbereich unten, Spalte rechts). Gesichter und Text hier heraushalten.
  - `margin`: schmaler Sicherheitsrand an den Seiten.
  - `caption`: der Bereich, in dem Untertitel lesbar bleiben und frei von den `ui`-Flächen liegen.
- `thirds.lines`: Lage der Drittel-Linien (in beiden Richtungen).
- `letterbox.ratios`: Bildverhältnisse (Breite / Höhe) des Letterbox-Overlays.

**Lage des Bildes.** Ein breiteres Bild wird auf seine Mitte zugeschnitten (ein Hochkantschnitt behält die Mitte); ein schmaleres füllt die Breite und verliert oben und unten gleich viel (`deliveryWindow` in [src/greenscreen/zones.ts](../src/greenscreen/zones.ts)). Die Rechtecke liegen dann über diesem Ausschnitt.

Die Bridge liefert die Datei unter `/safe-zones.json`. `validateZones` in `zones.ts` prüft eine Datei; ein Test stellt sicher, dass App und Datei auf der Platte übereinstimmen.
