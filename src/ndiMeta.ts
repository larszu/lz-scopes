// NDI metadata frames (#306): XML a sender attaches to its stream. Known fields in plain text,
// the rest indented. Parsed with the DOM parser only for reading; nothing is executed.

export interface NdiMeta { fields: [string, string][]; pretty: string }

const KNOWN: [string, string][] = [
  ['product_name', 'Produkt'], ['name', 'Name'], ['model_name', 'Modell'], ['model', 'Modell'], ['manufacturer', 'Hersteller'],
  ['serial', 'Seriennummer'], ['serial_number', 'Seriennummer'], ['version', 'Version'], ['ptz', 'PTZ'], ['ndi_capabilities', 'ndi_capabilities'],
];

/** XML indented by nesting level; text that is not XML comes back unchanged. */
export function indentXml(xml: string): string {
  const toks = xml.replace(/>\s+</g, '><').trim().match(/<[^>]+>|[^<]+/g) ?? [];
  let depth = 0;
  const out: string[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.startsWith('</')) { depth = Math.max(0, depth - 1); out.push('  '.repeat(depth) + t); continue; }
    if (t.startsWith('<') && !t.startsWith('<?') && !t.startsWith('<!') && !t.endsWith('/>')) {
      // <b>text</b> stays on one line
      if (toks[i + 1] && !toks[i + 1].startsWith('<') && toks[i + 2]?.startsWith('</')) { out.push('  '.repeat(depth) + t + toks[i + 1] + toks[i + 2]); i += 2; continue; }
      out.push('  '.repeat(depth) + t); depth++; continue;
    }
    out.push('  '.repeat(depth) + t);
  }
  return out.join('\n');
}

export function parseNdiMeta(xml: string): NdiMeta {
  const fields: [string, string][] = [];
  const seen = new Set<string>();
  const add = (label: string, v: string | null | undefined) => { const t = (v ?? '').trim(); if (t && !seen.has(label)) { seen.add(label); fields.push([label, t.slice(0, 200)]); } };
  const attr = (name: string) => new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(xml)?.[1];
  const tag = (name: string) => new RegExp(`<${name}[^>]*>([^<]*)</${name}>`, 'i').exec(xml)?.[1];
  for (const [k, label] of KNOWN) add(label, attr(k) ?? tag(k));
  if (/ptz/i.test(xml)) add('PTZ', 'ja');
  return { fields, pretty: indentXml(xml) };
}
