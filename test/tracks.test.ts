import { describe, expect, it } from 'vitest';
import { groupArgs, pickGroup, soundTracks, trackGroups } from '../server/tracks.mjs';
// @ts-expect-error plain JS module without declarations
import { ffmpegArgs } from '../server/index.mjs';

const mono = { codec_type: 'audio', codec_name: 'pcm_s24le', sample_rate: '48000', channels: 1 };
const video = { codec_type: 'video' };
const ids = (streams: unknown[]) => trackGroups(soundTracks(streams)).map((g) => g.id);

describe('sound tracks of a file (#362)', () => {
  it('joins neighbouring mono tracks in pairs', () => {
    expect(ids([video, mono, mono, mono, mono])).toEqual(['1+2', '3+4', 'all']);
    expect(ids([video, mono, mono])).toEqual(['1+2']);
    expect(ids([mono, mono, mono])).toEqual(['1+2', '3', 'all']);
    expect(trackGroups(soundTracks([mono, mono]))[0]).toMatchObject({ tracks: [0, 1], channels: 2, layout: 'stereo' });
  });
  it('keeps tracks with several channels as they are', () => {
    const stereo = { ...mono, channels: 2, channel_layout: 'stereo' }, surround = { ...mono, channels: 6, channel_layout: '5.1(side)' };
    const g = trackGroups(soundTracks([surround, stereo, mono, mono]));
    expect(g.map((x) => [x.id, x.channels, x.layout])).toEqual([['1', 6, '5.1(side)'], ['2', 2, 'stereo'], ['3+4', 2, 'stereo'], ['all', 10, '']]);
  });
  it('no merging across sample rates or above 64 channels', () => {
    expect(ids([mono, { ...mono, sample_rate: '44100' }])).toEqual(['1', '2']);
    expect(ids(Array(5).fill({ ...mono, channels: 16 }))).toEqual(['1', '2', '3', '4', '5']);
  });
  it('an unknown choice falls back to the first group', () => {
    const g = trackGroups(soundTracks([mono, mono, mono, mono]));
    expect(pickGroup(g, '3+4')?.tracks).toEqual([2, 3]);
    expect(pickGroup(g, '7+8')?.id).toBe('1+2'); expect(pickGroup(g, null)?.id).toBe('1+2'); expect(pickGroup([], 'all')).toBeNull();
  });
  it('merges in ffmpeg, with the PTS filter inside the graph', () => {
    const [, second] = trackGroups(soundTracks([mono, mono, mono, mono]));
    expect(groupArgs(second)).toEqual(['-filter_complex', '[0:a:2][0:a:3]amerge=inputs=2[lzsnd]', '-map', '[lzsnd]']);
    const a = ffmpegArgs({ url: 'file:x.mxf', vf: 'scale', audio: 'fd3', pts: true, tracks: second }).main.join(' ');
    expect(a).toContain('amerge=inputs=2,ashowinfo[lzsnd] -map [lzsnd] -vn');
    expect(a).not.toContain('-af ashowinfo');
    expect(ffmpegArgs({ url: 'file:x.mxf', vf: 'scale', audio: 'fd3', tracks: trackGroups(soundTracks([{ ...mono, channels: 2 }, mono]))[0] }).main.join(' ')).toContain('-map 0:a:0');
  });
});
