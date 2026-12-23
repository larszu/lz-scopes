Notes for the next release (not published; copy to `docs/releases/<tag>.md` when tagging).

## English

- **Shading simulator, new as a game:** a control room and a studio to walk through, in the third or first person, with mouse, keyboard or gamepad. Four studio cameras with their own pictures and focal lengths, a vision mixer and a router that work key by key, and the real LZ Scopes on the laptop. A press on the iris lever puts the camera on monitor and scopes. Ten missions from the first day to a live show in which things go wrong. The nine short exercises stay as a flat page (*2D exercises* in the menu). The simulator comes with the app (*Help → Practise: Shading Simulator*) and hangs on the release as one file, `shading-simulator.html`, which runs from the hard disk. MVR files with ZIP64 records are read now.
- **Share with an iPad (new, Output menu):** one switch, one QR code, and an iPad in the same Wi-Fi becomes a second screen, a picture monitor with the overlays, or a remote control. Nothing to install, it runs in Safari. Not yet tested with a real iPad. [How it works](https://github.com/larszu/lz-scopes/blob/main/docs/ipad-share.md)
- **The bridge can no longer be stopped from outside.** A malformed request ended it – from any web page on the same computer, and from the network where the bridge was open to it. It now refuses such requests and carries on.
- **Output streams keep running while their window is covered.** A covered or minimised window used to send a standing picture.
- **Messages in the header stay readable.** The frame rate used to overwrite them within a second.

## Deutsch

- **Shading-Simulator, neu als Spiel:** Regie und Studio zum Durchlaufen, von hinten oder aus den eigenen Augen, mit Maus, Tastatur oder Gamepad. Vier Studiokameras mit eigenen Bildern und Brennweiten, Bildmischer und Kreuzschiene Taste für Taste bedienbar, auf dem Laptop das echte LZ Scopes. Ein Druck auf den Blendenhebel legt die Kamera auf Monitor und Scopes. Zehn Missionen vom ersten Tag bis zur Live-Sendung, in der etwas schiefgeht. Die neun kurzen Aufgaben bleiben als einfache Seite (*2D-Übungen* im Menü). Der Simulator steckt in der App (*Hilfe → Üben: Shading-Simulator*) und hängt als einzelne Datei `shading-simulator.html` am Release, die von der Festplatte läuft. MVR-Dateien im ZIP64-Format werden jetzt gelesen.
- **Auf ein iPad teilen (neu, Menü Ausgabe):** ein Schalter, ein QR-Code, und ein iPad im selben WLAN wird zweiter Bildschirm, Bildmonitor mit den Overlays oder Fernbedienung. Nichts zu installieren, es läuft in Safari. Mit einem echten iPad noch ungeprüft. [So geht es](https://github.com/larszu/lz-scopes/blob/main/docs/ipad-share.de.md)
- **Die Bridge lässt sich nicht mehr von außen beenden.** Eine fehlerhafte Anfrage hat sie gestoppt – von jeder Webseite auf demselben Rechner und aus dem Netz, wenn die Bridge dorthin offen war. Jetzt weist sie solche Anfragen ab und läuft weiter.
- **Ausgabe-Ströme laufen weiter, wenn ihr Fenster verdeckt ist.** Ein verdecktes oder minimiertes Fenster schickte bisher ein stehendes Bild.
- **Meldungen in der Kopfzeile bleiben lesbar.** Bisher überschrieb die Bildrate sie innerhalb einer Sekunde.
