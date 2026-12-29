# Lampen angleichen

Ausgabe → *Lampen angleichen …*. Code in `src/lightmatch/`, `server/lightdesk.mjs`, `server/lightcmd.mjs`; Tests `test/lightmatch.test.ts`, `test/lightdesk.test.ts`, `e2e/lampmatch.spec.ts`.

Die Kamera misst eine weiße Fläche, das Lichtpult stellt die Lampen, und LZ Scopes schließt den Kreis: stellen, nachmessen, nachstellen, bis die Lampe so aussieht wie das Frontlicht.

**Prüfstand:** An einer echten grandMA3, einem echten Eos, mit echten Lampen und einer echten Kamera ist es **ungeprüft**. Getestet ist gegen Nachbauten (`test/lightRig.ts`): ein Pult mit Auswahl und Programmer, Lampen mit Verzug, Überblendung, Dimmerkurve, 8-Bit-Stufen und Flimmern, eine Kamera mit Rec.-709-Kurve, Rauschen, Bildverzug, Automatik für Weißabgleich und Belichtung und Farbkanälen, die übersteuern. Dimmer mit Totzone, Mindestlicht und logarithmischer Kurve sind dabei. 550 Zufallsfälle laufen bei jedem Test mit, vom Zwanzigfachen des Frontlichts bis zu einem Bruchteil davon; „angeglichen“ darf dabei nie erscheinen, wenn die Lampe um mehr als Δu′v′ 0,003 daneben liegt (0,005, wenn das Frontlicht angeblieben ist). Der App-Test geht den ganzen Weg: Kamerabild, App, Bridge, OSC über UDP, Pult, Lampe, Kamerabild.

## Bedienung

1. **Referenzlicht.** Blende, Gain und Weißabgleich der Kamera auf manuell. Eine weiße Fläche nur mit dem Frontlicht beleuchten, die Kamera darauf weißabgleichen, dann im Bild auf die weiße Fläche klicken: Dort wird gemessen. Nach *Frontlicht messen* bleibt die Messfläche, wo sie ist; wird sie verschoben, warnt der Dialog. Blende, Gain und Weißabgleich danach nicht mehr verstellen: LZ Scopes merkt das nicht, und der Vergleich stimmt dann nicht mehr. Eine Lampe, die heller ist als das Frontlicht, dimmt es selbst. Ziel ist damit das Weiß der Kamera (R′ = G′ = B′, nur Farbe). *Frontlicht messen* ist genauer, weil es auch den Rest erfasst, den der Weißabgleich übrig lässt, und es bringt die Helligkeit mit. Gemessen wird, sobald das Licht 1,5 s lang ruhig steht; kommt es in 6 s nicht zur Ruhe, gibt es keine Referenz. Werden danach Eingang, Farbraum oder Kennlinie dieser Kamera in LZ Scopes umgestellt, gilt die Messung nicht mehr, und der Dialog verlangt eine neue. Statt der Kamera geht ein verbundener Lichtmesser.
2. **Lichtpult.** grandMA3 oder ETC Eos, IP-Adresse und OSC-Port. Bei *Geschützte Leuchten* die Nummern des Frontlichts eintragen, dann *Verbinden*. Daneben steht danach, welche Leuchten geschützt sind oder dass keine geschützt ist. Zum Ändern erst *Trennen*. Verbinden lässt sich das Pult nur in LZ Scopes auf dem Rechner der Bridge, nicht aus der Handy-App oder der Web-Version. Die Desktop-App verbindet sich nach einem Neustart von selbst wieder, bis du trennst.
3. **Lampen.** Leuchtennummern eines Lampentyps, Farbkanäle, *Color Match*. Nur diese Lampen dürfen auf die weiße Fläche leuchten, der Dimmer ist auf. *Helligkeit mit angleichen* stellt zusätzlich den Dimmer nach.

