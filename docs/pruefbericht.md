# LZ Scopes · Prüfbericht zur Desktop-Vorschau

Stand 21. Dezember 2026, macOS auf Apple Silicon. Die lokale App ist mit Developer ID signiert. Die [FFmpeg-Pakete mit librist](https://github.com/larszu/lz-scopes/releases/tag/ffmpeg-9.0.2-lzs3) wurden für alle fünf Zielarchitekturen gebaut und ihre Prüfsummen abgeglichen. Die Prüfung deckt alle 14 beim Abruf offenen Issues ab. Der Arbeitsstand im Repository und die Abnahme auf Produktionshardware sind getrennt aufgeführt.

## KI, Messung und Gesichtstracking

**Zum Ausprobieren** im Bildpanel die Einstellungen öffnen und unter **Bildinfos** die technischen Werte umschalten. Klick setzt einen Messpunkt, Umschalt-Klick fügt weitere hinzu. Im Simulator kann man mit dem [MCP-Server](ki-shading.md) ein Bild analysieren und eine kleine Farbkorrektur testen.

Die Zuordnung der Gesichter berücksichtigt jetzt Bewegung und Größe aller erkannten Gesichter gemeinsam. Die Markierungen sind bei langsamer Bewegung stärker geglättet. Bei kurzen Aussetzern bleiben die Nummern bis zu zwei Erkennungszyklen reserviert. In dieser Zeit fließen keine geschätzten Gesichtswerte in die Messung ein. Bei vollständiger Verdeckung oder sehr ähnlichen Bewegungen kann die Zuordnung wechseln. Vor einer Korrektur die markierte Person prüfen.

## Bearbeitete Issues

| Issue | Stand der Vorschau | Verbleibende Abnahme |
|---|---|---|
| [#341](https://github.com/larszu/lz-scopes/issues/341) | Die technischen Werte rechts lassen sich pro Bildpanel ausblenden. Markierungen und Uhr bleiben erhalten. Die Einstellung wird gespeichert. | Umschalten, Messpunkte und Speicherung im Desktop-Test geprüft. |
| [#340](https://github.com/larszu/lz-scopes/issues/340) | Manueller Update-Check, signiertes Manifest, Versions-, Paket- und Lizenzprüfung, Download nach Zustimmung, Größen- und Hashprüfung vor Freigabe. Die Installation bleibt ein separater Schritt. | Die Signierung des Manifests ist eingerichtet. Upgrade und Neustart mit den endgültigen Installern auf jeder Plattform prüfen. Ohne eingebetteten Schlüssel bleibt die Prüfung deaktiviert. |
| [#330](https://github.com/larszu/lz-scopes/issues/330) | Der Stand auf main enthält bereits die auf acht Gruppen verteilten Tests. Der [geprüfte CI-Lauf](https://github.com/larszu/lz-scopes/actions/runs/49954094144) war erfolgreich. | Ergebnisse der aktuellen CI vor Freigabe prüfen. |
| [#323](https://github.com/larszu/lz-scopes/issues/323) | Offline-Lizenzdatei, Dialog, Prüfung in Oberfläche und Bridge sowie Release-Prüfung. Free/Pro im Vorschaumodus getestet. | Die Lizenzpflicht bleibt bis zum Verkaufsstart aus. Eine gültige Kaufdatei und das Upgrade über die Lizenzgrenze im installierten Produkt testen. |
| [#311](https://github.com/larszu/lz-scopes/issues/311) | Quelle und Scopes separat benennen, skalieren, starten, neu verbinden und stoppen. Layout speichert Ausgänge, Solo und Referenz. Eine eingefrorene Referenz wird beim Laden neu aufgenommen. Kein automatischer Sendestart. | Zwei simulierte Empfänger zeigen die Maske nur im Scope-Ausgang. Reale NDI®-Empfänger und Verbindungsabbrüche im Netz bleiben zu prüfen. |
| [#310](https://github.com/larszu/lz-scopes/issues/310) | QC erfasst unerwartete Balken je Kante über mehrere Bilder mit Toleranz, Position und Zeitbezug. Standbilder ermöglichen die Sichtprüfung. Pausierte Frames werden nicht doppelt gezählt. | Letterbox, Pillarbox und Abblenden synthetisch geprüft. Den Sprung bei variablen Bildraten mit Produktionsdateien prüfen. |
| [#309](https://github.com/larszu/lz-scopes/issues/309) | Farbton, Sättigung und Luminanz können mit Rechteck, Ellipse oder Freihandmaske kombiniert werden. Vorschau, Scope-Filter und Zurücksetzen sind integriert. | Pixeltests für alle GPU-Pfade bei HDR und 4K auf weiteren Grafiktreibern ergänzen. |
| [#308](https://github.com/larszu/lz-scopes/issues/308) | Kürzere FFmpeg-Analyse für bekannte Helferformate und begrenztes Vorlesen bei stockender DeckLink-Ausgabe. Mit simuliertem Eingang geprüft. | Den gemeldeten Langzeitfehler mit einer echten DeckLink unter Windows nachstellen. Bildversatz, Aussetzer, Speicher und 16 Audiokanäle mitloggen. |
| [#306](https://github.com/larszu/lz-scopes/issues/306) | NDI®-Timecode, Zeitstempel, XML und lesbare Geräteangaben. Fehlender Timecode wird von Zeitcode null unterschieden. | Parser und nativer Helfer geprüft. Auf diesem Mac fehlte die NDI®-Laufzeit für den echten Empfang. |
| [#305](https://github.com/larszu/lz-scopes/issues/305) | Bis zu neun benannte Messpunkte mit normierten Koordinaten, Werten, Markern und [Steuerbefehlen](control-api.de.md). | Farbfeld, Auslesen und Speichern getestet. Bei HDR die absoluten Werte mit einem Referenzsignal abgleichen. |
| [#304](https://github.com/larszu/lz-scopes/issues/304) | RIST Simple und Main einschließlich Verluststatistiken mit FFmpeg 9.0.2-lzs3 über die Bridge lokal gesendet und empfangen. Die letzte Messung ergab 25 bzw. 27 Bilder ohne gemeldeten Verlust. | Verschlüsselte Gegenstelle und Paketverlust im Netz testen. Die Paketprüfung verlangt librist. |
| [#302](https://github.com/larszu/lz-scopes/issues/302) | Schwebende Overlay-Szenen mit einstellbarer Deckkraft, Durchklicken, Bildschirmposition und Tastenkürzeln. | Geometrie und Trefferflächen automatisiert getestet. Mehrere Monitore mit gemischter Skalierung, Resolve und Windows offen. |
| [#301](https://github.com/larszu/lz-scopes/issues/301) | Alpha im Bild, Messpunkt, Histogramm, Waveform und QC. TIFF und NDI®-Formate mit Alpha werden berücksichtigt. | Alle Codecs und Keyer mit Referenzmaterial prüfen. Bereits beim Dekodieren auf 0 bis 1 begrenzte EXR-Alpha-Werte lassen sich nachträglich nicht als Bereichsüberschreitung erkennen. |
| [#116](https://github.com/larszu/lz-scopes/issues/116) | Die lokalen Helfer wurden geprüft. Es war keine DeckLink verfügbar. | Der Gerätetest bleibt offen. Windows, UltraStudio/DeckLink, Audio-Interfaces, NDI® und ST 2110 benötigen die passende Umgebung. |

## 1080i50 und Bedienung

Ein simulierter DeckLink-Eingang liefert zwei zeitlich versetzte Halbbilder pro 40 ms. Der Test prüft die Halbbildreihenfolge, die Bildrate der FFV1-Aufnahme und die Position der bewegten Kante nach dem Dekodieren. In 50p liegen die Zeitstempel 20 ms auseinander. Der Test deckt die Bildverarbeitung ab. Eine Aufzeichnung mit den 16 Audiokanälen der UltraStudio ist damit nicht belegt. Der direkte Helferpfad zeichnet bisher nur das Bild auf. LUTs und Messmarkierungen erscheinen ausschließlich in der Anzeige.

Beim Ziehen der Panel-Kopfzeile wurden Tausch, Teilung, Abbruch und Wiederherstellung nach dem Neustart geprüft.

## Patch 1.20.4

Bei der Aufnahme vom simulierten DeckLink-Eingang liefen Bildzähler und Messwerte sowohl mit nativer v210-Vorschau als auch mit 50p-Deinterlacing weiter. Die Tests lesen die erzeugten Dateien mit FFprobe aus. Bei simuliertem Rückstau endet nur der betroffene Schreibprozess. Der Ringpuffer erhält weiter alle Bilder. Die reale Abnahme bleibt Teil von [#116](https://github.com/larszu/lz-scopes/issues/116).

Die Fenster für Touch Shading, Kameras und ColorChecker-Abgleich speichern ihre Position. Ein Test verschiebt die Leiste bei aktivem Simulator, öffnet sie erneut, prüft die Position bei kleinerem Fenster und setzt sie per Doppelklick zurück. Die Oberfläche bleibt neutralgrau, auch beim Laden eines alten Layouts. Die Suche filtert die Bereiche der Einstellungen. Auf kleinen Bildschirmen lassen sich die Reiter horizontal scrollen. Die Prüfung langer Quellennamen im Sechserlayout umfasst fünf Fensterbreiten von 850 bis 1.440 Pixeln. Für das CIE-Diagramm prüft ein Geometrietest mit drei Panelgrößen, dass Achsenbeschriftung, Farbraumanteile und Glättungshinweis eigene Zeilen erhalten.

Der Test mit FFV1 prüft die bewegten Halbbilder, Bildzähler und Messwerte während der Aufnahme sowie den Grund für das Aufnahmeende. Die Testquelle liefert ihre Bilder für diesen Test mit 120 ms Abstand, da die Browserdiagnose die Videodaten mitliest. Mit `LZS_FAKE_FRAME_MS=40` läuft die Quelle mit Echtzeit-Takt. Unter Last kann FFV1 den Puffer füllen. Die App meldet das und stoppt die betroffene Aufnahme.

Bei einem separaten Echtzeittest auf diesem Mac mit simuliertem 1080i50-Signal, Deinterlacing auf 50p und aktivem Ringpuffer wurden drei ProRes-Aufnahmen mit VideoToolbox abgeschlossen. FFprobe meldete jeweils 1920 × 1080 bei 50 Bildern pro Sekunde, 10 Bit und 4:2:2. Neun Messpunkte im Livebild bestätigten während jeder Aufnahme die Bewegung der Testkante. Die App prüft die Hardwareunterstützung für die gewählte Auflösung und nutzt andernfalls den Software-Encoder.

## Weitere Prüfungen und Auslieferung

1. **Kamerasteuerung absichern.** Bei zwei Kameras die Zuordnung von Bild und Steuerziel, wechselndes Tally, Verdeckung und Rücknahme mit realer Hardware prüfen. Bei fehlender eindeutiger Zuordnung wäre eine zweite Bestätigung direkt im Kamerabild sinnvoll.
2. **Latenz messen.** Für eine längere 1080p50- und 4K-Sitzung gleichzeitig Tracking, Masken und beide Ausgänge nutzen. Pro Quelle Bildalter, ausgelassene Frames und Speicherverbrauch messen. Die Bildauswertung von MCP sollte bei messbaren Aussetzern in einen Worker umziehen.
3. **Auslieferung prüfen.** Für macOS sind [Developer ID Application](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/) und Notarisierung eingerichtet. Für Windows stehen die Identitätsprüfung und das öffentliche Profil von [Azure Artifact Signing](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart) vor der Signatur. Die Prüfschritte in [release.yml](../.github/workflows/release.yml) kontrollieren Signatur und Notarisierung bzw. Herausgeber und Zeitstempel.
4. **Update-Signierung.** Der öffentliche Ed25519-Schlüssel für `LZS_UPDATE_PUBLIC_KEY` wird als Base64-kodiertes SPKI-DER eingebettet. Der zugehörige private Schlüssel gehört als Base64-kodiertes PKCS#8-DER ausschließlich ins Release-Secret `LZS_UPDATE_SIGNING_KEY`. Die GitHub-Umgebungen `macos-signing`, `windows-signing` und `update-signing` sind auf Release-Tags beschränkt. Bis zur Identitätsfreigabe gilt die Ausnahme für Windows ohne Authenticode jeweils nur für den im Workflow ausdrücklich genannten Tag. Die Prüfsummen der Downloads stehen im signierten Manifest. Lizenz-, Update- und Betriebssystemsignaturen haben getrennte Aufgaben. Die erste Version mit Vertrauensschlüssel muss über den regulären Installationsweg verteilt werden.

## Reproduzierbare lokale Prüfungen

```sh
npm run build
npm test
npm run lang:check -- --strict
npx tsc -p e2e --noEmit
node scripts/lizenz-schluessel.mjs
npx playwright test -c e2e/playwright.config.ts 'field-rate|/record\.spec|quick-shading|bridge-reconnect|/shading\.spec|/mcp\.spec|/measurement\.spec|/match\.spec'
```

Die Tests für die eingebaute Camera Bridge benötigen das zum Projekt passende Bundle. Die Desktop-Tests starten die Camera Bridge in einem eigenen Profil auf einem freien Port. Über `LZS_E2E_EXECUTABLE` kann derselbe Test direkt die verpackte Anwendung starten. Ausschließlich ein Testsystem ohne aktive Kameras verwenden.

Für 1.20.4 bestanden lokal 1.471 Tests in 166 Dateien mit dem mitgelieferten FFmpeg. 10 Tests wurden übersprungen.

## Ergebnis der lokalen Prüfungen für 1.20.0

- Der TypeScript- und Vite-Bau lief durch. Vitest meldete 1.465 bestandene und 10 übersprungene Tests in 165 Dateien. Sprachprüfung, E2E-Typprüfung und Prüfung der geänderten GitHub-Workflows waren erfolgreich.
- Im ausgewählten Durchlauf mit 57 Desktop-Tests bestanden 55 sofort. Zwei Kamera-Tests verloren die gemeinsam genutzte Camera Bridge, als die parallel gestartete App geschlossen wurde. Beide bestanden im getrennten Nachlauf. Die App prüft beim erneuten Verbinden jetzt auch, ob eine externe Bridge noch erreichbar ist.
- Direkt in der signierten lokalen App bestanden 16 Tests einschließlich des neuen Ausfalltests, der MCP-Freigabe, Rücknahme, Maskierung und Messpunkte. Der separate Starttest mit leerem Profil bestätigte sechs Panels, die Steuer-API und RIST. Die lokale Ad-hoc-Signatur bestand die strenge rekursive Prüfung mit `codesign`.
- Die komplette plattformübergreifende E2E-Sammlung wurde nicht ausgeführt. Die Prüffragen für KI-Clients sind als [XML](../mcp/evaluation.xml) hinterlegt. Automatisiert getestet ist das MCP-Protokoll mit dem Simulator. Wie zuverlässig ein Modell reale Kameras unter wechselndem Licht angleicht, bleibt zu messen.
