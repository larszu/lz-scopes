# Studio 3D – Prüfstand vom 29.12.2026

## Handkontakt (#410)

Das Skript `scripts/simulator3d/hand-reference.py` rendert die Originalszene mit bpy in einen neuen Unterordner. Die Referenzdatei bleibt unverändert. Für den Spielvergleich nach `npm run build` den lokalen Server starten und dessen Adresse einsetzen. Das Zielverzeichnis muss existieren.

```sh
python scripts/simulator3d/hand-reference.py /pfad/Bildregie.blend /pfad/vergleich
HEADED=1 node scripts/simulator3d/check-hands.mjs http://127.0.0.1:PORT /pfad/vergleich
npx vitest run test/simHand.test.ts
```

Der Browser bedient die Regler mit Mausereignissen. Die Probe dient zur Sitzplatzwahl und Messung. Der Test prüft auch die anderen CCUs sowie das Bild der ausgewählten Kamera. Spiel.json und Screenshots bleiben lokal.

| Griff | Vorher | Nachher |
|---|---:|---:|
| Iris CAM 1 bis 4, jeweils | 160 | 196 |
| Weißabgleich Rot CAM 1 | 128 | 138 |
| Weißabgleich Blau CAM 4 | 128 | 138 |

Die Kontaktprüfung ergab bei 1.076 Stichproben maximal 7,1 mm Abstand. Die Messung gilt für die getesteten Kontaktpunkte. Lars’ Sichtprüfung am Trackpad steht aus.

Je 60 Bildintervalle bei 1440 × 900 im sichtbaren Chromium auf Apple M1 Pro mit ANGLE Metal, außerhalb der Screenshots.

| Zustand | Bilder/s | 95. Perzentil | Renderer-Hauptthread belegt | Zeichenaufrufe | Dreiecke |
|---|---:|---:|---:|---:|---:|
| Ruhend | 36,1 | 58,5 ms | 91,7 % | 316 | 464.866 |
| Iris gehalten | 37,5 | 60,0 ms | 93,9 % | 316 | 461.638 |

Die längsten Bildintervalle überschreiten das Budget von 33,3 ms für 30 Bilder/s. Die Geometriezahlen beschreiben die Renderlast. Eine isolierte GPU-Zeit wurde nicht gemessen.

## Intercom (#381)

```sh
LZS_REQUIRE_LOCAL_SPEECH=1 npx playwright test -c e2e/playwright.config.ts simulator-crew.spec.ts --headed
```

Mit LZS_E2E_EXECUTABLE als Pfad zur signierten Anwendung und dem Filter `-g 'Mission opening'` läuft der Einstieg im Desktop-Paket. Die deutsche Begrüßung lief im Offline-Browser rund 3,97 s und im signierten macOS-Testpaket 4,06 s bei 75 % Sprachlautstärke. Die Untertitel stimmten bei Beginn und Ende mit der Ansage überein. Das sind Start- und Endereignisse der lokalen Sprachsynthese. Die Hörprobe an beiden Ausgängen steht aus.
