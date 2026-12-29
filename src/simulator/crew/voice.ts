// Local system voices only. The radio cue and captions are independent of speech.
export type LocalVoice = Pick<SpeechSynthesisVoice, 'lang' | 'localService'>;

// Some platforms report en_US. Reject missing or malformed tags rather than
// asking the browser to choose its default language or voice.
function locale(tag: string) {
  try { return Intl.getCanonicalLocales(tag.trim().replaceAll('_', '-'))[0] ?? ''; }
  catch { return ''; }
}

export function chooseLocalVoice<T extends LocalVoice>(voices: readonly T[], language: string): T | undefined {
  const wanted = locale(language);
  if (!wanted) return undefined;
  const base = wanted.split('-')[0];
  let regional: T | undefined;
  for (const voice of voices) {
    if (voice.localService !== true) continue;
    const tag = locale(voice.lang);
    if (tag === wanted) return voice;
    if (!regional && tag.split('-')[0] === base) regional = voice;
  }
  return regional;
}

export function localCrewVoice(language: () => string) {
  const synth = typeof speechSynthesis === 'undefined' ? null : speechSynthesis;
  let volume = 0.75, muted = false;
  const owned = new Set<SpeechSynthesisUtterance>();
  const voice = () => {
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return undefined;
    try { return chooseLocalVoice(synth.getVoices(), language()); }
    catch { return undefined; }
  };
  let cancelRetry: (() => void) | undefined;

  function stop() {
    cancelRetry?.();
    if (owned.size) synth?.cancel();
    owned.clear();
  }

  function speak(text: string, v: SpeechSynthesisVoice) {
    // Keep an acknowledgement from cutting off the request. Urgent calls
    // replace the queue instead of waiting behind old messages.
    if (!synth || owned.size >= 4) return false;
    const u = new SpeechSynthesisUtterance(text);
    u.voice = v; u.lang = locale(v.lang); u.volume = volume; u.rate = .98;
    owned.add(u);
    u.onend = u.onerror = () => { owned.delete(u); };
    try { synth.speak(u); return true; }
    catch { owned.delete(u); return false; }
  }

  function say(text: string, urgent = false): boolean {
    if (!synth || muted || volume === 0 || !text || typeof SpeechSynthesisUtterance === 'undefined') return false;
    if (urgent) stop();
    else cancelRetry?.();
    const v = voice();
    if (v) return speak(text, v);

    // A cold speech engine can publish its voices asynchronously. Only the
    // current line may catch up, no later than the next radio exchange.
    const tag = locale(language()), until = performance.now() + 1500;
    const retry = () => {
      if (performance.now() > until || locale(language()) !== tag) { clear(); return; }
      const ready = voice();
      if (ready) { clear(); speak(text, ready); }
    };
    const timeout = setTimeout(clear, 1500);
    function clear() {
      clearTimeout(timeout);
      synth?.removeEventListener('voiceschanged', retry);
      cancelRetry = undefined;
    }
    cancelRetry = clear;
    synth.addEventListener('voiceschanged', retry);
    return false;
  }

  return {
    get available() { return !!voice(); },
    get volume() { return volume; }, set volume(v: number) { volume = Math.max(0, Math.min(1, v)); if (volume === 0) stop(); },
    get muted() { return muted; }, set muted(on: boolean) { muted = on; if (on) stop(); },
    stop, say,
    onVoicesChanged(fn: () => void) { synth?.addEventListener('voiceschanged', fn); },
  };
}
