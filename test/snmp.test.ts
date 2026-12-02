import { describe, expect, it } from 'vitest';
import { TrapSender, berInteger, berLength, berOid, berOctets, buildTrap, eventTrap, parseTarget, validOid } from '../server/snmp.mjs';

const hex = (b: Buffer) => b.toString('hex');

/** Tiny BER reader for the test: one TLV → { tag, body, end }. */
function read(b: Buffer, o = 0) {
  const tag = b[o];
  let len = b[o + 1], hdr = 2;
  if (len & 0x80) { const n = len & 0x7f; len = 0; for (let i = 0; i < n; i++) len = len * 256 + b[o + 2 + i]; hdr = 2 + n; }
  return { tag, body: b.subarray(o + hdr, o + hdr + len), end: o + hdr + len };
}
const children = (b: Buffer) => { const out = []; for (let o = 0; o < b.length;) { const r = read(b, o); out.push(r); o = r.end; } return out; };

describe('BER encoding (X.690) for SNMP traps (#239)', () => {
  it('encodes lengths in short and long form', () => {
    expect(hex(berLength(5))).toBe('05');
    expect(hex(berLength(127))).toBe('7f');
    expect(hex(berLength(128))).toBe('8180');
    expect(hex(berLength(300))).toBe('82012c');
  });

  it('encodes INTEGER as shortest two\'s complement', () => {
    expect(hex(berInteger(0))).toBe('020100');
    expect(hex(berInteger(127))).toBe('02017f');
    expect(hex(berInteger(128))).toBe('02020080');
    expect(hex(berInteger(256))).toBe('02020100');
    expect(hex(berInteger(-1))).toBe('0201ff');
    expect(hex(berInteger(-128))).toBe('020180');
    expect(hex(berInteger(-129))).toBe('0202ff7f');
  });

  it('encodes OBJECT IDENTIFIER (first two arcs folded, base 128)', () => {
    expect(hex(berOid('1.3.6.1.2.1.1.3.0'))).toBe('06082b06010201010300');
    expect(hex(berOid('1.3.6.1.4.1.8072'))).toBe('06072b06010401bf08'); // 8072 = 63·128 + 8
    expect(hex(berOid('2.999.3'))).toBe('0603883703'); // 2.999 → 1079 = 0x88 0x37
    expect(() => berOid('3.1')).toThrow();
    expect(() => berOid('1.40')).toThrow();
    expect(validOid('1.3.6.1.3.5355')).toBe(true);
    expect(validOid('abc')).toBe(false);
  });

  it('encodes an OCTET STRING', () => {
    expect(hex(berOctets('public'))).toBe('0406' + '7075626c6963');
  });

  it('builds an SNMPv2c trap: version 1, community, PDU [7], sysUpTime then snmpTrapOID first', () => {
    const msg = buildTrap({ community: 'public', requestId: 7, uptimeCs: 12345, trapOid: '1.3.6.1.3.5355.1', vars: [['1.3.6.1.3.5355.2.2', 's', 'ptp']] });
    const top = read(msg);
    expect(top.tag).toBe(0x30);
    expect(top.end).toBe(msg.length);
    const [ver, comm, pdu] = children(top.body);
    expect(hex(ver.body)).toBe('01'); // SNMPv2c
    expect(comm.body.toString()).toBe('public');
    expect(pdu.tag).toBe(0xa7); // SNMPv2-Trap-PDU
    const [rid, err, idx, binds] = children(pdu.body);
    expect(hex(rid.body)).toBe('07'); expect(hex(err.body)).toBe('00'); expect(hex(idx.body)).toBe('00');
    const vbs = children(binds.body).map((v) => children(v.body));
    expect(vbs).toHaveLength(3);
    expect(hex(vbs[0][0].body)).toBe('2b06010201010300'); // sysUpTime.0
    expect(vbs[0][1].tag).toBe(0x43); // TimeTicks
    expect(hex(vbs[0][1].body)).toBe('3039'); // 12345 = 0x3039
    expect(hex(vbs[1][0].body)).toBe('2b060106030101040100'); // snmpTrapOID.0
    expect(vbs[1][1].tag).toBe(0x06);
    expect(vbs[2][1].body.toString()).toBe('ptp');
  });

  it('turns an event into a trap with id, kind, source, item and the change', () => {
    const msg = eventTrap({ id: 9, kind: 'lock', source: 'ptp', item: 'gmLocking', from: 'locked', to: 'free run' }, { community: 'c', requestId: 1, uptimeCs: 0 });
    const text = msg.toString('latin1');
    expect(text).toContain('gmLocking');
    expect(text).toContain('locked -> free run');
  });

  it('sends only wanted kinds to a parsed target and counts them', () => {
    expect(parseTarget('192.0.2.7')).toEqual({ host: '192.0.2.7', port: 162 });
    expect(parseTarget('nms.example:1162')).toEqual({ host: 'nms.example', port: 1162 });
    expect(parseTarget('[2001:db8::1]:163')).toEqual({ host: '2001:db8::1', port: 163 });
    expect(parseTarget('bad host')).toBe(null);
    expect(parseTarget('host:99999')).toBe(null);
    const sent: { host: string; port: number; len: number }[] = [];
    const s = new TrapSender({ target: '192.0.2.7:1162', kinds: ['ptp', 'lock'], send: (b, host, port) => sent.push({ host, port, len: b.length }) });
    const e = (kind: string) => ({ id: 1, kind, source: 's', item: 'i', from: null, to: 'x' });
    expect(s.onEvent(e('format'))).toBe(false);
    expect(s.onEvent(e('ptp'))).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ host: '192.0.2.7', port: 1162 });
    expect(s.sent).toBe(1);
    expect(new TrapSender({ target: '', send: () => { throw new Error('no'); } }).onEvent(e('ptp'))).toBe(false);
  });
});
