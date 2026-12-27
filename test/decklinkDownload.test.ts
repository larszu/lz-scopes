import { expect, it, vi } from 'vitest';
// @ts-expect-error Node build script without declaration file
import { blobSha, fetchHeader } from '../scripts/decklink-sdk-fetch.mjs';

const bytes = Buffer.from('test header');
const sha = blobSha(bytes);
const url = 'https://example.invalid/header';

it('recovers after a 503 and a transport timeout, using the same pinned URL', async () => {
  const wait = vi.fn();
  const request = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError')).mockResolvedValue(new Response(bytes));
  expect(await fetchHeader(url, sha, request, wait)).toEqual(bytes);
  expect(request.mock.calls.map(([u]) => u)).toEqual([url, url, url]);
  expect(wait.mock.calls).toEqual([[1000], [2000]]);
});
it.each([[404, 1], [429, 4], [503, 4]])('bounds retries for HTTP %i', async (status, attempts) => {
  const request = vi.fn(async () => new Response(null, { status }));
  await expect(fetchHeader(url, sha, request, vi.fn())).rejects.toThrow('HTTP ' + status);
  expect(request).toHaveBeenCalledTimes(attempts);
});
it('fails closed on incorrect contents even after a retry', async () => {
  const request = vi.fn().mockResolvedValueOnce(new Response(null, { status: 502 })).mockResolvedValue(new Response('wrong'));
  await expect(fetchHeader(url, sha, request, vi.fn())).rejects.toThrow('Prüfsumme');
  expect(request).toHaveBeenCalledTimes(2);
});
