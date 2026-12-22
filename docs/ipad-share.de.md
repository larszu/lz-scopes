**Deutsch** | [English](ipad-share.md)

# Auf ein iPad teilen

Ein iPad im selben WLAN wird zweiter Bildschirm, Bildmonitor mit den Overlays oder Bedienfeld für LZ Scopes auf dem Rechner. Auf dem iPad muss nichts installiert und keine Adresse getippt werden: **Ausgabe → Auf iPad teilen …**, QR-Code scannen, fertig.

## Wie es arbeitet

Die Bridge in der Desktop-App hört normalerweise nur auf `127.0.0.1` – kein anderes Gerät kommt heran. Beim Teilen öffnet sie **einen zweiten Zugang derselben Bridge** im lokalen Netz, meldet ihn per Bonjour an und gibt einen **Kopplungs-Token** aus. Den trägt der QR-Code. Wird das Teilen beendet, schließt der Zugang, der Token gilt nicht mehr und offene Seiten fallen ab.

Der Port ist der Port der Bridge + 1 (also 4193 bei den üblichen 4192), und ein freier, wenn der belegt ist; `LZS_SHARE_PORT` setzt ihn von Hand. Dialog, QR-Code und Kurzadresse tragen immer den Port, der wirklich gilt.

Dafür braucht es keine Umgebungsvariable und keinen Neustart. `LZS_HOST=0.0.0.0` (docs/ios.de.md) gibt es weiter und ist der ältere, dauerhafte Weg; das Teilen ist der, den man für einen Job einschaltet und danach wieder aus.

## Am Rechner

1. **Ausgabe → Auf iPad teilen …**
2. **Teilen** – der Dialog zeigt dann QR-Code, Kurzadresse und Kopplungscode.
3. Die iPad-Kamera über den QR-Code halten und die angebotene Seite öffnen.

Der Dialog listet die iPads, die gerade da sind, und welchen Job jedes macht. „Beim Start von LZ Scopes wieder teilen“ holt das Teilen beim nächsten Start zurück, mit neuem Token und neuem Code.

Bei mehreren Netzwerken (WLAN und Ethernet) steht über dem QR-Code eine Auswahl: das Netz nehmen, in dem auch das iPad ist.

Ohne Scanner lässt sich die Kurzadresse in Safari eintippen: `http://<Adresse>:<Port>/t/<Kopplungscode>`, etwa `http://192.168.1.20:4193/t/481502`. Sie führt zur selben Seite.

## Am iPad

Die Seite fragt, was dieses iPad sein soll. Die Wahl bleibt gespeichert; „Aufgabe wechseln“ unten fragt erneut.

| Aufgabe | Was man bekommt | Was es kostet |
|---|---|---|
| **Zweiter Bildschirm** | LZ Scopes selbst, mit eigenem Layout, eigenen Panels und Touch. Quellen: „+ Quelle → Gefunden“ listet die Capture-Karten, NDI-Sender und Netzwerk-Eingänge des Rechners – sie öffnen über die Bridge. | das iPad rechnet die Scopes selbst und holt das Bild über WLAN |
| **Bild mit Overlays** | Was der Rechner ausgibt: das Bild eines Ausgabefensters mit den Mess-Overlays darüber, als MJPEG. „Bild anfordern“ bittet den Rechner, ein Ausgabefenster zu öffnen, wenn keins läuft. | wenig – das iPad zeigt nur ein Bild; am Rechner öffnet ein Ausgabefenster |
| **Fernbedienung** | Quellen, Kameras, Layout-Vorgaben, Szenen, Einfrieren, Aufnahme, Testbilder und die Messwerte (Clipping, Schwarz, Weiß, Lautheit) der aktiven Quelle. | nichts der Rede wert |

Die Seite läuft in Safari. „Zum Home-Bildschirm“ macht sie bildschirmfüllend ohne Browserleisten.

**iPad-App:** Die Capacitor-App (docs/ios.de.md) findet einen geteilten Rechner von selbst – Einstellungen → Bridge → „Bridge im Netzwerk suchen“. Dass diese Ankündigung überhaupt stattfindet, macht das Teilen, solange die Bridge sonst nur auf `127.0.0.1` hört.

