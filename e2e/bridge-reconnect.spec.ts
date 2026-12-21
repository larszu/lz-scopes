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
  const ready = await new Promise<boolean>((resolve, reject) => {
    external.once('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') resolve(false);
      else reject(err);
    });
    external.listen(9700, '127.0.0.1', () => resolve(true));
  });
  test.skip(!ready, 'Port 9700 already in use');
  try {
    const a = await launchApp();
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
