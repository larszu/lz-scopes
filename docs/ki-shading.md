# LZ Scopes mit einer KI shaden

## Erste Messung

1. Ab Version 1.20.2 in **Scopes → Touch Shading** auf **Simulator starten** klicken. In 1.20.0 den Simulator als Ziel wählen und **Shading aktiv** einschalten.
2. Unter **MCP aus** den Simulator als Bildeingang auswählen. **KI darf shaden** bleibt zunächst aus.
3. In einer neuen Sitzung des verbundenen KI-Clients diese Aufgabe stellen.

> Nutze LZ Scopes. Prüfe mit zwei Messungen Hauttöne, Weißabgleich und Clipping. Sende kein JPEG. Ändere nichts und nenne deine Messgrundlage. Wenn du weder Gesicht noch Farbtafel erkennst, sag das ausdrücklich.

Die Messung verwendet den freigegebenen Eingang. Die Gesichtserkennung liefert Rechtecke und Farbwerte im mittleren Bereich. Haare, Brillen, Schatten und Hintergrund können die Werte beeinflussen. Bei einer erkannten Classic-24-Tafel erhält die KI die Messwerte der Felder. Bei Log und HDR die gemeldete Transferfunktion beachten. Der Anteil der Signalwerte ab 100 % ist allein kein Nachweis für eine Überbelichtung.

## Mit der Kamera arbeiten

Unter **Kamera hinzufügen** das Steuerprotokoll wählen und die Verbindungsdaten eintragen. **Speichern und verbinden** anklicken. Sobald die Kamera verbunden ist, **Diese shaden** anklicken, Bild und Ziel prüfen und **Shading aktiv** einschalten. Eine vorhandene Kamera direkt in der Zielliste wählen. Externe Bridges und Companion sind unter **Verbindung und Steuerweg** erreichbar. Zum manuellen Shaden kann MCP ausgeschaltet bleiben.

Am gepunkteten Griff oder am Titel lassen sich Touch Shading, Kameraeinrichtung und ColorChecker-Abgleich verschieben. Die App merkt sich die Positionen einzeln. Esc während des Ziehens bricht die Bewegung ab. Ein Doppelklick auf den Titel setzt die Position zurück.

## Kleine Korrektur testen

**KI darf shaden** aktivieren. Vor einer echten Kamera prüfen, ob der ausgewählte Eingang tatsächlich zum Steuerziel gehört. Die Zuordnung trifft der Bildtechniker. Ein möglicher Auftrag für den Simulator ist

> Prüfe den Neutralabgleich. Ändere im Simulator nur bei messbarem Farbstich einen Weißkanal um höchstens zwei Schritte. Vergleiche mit dem nächsten Bild. Nimm die Änderung zurück, falls der Farbstich stärker wird.

Mit **MCP aus** oder durch Schließen von Touch Shading endet die Freigabe. Bereits gesendete Werte können an der Kamera erhalten bleiben. Die Änderungsfreigabe lässt sich separat abschalten. Bei gemeldetem Program-Tally, eingefrorenem Bild, laufender Geste oder fehlendem Livebild blockiert die App KI-Schreibzugriffe. Ein fehlendes Tally-Signal garantiert keine freie Kamera.

## Verbindung

Ab 1.20 enthält die Desktop-App den [MCP-Server mit stdio](https://modelcontextprotocol.io/specification/latest/basic/transports). Im KI-Client die Programmdatei als Befehl und `--lz-scopes-mcp` als einziges Argument eintragen. Das startet den Server ohne zweites Fenster. Die App für die Bildfreigabe zusätzlich normal öffnen.

Bei einer Installation im macOS-Programme-Ordner lässt sich die Verbindung für Codex so registrieren.

```sh
codex mcp add lz-scopes -- "/Applications/LZ Scopes.app/Contents/MacOS/LZ Scopes" --lz-scopes-mcp
```

Unter Windows die installierte `LZ Scopes.exe` wählen. Unter Linux eignet sich die ausführbare Datei der Installation. Vorhandene Verbindungen aus dem Quellordner bleiben gültig.

### Aus dem Quellordner

Für die Entwicklung mit Node.js und ausgechecktem Projekt im Projektordner ausführen.

```sh
npm ci
codex mcp add lz-scopes -- "$(command -v node)" "$PWD/mcp/server.mjs"
codex mcp get lz-scopes
```

Andere Clients starten Node mit dem absoluten Pfad zu `mcp/server.mjs` als Argument. App und Server müssen unter demselben lokalen Benutzer laufen. Bei einem eigenen Testprofil für beide denselben Wert von `LZS_USER_DATA` setzen.

Die Desktop-App öffnet während der Freigabe einen lokalen Port. Der Server liest das kurzlebige Zugangstoken aus `~/.lz-scopes/shading.json`. Die Datei vertraulich behandeln. Auch der lesende Zugriff erlaubt dem Client, mit `image: true` ein JPEG abzurufen. Die Bilderkennung läuft lokal. Der KI-Client kann Messwerte und abgerufene Bilder an seinen Anbieter übertragen. Nur freigeben, wenn das für das Material zulässig ist.

## Werkzeuge

| Werkzeug | Verwendung |
|---|---|
| `lz_scopes_status` | Ziel, unterstützte Regler, aktuelle Werte und Schreibfreigabe abfragen. |
| `lz_scopes_inspect` | Ein Bild mit maximal 960 Pixeln Kantenlänge auswerten. `faces` und `chart` sind voreingestellt, `image` ist aus. `faces: []` bedeutet kein Treffer, `faces: null` einen Fehler der lokalen Erkennung. |
| `lz_scopes_adjust` | Genau einen Regler ändern. `target` und `expected` aus dem aktuellen Status übernehmen. `delta` liegt bei ±1 bis ±4, beim simulierten Farbton bei maximal ±3 Grad. |
| `lz_scopes_undo` | Den letzten KI-Schritt am selben Ziel zurücknehmen, solange keine neuere Änderung vorliegt. |

Beispiel für einen Schritt bei einem gemessenen Ausgangswert von 128 im Simulator

```json
{"target":"sim","field":"whiteR","expected":128,"delta":2}
```

Zwischen Schritten mindestens 150 ms warten. Für die Erfolgskontrolle bei derselben Quelle eine neue `frameSeq` und die Reaktion der Kamera abwarten. Eine Sendebestätigung belegt nur den Versand.

Der [Integrationstest](../e2e/mcp.spec.ts) startet einen echten MCP-Client und die Desktop-App mit eigenem Profil. Für die [lesenden Prüffragen](../mcp/evaluation.xml) den Simulator mit den neutralen Startwerten wie unter „Erste Messung“ verwenden.
