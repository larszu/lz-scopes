import { expect, test } from '@playwright/test';
import { type App, launchApp } from './app';

// ST 2110-22 / JPEG XS (#233) in the running app: a network input takes a `jxsv` SDP (RFC 9134)
// over the bridge's HTTP API and lists it as JPEG XS. Decoding needs ffmpeg with libsvtjpegxs (own
// build LZS_FFMPEG_JPEGXS=1 only) and is covered in test/jpegxs.test.ts; no real -22 sender here.

let a: App;
test.beforeAll(async () => { a = await launchApp(); });
test.afterAll(async () => { await a?.close(); });

const sdp = [
  'v=0', 'o=- 1 1 IN IP4 192.0.2.22', 's=JPEG XS e2e', 't=0 0',
  'm=video 5022 RTP/AVP 112', 'c=IN IP4 239.0.2.22/32', 'a=source-filter: incl IN IP4 239.0.2.22 192.0.2.22', 'a=rtpmap:112 jxsv/90000',
  'a=fmtp:112 packetmode=0; transmode=1; sampling=YCbCr-4:2:2; depth=10; width=1920; height=1080; exactframerate=50; colorimetry=BT709; TCS=SDR; RANGE=NARROW; SSN=ST2110-22:2019; TP=2110TPN',
  'a=mediaclk:direct=0', '',
].join('\r\n');

test('ST 2110-22: Netz-Eingang nimmt ein jxsv-SDP an und nennt es JPEG XS', async () => {
  const put = await fetch(`${a.base}/api/st2110/inputs/net2`, { method: 'PUT', headers: { 'content-type': 'application/sdp' }, body: sdp });
  expect(put.status).toBe(200);
  const { input } = await (await fetch(`${a.base}/api/st2110/inputs/net2`)).json();
  expect(input).toMatchObject({ connected: true, summary: { kind: 'jxsv', format: 'JPEG XS 1920×1080p 50 YCbCr-4:2:2', address: '239.0.2.22:5022', source: '192.0.2.22' } });
  // a section the receiver cannot open is still refused
  const bad = await fetch(`${a.base}/api/st2110/inputs/net2`, { method: 'PUT', headers: { 'content-type': 'application/sdp' }, body: sdp.replace('jxsv/90000', 'H264/90000') });
  expect(bad.status).toBe(400);
  await fetch(`${a.base}/api/st2110/inputs/net2`, { method: 'DELETE' });
});
