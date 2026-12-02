# lz-wincap – HDR-Bildschirmaufnahme unter Windows (#204)

Nimmt einen Bildschirm des Bridge-Rechners so auf, wie Windows ihn an das Display schickt, und schreibt die Bilder im Helfer-Protokoll (`docs/frame-protocol.de.md`) auf stdout. Die Bridge startet ihn für Quellen `wincap:<Display-Nr.>` („+ Quelle → Bildschirm (HDR, Windows)“). Nur Windows 10 1803 oder neuer; macOS (ScreenCaptureKit) und Linux (Portal) sind eigene Themen.

- **Verfahren:** DXGI Desktop Duplication (`IDXGIOutput5::DuplicateOutput1`). Das Display-Format kommt aus `IDXGIOutput6::GetDesc1` (`ColorSpace`, `MaxLuminance`, `MinLuminance`). Der Code entstand ausschließlich aus der Microsoft-Dokumentation; kein Code aus HDRScopes (GPL) wurde angesehen oder übernommen.
- **HDR-Display:** Der Helfer verlangt `DXGI_FORMAT_R16G16B16A16_FLOAT` (scRGB: linear, Rec.709-Primärvalenzen, **1,0 = 80 cd/m²**), ersatzweise `R10G10B10A2_UNORM` (HDR10, PQ/Rec.2020). scRGB wird in **linearem Licht** gemittelt (ganzzahliger Faktor bis `--width`) und dann nach **PQ** (ST 2084, 1,0 = 10 000 cd/m²) kodiert: 16 bit R′G′B′ (`rgb48le`), INFO `transfer: smpte2084`, `primaries: bt709`, `range: pc`. Negative scRGB-Werte (Farben außerhalb von Rec.709) werden dabei auf 0 geklemmt. Die Skope bekommen so Kurve und Primärvalenzen; die Spitzenleuchtdichte des Displays steht als `maxNits` in INFO.
- **SDR-Display:** `B8G8R8A8_UNORM`, 8 bit, `transfer: iec61966-2-1` (sRGB), Bild unverändert (Mittelung der Codes).
- **Rate:** `--fps N` (Standard 30, bis 120). Desktop Duplication liefert nur bei Änderungen; der Helfer wiederholt das letzte Bild einmal pro Sekunde, damit die Skope am Leben bleiben. Nach `DXGI_ERROR_ACCESS_LOST` (Moduswechsel, HDR ein/aus, UAC, Sperrbildschirm) öffnet er die Aufnahme neu (bis 10 s) und schickt ein neues INFO.
- **Verkleinern:** `--width N` wie bei `lz-ndi`: ganzzahliger Faktor, solange das Bild mindestens N breit bleibt (4K → 960 px = Faktor 4). 4K FP16 sind 66 MB je Bild; der Rest läuft über die Bridge.

```sh
npm run build:helpers                      # unter Windows baut das auch lz-wincap (cl, d3d11.lib, dxgi.lib)
helpers/bin/lz-wincap.exe --list           # {"ok":true,"outputs":[{"index":0,"name":"\\\\.\\DISPLAY1","hdr":true,"colorSpace":"scrgb","maxNits":1000,…}]}
helpers/bin/lz-wincap.exe --capture 0 --width 960 --fps 30    # Helfer-Protokoll auf stdout
helpers/bin/lz-wincap.exe --selftest       # scRGB → PQ, Halbfloat, 10 bit, Mittelung; läuft auch ohne Monitor und auf jeder Plattform
node scripts/build-helpers.mjs wincap      # auf macOS/Linux nur für den --selftest
```

**Geprüft:** Übersetzung und `--selftest` im CI (windows-latest, ohne Display); Bridge-Weg mit einem Stand-in (`test/fixtures/fake-wincap.mjs`). **Nicht geprüft:** echte Aufnahme an einem HDR-Display (Windows-Rechner nötig), Leistung bei 4K (CPU-Auslesen des Staging-Bildes), Multi-GPU-Rechner, gedrehte Displays, Schutz-Inhalte (bleiben schwarz).

**Windows-Einstellungen:** *Einstellungen → System → Anzeige → HDR verwenden* an; der Prozess muss auf dem Desktop des angemeldeten Benutzers laufen (kein Dienst, keine RDP-Sitzung ohne GPU).
