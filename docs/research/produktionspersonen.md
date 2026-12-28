# Produktionspersonen im Multiview (#414)

## Bedienung

1. Im Bildpanel unter **Gesichter** die Option **Person manuell wählen** aktivieren. Alternativ einen Messrahmen um genau ein Gesicht ziehen und die manuelle Personenauswahl bestätigen. Eine zweite Erkennung verwirft mehrdeutige Rahmen. Der Modus **Temporäre IDs automatisch vergeben** zeigt zusätzlich lokale Detektornummern wie T12.
2. Im Bild einen Rahmen anklicken, **Neue Person anlegen** und **Verfolgen** nur für die gewünschte Person aktivieren. Eine neue Person ist zunächst ausgeschaltet. Die Nummer P1 gilt für alle Quellen der laufenden Produktion.
3. Auf der zweiten Kamera ebenfalls den Personenmodus einschalten und ihren Rahmen anklicken. Bei der passenden Person **Hier zuordnen** wählen. P1? ist ein Vorschlag anhand grober Farbe unter dem Kopf. Gleichartige Kleidung, Lichtwechsel oder eine andere Perspektive können Vorschläge verhindern oder verfälschen. Die Zuordnung stets im Bild prüfen.
4. Eine verlorene, verdeckte oder angehaltene Messung wartet auf eine neue Bestätigung. Auch derselbe wiederverwendete Detektorplatz genügt dafür nicht. Bei einer Bestätigung gilt der zuletzt gesetzte Wunsch. Das gilt auch nach **Alle stoppen** während der Abwesenheit.
5. Über **P** im Panelkopf die Zuordnungen je Kamera prüfen. **Hier lösen** trennt nur die aktuelle Quelle. **Zuordnung rückgängig** nimmt die letzte Zuordnung zurück. Das Quadrat im Kopf schaltet die Messung aller Produktionspersonen aus. **Projekt schließen** verwirft die flüchtigen Projektdaten und beendet die Personenmodi.

Die Funktion steuert ausschließlich Messbereiche der Scopes. Sie schaltet keine Bildquelle um und sendet weder PTZ- noch andere Motorbefehle. Bei fehlender gültiger Auswahl erhält die Messung einen leeren Bereich anstelle des gesamten Bilds. Die bisherige Gesichtserkennung bleibt separat verfügbar.

## Lokale Speicherung

Standardmäßig bleiben Zuordnungen nur in dieser Sitzung. Vor dauerhafter Verarbeitung im konkreten Einsatz sind Berechtigungen, Einbeziehung der Mitwirkenden und Datenschutz zu prüfen. Unter **Verschlüsseltes Projekt auf diesem Gerät** die Berechtigung bestätigen und ein eigenes Passwort mit mindestens zwölf Zeichen eingeben. Speichern aktualisiert das aktuell geöffnete Projekt. Für ein neues Projekt zuerst das alte schließen. Öffnen ersetzt die Sitzung und lädt nur Nummern und den Tracking-Wunsch. Jede neue Bindung an einen Rahmen muss erneut bestätigt werden.

**Person löschen** entfernt die Person aus der Sitzung. Zum Entfernen aus dem gespeicherten Stand das geöffnete Projekt erneut speichern. **Auswahl löschen** entfernt den gesamten ausgewählten Stand. Speichern oder Löschen in einem zweiten Fenster sperrt den bisherigen Stand im ersten Fenster und verwirft dort ungespeicherte Zuordnungen. Wer während des Speicherns Personen ändert oder den Dialog schließt, bricht den laufenden Speichervorgang ab. Ein gespeicherter Stand läuft 24 Stunden nach der ersten Speicherung ab, auch wenn zwischenzeitlich erneut gespeichert wurde. Abgelaufene Einträge werden beim Start, beim Auflisten und beim Öffnen sowie bei laufender Seite regelmäßig entfernt. Bei geschlossener Anwendung erfolgt die Bereinigung erst beim nächsten Start.

Web Crypto verschlüsselt den Stand mit AES-256-GCM. PBKDF2-SHA-256 leitet den Schlüssel mit zufälligem Salt und 600.000 Iterationen ab. Die zufällige Projekt-ID und der Ablaufzeitpunkt sind sichtbar und als Zusatzdaten authentifiziert. Ohne Web Crypto oder lokalen Webspeicher bleibt die temporäre Bedienung möglich. Keine Bilder, Gesichtsvorlagen, Farbhilfen, Quellennamen, Passwörter oder Schlüssel werden in den Stand übernommen. Es gibt keine Suche außerhalb des geöffneten Projekts.

## Schnittstelle und Camera Bridge (#417)

Scopes nutzt den lokalen BlazeFace-Detektor und den vorhandenen geometrischen Tracker aus `src/face.ts`. Die Zuordnung in `src/productionPeople.ts` benötigt weder DOM noch Videoelement. `observe(source, observations, now)` erwartet pro Quelle eine vollständige Beobachtungsliste mit lokalen Tracknummern, optionaler grober Farbverteilung und Mehrdeutigkeitsmarkierung. Fehlende Beobachtungen müssen explizit als leere Liste gemeldet werden. Ein Wechsel des Eingangs muss die bisherigen Bindungen ungültig machen. Auf diese Weise kann ein separater Dienst später dieselbe Logik verwenden.

Camera Bridge, untersucht bei `28ca891f`, nutzt in `packages/room-frame/src` einen eigenen Tracker und in `detector.worker.ts` RTMO sowie optional OSNet. Tracknummern sind dort ebenfalls lokal. Für eine gemeinsame Anbindung eignen sich beobachtete Rahmen ohne prädizierte Ausfallbilder, getrennt nach Quelle und Eingangswechsel. Ein Austausch von Gesichts- oder OSNet-Vektoren ist dafür nicht erforderlich. Dieser Stand startet keinen gemeinsamen Dienst. Die Scopes-Erkennung läuft weiterhin im Renderer und kann bei einer inaktiven Seite pausieren.

## Prüfung und Grenzen

Die Tests in `test/productionPeople.test.ts`, `test/peopleDetector.test.ts` und `test/peopleProject.test.ts` nutzen synthetische Eingaben. Sie prüfen unter anderem vertauschte Positionen, gleichzeitige Sichtbarkeit, wiederverwendete Tracknummern, Bildstillstand, Kachelwechsel, Sperre und Löschfrist. Ein Bildschnitt ohne erkennbaren Detektionsausfall bei ähnlicher Position und Kleidung kann weiterhin zu einer Fehlzuordnung führen.

Lokale Stichprobe mit acht vorbereiteten RGBA-Bildern in 1920 × 1080 und je sechs Rahmen, 100 Warmläufen und 1.000 Durchläufen. Für `updatePeople` über alle acht Quellen lagen der Median bei 0,070 ms und das 95. Perzentil bei 0,199 ms. Diese Werte betreffen nur die Zuordnungslogik einschließlich Farbstichproben. Eingangsverzögerung, GPU-Auslesen, Detektor und Anzeige fehlen. Die Abnahme mit realen Mehrkamera-Streams und die Bedienprüfung im Browser stehen noch aus.
