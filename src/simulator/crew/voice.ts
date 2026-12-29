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

interface Call {
  speaker?: string;
  /** A queued reply waits for its own start before replacing the request. */
  caption?(speaking: boolean): void;
  end?(): void;
}

export function localCrewVoice(language: () => string) {
  const synth = typeof speechSynthesis === 'undefined' ? null : speechSynthesis;
  let volume = 0.75, muted = false, failed = false;
  const owned = new Map<SpeechSynthesisUtterance, Call>();
  let changed = () => {};
  const voice = (speaker?: string) => {
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return undefined;
    try {
      const voices = synth.getVoices(), preferred = chooseLocalVoice(voices, language());
      if (!preferred || !speaker || speaker === 'director') return preferred;
      // Use other local voices for the two sides of the radio when available.
      const alternatives = voices.filter(v => v.localService === true && locale(v.lang) === locale(preferred.lang));
      return alternatives[speaker === 'you' ? 2 : 1] ?? preferred;
    } catch { return undefined; }
  };
  let cancelRetry: (() => void) | undefined, deadline: ReturnType<typeof setTimeout> | undefined;

  function stop() {
    cancelRetry?.(); clearTimeout(deadline);
    if (!owned.size) return;
    const first = owned.values().next().value;
    owned.clear(); // cancel may dispatch a synchronous interrupted event
    synth?.cancel();
    first?.end?.();
  }

  // Some engines list a local voice but never start it. Do not leave a stale
  // queue blocking every subsequent call or lose the latest subtitle.
  function watch(ms: number) {
    clearTimeout(deadline);
    deadline = setTimeout(() => {
      const latest = [...owned.values()].at(-1);
      stop(); failed = true; changed(); latest?.caption?.(false);
    }, ms);
  }

  function speak(text: string, v: SpeechSynthesisVoice, call: Call) {
    if (!synth || owned.size >= 4) return false;
    const u = new SpeechSynthesisUtterance(text);
    u.voice = v; u.lang = locale(v.lang); u.volume = volume; u.rate = .98;
    owned.set(u, call);
    if (owned.size === 1) watch(5000);
    let started = false;
    u.onstart = () => {
      if (!owned.has(u)) return;
      started = true; failed = false; changed();
      watch(6000 + text.length * 180);
      call.caption?.(true);
    };
    function finish(error: boolean) {
      if (!owned.delete(u)) return;
      clearTimeout(deadline);
      if (started) call.end?.();
      if (error || !started) { failed = true; changed(); call.caption?.(false); }
      if (owned.size) watch(5000);
    }
    u.onend = () => finish(false);
    u.onerror = () => finish(true);
    try {
      if (synth.paused) synth.resume();
      synth.speak(u); return true;
    } catch { finish(true); return false; }
  }

  function say(text: string, urgent = false, call: Call = {}): boolean {
    if (urgent) stop();
    else cancelRetry?.();
    if (!owned.size || owned.size >= 4) call.caption?.(false);
    if (!synth || muted || volume === 0 || !text || typeof SpeechSynthesisUtterance === 'undefined') return false;
    const v = voice(call.speaker);
    if (v) return speak(text, v, call);
    if (owned.size) call.caption?.(false);

    // A cold speech engine can publish its voices asynchronously. Only the
    // current line may catch up, no later than the next radio exchange.
    const tag = locale(language()), until = performance.now() + 1500;
    const retry = () => {
      if (performance.now() > until || locale(language()) !== tag) { clear(); return; }
      const ready = voice(call.speaker);
      if (ready) { clear(); speak(text, ready, call); }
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
    get state() { return muted || !volume ? 'muted' : failed ? 'failed' : voice() ? 'local' : 'noLocal'; },
    get volume() { return volume; }, set volume(v: number) { volume = Math.max(0, Math.min(1, v)); if (volume === 0) stop(); changed(); },
    get muted() { return muted; }, set muted(on: boolean) { muted = on; if (on) stop(); changed(); },
    stop, say,
    onVoicesChanged(fn: () => void) { changed = fn; synth?.addEventListener('voiceschanged', fn); },
  };
}
