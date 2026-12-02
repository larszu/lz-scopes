# Live-Shading über Bitfocus-Companion-Module (#274)

Stand 01.12.2026. LZ Scopes kann Kameras nicht nur über die LZ Camera Bridge (WebSocket oder NMOS IS-12) shaden, sondern auch über ein Companion-Modul, das der Nutzer selbst installiert hat. Code: `server/companionHost.mjs` (Host, IPC), `server/companionApi.mjs` (`/api/companion`, Liste und Speicherung), `src/shading/companion.ts` (Zuordnung, Skalen, Vorlagen; rein), `src/shading/companionLink.ts` (dritter Steuerweg neben `bridge.ts` und `is12.ts`), `src/shading/companionDialog.ts` (Dialog *Module …*). Tests: `test/companionHost.test.ts` (echtes `@companion-module/base` 1.14 mit dem Mini-Modul `test/fixtures/companion-mini`), `test/shadingCompanion.test.ts`, `e2e/companion-shading.spec.ts`.

**Geprüft** gegen das selbstgeschriebene Mini-Modul (unit und e2e in der Desktop-App). **Nicht geprüft** mit einem echten Kameramodul und einer echten Kamera – die Vorlagen sind aus den Modulquellen gelesen, die Skalen gewählt.

## Bedienung

Touch Shading → *Bridge* → **Companion-Module (in LZ Scopes)** → *Module …*: Ordner des Moduls wählen (Desktop-App: Ordnerdialog; sonst Pfad eintippen) oder npm-Paketnamen angeben, *Laden*. Danach Verbindung einstellen (die Konfigurationsfelder des Moduls), Shading-Parameter zuordnen, *Zuordnung speichern*, *Diese shaden*. Jede geladene Modulverbindung ist eine Kamera in der Zielliste.

LZ Scopes liefert **keine** Module aus. Ein Modul ist ein Ordner mit `companion/manifest.json` und gebautem Einstieg (`runtime.entrypoint`, meist `../dist/main.js`) – so wie Companion es aus dem Modul-Store oder einem Entwicklerordner lädt. Ein npm-Name wird nur in `<Profil>/companion-modules/node_modules` gesucht (Umgebungsvariable `LZS_COMPANION_MODULES` ändert den Ordner); installieren muss der Nutzer selbst (`npm install --prefix <Ordner> <Paket>`).

## Protokoll (aus den Quellen von `@companion-module/base` 1.x, MIT)

- Start: Kindprozess mit IPC-Kanal (`child_process.fork`, in der Desktop-App mit `ELECTRON_RUN_AS_NODE=1`, damit das Electron-Binary als Node läuft; eigener Node über `LZS_COMPANION_NODE`). Umgebung: `MODULE_MANIFEST`, `CONNECTION_ID`, `VERIFICATION_TOKEN` (`dist/entrypoint.js`).
- Nachrichten: `{ direction: 'call', name, payload, callbackId? }` und `{ direction: 'response', callbackId, success, payload }`; `payload` ist EJSON-Text (`dist/host-api/ipc-wrapper.js`). Der Host spricht die Teilmenge, die über diese Leitung geht: `$date`, `$binary`, `$InfNaN`, `$escape`.
- Ablauf: Modul ruft `register` (Host prüft ID und Token und antwortet **vor** `init` – der Einstieg hört mit `process.once` genau auf diese Antwort), Host ruft `init` (`isFirstInit` ohne gespeicherte Konfiguration: das Modul füllt die Vorgaben und meldet sie mit `saveConfig`), dann `getConfigFields`.
- Modul → Host: `setActionDefinitions`, `setFeedbackDefinitions`, `setVariableDefinitions`, `setVariableValues`, `updateFeedbackValues`, `set-status`, `log-message`, `saveConfig`, `parseVariablesInString` (Text unverändert zurück, LZ Scopes hat keine Companion-Variablen). Abgelehnt mit Begründung: OSC senden, gemeinsame UDP-Sockets.
- Host → Modul: `executeAction` (`{ action: { id, controlId, actionId, options, upgradeIndex, disabled }, surfaceId }`), `updateConfigAndLabel`, `updateFeedbacks` (Feedback abonnieren), `destroy`.
- `@companion-module/base` **2.x** verlegt den IPC-Teil in `@companion-module/host` (der Einstieg exportiert nur noch die Klasse). Solche Module lehnt der Host mit Begründung ab; Unterstützung hieße, den Kind-Wrapper von `@companion-module/host` mitzuliefern.

