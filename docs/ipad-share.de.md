**Deutsch** | [English](ipad-share.md)

# Auf ein iPad teilen

Ein iPad im selben WLAN wird zweiter Bildschirm, Bildmonitor mit den Overlays oder Bedienfeld für LZ Scopes auf dem Rechner. Auf dem iPad muss nichts installiert und keine Adresse getippt werden: **Ausgabe → Auf iPad teilen …**, QR-Code scannen, fertig.

## Wie es arbeitet

Die Bridge in der Desktop-App hört normalerweise nur auf `127.0.0.1` – kein anderes Gerät kommt heran. Beim Teilen öffnet sie **einen zweiten Zugang derselben Bridge** im lokalen Netz und gibt einen **Kopplungs-Token** aus. Den trägt der QR-Code. Wird das Teilen beendet, schließt der Zugang, der Token gilt nicht mehr und offene Seiten fallen ab.

Der Port ist der Port der Bridge + 1 (also 4193 bei den üblichen 4192), und ein freier, wenn der belegt ist; `LZS_SHARE_PORT` setzt ihn von Hand. Dialog, QR-Code und Kurzadresse tragen immer den Port, der wirklich gilt.

Dafür braucht es keine Umgebungsvariable und keinen Neustart. `LZS_HOST=0.0.0.0` (docs/ios.de.md) gibt es weiter und ist der ältere, dauerhafte Weg; das Teilen ist der, den man für einen Job einschaltet und danach wieder aus.

## Am Rechner

1. **Ausgabe → Auf iPad teilen …**
2. **Teilen** – der Dialog zeigt dann QR-Code, Kurzadresse und Kopplungscode.
3. Die iPad-Kamera über den QR-Code halten und die angebotene Seite öffnen.

Der Dialog listet die iPads, die gerade da sind, und welchen Job jedes macht. „Beim Start von LZ Scopes wieder teilen“ holt das Teilen beim nächsten Start mit derselben Kopplung zurück: Gekoppelte iPads verbinden sich ohne neuen Code. Wer das Teilen von Hand beendet, beendet auch die Kopplung.

Bei mehreren Netzwerken (WLAN und Ethernet) steht über dem QR-Code eine Auswahl: das Netz nehmen, in dem auch das iPad ist. Die Wahl bleibt gespeichert.

Ohne Scanner lässt sich die Kurzadresse in Safari eintippen: `http://<Adresse>:<Port>/t/<Kopplungscode>`, etwa `http://192.168.1.20:4193/t/481502`. Sie führt zur selben Seite.

## Am iPad

Die Seite fragt, was dieses iPad sein soll. „Aufgabe wechseln“ fragt erneut; beim Neuladen bleibt die Aufgabe.

| Aufgabe | Was man bekommt | Was es braucht |
|---|---|---|
| **Zweiter Bildschirm** | LZ Scopes selbst in einem eigenen Fenster mit Touch. Es beginnt mit Anordnung und Quellen des Rechners und geht von da an eigene Wege. | Das iPad rechnet die Scopes selbst und holt das Bild unkomprimiert über WLAN: 640 px Breite mit 25 fps sind rund 184 Mbit/s, 960 px rund 415 Mbit/s. |
| **Bild mit Overlays** | Was der Rechner ausgibt: die aktive Quelle mit den Mess-Overlays oder die Scopes des Rechners („Bild“ / „Scopes“). | Wenig, das iPad zeigt nur JPEG-Bilder. In der Desktop-App geht am Rechner kein Fenster auf, in der Browser-Fassung schon. |
| **Fernbedienung** | Quellen, Kameras, eigene Layouts und Anordnungen, Szenen, Einfrieren, Aufnahme, Testbilder und die Messwerte der aktiven Quelle. | Fast nichts. |

Die Seite läuft in Safari. „Zum Home-Bildschirm“ macht sie bildschirmfüllend ohne Browserleisten. Für längere Einsätze die automatische Sperre des iPads ausschalten (Einstellungen → Anzeige & Helligkeit): Eine Seite über `http://` kann den Bildschirm nicht wach halten.

Die **iPhone- und iPad-App** (docs/ios.de.md) kann sich noch nicht mit einem geteilten Rechner koppeln. Dafür Safari nehmen.

## Was das iPad darf

Der Kopplungs-Token ist das, was das Teilen ausgibt, und der zweite Zugang prüft ihn vor allem anderen:

