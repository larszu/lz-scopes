**Deutsch** | [English](android.md)

# Android-App

Die App ist dieselbe Web-App wie im Browser und in der Desktop-App, verpackt mit [Capacitor](https://capacitorjs.com) (MIT) in `android/`. Sie ist das Gegenstück zur [iPhone- und iPad-App](ios.de.md); die Entscheidung und ihre Grenzen stehen im Issue #176.

**Stand:** der Workflow `Android` baut eine unsignierte Debug-APK und lädt sie als Artefakt hoch (7 Tage aufbewahrt). **Auf einem Gerät oder im Emulator ist nichts geprüft:** WebGL2-Scopes, Bluetooth (Opple), Kamera, USB-Capture, Bridge im WLAN, Touch-Bedienung. Größe und Berechtigungsliste der APK stehen im Log des Workflow-Laufs.

## Was die App kann

| Eingang | Weg |
|---|---|
| Testbilder, Dateien, Fotos | wie im Browser |
| Eingebaute Kamera, Mikrofon | getUserMedia (die App fragt nach CAMERA und RECORD_AUDIO) |
| USB-Capture-Stick (UVC) | nur wo das Gerät ihn als Kamera listet (Android 14 und neuer, geräteabhängig); die Sticks liefern 8 Bit |
| Opple Light Master | Bluetooth LE (@capacitor-community/bluetooth-le); ab Android 12 fragt Android nach „Geräte in der Nähe“ (BLUETOOTH_SCAN/BLUETOOTH_CONNECT), bis Android 11 nach dem Standort |
| RTSP, SRT, HLS, NDI, DeckLink, Resolve | über die Bridge auf einem Rechner im selben Netz (`npm start -- --host 0.0.0.0`) |
| Bildschirm/Fenster, Überwachungsordner | in der WebView nicht verfügbar |

Nicht in der App: RTSP direkt (auf iOS ist das nativer Swift-Code) sowie NDI/HDMI-Capture am Gerät selbst (Issue #176, Punkte 2 und 3). Android braucht WebGL2 (Android 7 und neuer, die App setzt `minSdk` 24). Die Seite spricht `ws://` mit der Bridge; dafür erlaubt die Hülle gemischte Inhalte und Klartext-Verkehr. Nur in vertrauenswürdigen Netzen verwenden, wie bei der iPhone-App.

Ohne App geht dasselbe in Chrome auf dem Tablet: `http://<Rechner>:4192` öffnen, solange die Bridge mit `--host 0.0.0.0` läuft.

Bedienung am Tablet wie im Browser mit Touch: langes Tippen auf ein Panel öffnet dessen Einstellungen, Wischen nach oben am Panelkopf vergrößert das Panel auf Vollbild, Wischen nach unten bringt es zurück, Panels zieht man am Tab um (lang drücken, dann ziehen).

## Bauen

Voraussetzungen: Node 20 oder neuer, JDK 21, Android SDK mit Plattform 36 (Android Studio bringt beides mit).

```bash
npm ci
npm run android:sync   # vite build + cap sync android
npm run android:open   # öffnet android/ in Android Studio
cd android && ./gradlew assembleDebug   # android/app/build/outputs/apk/debug/app-debug.apk
```

Die APK installiert man mit `adb install -r app-debug.apk` oder kopiert sie aufs Tablet (Installation aus dieser Quelle erlauben). Eine Debug-APK ist mit dem lokalen Debug-Schlüssel signiert; sie ist kein Release.

CI: `.github/workflows/android.yml` läuft auf `ubuntu-latest` bei Änderungen an `android/`, `src/` und den Capacitor-Dateien sowie von Hand (*Run workflow*). Das Artefakt heißt `lz-scopes-debug-apk`.

## Berechtigungen (`android/app/src/main/AndroidManifest.xml`)

INTERNET, ACCESS_NETWORK_STATE (Bridge), CAMERA, RECORD_AUDIO, MODIFY_AUDIO_SETTINGS, ab Android 12 BLUETOOTH_SCAN (mit `neverForLocation`) und BLUETOOTH_CONNECT; BLUETOOTH, BLUETOOTH_ADMIN und die Standort-Berechtigungen nur bis Android 11 (`maxSdkVersion` 30). Kamera, Mikrofon und Bluetooth LE sind optionale Merkmale, die App lässt sich also auch auf Geräten ohne sie installieren.

## Signierung und Play Store: was nötig ist

Das kostet Geld und Aufwand und ist Entscheidung des Inhabers.

1. **Play-Console-Konto** (einmalig 25 USD). Neue private Konten müssen ihre Identität prüfen lassen, und neue private Apps brauchen vor dem Produktivzugang einen geschlossenen Test mit mindestens 12 Testern über 14 Tage; ein Organisationskonto braucht eine D-U-N-S-Nummer.
2. **Upload-Schlüssel**: Keystore anlegen (`keytool -genkeypair …`), außerhalb des Repos aufbewahren; den eigentlichen Signierschlüssel hält Play App Signing. Secrets für die CI wären `ANDROID_KEYSTORE` (Base64), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
3. **Bundle statt APK**: `./gradlew bundleRelease` ergibt das `.aab`, das Play verlangt. `versionCode` in `android/app/build.gradle` je Upload erhöhen.
4. **Ziel-SDK pflegen**: Play verlangt das jeweils neueste Ziel-SDK binnen eines Jahres nach jedem Android-Release; `targetSdkVersion` steht in `android/variables.gradle` und wandert mit Capacitor.
5. Store-Eintrag: URL der Datenschutzerklärung, Formular zur Datensicherheit (Kamera, Mikrofon, Bluetooth, lokales Netz; es werden keine Daten erhoben), Bildschirmfotos von echten Geräten.

Der Workflow für signierte Releases ist nicht gebaut, weil ohne Keystore und Play-Konto nichts zu testen ist. Er kann dem Muster von `release.yml` folgen, ausgelöst durch ein Tag `android-v*`.
