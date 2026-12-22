// English source texts: share with an iPad (#355, src/tablet.ts, server/tablet.mjs).
import type { Messages } from '../types';

export default {
  'tablet.menu': 'Share with iPad …',
  'tablet.title': 'Share with iPad',
  'tablet.lead': 'The iPad becomes a second screen, a picture monitor with the overlays, or a control panel. It needs nothing but the same Wi-Fi.',
  'tablet.start': 'Share',
  'tablet.stop': 'End sharing',
  'tablet.starting': 'starting …',
  'tablet.on': 'Shared',
  'tablet.off': 'Not shared',
  'tablet.scan': 'Scan this with the iPad camera',
  'tablet.typed': 'Or type this into Safari on the iPad:',
  'tablet.code': 'Pairing code',
  'tablet.iface': 'Network',
  'tablet.devices': 'iPads right now',
  'tablet.noDevices': 'No iPad has reported yet.',
  'tablet.mode.screen': 'Second screen',
  'tablet.mode.overlay': 'Picture with overlays',
  'tablet.mode.rcp': 'Remote control',
  'tablet.modes': 'On the iPad you choose: {screen} (the scopes with their own layout), {overlay} (the picture of an output window, overlays included) or {rcp} (sources, cameras, layouts, freeze, recording).',
  'tablet.auto': 'Share again when LZ Scopes starts',
  'tablet.noNet': 'This computer has no network connection besides its own – connect it to the Wi-Fi the iPad is on.',
  'tablet.remote': 'The share belongs to the computer the bridge runs on. Open LZ Scopes there.',
  'tablet.failed': 'The share could not be started: {error}',
  'tablet.warn': 'While sharing, everyone on this network who has the QR code or the pairing code sees the pictures and can operate LZ Scopes. The code is new with every share.',
  'tablet.bonjour': 'The iPad app finds this computer by itself (Settings → Bridge → Find bridge on the network).',
} satisfies Messages;
