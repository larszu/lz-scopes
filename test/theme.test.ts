import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HUD_STYLE, neutralInterface } from '../src/theme';

// CRLF on a Windows checkout – the block search below expects \n
const css = readFileSync(new URL('../src/ui/tokens.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const app = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8') + readFileSync(new URL('../src/ui/components.css', import.meta.url), 'utf8');
// status signs (8 px dots, warning chip text, error text) are the only chromatic chrome, deliberately desaturated
const noStatus = (s: string) => s.split('\n').filter((l) => !/--(ok|warn-text|warn-bg|err-text):/.test(l)).join('\n');
const neutralPart = noStatus(css.slice(css.indexOf('/* Neutral UI.'), css.indexOf('/* coarse pointers (touch)')));
const hexes = (s: string) => [...s.matchAll(/#([0-9a-f]{6})\b/gi)].map((m) => m[1]);
const rgbas = (s: string) => [...s.matchAll(/rgba\((\d+),\s*(\d+),\s*(\d+)/g)].map((m) => [+m[1], +m[2], +m[3]]);

/** sRGB decoding (IEC 61966-2-1), WCAG 2.x relative luminance and contrast ratio */
const srgbToLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const lum = (hex: string) => {
  const [r, g, b] = [0, 2, 4].map((i) => srgbToLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => { const [x, y] = [lum(a) + 0.05, lum(b) + 0.05]; return Math.max(x, y) / Math.min(x, y); };

describe('neutral interface', () => {
  it('migrates old colour choices without losing measurements or layout', () => {
    const doc = { documentElement: { dataset: {} } } as unknown as Document;
    for (const theme of ['lzm', 'original', 'neutral']) {
      const state = { theme, scheme: 'light', skin: { value: 1 }, panels: [1, 2] };
      neutralInterface(state, doc);
      expect(state).toEqual({ skin: { value: 1 }, panels: [1, 2] });
      expect(doc.documentElement.dataset).toEqual({ theme: 'neutral', scheme: 'dark' });
    }
    expect(css).not.toMatch(/data-theme|data-scheme|prefers-color-scheme/);
  });

  it('neutral skin is achromatic apart from the status dots: R = G = B, so CIELAB a* = b* = 0 under D65', () => {
    const hx = hexes(neutralPart);
    expect(hx.length).toBeGreaterThan(10);
    for (const h of hx) expect(h.slice(0, 2) === h.slice(2, 4) && h.slice(2, 4) === h.slice(4, 6), `#${h}`).toBe(true);
    for (const [r, g, b] of rgbas(neutralPart)) expect(r === g && g === b, `rgba(${r},${g},${b})`).toBe(true);
    for (const h of hexes(Object.values(HUD_STYLE).join(' '))) expect(h.slice(0, 2) === h.slice(2, 4) && h.slice(2, 4) === h.slice(4, 6)).toBe(true);
  });

  it('chrome colours live in the tokens only: no hex colour in the app and component styles', () => {
    // allowed: black behind thumbnails and pickers (picture letterbox)
    const stray = hexes(app).filter((h) => h !== '000000');
    expect(stray).toEqual([]);
  });

  it('neutral text contrast meets WCAG 2.x AA (4.5:1) on the cards', () => {
    const colour = (key: string) => neutralPart.match(new RegExp('--' + key + ': #([a-f0-9]{6})'))![1];
    for (const bg of ['surface-0','surface-1','surface-2','surface-3','surface-4','field','control-fill']) {
      for (const fg of ['text', 'text-muted']) expect(contrast(colour(fg), colour(bg))).toBeGreaterThan(4.5);
    }
    expect(contrast(colour('primary-text'), colour('primary-bg'))).toBeGreaterThan(7);
    expect(contrast(colour('sel-text'), colour('sel-bg'))).toBeGreaterThan(4.5);
  });

  it('segment container uses a named radius token, including its 2 px inset', () => {
    expect(css).toContain('--radius-segment: calc(var(--radius) + 2px)');
    expect(app).toMatch(/\.seg \{[^}]*border-radius: var\(--radius-segment\)/);
  });

  it('scope background is shared, not part of a skin', () => {
    expect((css.match(/--scope-bg:/g) ?? []).length).toBe(1);
    expect(app).not.toContain('--scope-bg:');
  });
});
