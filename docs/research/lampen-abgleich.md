# Lampen angleichen

Ausgabe → *Lampen angleichen …*. Code in `src/lightmatch/`, `server/lightdesk.mjs`, `server/lightcmd.mjs`; Tests `test/lightmatch.test.ts`, `e2e/lampmatch.spec.ts`.

Die Kamera misst eine weiße Fläche, das Lichtpult stellt die Lampen, und LZ Scopes schließt den Kreis: stellen, nachmessen, nachstellen, bis die Lampe so aussieht wie das Frontlicht.

**Prüfstand:** Ablauf, OSC-Nachrichten und Schutz sind gegen eine simulierte Lampe und ein nachgebautes Pult über echtes UDP getestet. An einer echten grandMA3, einem echten Eos und mit echten Lampen ist es **ungeprüft**.

## Bedienung

1. **Referenzlicht.** Blende, Gain und Weißabgleich der Kamera auf manuell. Eine weiße Fläche nur mit dem Frontlicht beleuchten, Kamera darauf weißabgleichen, Messfläche ins Bild legen, *Frontlicht messen*. *Kamera-Weiß nehmen* überspringt die Messung: Ziel ist dann R′ = G′ = B′, nur Farbe. Statt der Kamera geht ein verbundener Lichtmesser.
2. **Lichtpult.** grandMA3 oder ETC Eos, IP-Adresse und OSC-Port, *Verbinden*. Bei *Geschützte Leuchten* die Nummern des Frontlichts eintragen.
3. **Lampen.** Leuchtennummern eines Lampentyps, Farbkanäle, *Color Match*. Nur diese Lampen dürfen auf die weiße Fläche leuchten, der Dimmer ist auf. *Helligkeit mit angleichen* stellt zusätzlich den Dimmer nach.

Die Lampen ändern dabei sichtbar ihre Farbe, also vor der Sendung angleichen. Alle Versuche stehen in der Liste, der beste bleibt stehen, auch nach *Stopp*. Die Werte liegen im Programmer; als Preset gespeichert wird am Pult.

### grandMA3 einrichten

Menu → In & Out → OSC: Zeile mit der IP-Adresse des LZ-Scopes-Rechners und dem Port anlegen, *Enable Input* und *Receive Command* einschalten. Für das Starten vom Pult aus zusätzlich *Enable Output* und *Send Command*. Dann diese Zeilen als Makros (die 1 ist die Nummer der OSC-Zeile):

```
SendOSC 1 "/lz/reference,s,1"
SendOSC 1 "/lz/match,s,101 Thru 104"
SendOSC 1 "/lz/stop,s,1"
```

Der Attributname `ColorRGB_R` steht im Handbuch; die Namen der übrigen Farbkanäle folgen demselben Muster und sind an der eigenen Show mit `List Attribute` zu prüfen. Andere Namen gehen über *Eigene Kanalnamen*. Ein Kanal ohne Wirkung wird nach dem Abgleich gemeldet.

## Regelschleife (`engine.ts`)

1. Startwerte setzen (70 % je Kanal, beim nächsten Lauf mit denselben Kanälen die zuletzt gefundenen Werte), warten, bis die Messung steht, Rauschen bestimmen.
2. Jeden Kanal einmal um 15 % verstellen. Die Änderung in XYZ ist seine Wirkung, weil Licht sich addiert. Der erste Schritt misst auch den Verzug von Pult, Lampe und Bildweg.
3. Aus diesem linearen Modell die nächsten Werte rechnen (Gauß-Newton in 0…100 %), stellen, messen, Modell nachführen (Broyden). Das fängt auch Dimmerkurven auf.
4. Fertig bei Δu′v′ ≤ 0,002 (mit Helligkeit zusätzlich ±0,1 EV), nach drei Versuchen ohne Fortschritt oder nach zwölf Versuchen. 0,002 ist eine eigene Festlegung.

Abstand ist Δu′v′ (CIE 1976) aus dem linearisierten Mittel der Messfläche. Überbelichtung, Dunkelheit und ein eingefrorenes Bild brechen mit Begründung ab.

## Grenzen

- **Gleich auf dieser Kamera, nicht für jedes Auge.** LED und Halogen haben verschiedene Spektren. Was auf einer Kamera gleich aussieht, kann im Saal, auf einer anderen Kamera oder auf Haut abweichen.
- Eine Lampengruppe je Lauf, alle Leuchten einer Gruppe bekommen dieselben Werte. Streuung innerhalb eines Typs gleicht nur ein Lauf je Leuchte aus.
- Referenz und Lampe sollten auf der Fläche ähnlich hell sein.
- Nur Pulte mit OSC, kein direktes sACN oder Art-Net.

## Schutz

- Die Bridge baut jeden Befehl selbst aus geprüften Leuchtennummern, Attributnamen und Prozentwerten. Freier Kommandotext geht nicht ans Pult, damit auch kein Speichern, Löschen oder Patchen.
- Geschützte Leuchten lehnt die Bridge ab, nicht erst die Oberfläche.
- Die ersten Befehle stehen vor dem Start wörtlich im Dialog, alles Gesendete im Protokoll. OSC über UDP kennt keine Bestätigung: Ob ein Befehl gewirkt hat, zeigt erst die Messung.
- Auslöser nimmt die Bridge nur von der IP-Adresse des verbundenen Pults an, und nur diese drei.

## Quellen

- grandMA3 User Manual (geöffnet 22.12.2026): [OSC](https://help.malighting.com/grandMA3/2.3/HTML/remote_inputs_osc.html), [At](https://help.malighting.com/grandMA3/2.5/HTML/keyword_at.html), [Absolute](https://help.malighting.com/grandMA3/2.5/HTML/keyword_absolute.html), [PercentFine](https://help.malighting.com/grandMA3/2.5/HTML/keyword_percentfine.html), [Attribute](https://help.malighting.com/grandMA3/2.5/HTML/keyword_attribute.html)
- ETC Eos Family Online Help, [Eos OSC Conventions](https://www.etcconnect.com/WebDocs/Controls/EosFamilyOnlineHelp/en/Content/23_Show_Control/08_OSC/Using_OSC_with_Eos/Eos_OSC_Conventions.htm) (nur als Suchauszug gelesen)
- Ablauf als Vorbild: [Blackout, Lit Duo 1](https://docs.blackout-app.com/v3/manual/introduction/link-status-lit-duo.html)
