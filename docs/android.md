[Deutsch](android.de.md) | **English**

# Android app

The app is the same web app as in the browser and the desktop app, wrapped with [Capacitor](https://capacitorjs.com) (MIT) in `android/`. It is the counterpart of the [iPhone and iPad app](ios.md); the decision and its limits are in issue #176.

**Status:** the `Android` workflow builds an unsigned debug APK and uploads it as an artefact (kept 7 days). **Nothing has been tested on a device or in an emulator:** WebGL2 scopes, Bluetooth (Opple), camera, USB capture, bridge over Wi-Fi, touch operation. The size and the permission list of the APK are in the log of the workflow run.

## What the app can do

| Input | Path |
|---|---|
| Test patterns, files, photos | as in the browser |
| Built-in camera, microphone | getUserMedia (the app asks for CAMERA and RECORD_AUDIO) |
| USB capture stick (UVC) | only where the device lists it as a camera (Android 14 and later, device dependent); sticks deliver 8 bit |
| Opple Light Master | Bluetooth LE (@capacitor-community/bluetooth-le); Android 12 and later ask for “Nearby devices” (BLUETOOTH_SCAN/BLUETOOTH_CONNECT), Android 11 and earlier for location |
| RTSP, SRT, HLS, NDI, DeckLink, Resolve | via the bridge on a computer in the same network (`npm start -- --host 0.0.0.0`) |
| Screen/window, watch folder | not available in the WebView |

Not in the app: RTSP direct (that is native Swift on iOS) and NDI/HDMI capture on the device itself (issue #176, points 2 and 3). Android needs WebGL2 (Android 7 and later, the app sets `minSdk` 24). The page talks `ws://` to the bridge; the shell allows mixed content and cleartext traffic for that. Use only in trusted networks, as with the iPhone app.

Without the app the same works in Chrome on the tablet: open `http://<computer>:4192` while the bridge runs with `--host 0.0.0.0`.

Operation on a tablet is the same as in the browser on touch: long press on a panel opens its settings, swipe up on a panel head enlarges the panel to full screen, swipe down brings it back, panels move by their tab (long press, then drag).

## Building

Requirements: Node 20 or later, JDK 21, Android SDK with platform 36 (Android Studio brings both).

```bash
npm ci
npm run android:sync   # vite build + cap sync android
npm run android:open   # opens android/ in Android Studio
cd android && ./gradlew assembleDebug   # android/app/build/outputs/apk/debug/app-debug.apk
```

Install the APK with `adb install -r app-debug.apk` or copy it to the tablet (allow installing from this source). A debug APK is signed with the local debug key; it is no release.

CI: `.github/workflows/android.yml` runs on `ubuntu-latest` for changes in `android/`, `src/` and the Capacitor files, and by hand (*Run workflow*). The artefact is called `lz-scopes-debug-apk`.

## Permissions (`android/app/src/main/AndroidManifest.xml`)

INTERNET, ACCESS_NETWORK_STATE (bridge), CAMERA, RECORD_AUDIO, MODIFY_AUDIO_SETTINGS, BLUETOOTH_SCAN (with `neverForLocation`) and BLUETOOTH_CONNECT from Android 12; BLUETOOTH, BLUETOOTH_ADMIN and the location permissions only up to Android 11 (`maxSdkVersion` 30). Camera, microphone and Bluetooth LE are optional features, so the app also installs on devices without them.

## Signing and Play Store: what is needed

This costs money and effort and is the owner's decision.

1. **Play Console account** (one-off USD 25). New personal accounts must verify their identity, and new personal apps must run a closed test with at least 12 testers for 14 days before production access; an organisation account needs a D-U-N-S number.
2. **Upload key**: create a keystore (`keytool -genkeypair …`), keep it outside the repo; Play App Signing holds the real signing key. Secrets for CI would be `ANDROID_KEYSTORE` (Base64), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
3. **Bundle instead of APK**: `./gradlew bundleRelease` gives the `.aab` that Play requires. Raise `versionCode` in `android/app/build.gradle` for every upload.
4. **Target SDK upkeep**: Play requires the newest target SDK within a year of each Android release; `targetSdkVersion` is in `android/variables.gradle` and moves with Capacitor.
5. Store listing: privacy policy URL, data safety form (camera, microphone, Bluetooth, local network; no data is collected), screenshots from real devices.

The signed release workflow has not been built, because without a keystore and a Play account there is nothing to test. It can follow the pattern of `release.yml`, triggered by an `android-v*` tag.