## Was das iPad darf

Der Kopplungs-Token ist das, was das Teilen ausgibt, und der zweite Zugang prüft ihn vor allem anderen:

- **Ohne Token** liefert der geteilte Port die Seite (`/tablet`, `/ipad`, `/t/<Code>`) und die Dateien der App – sonst nichts. Bilder, Ströme, Aufnahmen, Geräte und Steuern (`/api/…`, `/out/…`, `/rec/…`, jeder WebSocket) antworten `403`.
- Die Seite legt den Token beim Öffnen in einen **Cookie** (`lzs_share`, HttpOnly, SameSite=Lax). Damit arbeiten zweiter Bildschirm, Bild und Bedienfeld, ohne dass er an eine Adresse nach der anderen gehängt wird.
- Das **Ein- und Ausschalten** (`/api/tablet`) bleibt beim Rechner, auf dem die Bridge läuft – mit Token wie ohne.
- Eine Seite **fremder Herkunft** wird auch mit Token abgewiesen (Origin-Prüfung wie bei der Control-API).
- Der Token hat 32 Hex-Zeichen, der Kopplungscode sechs Ziffern; beide sind bei jedem Einschalten neu und mit dem Ausschalten weg. Nach zehn falschen Codes antwortet die Kurzadresse nicht mehr – der QR-Code geht weiter, einen neuen Code gibt es durch Aus- und wieder Einschalten.
- Das ist der eine Unterschied zu `LZS_HOST=0.0.0.0` (docs/ios.de.md), wo die ganze Bridge für jeden im Netz offen steht.

Fernbedienen ist eine Pro-Funktion (`companion`, dieselbe Schranke wie Bitfocus Companion und die Control-API). Zweiter Bildschirm und Zusehen beim Bild sind für sich nicht gesperrt; dass das iPad den Rechner **bittet, ein Ausgabefenster zu öffnen**, läuft über die Control-API und ist Pro wie das Fernbedienen – wird das Fenster am Rechner von Hand geöffnet, bleibt der Spiegel frei.

## Grenzen

- Geprüft mit Unit-Tests und der Bridge von Ende zu Ende (`test/tablet.test.ts`): zweiter Zugang im Netz, die Schranke davor, der Kopplungs-Cookie, Kopplungscode samt Grenze, Herzschlag und Ausschalten. **Nicht mit einem echten iPad geprüft** – hier steht keins, wie beim Rest von docs/ios.de.md.
- Der zweite Bildschirm lässt das Netz das Bild tragen. Wie gut das im 5-GHz-WLAN mit 1080p oder UHD geht, ist offen; der Bildspiegel ist der sparsame Weg und der Rückfall.
- „Bild mit Overlays“ öffnet am Rechner ein Ausgabefenster (dort entsteht das Bild). Wird es dort geschlossen, endet der Spiegel.
- Ton wird nicht geteilt.
- Geteilt wird über `http://`, nicht `https://`: eine Adresse im lokalen Netz bekommt kein Zertifikat. Safari warnt bei einfachen Seiten nicht; nichts auf der Seite braucht einen sicheren Kontext.

## Für Skripte

| Pfad | Wofür |
|---|---|
| `GET /api/tablet` | Zustand, Adressen, Kopplungscode, Token, Geräte (nur dieser Rechner) |
| `POST /api/tablet` `{"on":true\|false}` | Teilen ein- oder ausschalten (nur dieser Rechner) |
| `GET /api/tablet/ping?mode=<Job>&token=<Token>` | Herzschlag eines Tablets, damit der Dialog es listen kann |
| `GET /tablet`, `GET /ipad` | die Seite (nimmt den Token als `?k=` und setzt den Cookie `lzs_share`) |
| `GET /t/<Code>` | die getippte Kurzadresse; antwortet `302` auf `/tablet?k=<Token>` |

```bash
B=http://127.0.0.1:4192/api/tablet
curl -s -H 'content-type: application/json' -d '{"on":true}' $B | jq '{port, code, urls}'
curl -s $B | jq '.devices'
curl -s -H 'content-type: application/json' -d '{"on":false}' $B | jq .on
```
