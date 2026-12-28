// #357. Select only existing analysis inputs. Never open a microphone or change
// the measured pair as a side effect of pressing Record.
import type { Source } from '../sources';
import type { Option } from '../ui';
import { t } from '../i18n';

export type RecordingSound = 'auto' | 'off' | 'embedded' | 'measured';

type RecordingSource = Pick<Source, 'id' | 'kind' | 'name' | 'url' | 'status' | 'audioIn' | 'captureStream'> & {
  audio: { channels: number } | null;
};

export function measuredTrack(s: RecordingSource) {
  if (s.kind !== 'audio' || s.status !== 'live' || s.audioIn.mode !== 'device' || (s.audio && s.audio.channels !== 2)) return null;
  const track = s.captureStream()?.getAudioTracks()[0];
  return track && track.readyState === 'live' && track.enabled && !track.muted && (track.getSettings().channelCount ?? s.audio?.channels) === 2 ? track : null;
}

export function soundOptions(s: RecordingSource, list: RecordingSource[]): Option[] {
  const options: Option[] = [['auto', t('record.audioAuto')], ['off', t('record.audioOff')]];
  if (s.kind === 'stream' && s.audio && !/^(?:ndi|wincap|device:v4l2):/i.test(s.url)) {
    const n = Math.min(32, Math.floor(s.audio.channels / 2));
    if (n) options.push(['embedded', t('record.embedded')]);
    for (let i = 0; i < n; i++) options.push(['pair:' + i, t('record.measured', { source: String(i * 2 + 1) + '/' + (i * 2 + 2) })]);
  } else if (s.kind === 'webcam' || s.kind === 'screen') {
    for (const device of list) {
      if (measuredTrack(device)) options.push(['device:' + device.id, t('record.measured', { source: device.name })]);
    }
  } else if (s.kind === 'file' && s.audio?.channels === 2) options.push(['embedded', t('record.embedded')]);
  return options;
}

export function bridgeSound(value: string): { audio: RecordingSound; pair?: number } | null {
  if (value === 'off' || value === 'auto' || value === 'embedded') return { audio: value };
  if (!/^pair:(?:[0-9]|[12][0-9]|3[01])$/.test(value)) return null;
  return { audio: 'measured', pair: Number(value.slice(5)) };
}

/** Keep all original tracks owned by their sources. A single MediaRecorder muxes
 * the browser timestamps. A device's own physical latency is unknown. */
export function browserSound(video: MediaStream, value: string, list: RecordingSource[]) {
  if (value === 'auto') return { stream: video, audio: undefined, device: undefined };
  const tracks = video.getVideoTracks();
  if (!tracks.length) return null;
  if (value === 'off') return { stream: new MediaStream(tracks), audio: undefined, device: undefined };
  const device = list.find(s => value === 'device:' + s.id);
  const track = device ? measuredTrack(device) : value === 'embedded' ? video.getAudioTracks()[0] : null;
  if (!track || !track.enabled || track.muted || track.readyState !== 'live' || (track.getSettings().channelCount ?? (device ? 2 : 0)) !== 2) return null;
  return {
    stream: new MediaStream([...tracks, track]), device,
    audio: { mode: device ? 'measured' as const : 'embedded' as const, channels: 2,
      ...(device ? { source: device.name } : {}), clock: 'MediaRecorder', offsetMs: null },
  };
}
