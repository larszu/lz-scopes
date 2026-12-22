import { test, expect } from '@playwright/test';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { launchApp, ROOT } from './app';

test('Local bridge can start after the external bridge has gone away', async () => {
  test.skip(!existsSync(join(ROOT, 'electron/camera-bridge.cjs')), 'No bundled camera bridge');
  const external = createServer((_req, res) => {
    res.setHeader('Connection', 'close');
    res.end(JSON.stringify({ service: 'lz-camera-bridge' }));
  });
  await new Promise<void>((resolve, reject) => {
    external.once('error', reject);
    external.listen(0, '127.0.0.1', resolve);
  });
  const port = (external.address() as { port: number }).port;
  try {
    const a = await launchApp({ env: { LZS_TEST_CAMERA_PORT: String(port) } });
    try {
      const start = () => a.page.evaluate(async () => {
        const desktop = (window as unknown as { lzsDesktop: { cameraBridge: { start(): Promise<{state:string}> } } }).lzsDesktop;
        return (await desktop.cameraBridge.start()).state;
      });
      expect(await start()).toBe('external');
      await new Promise<void>((resolve) => external.close(() => resolve()));
      expect(await start()).toBe('running');
      expect(await start()).toBe('running');
    } finally { await a.close(); }
  } finally { if (external.listening) external.close(); }
});
