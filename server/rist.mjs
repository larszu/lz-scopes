// libavformat uses AVOptions for the profile. librist's URL parser only understands peer options.
export function ristInput(url) {
  if (!/^rist:\/\//i.test(url)) return ['-i',url];
  const [addr,raw] = url.split('?',2);
  const params = new URLSearchParams(raw);
  const profile = params.get('rist_profile') ?? 'main';
  if (!['main','simple'].includes(profile)) throw Error('RIST profile: main or simple');
  const args = ['-rist_profile',profile];
  params.delete('rist_profile');
  params.delete('listen'); // the @ prefix selects listener mode in librist
  for (const key of ['buffer_size','fifo_size','secret','encryption_type']) {
    if (!params.has(key)) continue;
    if (key === 'secret' && !params.has('encryption_type')) params.set('encryption_type','128');
    args.push('-'+key,params.get(key));
    params.delete(key);
  }
  return [...args,'-i',addr+(params.size ? '?'+params : '')];
}

// ffmpeg lzs3 reports the three receiver statistics on stderr once a second.
export function ristCounters(onStats) {
  let tail = '';
  return text => {
    const lines = (tail+text).split('\n');
    tail = lines.pop().slice(-256);
    for (const line of lines) {
      const match = /^LZS_RIST (\d{1,10}) (\d{1,10}) (\d{1,10})\r?$/.exec(line);
      if (match) onStats({ recovered:Number(match[1]), lost:Number(match[2]), rtt:Number(match[3]) });
    }
  };
}
