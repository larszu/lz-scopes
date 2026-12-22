// Sound tracks of a file (#362). MXF and many MOV masters keep every channel in a track of its own.
// Neighbouring mono tracks belong together as a pair (1+2, 3+4 …): a stereo programme, or the two
// halves of an ST 337 stream such as Dolby E, which one track alone does not contain. Tracks with more
// than one channel stay as they are. One group is measured at a time: summing all of them would count
// the Dolby E pair and the clean feed into the loudness of the programme. `all` puts every track into
// one source, for looking through them.

/** Sound streams of an ffprobe answer, numbered as ffmpeg counts them (`0:a:<index>`). */
export function soundTracks(streams) {
  return (streams ?? []).filter((x) => x.codec_type === 'audio')
    .map((x, index) => ({ index, codec: x.codec_name ?? '', sampleRate: Number(x.sample_rate) || 0, channels: Number(x.channels) || 0, layout: x.channel_layout ?? '' }))
    .filter((x) => x.channels > 0 && x.sampleRate > 0);
}

const group = (list) => ({
  id: list.map((x) => x.index + 1).join('+'), tracks: list.map((x) => x.index),
  channels: list.reduce((a, x) => a + x.channels, 0), codec: list[0].codec, sampleRate: list[0].sampleRate,
  layout: list.length === 1 ? list[0].layout : list.length === 2 && list.every((x) => x.channels === 1) ? 'stereo' : '',
});

/** What can be measured: pairs of mono tracks and single tracks, then `all` (same rate, up to 64 channels). */
export function trackGroups(tracks) {
  const out = [];
  for (let i = 0; i < tracks.length; i++) {
    const a = tracks[i], b = tracks[i + 1];
    const pair = a.channels === 1 && b?.channels === 1 && b.index === a.index + 1 && a.sampleRate === b.sampleRate;
    out.push(group(pair ? [a, b] : [a]));
    if (pair) i++;
  }
  if (out.length > 1 && tracks.every((x) => x.sampleRate === tracks[0].sampleRate)) {
    const all = { ...group(tracks), id: 'all', layout: '' };
    if (all.channels <= 64) out.push(all);
  }
  return out;
}

/** The chosen group; the first one when nothing (or something this file does not have) is chosen. */
export const pickGroup = (groups, id) => groups.find((g) => g.id === id) ?? groups[0] ?? null;

/**
 * ffmpeg arguments that bring the group to one output. Several tracks are merged sample by sample
 * (`amerge`, no gain, no resampling), so the words of an ST 337 stream stay exact. `showinfo` = PTS on
 * stderr, inside the graph: ffmpeg takes no `-af` for an output that comes from a complex graph. For a
 * single track the caller adds the filter itself.
 */
export function groupArgs(g, showinfo = false) {
  if (g.tracks.length === 1) return ['-map', `0:a:${g.tracks[0]}`];
  const graph = `${g.tracks.map((i) => `[0:a:${i}]`).join('')}amerge=inputs=${g.tracks.length}${showinfo ? ',ashowinfo' : ''}[lzsnd]`;
  return ['-filter_complex', graph, '-map', '[lzsnd]'];
}