- **Ohne Token** liefert der geteilte Port die Kopplungsseite (`/tablet`, `/ipad`, `/t/<Code>`) und ihre Symbole, sonst nichts. Jede andere Adresse antwortet `403`, ebenso jeder WebSocket; im Browser geöffnet führt sie zur Kopplungsseite.
- Die Seite legt den Token beim Öffnen in einen **Cookie** (`lzs_share`, HttpOnly, SameSite=Strict). Damit arbeiten zweiter Bildschirm, Bild und Bedienfeld, ohne dass er an eine Adresse nach der anderen gehängt wird.
- Das **Ein- und Ausschalten** (`/api/tablet`) bleibt beim Rechner, auf dem die Bridge läuft – mit Token wie ohne.
- Eine Seite **fremder Herkunft** wird auch mit Token abgewiesen (Origin-Prüfung wie bei der Control-API).
- Der Token hat 32 Hex-Zeichen, der Kopplungscode sechs Ziffern; beide sind bei jedem Einschalten von Hand neu und mit dem Ausschalten weg. Nach zehn falschen Codes antwortet die Kurzadresse nicht mehr – der QR-Code geht weiter, einen neuen Code gibt es durch Aus- und wieder Einschalten.
- Das ist der eine Unterschied zu `LZS_HOST=0.0.0.0` (docs/ios.de.md), wo die ganze Bridge für jeden im Netz offen steht.

Fernbedienung und Bild laufen über die Control-API und zählen damit zu den Pro-Funktionen (`companion`). Zurzeit sperrt die App nichts.

## Grenzen

- Geprüft mit Unit-Tests (`test/tablet.test.ts`) und mit der Desktop-App und einem zweiten Browserfenster anstelle des iPads (`e2e/share.spec.ts`). Alle drei Aufgaben liefen in Safari im iPad-Simulator (iPadOS 27.3). **Noch nicht mit einem echten iPad über WLAN geprüft.**
- **Ein Rechner ohne Grafikkarte** (virtuelle Maschine, Fernzugriff) rechnet „Bild mit Overlays“ sehr langsam: gemessen auf einem Testserver alle 4 s ein Bild bei einem Panel im Hauptfenster, alle 5 bis 20 s bei sechs. Weniger Panels am Rechner machen es schneller.
- **Zweiter Bildschirm und Capture-Karten:** Eine DeckLink- oder AJA-Karte lässt sich nur in einem Fenster öffnen. Zeigt der Rechner sie schon, „Bild mit Overlays“ nehmen.
- **Quellen, die nur im Fenster des Rechners leben** (Webcam, Bildschirmaufnahme, eine Datei von der Platte), lassen sich nicht an den zweiten Bildschirm geben. „Bild mit Overlays“ zeigt sie.
- Der zweite Bildschirm selbst kann Kamera, Mikrofon oder eine Capture-Karte am iPad nicht nutzen: Safari erlaubt das nur über `https://`, und eine Adresse im lokalen Netz hat kein Zertifikat.
- Ton wird nicht geteilt.

**Die Seite geht nicht auf?** Beide Geräte müssen im selben Netz sein – ein Gast-WLAN trennt seine Geräte meist voneinander. Die Firewall des Rechners muss LZ Scopes eingehende Verbindungen erlauben.

## Für Skripte

| Pfad | Wofür |
|---|---|
| `GET /api/tablet` | Zustand, Adressen, Kopplungscode, Token, Geräte (nur dieser Rechner) |
| `POST /api/tablet` `{"on":true\|false}` | Teilen ein- oder ausschalten (nur dieser Rechner); `token` optional: eine frühere Kopplung behalten |
| `GET /api/tablet/ping?mode=<Job>&id=<Seite>` | Herzschlag eines Tablets, damit der Dialog es listen kann; `bye` statt `mode` meldet ab |
| `GET /api/tablet/workspace` | Anordnung und Quellen des Rechners als Ende eines Links (`#ws=…`) |
| `GET /tablet`, `GET /ipad` | die Seite (nimmt den Token als `?k=` und setzt den Cookie `lzs_share`) |
| `GET /t/<Code>` | die getippte Kurzadresse; antwortet `302` auf `/tablet?k=<Token>`, bei falschem Code `404` |

```bash
B=http://127.0.0.1:4192/api/tablet
curl -s -H 'content-type: application/json' -d '{"on":true}' $B | jq '{port, code, urls}'
curl -s $B | jq '.devices'
curl -s -H 'content-type: application/json' -d '{"on":false}' $B | jq .on
```
