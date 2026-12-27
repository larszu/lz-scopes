// Local system voices only, never a remote/cloud voice. Without a local voice the
// normal text captions and radio cue still work. No microphone or permissions.
export type LocalVoice = Pick<SpeechSynthesisVoice, 'lang' | 'localService'>;
export function chooseLocalVoice<T extends LocalVoice>(voices: readonly T[], language: string): T | undefined {
  const tag = language.toLowerCase(), prefix = tag.split('-')[0];
  const local = voices.filter(v => v.localService);
  return local.find(v => v.lang.toLowerCase() === tag) ?? local.find(v => v.lang.toLowerCase().split('-')[0] === prefix);
}
export function localCrewVoice(language: () => string) {
  const synth = typeof speechSynthesis === 'undefined' ? null : speechSynthesis;
  let volume = 0.75, muted = false; const owned = new Set<SpeechSynthesisUtterance>();
  const voice = () => chooseLocalVoice(synth?.getVoices() ?? [], language());
  const stop = () => { if (owned.size) synth?.cancel(); owned.clear(); };
  return {
    get available() { return !!voice(); },
    get volume() { return volume; }, set volume(v: number) { volume = Math.max(0, Math.min(1, v)); if (volume === 0) stop(); },
    get muted() { return muted; }, set muted(on: boolean) { muted = on; if (on) stop(); }, stop,
    say(text: string, urgent = false): boolean {
      const v = voice(); if (!synth || !v || muted || volume === 0 || !text || typeof SpeechSynthesisUtterance === 'undefined') return false;
      if (urgent) stop();
      // A short bounded queue keeps an operator's acknowledgement from cutting
      // off the player's request; urgent mission calls may still take priority.
      if (owned.size >= 4) return false;
      const u = new SpeechSynthesisUtterance(text); u.voice = v; u.lang = v.lang; u.volume = volume; u.rate = 0.98;
      owned.add(u); u.onend = u.onerror = () => { owned.delete(u); };
      try { synth.speak(u); return true; } catch { owned.delete(u); return false; }
    },
    onVoicesChanged(fn: () => void) { synth?.addEventListener('voiceschanged', fn); },
  };
}
