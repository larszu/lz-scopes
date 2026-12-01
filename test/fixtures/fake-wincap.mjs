#!/usr/bin/env node
// Stand-in for lz-wincap (tests, no Windows): --list reports an HDR and an SDR display, --capture
// streams 96×54 pictures like the real helper does for scRGB: rgb48le, PQ, Rec.709 primaries, full range.
// The left half is 100 cd/m² (PQ 0.5081), the right half 1000 cd/m² (PQ 0.7518).
const args = process.argv.slice(2);
if (args[0] === '--list') {
  process.stdout.write(`${JSON.stringify({ ok: true, outputs: [
    { index: 0, name: '\\\\.\\DISPLAY1', adapter: 'Fake GPU', colorSpace: 'scrgb', width: 3840, height: 2160, x: 0, y: 0, hdr: true, primary: true, maxNits: 1000, minNits: 0.001, fullFrameNits: 600, bits: 10 },
    { index: 1, name: '\\\\.\\DISPLAY2', adapter: 'Fake GPU', colorSpace: 'sdr-srgb', width: 1920, height: 1080, x: 3840, y: 0, hdr: false, primary: false, maxNits: 270, minNits: 0.2, fullFrameNits: 270, bits: 8 },
  ] })}\n`);
  process.exit(0);
}
const rec = (tag, body) => { const h = Buffer.alloc(8); h.write(tag.padEnd(4), 0, 'ascii'); h.writeUInt32LE(body.length, 4); return Buffer.concat([h, body]); };
const w = 96, h = 54;
const pq = (nits) => { const y = (nits / 10000) ** 0.1593017578125; return ((0.8359375 + 18.8515625 * y) / (1 + 18.6875 * y)) ** 78.84375; };
const left = Math.round(pq(100) * 65535), right = Math.round(pq(1000) * 65535);
const pic = Buffer.alloc(w * h * 6);
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) pic.writeUInt16LE(x < w / 2 ? left : right, (y * w + x) * 6 + c * 2);
const info = { width: w, height: h, sourceWidth: 3840, sourceHeight: 2160, fpsNum: 25, fpsDen: 1, pixel: 'rgb48le', range: 'pc', transfer: 'smpte2084', primaries: 'bt709', matrix: 'rgb', interlaced: false, colorSpace: 'scrgb', maxNits: 1000, minNits: 0.001, name: '\\\\.\\DISPLAY1' };
process.stdout.write(rec('INFO', Buffer.from(JSON.stringify(info))));
let n = 0;
const timer = setInterval(() => {
  process.stdout.write(rec('FRAM', pic));
  if (++n % 25 === 0) process.stdout.write(rec('STAT', Buffer.from(JSON.stringify({ code: 'wincap.stats', message: 'capture counters', params: { fps: 25, changes: 3 } }))));
}, 40);
process.on('SIGTERM', () => { clearInterval(timer); process.exit(0); });
process.stdout.on('error', () => process.exit(0));
