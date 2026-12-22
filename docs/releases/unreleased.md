Notes for the next release (not published; copy to `docs/releases/<tag>.md` when tagging).

## English

- **Layouts take one button instead of eight.** The header shows the name of the current layout; a click opens your own layouts (save, load, rename, overwrite, share, export) and the arrangements.
- **Workspace tabs can be closed.** ✕ closes the tab only, the layout stays saved under Layouts.
- **The note about smoothing no longer covers the scope.** It is a small “smoothed” mark in the panel head, with the details in ⚙. Long units and the outer labels of the histogram no longer run into other labels either.
- **Match lamps (new, Output menu):** white-balance the camera on your front light, click *Color match*, and LZ Scopes adjusts the other lamps through a grandMA3 or ETC Eos (OSC) until they look the same on camera. A macro on the desk can start it; a grandMA3 from 2.0 on then shows the result as well. A simulation shows the process without a desk. It needs grandMA3 1.9.7 or newer. Not yet tested on real desks.
- **Shading simulator, the control room as a game:** walk through the room in the first or third person (V switches, C crouches), with mouse, keyboard or gamepad. The vision mixer and the router on the desk can be operated key by key, the tally lamps follow the program, and the laptop beside the desk runs the real LZ Scopes. The director speaks over the talkback: what the job is, what is not right yet and when you are on air. The simulator comes with the app (*Help → Practise: Shading Simulator* opens it in a window of its own) and hangs on the release as one file, `shading-simulator.html`, which runs from the hard disk.
- **The window no longer stands still when the first picture appears on slow graphics.** Without a graphics card (remote desktop, virtual machine) the picture view took up to 18 seconds to prepare on one processor core, and the whole window waited for it. It now takes about one second.
- **Scopes come back after a graphics driver reset.** They used to stay black until the app was restarted.
- **Licence window:** “Buy Pro” appears only once the shop is open. Until then all functions stay unlocked.
- **A/V offset:** pictures missing on a busy computer no longer shift the measured flash by tens of milliseconds.
- **A/V offset, second cause:** ffmpeg sometimes prints picture and sound times into the same line. LZ Scopes then missed some of the sound and measured it whole frames too late, 80 ms for example.
- **Generator:** pink noise and band-limited pink noise now have exactly the set level (pink noise was 0.12 dB too loud).
- **Control API without a token:** it now answers only when called as `localhost`, `127.0.0.1` or `[::1]`, so that a web page cannot reach it through a name of its own. Whoever uses another name or a proxy sets a token.

## Deutsch

- **Layouts brauchen eine Taste statt acht.** Die Kopfzeile zeigt den Namen des aktuellen Layouts; ein Klick öffnet die eigenen Layouts (speichern, laden, umbenennen, überschreiben, weitergeben, exportieren) und die Anordnungen.
- **Reiter der Arbeitsplätze lassen sich schließen.** ✕ schließt nur den Reiter, das Layout bleibt unter Layouts gespeichert.
- **Der Hinweis auf Glättung verdeckt den Scope nicht mehr.** Er steht als kleine Marke „geglättet“ im Panelkopf, Einzelheiten unter ⚙. Auch lange Einheiten und die äußeren Beschriftungen des Histogramms laufen nicht mehr in andere Texte.
- **Lampen angleichen (neu, Menü Ausgabe):** Kamera auf das Frontlicht weißabgleichen, *Color Match* klicken, und LZ Scopes stellt die übrigen Lampen über eine grandMA3 oder ein ETC Eos (OSC) nach, bis sie auf der Kamera gleich aussehen. Auch per Makro am Pult zu starten; an der grandMA3 ab 2.0 steht dann auch das Ergebnis. Eine Simulation zeigt den Ablauf ohne Pult. Nötig ist grandMA3 1.9.7 oder neuer. An echten Pulten noch ungeprüft.
- **Shading-Simulator, die Regie als Spiel:** Durch den Raum laufen, in der ersten oder dritten Person (V schaltet um, C duckt), mit Maus, Tastatur oder Gamepad. Bildmischer und Kreuzschiene am Pult lassen sich Taste für Taste bedienen, die Tallylampen hängen am Programm, und der Laptop neben dem Pult führt das echte LZ Scopes aus. Die Regie spricht über die Gegensprechanlage: was der Auftrag ist, was noch nicht passt und wann es auf Sendung geht. Der Simulator steckt in der App (*Hilfe → Üben: Shading-Simulator* öffnet ihn in einem eigenen Fenster) und hängt als einzelne Datei `shading-simulator.html` am Release, die von der Festplatte läuft.
- **Das Fenster steht beim ersten Bild auf langsamer Grafik nicht mehr still.** Ohne Grafikkarte (Fernzugriff, virtuelle Maschine) brauchte die Bildansicht auf einem Prozessorkern bis zu 18 Sekunden Vorbereitung, und das ganze Fenster wartete darauf. Jetzt ist es rund eine Sekunde.
- **Die Scopes kommen nach einem Reset des Grafiktreibers zurück.** Bisher blieben sie schwarz, bis die App neu gestartet wurde.
- **Lizenzfenster:** „Pro kaufen“ erscheint erst, wenn der Shop geöffnet ist. Bis dahin bleiben alle Funktionen frei.
- **A/V-Versatz:** Fehlen auf einem ausgelasteten Rechner Bilder, verschiebt das den gemessenen Blitz nicht mehr um Dutzende Millisekunden.
- **A/V-Versatz, zweite Ursache:** ffmpeg schreibt Bild- und Tonzeiten manchmal in dieselbe Zeile. LZ Scopes übersah dann einen Teil des Tons und maß ihn um ganze Bilder zu spät, zum Beispiel um 80 ms.
- **Generator:** Rosa Rauschen und bandbegrenztes rosa Rauschen haben jetzt genau den eingestellten Pegel (rosa Rauschen war 0,12 dB zu laut).
- **Control-API ohne Token:** Sie antwortet jetzt nur noch unter `localhost`, `127.0.0.1` oder `[::1]`, damit keine Webseite sie über einen eigenen Namen erreicht. Wer einen anderen Namen oder einen Proxy benutzt, setzt ein Token.
