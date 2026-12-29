import { expect, it } from 'vitest';
import { drawsSlowly, launchMode } from '../src/simulator/view';

  it('tells a graphics chip from a processor that draws', () => {
    for (const n of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)', 'llvmpipe (LLVM 17.0.6, 256 bits)', 'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)']) expect(drawsSlowly(n)).toBe(true);
    for (const n of ['ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)', 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)', 'NVIDIA GeForce RTX 3060/PCIe/SSE2']) expect(drawsSlowly(n)).toBe(false);
  });

it('keeps touch, software and public links light, with desktop GPU opt-in', () => {
  const local = { publicWeb: false, chip: 'chip' as const, compact: false };
  expect(launchMode(local)).toBe('full');
  expect(launchMode({...local,quality:'light'})).toBe('light');
  expect(launchMode({...local,publicWeb:true})).toBe('light');
  for (const publicWeb of [true,false]) {
    const full = {...local, publicWeb, quality:'full'};
    expect(launchMode(full)).toBe('full');
    expect(launchMode({...full,compact:true})).toBe('light');
    expect(launchMode({...full,chip:'soft'})).toBe('light');
    expect(launchMode({...full,chip:'none'})).toBe('unsupported');
  }
});
