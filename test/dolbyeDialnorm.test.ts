import { expect, it } from 'vitest';
import { parseDolbyE } from '../src/audio/dsp/dolbye';

// Synthetic 5.1+2 metadata. Put an unknown, non-byte-aligned segment before AC-3.
function frame(bits: 16|20|24, key: number, id: number, size = 255) {
  const blob = new Array(48 * bits).fill('0');
  function put(at: number, width: number, value: number) {
    blob.splice(at, width, ...value.toString(2).padStart(width, '0'));
  }
  put(4,10,48); put(20,4,3); put(24,4,3);
  put(432,4,7); put(436,12,3);
  put(451,4,id); put(455,12,size);
  put(485,5,27); put(605,5,19);
  put(707,1,1); put(708,6,0); // one additional byte, then P2 flag
  const head = {16:0x78e,20:0x788e,24:0x7888e}[bits];
  const out = key ? [head+1,key] : [head];
  for(let i=0;i<blob.length;i+=bits) out.push(parseInt(blob.slice(i,i+bits).join(''),2)^key);
  return out;
}
for (const bits of [16,20,24] as const) {
  it('reads two programme Dialnorm values at ' + bits + ' bits', () => {
    for(const id of [1,2]) for(const key of [0,0x561f]) {
      const f=frame(bits,key,id,256);
      expect(parseDolbyE(f,bits)?.dialnorm).toEqual([-27,-19]);
      expect(parseDolbyE(f.slice(0,26),bits)?.dialnorm).toBeNull();
      expect(parseDolbyE(frame(bits,key,id,255),bits)?.dialnorm).toBeNull();
      expect(parseDolbyE(frame(bits,key,0),bits)?.dialnorm).toBeNull();
    }
  });
}
