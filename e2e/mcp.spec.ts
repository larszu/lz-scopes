import { test, expect } from '@playwright/test';
import { Client } from '@modelcontextprotocol/client';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { launchApp, menuClick, ROOT } from './app';
import { join } from 'node:path';

test('MCP shares only by opt-in and shades the simulator with guarded undo', async () => {
  const a = await launchApp();
  const client = new Client({ name: 'scopes-test', version: '1' });
  try {
    const executable = process.env.LZS_E2E_EXECUTABLE;
    await client.connect(new StdioClientTransport({ command: executable || process.execPath,
      args: executable ? ['--lz-scopes-mcp'] : [join(ROOT, 'mcp/server.mjs')],
      env: { ...getDefaultEnvironment(), LZS_USER_DATA: a.profile } }));
    const call = async (name: string, args = {}) => {
      const result = await client.callTool({ name: 'lz_scopes_' + name, arguments: args });
      return { ...result, structuredContent: result.structuredContent as Record<string, unknown> | undefined };
    };
    expect((await client.listTools()).tools).toHaveLength(4);
    expect((await call('status')).isError).toBe(true);
    await menuClick(a, 'shading');
    await a.page.selectOption('[data-shading-target]', 'sim');
    await a.page.check('[data-shading-active]');
    await a.page.selectOption('[data-mcp-source]', { index: 1 });
    await expect.poll(async () => (await call('status')).structuredContent?.target).toBe('sim');
    const before = (await call('status')).structuredContent;
    expect(before).toMatchObject({ target:'sim', writable:false, paint:{ whiteR:128, hue:0 } });
    expect(before?.supported).toHaveLength(10);
    const step = { target: 'sim', field: 'whiteR', delta: 3, expected: 128 };
    expect((await call('adjust', step)).isError).toBe(true);
    const shot = await call('inspect', { image: true });
    expect(shot.content?.some(item => item.type === 'image')).toBe(true);
    expect(shot.structuredContent).toMatchObject({ width:960, height:540 });
    expect(shot.structuredContent?.frame).toMatchObject({ n: 129600 });
    expect(shot.structuredContent?.faces).toBeInstanceOf(Array);
    await a.page.check('[data-mcp-arm]');
    expect((await call('adjust', step)).structuredContent?.paint).toMatchObject({ whiteR: 131 });
    await expect.poll(async () => (await call('inspect', { faces: false, chart: false })).structuredContent?.frameSeq).not.toBe(shot.structuredContent?.frameSeq);
    expect((await call('adjust', step)).isError).toBe(true);
    await expect.poll(async () => (await call('undo', { target: 'sim' })).structuredContent?.paint).toMatchObject({ whiteR: 128 });
    await a.page.click('[data-shading-stop]');
    await expect.poll(async () => (await call('status')).isError).toBe(true);
  } finally { await client.close(); await a.close(); }
});