Die Lampen gehen zu Beginn und am Ende kurz aus und ändern dazwischen sichtbar Farbe und Helligkeit, also vor der Sendung angleichen. Alle Schritte stehen in der Liste, der beste bleibt stehen, auch nach *Stopp*, nach einem Fehler oder wenn das Fenster von LZ Scopes geschlossen wird. An der grandMA3 liegen die Werte im Programmer, am Eos sind es manuelle Werte; gespeichert wird am Pult. grandMA3: als Color-Preset, mit Helligkeit in einem All-Preset, denn der Color-Pool nimmt den Dimmer nicht auf. Eos: `101 Thru 104 Record Only Color Palette 1 Enter`, mit Helligkeit `101 Thru 104 Record Only Preset 1 Enter`; das nimmt auch andere manuelle Werte dieser Lampen mit. *Farbe loslassen* nimmt die Werte an der grandMA3 je Leuchtengruppe wieder heraus. Am Eos löst `101 Thru 104 Color Sneak Enter` die Farbe. `Sneak` ohne `Color` löst auch die Helligkeit, dazu alles andere von Hand Gestellte wie die Position. Das gilt auch nach einem Fehler: Dann stehen ebenfalls Werte am Pult, und die Meldung sagt es.

Mit dem gemessenen Frontlicht und einer Kamera ohne Automatik dauert ein Lauf im Nachbau rund 7 s (25 Bilder/s, 0,1 s Bildverzug, Lampen ohne Überblendung), mit Helligkeit 12 s. Mit Bildverzug, Rauschen und Überblendung sind es eher 15 bis 80 s; blendet das Pult 2,5 s über und kommt das Bild auch noch 2,5 s später, können es vier Minuten werden.

### grandMA3 einrichten

Nötig ist 1.9.7 oder neuer. LZ Scopes schickt mehrere Befehle in einer Zeile, getrennt mit Semikolon und Leerzeichen. Ältere Versionen ließen dabei laut Release Notes in Makros einzelne Befehle aus; ob das auch OSC traf, steht dort nicht.

Menu → In & Out → OSC: oben *Enable Input* einschalten und als *Interface* das Netzwerk zum LZ-Scopes-Rechner wählen, darunter eine Zeile mit Mode *UDP*, Port und *Receive Command*. Steht in der Zeile ein *Prefix*, gehört es auch in den Dialog. Das Netzwerk des Pults muss an sein. Mit *Receive Command* nimmt das Pult jeden Befehl an, der auf diesem Port ankommt, auch von anderen Rechnern im selben Netz: nur im Lichtnetz einschalten.

Für das Starten vom Pult aus zusätzlich oben *Enable Output*, in der Zeile *Send Command* und als *Destination IP* die Adresse des LZ-Scopes-Rechners. Dann diese Zeilen als Makros (die Zahl nach `SendOSC` ist die Nummer der OSC-Zeile):

```
SendOSC 1 "/lz/reference,i,1"
SendOSC 1 "/lz/match,s,101 Thru 104"
SendOSC 1 "/lz/stop,i,1"
```

