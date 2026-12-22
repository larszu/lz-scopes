// OSC messages for the lighting desks of the lamp colour match: pure functions, shared by the
// bridge (server/lightdesk.mjs, which sends them) and the dialog (src/lightmatch/ui.ts, which
// shows them before anything is sent). Syntax and sources: server/lightdesk.mjs.

export const DESKS = ['ma3', 'eos'];
const MAX_EXPAND = 200;
const ATTR = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;

/**
 * Fixture selection: numbers and ranges joined by "+" or ",": "101 Thru 104 + 110".
 * Returns ranges [from, to] of whole fixture numbers, or null when it is anything else.
 * @param {unknown} text
 * @returns {[number, number][] | null}
 */
export function parseFixtures(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 200) return null;
  /** @type {[number, number][]} */
  const out = [];
  for (const part of text.split(/[+,]/)) {
    const m = /^\s*(\d{1,6})(?:\s*(?:thru|-|–)\s*(\d{1,6}))?\s*$/i.exec(part);
    if (!m) return null;
    const a = Number(m[1]), b = m[2] === undefined ? a : Number(m[2]);
    if (a < 1 || b < 1) return null;
    out.push([Math.min(a, b), Math.max(a, b)]);
  }
  return out;
}

export const fixturesText = (ranges) => ranges.map(([a, b]) => (a === b ? `${a}` : `${a} Thru ${b}`)).join(' + ');
export const overlaps = (a, b) => a.some(([p, q]) => b.some(([r, s]) => p <= s && r <= q));

/** The OSC messages that set `values` (percent) on `fixtures`. Shared with the UI for the preview. */
export function setMessages(desk, fixtures, values, prefix = '') {
  const ranges = parseFixtures(fixtures);
  if (!ranges) throw new Error('fixtures: numbers and ranges, e.g. 101 Thru 104 + 110');
  const list = Object.entries(values ?? {});
  if (!list.length || list.length > 12) throw new Error('values: 1 … 12 attributes');
  for (const [k, v] of list) {
    if (!ATTR.test(k)) throw new Error(`attribute name "${String(k).slice(0, 40)}" not allowed`);
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100) throw new Error(`${k}: 0 … 100 %`);
  }
  if (desk === 'eos') {
    const out = [];
    for (const n of expand(ranges)) for (const [k, v] of list) out.push({ address: k === 'intens' ? `/eos/chan/${n}/intens` : `/eos/chan/${n}/param/${k}`, args: [round2(v)] });
    return out;
  }
  const address = `${prefix ? `/${prefix}` : ''}/cmd`;
  return [
    { address, args: [`Fixture ${fixturesText(ranges)}`] },
    ...list.map(([k, v]) => ({ address, args: [`Attribute "${k}" At Absolute PercentFine ${round2(v).toFixed(2)}`] })),
  ];
}

/** Takes the attributes out of the grandMA3 programmer again: the look underneath comes back. */
export function releaseMessages(desk, fixtures, attributes, prefix = '') {
  if (desk !== 'ma3') throw new Error('release: grandMA3 only');
  const ranges = parseFixtures(fixtures);
  if (!ranges) throw new Error('fixtures: numbers and ranges, e.g. 101 Thru 104 + 110');
  if (!Array.isArray(attributes) || !attributes.length || attributes.length > 12 || !attributes.every((a) => typeof a === 'string' && ATTR.test(a))) throw new Error('attributes: 1 … 12 names');
  const address = `${prefix ? `/${prefix}` : ''}/cmd`;
  return [{ address, args: [`Fixture ${fixturesText(ranges)}`] }, ...attributes.map((a) => ({ address, args: [`Off Attribute "${a}"`] }))];
}

const round2 = (v) => Math.round(v * 100) / 100;
function expand(ranges) {
  const out = new Set();
  for (const [a, b] of ranges) {
    if (b - a >= MAX_EXPAND) throw new Error(`at most ${MAX_EXPAND} channels`);
    for (let n = a; n <= b; n++) out.add(n);
  }
  if (out.size > MAX_EXPAND) throw new Error(`at most ${MAX_EXPAND} channels`);
  return [...out];
}

/** One line per message, as the preview and the log show it. */
export const messageText = (m) => `${m.address}  ${m.args.join(' ')}`;
