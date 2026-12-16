import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cctMcCamy, duvFromUv, readingsCsv, xyToUv, xyzToXy } from '../src/opple/photometry';
import { readingFromXyz } from '../src/opple/drivers';

describe('CCT and Duv', () => {
  it('McCamy: illuminant A (x 0.44757, y 0.40745, CIE 15) ≈ 2856 K, D65 (0.3127, 0.3290) ≈ 6500 K', () => {
    expect(Math.abs(cctMcCamy(0.44757, 0.40745) - 2856)).toBeLessThan(5);
    expect(Math.abs(cctMcCamy(0.3127, 0.329) - 6504)).toBeLessThan(10);
  });

  // Exact Planckian locus: Planck's law (c2 = 1.4388e-2 m·K, CIE 15) integrated with the
  // CIE 1931 2° colour-matching functions (5 nm table).
  const cmf = JSON.parse(readFileSync(new URL('./fixtures/cie1931-2deg-5nm.json', import.meta.url), 'utf8'));
  const planckUv = (T: number) => {
    let X = 0, Y = 0, Z = 0;
    for (let i = 0; i * 3 < cmf.xyz.length; i++) {
      const l = (cmf.start + i * cmf.step) * 1e-9, s = 1 / (l ** 5 * (Math.exp(1.4388e-2 / (l * T)) - 1));
      X += s * cmf.xyz[i * 3]; Y += s * cmf.xyz[i * 3 + 1]; Z += s * cmf.xyz[i * 3 + 2];
    }
    return xyToUv(...xyzToXy(X, Y, Z));
  };
  it('Duv ≈ 0 on the Planckian locus from 2000 K to 15000 K', () => {
    for (const T of [2000, 2856, 4000, 5000, 6500, 10000, 15000]) expect(Math.abs(duvFromUv(...planckUv(T))), `${T} K`).toBeLessThan(3e-4); // 4-digit 5-nm table
  });
  it('Duv = ±0.01 perpendicular to the locus; D65 ≈ +0.0032', () => {
    const T = 4000, [u0, v0] = planckUv(T), [u1, v1] = planckUv(T + 10);
    const len = Math.hypot(u1 - u0, v1 - v0), nu = -(v1 - v0) / len, nv = (u1 - u0) / len; // normal
    const sign = nv > 0 ? 1 : -1; // towards larger v = green side
    expect(duvFromUv(u0 + sign * 0.01 * nu, v0 + sign * 0.01 * nv)).toBeCloseTo(0.01, 3);
    expect(duvFromUv(u0 - sign * 0.01 * nu, v0 - sign * 0.01 * nv)).toBeCloseTo(-0.01, 3);
    expect(duvFromUv(...xyToUv(0.3127, 0.329))).toBeCloseTo(0.0032, 3);
  });
  it('CSV lists readings', () => {
    const r = readingFromXyz([500, 520, 400], 'argyll', {}, 0); // lang-ok: driver id
    const csv = readingsCsv([r], 'Set A');
    expect(csv.split('\n')[2]).toMatch(/^1970-01-01T00:00:00.000Z,argyll,/);
  });
});