- **Kamera und Messfläche** nimmt ein Start vom Pult so, wie sie zuletzt am Rechner gewählt wurden, auch nach einem Neustart. Ist diese Kamera nicht da oder wurde noch nie eine gewählt, startet nichts, und am Pult steht warum.
- **Leuchtennummern** stehen als Text im Makro, nur Nummern, keine Gruppen. `"/lz/match,i,1"` nimmt die aus dem Dialog. Je Leuchtengruppe merkt sich LZ Scopes die Farbkanäle vom letzten Abgleich, bis sie im Dialog geändert werden; so geht ein Makro je Lampentyp.
- **Das Ergebnis steht am Pult** ab grandMA3 2.0 in der *Command Line History* (Befehl `Echo`), auch der Grund, wenn ein Makro nichts bewirkt.
- **Licht umschalten im selben Makro:** nach `/lz/reference` erst 7 s warten, so lange kann die Messung dauern. Ein `/lz/match` während der Messung bricht beides ab. Und erst messen, wenn das Frontlicht im Kamerabild wirklich steht: Bis dahin zeigt das Bild noch das Licht von vorher.
- **onPC auf demselben Rechner:** Eine OSC-Zeile sendet und empfängt auf demselben Port. Für das Starten vom Pult aus braucht es dann eine zweite Zeile mit eigenem Port, der auch als Empfangsport im Dialog steht. onPC darf das Fenster von LZ Scopes verdecken: Solange der Dialog offen ist, misst die Desktop-App weiter. Ein Browserfenster muss sichtbar bleiben.
- **Während des Abgleichs nichts anwählen.** Jeder Befehl wählt die Lampen neu an. Wer in dem Moment am Encoder dreht, verstellt diese Lampen.
- **Kein Cue und kein Phaser** für Farbe oder Dimmer auf diesen Lampen, solange der Abgleich läuft: Eine Sequenz, die in dem Moment startet, überschreibt die Werte im Programmer. Geht es nicht anders, am Pult *Freeze* einschalten und danach wieder aus.
- **Farbkanäle:** Die Attributnamen `ColorRGB_R`, `_G` und `_B` sind belegt, die Namen für Weiß, Amber und Lime folgen nur dem Muster und sind an der eigenen Show mit `List Attribute` zu prüfen. Andere Namen gehen über *Eigene Kanalnamen*. Ein Kanal ohne Wirkung wird nach dem Abgleich gemeldet. Leuchtet die Lampe noch über einen Kanal, der nicht in der Liste steht (Weiß, Amber, Farbtemperatur), meldet LZ Scopes zu viel anderes Licht: dann diesen Kanal dazunehmen oder *Helligkeit mit angleichen* einschalten, damit der Dimmer sie dunkel macht.
- **Lampen mit einzelnen LED-Zellen:** Liegt die Farbe in den Zellen (Subfixtures), die Leuchtennummern mit einem Punkt beenden: `101 Thru 104.` wählt die Leuchten samt allen Zellen. Mehrere Bereiche bekommen je einen eigenen Punkt: `101 Thru 104. + 110.` Ohne Punkt reagiert so eine Lampe womöglich nicht.
- **ProgramTime** blendet Werte im Programmer über. LZ Scopes misst die Überblendzeit und wartet sie ab, ohne geht es schneller.
- **Highlight und Solo aus.** Jeder Befehl wählt die Lampen an. Mit [Highlight](https://help.malighting.com/grandMA3/2.4/HTML/keyword_highlight.html) zeigen angewählte Lampen ihre Highlight-Werte statt der gesendeten Farbe, mit [Solo](https://help.malighting.com/grandMA3/2.4/HTML/keyword_solo.html) gehen alle anderen Leuchten aus.
- **Color Readout auf CMY** (User Settings) oder CMY-Lampen: 0 % ist dann hell statt dunkel. LZ Scopes findet das selbst heraus, auch wenn der Dimmer mitgeht.
- Unter welchem Benutzer das Pult OSC-Befehle ausführt, steht nicht im Handbuch. Am echten Pult prüfen, ob die Werte im eigenen Programmer landen.

### ETC Eos einrichten

Setup → System → Show Control → OSC: *OSC RX* einschalten und als *OSC UDP RX Port* den Port aus dem Dialog eintragen. Bei mehreren Pulten in einer Session gilt die Adresse des *Host*. Kommt nichts an: am benutzten Netzwerkanschluss *UDP Strings and OSC UDP* prüfen (Setup → Device Settings → Network, vor 3.2 im ECU).

Für das Starten vom Pult aus *OSC TX* mit *OSC UDP TX IP Address* und *OSC UDP TX Port*, dann diese Nachrichten als *Command* von Magic-Sheet-Tasten:

```
/lz/reference
/lz/match="101 Thru 104"
/lz/stop
```

Eine Taste schickt gedrückt 1 und losgelassen 0 mit. Eine 1 ohne Anführungszeichen heißt deshalb „gedrückt“, nicht Kanal 1. LZ Scopes arbeitet als eigener Benutzer 98, damit das Blind des Operators nicht stört; dass ein neuer Benutzer in Live beginnt, ist am echten Pult zu prüfen. Ebenso, ob *Partitioned Control* diesen Benutzer sperrt.

## Regelschleife (`engine.ts`)

1. **Kennenlernen.** Erst wenn fünf Bilder angekommen sind, geht etwas ans Pult. Die Lampe geht aus (über den Dimmer, wenn er mitgeht, sonst mit allen Kanälen auf 0 %) und mit den Startwerten wieder an (70 % je Kanal, beim nächsten Lauf mit denselben Kanälen die zuletzt gefundenen Werte). Das zeigt, ob sie dem Pult folgt, wie lange Pult, Lampe und Bildweg brauchen, wie lange sie überblendet und wie viel anderes Licht auf der Fläche liegt. War sie schon aus, geht sie zuerst an. Ohne Reaktion geht der Befehl nach 2 s noch einmal raus, nach 4 s endet der Schritt; die Meldung kommt nach gut 8 s, mit Dimmer nach 12 s. Hat sich etwas bewegt, passt aber nicht zusammen, gibt es nach 3 s Pause einen zweiten Anlauf: Eine lange Überblendung kann mittendrin aussehen, als stünde sie.
2. **Dimmen.** Ist die Lampe über 20 % heller als die Referenz, geht sie zurück, bevor etwas gemessen wird: nur mit dem Dimmer, wenn er wirkt, sonst mit allen Farben. Wo diese Kamera übersteuert oder staucht, weiß niemand, nur dass die Referenz in Ordnung war.
3. **Kanäle.** Jeder Kanal geht einmal um bis zu 15 Prozentpunkte zurück. Die Änderung in XYZ ist seine Wirkung, weil Licht sich addiert, und alle zusammen verraten die Dimmerkurve. Wird es dabei heller statt dunkler, zählt das Pult in CMY, und die Kanäle gehen noch einmal in die andere Richtung. Danach müssen die Startwerte wieder dieselbe Farbe zeigen.
4. **Nachstellen.** Aus diesem Modell die nächsten Werte rechnen (Gauß-Newton in 0…100 %), stellen, messen, Modell nachführen (Broyden). Gehört der Dimmer dazu, macht er die Helligkeit, und die Farbkanäle stehen so weit offen wie möglich: Ein Preset davon gibt das volle Licht.
5. **Fertig** bei Δu′v′ ≤ 0,002 (mit Helligkeit zusätzlich ±0,1 EV), nach sechs Versuchen ohne Fortschritt oder nach zwölf Versuchen. Der letzte Versuch wird noch einmal gemessen, dann geht die Lampe noch einmal kurz aus: Licht, das inzwischen dazugekommen ist, darf nicht als Treffer zählen. Muss danach noch einmal nachgestellt werden, geht sie auch danach noch einmal aus. Dieselbe Kontrolle gilt mit Lichtmesser und bevor es „die Farbe passt, aber die Lampe ist dunkler“ oder „fast angeglichen“ heißt. 0,002 ist eine eigene Festlegung.

Abstand ist Δu′v′ (CIE 1976) aus dem linearisierten Mittel der Messfläche. Je mehr es rauscht oder flimmert, desto länger wird gemittelt, höchstens 1,2 s.

Was dabei wichtig war:

- **Verglichen wird nur das Licht der Lampe.** Das Bild mit dunkler Lampe wird von Lampe und Referenz abgezogen. War das andere Licht beim Messen des Frontlichts noch nicht an, liegt die Farbe daneben; um wie viel, steht im Ergebnis. Ab einem Drittel anderem Licht bricht der Abgleich ab.
- **Ein Farbkanal übersteuert lange vor der Helligkeit.** Eine blaue LED auf einer Kamera mit 3200-K-Weißabgleich ist so ein Fall. Dann geht die Lampe zurück, und die Messung beginnt von dort neu.
- **Automatischer Weißabgleich täuscht einen Treffer vor**, weil die Kamera jede Lampe weiß macht. Vier Prüfungen fangen das ab: Dieselben Werte müssen zweimal dieselbe Farbe zeigen, die Farbe darf nach einem Schritt nicht zurücklaufen, und eine Lampe, die von Anfang an passt, wird kurz verfärbt; das muss man sehen und es muss stehen bleiben, drei Sekunden lang, bei einem sofortigen Treffer zehn. War die Lampe beim Kennenlernen dunkel, kommt das am Ende noch einmal, weil manche Kamera den Weißabgleich im Dunkeln anhält. Ist die Automatik noch träger, kann sie trotzdem durchrutschen: Weißabgleich auf manuell.
- **Belichtungsautomatik täuscht gleiche Helligkeit vor.** Und sie verfälscht den Abzug von anderem Licht, weil die Kamera bei dunkler Lampe weiter aufmacht. Mit *Helligkeit mit angleichen*, oder wenn anderes Licht die Farbe merklich verschiebt, wird die Lampe deshalb am Ende drei Sekunden lang deutlich heller; auch das muss man sehen und es muss stehen bleiben. Dunkler wird sie nur, wenn sie schon alles gibt: Am Anschlag regelt eine Automatik nur helleres Licht zurück.
- **Eine gewöhnliche Kamera macht jede Dimmerkurve steiler**, weil sie mit Rec. 709 aufnimmt und LZ Scopes das Signal als Gamma 2,4 liest. Verfehlt der Dimmer die Helligkeit, korrigiert das seine Kurve, nicht das Modell der Farben.
- **Licht an oder aus entscheidet nur die Helligkeit.** Farbänderungen kommen auch von der Kamera.
- **Die Kamera auf das Frontlicht weißabzugleichen lohnt sich doppelt:** Das Ziel liegt dann bei gleichen RGB-Werten, und eine falsch angenommene Kamerakurve verfälscht den Vergleich kaum.
- **Nicht zu hell messen.** Viele Kameras stauchen helle Farben (Knee). Liegt die weiße Fläche in einem SDR-Bild über 78 %, warnt der Dialog; gut sind rund 70 %.

## Grenzen

- **Gleich auf dieser Kamera, nicht für jedes Auge.** LED und Halogen haben verschiedene Spektren. Was auf einer Kamera gleich aussieht, kann im Saal, auf einer anderen Kamera oder auf Haut abweichen.
- Eine Lampengruppe je Lauf, alle Leuchten einer Gruppe bekommen dieselben Werte. Streuung innerhalb eines Typs gleicht nur ein Lauf je Leuchte aus.
- Eine Lampe aus Warm- und Kaltweiß trifft das Frontlicht nur so nah, wie die Mischung der beiden es zulässt.
- Ist die Lampe viel schwächer als das Frontlicht, passt die Farbe trotzdem; die Helligkeit bleibt dann darunter, und das steht im Ergebnis.
- Nur mit Farbe (ohne *Helligkeit mit angleichen*) kann der stärkste Kanal weit unter 100 % enden, weil die Kamera sonst übersteuert. Dort sind die Stufen einer 8-Bit-Lampe grob, und der Treffer ist manchmal nur ein Beinahe-Treffer. Für feine Stufen und volles Licht den Dimmer der Lampe am Pult herunternehmen und noch einmal angleichen.
- Ein Dimmer, der auch ganz unten noch viel Licht gibt, bekommt eine sehr starke Lampe womöglich nicht dunkel genug. Dann heißt es „bleibt überbelichtet“: Lampe weiter weg oder Blende schließen.
- Bis 3 s Bildverzug ist es ausgelegt. Im Nachbau ging es auch mit 6 s, wenn die Lampe vorher an war.
- Nur Pulte mit OSC, kein direktes sACN oder Art-Net.

## Schutz

- Die Bridge baut jeden Befehl selbst aus geprüften Leuchtennummern, Attributnamen und Prozentwerten. Freier Kommandotext geht nicht ans Pult, damit auch kein Speichern, Löschen oder Patchen.
- **grandMA3: Auswahl und Werte stehen in einer Befehlszeile und einem Paket**, zum Beispiel `ClearSelection; Fixture 101 Thru 104; Attribute "ColorRGB_R" At Absolute PercentFine 70.00; …`. Attributbefehle wirken am Pult auf das, was gerade angewählt ist. Mit getrennten Paketen könnte ein verlorenes Paket oder eine neue Auswahl am Pult die Werte auf das Frontlicht lenken. `ClearSelection` am Anfang sorgt dafür, dass falsche Nummern ins Leere gehen.
- Eos nennt den Kanal in der Adresse, dort spielt die Auswahl keine Rolle.
- Geschützte Leuchten lehnt die Bridge ab, nicht erst die Oberfläche. Sie vergleicht die Nummern: Steckt eine geschützte Leuchte am Pult in einer Gruppen-Leuchte mit anderer Nummer, erkennt sie das nicht.
- Jeder Befehl geht nach 0,2 s ein zweites Mal raus, falls ein Paket verloren ging, aber nie alte Werte nach neuen.
- Mit jedem Schritt weiß die Bridge, welche Werte bleiben sollen. Verschwindet das Fenster mitten im Abgleich oder endet die App, stellt sie diese Werte. Ist das Netz in dem Moment weg, versucht sie es 30 s lang jede Sekunde wieder. Beendet Windows sich selbst, bleibt dafür womöglich keine Zeit.
- Die ersten beiden Befehle stehen vor dem Start wörtlich im Dialog, alles Gesendete im Protokoll. War die Lampe dunkel, kommt der zweite zuerst. OSC über UDP kennt keine Bestätigung: Ob ein Befehl gewirkt hat, zeigt erst die Messung.
- Auslöser nimmt die Bridge nur von der IP-Adresse des verbundenen Pults an, und nur diese drei. Abgelehnte und unlesbare stehen im Protokoll. Stopp geht an alle Fenster, auch an benannte. Die anderen beiden gehen an das Fenster mit dem laufenden Abgleich, sonst an das mit dem offenen Dialog. Läuft das Pult auf demselben Rechner, zählt jede eigene Adresse, und seinen OSC-Port belegt LZ Scopes nie.

## Quellen

Geöffnet am 22.12.2026.

- grandMA3 User Manual: [OSC](https://help.malighting.com/grandMA3/2.4/HTML/remote_inputs_osc.html), [SendOSC](https://help.malighting.com/grandMA3/2.4/HTML/keyword_sendosc.html), [Echo](https://help.malighting.com/grandMA3/2.4/HTML/keyword_echo.html), [Semikolon](https://help.malighting.com/grandMA3/2.4/HTML/keyword_semicolon.html), [ClearSelection](https://help.malighting.com/grandMA3/2.4/HTML/keyword_clear_selection.html), [Leuchten und Subfixtures anwählen](https://help.malighting.com/grandMA3/2.4/HTML/operate_select_fixtures.html), [Programmer und Blind](https://help.malighting.com/grandMA3/2.4/HTML/operate_programmer.html), [Attribute](https://help.malighting.com/grandMA3/2.4/HTML/keyword_attribute.html), [At](https://help.malighting.com/grandMA3/2.4/HTML/keyword_at.html), [Absolute](https://help.malighting.com/grandMA3/2.5/HTML/keyword_absolute.html), [PercentFine](https://help.malighting.com/grandMA3/2.5/HTML/keyword_percentfine.html), [Grand Masters mit ProgramTime](https://help.malighting.com/grandMA3/2.3/HTML/masters_grand.html), [User Settings mit Color Readout](https://help.malighting.com/grandMA3/2.0/HTML/user_settings.html), [Release Notes 1.9](https://help.malighting.com/grandMA3/2.3/HTML/key_rn_v1_9.html)
- ETC Eos Family Online Help: [OSC Eos Control](https://www.etcconnect.com/WebDocs/Controls/EosFamilyOnlineHelp/en/Content/22_Show_Control/08_OSC/Using_OSC_with_Eos/OSC_Eos_Control.htm), [Eos OSC Conventions](https://www.etcconnect.com/WebDocs/Controls/EosFamilyOnlineHelp/en/Content/22_Show_Control/08_OSC/Using_OSC_with_Eos/Eos_OSC_Conventions.htm), [System → Show Control](https://www.etcconnect.com/WebDocs/Controls/EosFamilyOnlineHelp/en/Content/07_Setup/01_System_Settings/System_Show_Control.htm), [Device Settings → Network](https://www.etcconnect.com/WebDocs/Controls/EosFamilyOnlineHelp/en/Content/07_Setup/03_Device_Settings/Network.htm), [Sneak](https://www.etcconnect.com/WebDocs/Controls/EosFamilyOnlineHelp/en/Content/08_Manual_Control/Sneak.htm), [Magic Sheet Object Inspector](https://www.etcconnect.com/WebDocs/Controls/EosFamilyOnlineHelp/en/Content/18_Magic_Sheets/Magic_Sheet_Editor/Magic_Sheet_Object_Inspector.htm)
- Electron, [Page visibility](https://www.electronjs.org/docs/latest/api/browser-window#page-visibility): Ein verdecktes Fenster wird auf dem Mac gedrosselt, außer `backgroundThrottling` ist aus.
- Ablauf als Vorbild: [Blackout, Lit Duo 1](https://docs.blackout-app.com/v3/manual/introduction/link-status-lit-duo.html)

## Automatisierte Abnahme am 29.12.2026

Auf macOS mit nativem WebGL und im [Windows-x64-Lauf](https://github.com/larszu/lz-scopes/actions/runs/52546072362) mit SwiftShader bestanden jeweils sieben Tests ohne Auslassungen. Zwei davon prüfen den Lampenabgleich mit simulierten Leuchten und Kamerabildern einschließlich verdecktem Fenster, geschützten Leuchten und Wiederherstellung beim Beenden. Die weiteren Prüfungen betreffen MJPEG, RTSP und SRT über lokale Verbindungen.

Der manuell startbare Workflow „Windows studio checks“ kontrolliert auch die Zahl der Ergebnisse. Für #364 fehlen weiterhin die Versuche an echten Pulten und Leuchten mit Kamera. Für #116 fehlen die Messungen an den physischen Ein- und Ausgängen. Der simulierte Durchlauf gibt keine angeschlossene Studioanlage frei.
