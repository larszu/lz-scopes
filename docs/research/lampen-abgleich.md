# Lampen angleichen

Ausgabe → *Lampen angleichen …*. Code in `src/lightmatch/`, `server/lightdesk.mjs`, `server/lightcmd.mjs`; Tests `test/lightmatch.test.ts`, `e2e/lampmatch.spec.ts`.

Die Kamera misst eine weiße Fläche, das Lichtpult stellt die Lampen, und LZ Scopes schließt den Kreis: stellen, nachmessen, nachstellen, bis die Lampe so aussieht wie das Frontlicht.

**Prüfstand:** An einer echten grandMA3, einem echten Eos, mit echten Lampen und einer echten Kamera ist es **ungeprüft**. Getestet ist gegen Nachbauten (`test/lightRig.ts`): ein Pult mit Auswahl und Programmer, Lampen mit Verzug, Überblendung, Dimmerkurve, 8-Bit-Stufen und Flimmern, eine Kamera mit Rauschen, Bildverzug, Weißabgleich-Automatik und Farbkanälen, die übersteuern. 400 Zufallsfälle laufen bei jedem Test mit; „Angeglichen“ darf dabei nie erscheinen, wenn die Lampe um mehr als Δu′v′ 0,003 daneben liegt (0,005, wenn das Frontlicht angeblieben ist). Der App-Test geht den ganzen Weg: Kamerabild, App, Bridge, OSC über UDP, Pult, Lampe, Kamerabild.

## Bedienung

1. **Referenzlicht.** Blende, Gain und Weißabgleich der Kamera auf manuell. Eine weiße Fläche nur mit dem Frontlicht beleuchten, Kamera darauf weißabgleichen, Messfläche ins Bild legen, *Frontlicht messen*. *Kamera-Weiß nehmen* überspringt die Messung: Ziel ist dann R′ = G′ = B′, nur Farbe. Statt der Kamera geht ein verbundener Lichtmesser.
2. **Lichtpult.** grandMA3 oder ETC Eos, IP-Adresse und OSC-Port, *Verbinden*. Bei *Geschützte Leuchten* die Nummern des Frontlichts eintragen.
3. **Lampen.** Leuchtennummern eines Lampentyps, Farbkanäle, *Color Match*. Nur diese Lampen dürfen auf die weiße Fläche leuchten, der Dimmer ist auf. *Helligkeit mit angleichen* stellt zusätzlich den Dimmer nach.

Die Lampen gehen zu Beginn kurz aus und ändern dann sichtbar ihre Farbe, also vor der Sendung angleichen. Alle Schritte stehen in der Liste, der beste bleibt stehen, auch nach *Stopp* oder einem Fehler. Die Werte liegen im Programmer; als Preset gespeichert wird am Pult.

Im Nachbau dauert ein Lauf mit 25 Bildern/s, 0,1 s Bildverzug und Lampen ohne Überblendung unter 8 s, mit viel Verzug oder langsamer Überblendung bis etwa eine Minute.

### grandMA3 einrichten

Nötig ist 1.9.7 oder neuer. LZ Scopes schickt mehrere Befehle in einer Zeile, getrennt mit Semikolon und Leerzeichen. Ältere Versionen ließen dabei laut Release Notes in Makros einzelne Befehle aus; ob das auch OSC traf, steht dort nicht.

Menu → In & Out → OSC: oben *Enable Input* einschalten, darunter eine Zeile mit Mode *UDP*, Port und *Receive Command*. Für das Starten vom Pult aus zusätzlich oben *Enable Output*, in der Zeile *Send Command* und als *Destination IP* die Adresse des LZ-Scopes-Rechners. Dann diese Zeilen als Makros (die 1 ist die Nummer der OSC-Zeile):

```
SendOSC 1 "/lz/reference,s,1"
SendOSC 1 "/lz/match,s,101 Thru 104"
SendOSC 1 "/lz/stop,s,1"
```