## HTTP (`/api/companion`)

Gleiche Zugangsregel wie die Steuer-API (`controlAccess`: dieser Rechner oder Token; POST nur mit `Content-Type: application/json`). Einzelheiten in [control-api.de.md](../control-api.de.md#companion-module-für-touch-shading). Geheimfelder (`secret-text`) verlassen den Server nicht. Die Liste (Ordner, Name, Konfiguration, Zuordnung) steht in `<Profil>/companion-modules.json`; nach einem Neustart startet sie beim ersten Zugriff wieder.

## Zuordnung

Je Shading-Parameter (Blende, Master Black, Black R/G/B, Gain R/G/B = White R/G/B, Master Gamma, Sättigung, Master Gain, Detail, Auto Black, Auto White): Aktion, Option, die den Wert bekommt, wahlweise Variable zur Rückmeldung. Werte laufen im Bus-Vokabular der Bridge (0–255, Mitte 128, `model.ts`):

- Zahl: `Mitte + u · Spanne`, u = −1 bei 0, 0 bei 128, +1 bei 255; ohne Skala der ganze Bereich der Option. Ganze Zahlen auf breiten ganzzahligen Bereichen, sonst vier Nachkommastellen.
- Auswahlliste: Bus gleichmäßig über die Einträge (`reverse`, wenn die Liste oben beginnt, etwa Blende ƒ2.0 zuerst).
- Parameter auf derselben Aktion gehen zusammen hinaus (Black R/G/B und Master Black auf dem RGB-Lift des ATEM) – wie die Tripel des Busses müssen dann alle bekannt sein. Bekannt ist ein Wert aus der Rückmeldevariablen oder weil LZ Scopes ihn gesendet hat. *Neutralwerte senden* setzt alle zugeordneten Werte auf die Mitte ihrer Skala (die Kamera stellt um) – ohne Rückmeldung der einzige definierte Ausgangspunkt.
- Was zugeordnet ist, bestimmt, was Touch Shading anbietet (`registerModeCaps`); nicht zugeordnete Achsen eines Tripels gelten als fehlend (wie Sony HTTP-CGI ohne G-Gain).
- Auto Black/White des Shading-Assistenten (#211) laufen über dieselbe Zuordnung.

## Vorlagen

| Modul | Quelle | Zugeordnet |
|---|---|---|
| `bmd-atem` | `src/actions/cameraControl/{color,lens,video}.ts` | Lift RGB+Luma, Gain RGB (Luma fest 1), Gamma-Luma, Sättigung (Hue fest 0), Blende normiert, Video Gain, Sharpening, Auto White; `cameraId` aus „Kamera im Modul“ |
| `sony-visca` | `src/actions.js` | Blende `irisS` (Liste, umgekehrt), Gain `gainS`, `wbCustom` R/B 0–255, `blackLevelDirect` 0–96, `wbTrigger` |
| `panasonic-ptz` | `src/actions.js` | Blende `irisS`, Gain `gainS`, Pedestal `pedS` (Listenrichtung je Serie prüfen) |

Beim Laden eines dieser Module wird die Vorlage vorgeschlagen; gespeichert wird erst auf *Zuordnung speichern*. Achtung ATEM: Gain- und Sättigungsaktion setzen Luma bzw. Hue mit (fester Wert aus der Vorlage).

## Offen (nur mit Hardware prüfbar)

- Echte Module (`bmd-atem`, `sony-visca`, `panasonic-ptz`) mit echter Kamera bzw. ATEM: Richtung und Skala jeder Zuordnung, Rückmeldevariablen benennen.
- Module mit `@companion-module/base` 2.x (Companion 4.x) brauchen den Kind-Wrapper aus `@companion-module/host`.
