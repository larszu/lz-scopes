import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module
import { rememberNdi } from '../server/index.mjs';

describe('NDI sources seen recently stay listed', () => {
  it('a late source from a long search survives the next short search, and expires after a minute', () => {
    const a = { name: 'NC1IO (BiTec NDI)', url: '' }, w = { name: 'NC1IO (WORLD)', url: '' };
    expect(rememberNdi([a, w], 1_000).map((s: { name: string }) => s.name)).toEqual(['NC1IO (BiTec NDI)', 'NC1IO (WORLD)']);
    expect(rememberNdi([a], 30_000).map((s: { name: string }) => s.name)).toEqual(['NC1IO (BiTec NDI)', 'NC1IO (WORLD)']);
    expect(rememberNdi([a], 62_000).map((s: { name: string }) => s.name)).toEqual(['NC1IO (BiTec NDI)']);
  });
});
