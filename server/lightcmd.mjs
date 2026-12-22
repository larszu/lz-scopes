// OSC messages for the lighting desks of the lamp colour match: pure functions, shared by the
// bridge (server/lightdesk.mjs, which sends them) and the dialog (src/lightmatch/ui.ts, which
// shows them before anything is sent). Syntax and sources: server/lightdesk.mjs.

export const DESKS = ['ma3', 'eos'];
const MAX_EXPAND = 200;
/** Parts of a selection. Counted, not measured in characters: written out by fixturesText() it gets longer and has to stay readable. */
const MAX_PARTS = 100;
const ECHO_MAX = 200;
const ATTR = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
/**
 * Own user on an Eos. Without a number a command goes to the operator's user and into whatever mode
 * that is in: in Blind it would miss the stage. A number nobody uses creates a virtual user.
 */
const EOS_USER = 98;

/** Error with a code that the dialog translates; the sentence is for the API and the log. */
export const fault = (code, message, status) => Object.assign(new Error(message), { code, ...(status ? { status } : {}) });

/**
 * Fixture selection: numbers and ranges joined by "+" or ",": "101 Thru 104 + 110". On a grandMA3 a
 * dot at the end takes the subfixtures along, the single cells of a lamp: "101 Thru 104."
 * (operate_select_fixtures.html). An Eos has nothing like it.
 * Returns ranges [from, to] of whole fixture numbers, with the dot [from, to, true], or null when it
 * is anything else.
 * @param {unknown} text
 * @param {string} [desk]
 * @returns {[number, number, true?][] | null}
 */
export function parseFixtures(text, desk) {
  if (typeof text !== 'string' || !text.trim() || text.length > 4000) return null;
  /** @type {[number, number, true?][]} */
  const out = [], parts = text.split(/[+,]/);
  if (parts.length > MAX_PARTS) return null;
  for (const part of parts) {
    const m = /^\s*(\d{1,6})(?:\s*(?:thru|-|–)\s*(\d{1,6}))?(\.?)\s*$/i.exec(part);
    if (!m || (m[3] && desk === 'eos')) return null;
    const a = Number(m[1]), b = m[2] === undefined ? a : Number(m[2]);
    if (a < 1 || b < 1) return null;
    out.push([Math.min(a, b), Math.max(a, b), ...(m[3] ? /** @type {[true]} */ ([true]) : [])]);
  }
  return out;
}

export const fixturesText = (ranges) => ranges.map(([a, b, cells]) => `${a === b ? a : `${a} Thru ${b}`}${cells ? '.' : ''}`).join(' + ');
export const overlaps = (a, b) => a.some(([p, q]) => b.some(([r, s]) => p <= s && r <= q));

/** The OSC messages that set `values` (percent) on `fixtures`. Shared with the UI for the preview. */
export function setMessages(desk, fixtures, values, prefix = '') {
  const ranges = parseFixtures(fixtures, desk);
  if (!ranges) throw new Error('fixtures: numbers and ranges, e.g. 101 Thru 104 + 110');
  const list = Object.entries(values ?? {});
  if (!list.length || list.length > 12) throw new Error('values: 1 … 12 attributes');
  for (const [k, v] of list) {
    if (!ATTR.test(k)) throw new Error(`attribute name "${String(k).slice(0, 40)}" not allowed`);
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100) throw new Error(`${k}: 0 … 100 %`);
  }
  if (desk === 'eos') {
    // the address names the channel, no selection involved; all parameters of a channel in one message
    const param = list.filter(([k]) => k !== 'intens'), level = list.find(([k]) => k === 'intens');
    return expand(ranges).flatMap((n) => [
      ...(param.length ? [{ address: `/eos/user/${EOS_USER}/chan/${n}/param/${param.map(([k]) => k).join('/')}`, args: param.map(([, v]) => round2(v)) }] : []),
      ...(level ? [{ address: `/eos/user/${EOS_USER}/chan/${n}/intens`, args: [round2(level[1])] }] : []),
    ]);
  }
  return [ma3Line(prefix, ranges, list.map(([k, v]) => `Attribute "${k}" At Absolute PercentFine ${round2(v).toFixed(2)}`))];
}

/** Takes the attributes out of the grandMA3 programmer again: the look underneath comes back. */
export function releaseMessages(desk, fixtures, attributes, prefix = '') {
  if (desk !== 'ma3') throw new Error('release: grandMA3 only');
  const ranges = parseFixtures(fixtures);
  if (!ranges) throw new Error('fixtures: numbers and ranges, e.g. 101 Thru 104 + 110');
  if (!Array.isArray(attributes) || !attributes.length || attributes.length > 12 || !attributes.every((a) => typeof a === 'string' && ATTR.test(a))) throw new Error('attributes: 1 … 12 names');
  // the layer is named as in setMessages: without it the one selected on the desk decides
  return [ma3Line(prefix, ranges, attributes.map((a) => `Off Absolute Attribute "${a}"`))];
}

/**
 * A line for the Command Line History of a grandMA3 (Echo, 2.0 or newer): the result shows where the
 * macro was pressed. Nothing but letters, digits and . , : + ( ) % - gets through, so it stays a text.
 * A long one ends with a whole sentence.
 */
export function echoMessages(desk, text, prefix = '') {
  if (desk !== 'ma3') return [];
  const plain = String(text).replace(/[äöüÄÖÜß→–]/g, (c) => ({ ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss', '→': '-', '–': '-' })[c]).replaceAll('Δu′v′', 'duv')
    .replace(/[^A-Za-z0-9 .,:+()%-]/g, ' ').replace(/ +/g, ' ').trim();
  const short = plain.length <= ECHO_MAX ? plain : /^.{20,}\.(?= )/.exec(plain.slice(0, ECHO_MAX + 1))?.[0] ?? plain.slice(0, ECHO_MAX);
  return short ? [{ address: address(prefix), args: [`Echo "LZ Scopes: ${short}"`] }] : [];
}

/**
 * On a grandMA3 attribute commands act on whatever is selected at that moment. Selection and
 * values therefore go in one command line, in one packet: nobody can select something else in
 * between, and no lost packet can separate them. ClearSelection comes first, so that wrong fixture
 * numbers leave nothing selected instead of the lamps selected before (perhaps the key light).
 */
const ma3Line = (prefix, ranges, commands) => ({ address: address(prefix), args: [['ClearSelection', ...selections(ranges).map((r) => `Fixture ${fixturesText(r)}`), ...commands].join('; ')] });

/** A dot steps down to the subfixtures, and "+" goes on there: after it the selection needs the word Fixture again (release notes 1.4). */
const selections = (ranges) => {
  const plain = ranges.filter((r) => !r[2]);
  return [...(plain.length ? [plain] : []), ...ranges.filter((r) => r[2]).map((r) => [r])];
};

const address = (prefix) => `${prefix ? `/${prefix}` : ''}/cmd`;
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