- **onPC auf demselben Rechner:** Eine OSC-Zeile sendet und empfängt auf demselben Port. Für das Starten vom Pult aus braucht es dann eine zweite Zeile mit eigenem Port, der auch als Empfangsport im Dialog steht. onPC darf das Fenster von LZ Scopes verdecken: Solange der Dialog offen ist, misst die Desktop-App weiter. Ein Browserfenster muss sichtbar bleiben.
- **Während des Abgleichs nichts anwählen.** Jeder Befehl wählt die Lampen neu an. Wer in dem Moment am Encoder dreht, verstellt diese Lampen.
- **Farbkanäle:** Die Attributnamen `ColorRGB_R`, `_G` und `_B` sind belegt, die Namen für Weiß, Amber und Lime folgen nur dem Muster und sind an der eigenen Show mit `List Attribute` zu prüfen. Andere Namen gehen über *Eigene Kanalnamen*. Ein Kanal ohne Wirkung wird nach dem Abgleich gemeldet. Bleibt ein Weiß-Emitter der Lampe an, der nicht in der Liste steht, meldet LZ Scopes zu viel anderes Licht.
- **ProgramTime** blendet Werte im Programmer über. LZ Scopes misst die Überblendzeit und wartet sie ab, ohne geht es schneller.
- **Color Readout auf CMY** (User Settings) oder CMY-Lampen: 0 % ist dann hell statt dunkel. LZ Scopes erkennt das am ersten Schritt.
- Unter welchem Benutzer das Pult OSC-Befehle ausführt, steht nicht im Handbuch. Am echten Pult prüfen, ob die Werte im eigenen Programmer landen.

### ETC Eos einrichten

Setup → System → Show Control → OSC: *OSC RX* einschalten und als *OSC UDP RX Port* den Port aus dem Dialog eintragen. Für das Starten vom Pult aus *OSC TX* mit *OSC UDP TX IP Address* und *OSC UDP TX Port*.

## Regelschleife (`engine.ts`)

1. **Kennenlernen.** Erst wenn fünf Bilder angekommen sind, geht etwas ans Pult. Die Lampe geht aus und mit den Startwerten wieder an (70 % je Kanal, beim nächsten Lauf mit denselben Kanälen die zuletzt gefundenen Werte). Das zeigt, ob sie dem Pult folgt, wie lange Pult, Lampe und Bildweg brauchen, wie lange sie überblendet und wie viel anderes Licht auf der Fläche liegt. War sie schon aus, geht sie zuerst an. Ohne Reaktion geht der Befehl nach 2 s noch einmal raus, nach 4 s ist Schluss.
2. **Kanäle.** Jeder Kanal geht einmal um bis zu 15 Prozentpunkte zurück. Die Änderung in XYZ ist seine Wirkung, weil Licht sich addiert. Danach müssen die Startwerte wieder dieselbe Farbe zeigen.
3. **Nachstellen.** Aus diesem linearen Modell die nächsten Werte rechnen (Gauß-Newton in 0…100 %), stellen, messen, Modell nachführen (Broyden). Das fängt auch Dimmerkurven auf.
4. **Fertig** bei Δu′v′ ≤ 0,002 (mit Helligkeit zusätzlich ±0,1 EV), nach drei Versuchen ohne Fortschritt oder nach zwölf Versuchen. Der letzte Versuch wird noch einmal gemessen. 0,002 ist eine eigene Festlegung.

Abstand ist Δu′v′ (CIE 1976) aus dem linearisierten Mittel der Messfläche. Je mehr es rauscht oder flimmert, desto länger wird gemittelt, höchstens 1,2 s.

Was dabei wichtig war:

- **Ein Farbkanal übersteuert lange vor der Helligkeit.** Eine blaue LED auf einer Kamera mit 3200-K-Weißabgleich ist so ein Fall. Dann geht die Lampe um 30 % zurück, und die Messung beginnt von dort neu.
- **Automatischer Weißabgleich täuscht einen Treffer vor**, weil die Kamera jede Lampe weiß macht. Drei Prüfungen fangen das ab: Dieselben Werte müssen zweimal dieselbe Farbe zeigen, die Farbe darf nach einem Schritt nicht zurücklaufen, und eine Lampe, die von Anfang an passt, wird kurz verfärbt; das muss man sehen und es muss stehen bleiben. Ist die Automatik sehr träge, kann sie trotzdem durchrutschen: Weißabgleich auf manuell.
- **Licht an oder aus entscheidet nur die Helligkeit.** Farbänderungen kommen auch von der Kamera.
- **Die Kamera auf das Frontlicht weißabzugleichen lohnt sich doppelt:** Das Ziel liegt dann bei gleichen RGB-Werten, und eine falsch angenommene Kamerakurve verfälscht den Vergleich kaum.

## Grenzen

