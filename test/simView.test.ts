import { describe, expect, it } from 'vitest';
import { drawsSlowly, wantedView, launchMode } from '../src/simulator/view';

// Which of its two views the page of the shading simulator opens.
const at = (search = '', hash = '') => ({ search, hash });
describe('view of the simulator page', () => {
  it('is the game unless somebody chose the flat exercises', () => {
    expect(wantedView(at(), null)).toBe('3d'); expect(wantedView(at(), '2d')).toBe('2d'); expect(wantedView(at(), 'nonsense')).toBe('3d');
  });
  it('follows the address before the last choice', () => {
    expect(wantedView(at('?view=2d'), '3d')).toBe('2d'); expect(wantedView(at('?view=3d'), '2d')).toBe('3d');
  });
  it('opens a link to an exercise in the flat view', () => {
    expect(wantedView(at('', '#match'), '3d')).toBe('2d'); expect(wantedView(at('?view=3d', '#match'), null)).toBe('3d');
  });
  it('tells a graphics chip from a processor that draws', () => {
    for (const n of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)', 'llvmpipe (LLVM 17.0.6, 256 bits)', 'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)']) expect(drawsSlowly(n)).toBe(true);
    for (const n of ['ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)', 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)', 'NVIDIA GeForce RTX 3060/PCIe/SSE2']) expect(drawsSlowly(n)).toBe(false);
  });
});

it('keeps the web link safe after a saved 3D choice and limits touch GPU load', () => {
  const local = { requested: true, explicit: false, optedIn: true, publicWeb: false, chip: 'chip' as const, compact: false };
  expect(launchMode(local)).toBe('full');
  for (const flags of [{ publicWeb: true }, { compact: true }]) {
    expect(launchMode({ ...local, ...flags })).toBe('2d');
    expect(launchMode({ ...local, ...flags, explicit: true })).toBe('light');
    expect(launchMode({ ...local, ...flags, explicit: true, chip: 'none' })).toBe('2d');
  }
  expect(launchMode({ ...local, chip: 'soft', optedIn: false })).toBe('2d');
  expect(launchMode({ ...local, chip: 'soft', explicit: true })).toBe('light');
});

it('only enables cinematic Pages rendering on explicit desktop GPU requests', () => {
  const page = { requested:true, explicit:true, optedIn:true, publicWeb:true, chip:'chip' as const, compact:false, quality:'full' };
  expect(launchMode(page)).toBe('full');
  expect(launchMode({...page,explicit:false})).toBe('2d');
  expect(launchMode({...page,compact:true})).toBe('light');
  expect(launchMode({...page,chip:'soft'})).toBe('light');
  expect(launchMode({...page,publicWeb:false,quality:'light'})).toBe('light');
});
