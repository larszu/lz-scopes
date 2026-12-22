// Achromatic surround for colour judgement, also in existing workspaces and output windows.
export { default as SIGNET } from './brand/lzm_signet_weiss_1c.svg';

export const HUD_STYLE = {
  bg: 'rgba(42,42,42,.94)', fg: '#ededed', muted: '#bcbcbc', field: '#353535',
  line: '#505050', radius: '6px', font: "12px 'Public Sans', system-ui, sans-serif",
};

export function neutralInterface(state: object, doc: Document = document) {
  // Retire both old preferences without touching the skin-tone measurement settings.
  Reflect.deleteProperty(state, 'theme');
  Reflect.deleteProperty(state, 'scheme');
  doc.documentElement.dataset.theme = 'neutral';
  doc.documentElement.dataset.scheme = 'dark';
}