- **Gleich auf dieser Kamera, nicht für jedes Auge.** LED und Halogen haben verschiedene Spektren. Was auf einer Kamera gleich aussieht, kann im Saal, auf einer anderen Kamera oder auf Haut abweichen.
- Eine Lampengruppe je Lauf, alle Leuchten einer Gruppe bekommen dieselben Werte. Streuung innerhalb eines Typs gleicht nur ein Lauf je Leuchte aus.
- Eine Lampe aus Warm- und Kaltweiß trifft das Frontlicht nur so nah, wie die Mischung der beiden es zulässt.
- Referenz und Lampe sollten auf der Fläche ähnlich hell sein.
- Mehr als 3 s Bildverzug gehen nicht.
- Nur Pulte mit OSC, kein direktes sACN oder Art-Net.

## Schutz

- Die Bridge baut jeden Befehl selbst aus geprüften Leuchtennummern, Attributnamen und Prozentwerten. Freier Kommandotext geht nicht ans Pult, damit auch kein Speichern, Löschen oder Patchen.
- **grandMA3: Auswahl und Werte stehen in einer Befehlszeile und einem Paket**, zum Beispiel `ClearSelection; Fixture 101 Thru 104; Attribute "ColorRGB_R" At Absolute PercentFine 70.00; …`. Attributbefehle wirken am Pult auf das, was gerade angewählt ist. Mit getrennten Paketen könnte ein verlorenes Paket oder eine neue Auswahl am Pult die Werte auf das Frontlicht lenken. `ClearSelection` am Anfang sorgt dafür, dass falsche Nummern ins Leere gehen.
- Eos nennt den Kanal in der Adresse, dort spielt die Auswahl keine Rolle.
- Geschützte Leuchten lehnt die Bridge ab, nicht erst die Oberfläche.
- Die ersten Befehle stehen vor dem Start wörtlich im Dialog, alles Gesendete im Protokoll. OSC über UDP kennt keine Bestätigung: Ob ein Befehl gewirkt hat, zeigt erst die Messung.
- Auslöser nimmt die Bridge nur von der IP-Adresse des verbundenen Pults an, und nur diese drei. Abgelehnte stehen im Protokoll. Läuft das Pult auf demselben Rechner, zählt jede eigene Adresse, und seinen OSC-Port belegt LZ Scopes nie.

## Quellen

Geöffnet am 22.12.2026.

- grandMA3 User Manual: [OSC](https://help.malighting.com/grandMA3/2.4/HTML/remote_inputs_osc.html), [SendOSC](https://help.malighting.com/grandMA3/2.4/HTML/keyword_sendosc.html), [Semikolon](https://help.malighting.com/grandMA3/2.4/HTML/keyword_semicolon.html), [ClearSelection](https://help.malighting.com/grandMA3/2.4/HTML/keyword_clear_selection.html), [Attribute](https://help.malighting.com/grandMA3/2.4/HTML/keyword_attribute.html), [At](https://help.malighting.com/grandMA3/2.4/HTML/keyword_at.html), [Absolute](https://help.malighting.com/grandMA3/2.5/HTML/keyword_absolute.html), [PercentFine](https://help.malighting.com/grandMA3/2.5/HTML/keyword_percentfine.html), [Grand Masters mit ProgramTime](https://help.malighting.com/grandMA3/2.3/HTML/masters_grand.html), [User Settings mit Color Readout](https://help.malighting.com/grandMA3/2.0/HTML/user_settings.html), [Release Notes 1.9](https://help.malighting.com/grandMA3/2.3/HTML/key_rn_v1_9.html)
- ETC Eos Family Online Help: [OSC Eos Control](https://www.etcconnect.com/WebDocs/Controls/EosFamilyOnlineHelp/en/Content/22_Show_Control/08_OSC/Using_OSC_with_Eos/OSC_Eos_Control.htm), [Eos OSC Conventions](https://www.etcconnect.com/WebDocs/Controls/EosFamilyOnlineHelp/en/Content/22_Show_Control/08_OSC/Using_OSC_with_Eos/Eos_OSC_Conventions.htm), [System → Show Control](https://www.etcconnect.com/WebDocs/Controls/EosFamilyOnlineHelp/en/Content/07_Setup/01_System_Settings/System_Show_Control.htm)
- Electron, [Page visibility](https://www.electronjs.org/docs/latest/api/browser-window#page-visibility): Ein verdecktes Fenster wird auf dem Mac gedrosselt, außer `backgroundThrottling` ist aus.
- Ablauf als Vorbild: [Blackout, Lit Duo 1](https://docs.blackout-app.com/v3/manual/introduction/link-status-lit-duo.html)
