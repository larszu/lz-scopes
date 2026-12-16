// THIRD_PARTY_NOTICES.md: generated from THIRD_PARTY.md and package-lock.json, shipped in every
// installer (scripts/third-party-notices.mjs, electron-builder.js).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS config module
import config, { NOTICES } from '../electron-builder.js';
// @ts-expect-error plain .mjs without types
import { conflicting, inventory, render, uiImports } from '../scripts/third-party-notices.mjs';

type Row = { name: string; version: string; licence: string; how: string };

describe('third-party notices', () => {
  it('flags licences that need a decision, lets permissive and LGPL ones pass', () => {
    for (const l of ['GPL-3.0-or-later', 'GPL-2.0', 'AGPL-3.0', 'SSPL-1.0', '?', 'UNLICENSED', '', '(GPL-2.0 OR AGPL-3.0)']) expect(conflicting(l), l).toBe(true);
    for (const l of ['MIT', 'ISC', 'Apache-2.0', '0BSD', 'BlueOak-1.0.0', 'Python-2.0', 'LGPL-2.1-or-later', 'MPL-2.0', '(MIT OR GPL-3.0)']) expect(conflicting(l), l).toBe(false);
  });

  it('lists the production tree and the packages the UI bundles, none with a conflicting licence', () => {
    const rows = inventory() as Row[];
    const names = new Set(rows.map((r) => r.name));
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    for (const dep of Object.keys(pkg.dependencies)) expect(names, dep).toContain(dep);
    for (const ui of uiImports() as string[]) expect(names, ui).toContain(ui);
    expect(names).toContain('qrcode-generator');
    expect(rows.filter((r) => conflicting(r.licence))).toEqual([]);
    // development tools are not in the app
    for (const dev of ['vite', 'vitest', 'electron-builder', 'typescript', '@playwright/test']) expect(names, dev).not.toContain(dev);
  });

  it('contains THIRD_PARTY.md (ffmpeg as a separate GPL program included) and the npm table', () => {
    const text = render() as string;
    expect(text).toContain('## ffmpeg (desktop app)');
    expect(text).toContain('GPL-3.0-or-later');
    expect(text).toContain('## npm packages in the app');
    expect(text).toMatch(/\| dockview-core \| [\d.]+ \| MIT \|/);
  });

  it('ships with every desktop installer', () => {
    for (const os of ['mac', 'win', 'linux']) expect(config[os].extraResources, os).toContainEqual(NOTICES);
  });

  it('the assisted Windows installer shows the licence draft, marked as a draft', () => {
    expect(config.nsis.oneClick).toBe(false);
    expect(config.nsis.license).toBe('build/LICENSE-ENTWURF.txt');
    const text = readFileSync(config.nsis.license, 'utf8');
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text).toContain('ENTWURF / DRAFT');
  });
});
