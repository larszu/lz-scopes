Notes for the next release (not published; copy to `docs/releases/<tag>.md` when tagging).

## English

- **Opple Light Master removed.** The connection to the Opple Light Master (Bluetooth protocol, colour matrices, flicker constants, reference data) is gone, because the numbers came from a decompiled vendor app. The light meter dialog, light scopes, grid, comparison and target keep working with ArgyllCMS instruments and spectrum files. The LED-wall light-meter check measures with the active meter; the flicker measurement of the Light Master is gone. Saved Opple devices are dropped from the device list. Releases up to and including v1.19.0 still contain the old code (they are not changed).

## Deutsch

- **Opple Light Master entfernt.** Die Anbindung des Opple Light Master (Bluetooth-Protokoll, Farbmatrizen, Flimmer-Konstanten, Referenzdaten) ist entfernt, weil die Zahlen aus einer dekompilierten Hersteller-App stammten. Lichtmesser-Fenster, Licht-Ansichten, Raster, Vergleich und Ziel funktionieren weiter mit ArgyllCMS-Geräten und Spektrumdateien. Die Lichtmesser-Prüfung der LED-Wand misst mit dem aktiven Gerät; die Flimmermessung des Light Master entfällt. Gemerkte Opple-Geräte verschwinden aus der Geräteliste. Releases bis einschließlich v1.19.0 enthalten den alten Code noch (sie bleiben unverändert).
