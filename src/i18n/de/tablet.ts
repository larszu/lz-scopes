// Deutsche Übersetzung zu en/tablet.ts.
import type en from '../en/tablet';
import type { Translation } from '../types';

export default {
  'tablet.menu': 'Auf iPad teilen …',
  'tablet.title': 'Auf iPad teilen',
  'tablet.lead': 'Das iPad wird zweiter Bildschirm, Bildmonitor mit den Overlays oder Bedienfeld. Es braucht nichts außer demselben WLAN.',
  'tablet.start': 'Teilen',
  'tablet.stop': 'Teilen beenden',
  'tablet.starting': 'startet …',
  'tablet.stopping': 'beendet …',
  'tablet.on': 'Geteilt',
  'tablet.off': 'Nicht geteilt',
  'tablet.scan': 'Mit der iPad-Kamera scannen',
  'tablet.typed': 'Oder am iPad in Safari eintippen:',
  'tablet.code': 'Kopplungscode',
  'tablet.iface': 'Netzwerk',
  'tablet.devices': 'iPads gerade',
  'tablet.noDevices': 'Noch hat sich kein iPad gemeldet.',
  'tablet.mode.screen': 'Zweiter Bildschirm',
  'tablet.mode.overlay': 'Bild mit Overlays',
  'tablet.mode.rcp': 'Fernbedienung',
  'tablet.modes': 'Am iPad wird gewählt: {screen} (die Scopes mit eigenem Layout), {overlay} (das Bild eines Ausgabefensters samt Overlays) oder {rcp} (Quellen, Kameras, Layouts, Einfrieren, Aufnahme).',
  'tablet.auto': 'Beim Start von LZ Scopes wieder teilen',
  'tablet.noNet': 'Dieser Rechner hat außer sich selbst kein Netzwerk – ins WLAN bringen, in dem auch das iPad ist.',
  'tablet.remote': 'Das Teilen gehört dem Rechner, auf dem die Bridge läuft. Dort LZ Scopes öffnen.',
  'tablet.failed': 'Das Teilen ließ sich nicht starten: {error}',
  'tablet.codeBurnt': 'Der Kopplungscode wurde zu oft falsch eingetippt und ist gesperrt. Der QR-Code geht weiter; für einen neuen Code das Teilen beenden und neu teilen.',
  'tablet.warn': 'Wer den QR-Code oder den Kopplungscode hat, sieht die Bilder dieses Rechners und kann LZ Scopes bedienen, solange geteilt wird. Beides ist jedes Mal neu.',
  'tablet.bonjour': 'Die iPad-App findet diesen Rechner von selbst (Einstellungen → Bridge → Bridge im Netzwerk suchen).',
} satisfies Translation<typeof en>;
