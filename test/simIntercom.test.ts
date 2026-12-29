import { afterEach, describe, expect, it, vi } from 'vitest';
import { lang, setLang } from '../src/i18n';
import { CAMS } from '../src/simulator/contract';
import { intercom, type Channel, type Command } from '../src/simulator/crew/intercom';
import { crewPractice } from '../src/simulator/crew/practice';
import { chooseLocalVoice, localCrewVoice, type LocalVoice } from '../src/simulator/crew/voice';
import { concertPractice } from '../src/simulator/hall/production';

const original = lang();
afterEach(() => setLang(original));

function setup() {
  setLang('de');
  const radio = intercom(), crew = crewPractice(23000);
  crew.enable(true);
  const tick = (dt: number, clear = true) => radio.tick(dt, crew, null, () => clear, dt);
  function call(id: Channel, action: Command) {
    expect(radio.send(id, action, crew, false)).toMatchObject({ channel: id, speaker: 'you' });
    return tick(2.2);
  }
  return { radio, crew, tick, call };
}

describe('local camera beltpack', () => {
  it('keeps quiet channels separate, still delivers orders and makes a missed reply recoverable', () => {
    const { radio, crew, call, tick } = setup();
    const mirror = crewPractice(23000);
    mirror.enable(true);
    const id = mirror.tick(8)!.cam;
    radio.listen(id, false);
    expect(tick(8)).toBeNull();
    expect(radio.missed).toEqual([id]);
    expect(radio.history).toEqual([]);
    expect(call('all', 'status')?.text).toContain('Fokus stimmt noch nicht');
    expect(radio.missed).toEqual([id]);
    expect(radio.send('all', 'focus', crew, false)).toBeNull();
    expect(call(id, 'focus')).toBeNull();
    expect(crew.incident).toBeNull();
    expect(radio.history.some(line => line.text.includes('Fokus korrigiert'))).toBe(false);
    radio.listen(id, true);
    expect(call(id, 'status')?.text).toContain('Bereit, Fokus normal');
    expect(radio.missed).toEqual([]);
  });

  it('keeps a direct transmission locked to its addressee and releases the floor on reply', () => {
    const { radio, crew, tick } = setup();
    const fault = tick(8)!.channel;
    const wrong = CAMS.find(id => id !== fault)!;
    radio.send(wrong, 'focus', crew, false);
    expect(radio.talking).toBe(wrong);
    expect(radio.send(fault, 'focus', crew, false)).toBeNull();
    expect(tick(2)).toBeNull();
    expect(tick(.21)).toMatchObject({ channel: wrong, speaker: 'operator' });
    expect(radio.talking).toBeNull();
    expect(crew.incident?.cam).toBe(fault);
    radio.send(fault, 'focus', crew, false);
    radio.reset();
    expect(tick(3)).toBeNull();
    expect(crew.incident?.cam).toBe(fault);
    expect(radio.history).toEqual([]);
  });

  it('holds all pedestals, allows just one to roll and never bypasses collision or a snag', () => {
    const { radio, crew, tick, call } = setup();
    const focus = tick(8)!.channel;
    call(focus, 'focus');
    const id = crew.motion!.cam;
    call('all', 'hold');
    expect(radio.held).toEqual(['cam1', 'cam2', 'cam3']);
    expect(call('all', 'status')?.text).toContain('Fahrstopp');
    expect(radio.send('cam4', 'hold', crew, false)).toBeNull();
    expect(tick(60)).toBeNull();
    expect(crew.motion!.cm).toBe(0);
    call(id, 'resume');
    expect(radio.holding('all')).toBe(false);
    expect(radio.held).toHaveLength(2);
    tick(10, false);
    expect(crew.motion!.cm).toBe(0);
    tick(1);
    expect(crew.motion!.cm).toBeCloseTo(17);
    call(id, 'hold');
    tick(30);
    expect(crew.motion!.cm).toBeCloseTo(17);
    call('all', 'resume');
    expect(tick(1)?.text).toContain('Kabel hängt');
    expect(crew.motion!.cm).toBe(34);
    expect(call('all', 'resume')?.text).toContain('hängt das Kabel noch fest');
    expect(radio.send('all', 'cable', crew, false)).toBeNull();
    call(id, 'hold');
    radio.send(id, 'cable', crew, false);
    tick(1.1);
    expect(radio.release(id)).toBeCloseTo(.5);
    expect(radio.release('cam4')).toBe(0);
    expect(tick(1.1)?.text).toContain('halte Position');
    expect(radio.release(id)).toBe(0);
    tick(5);
    expect(crew.motion!.cm).toBe(34);
    call('all', 'resume');
    tick(5);
    expect(crew.motion).toBeNull();
    expect(radio.history).toHaveLength(6);
  });

  it('isolates the concert desk from optional studio commands and accepts only direct corrections', () => {
    const { crew, radio, tick } = setup();
    setLang('en');
    const hall = concertPractice();
    const id = hall.fault!;
    const answer = () => radio.tick(2.2, crew, hall, () => true, .1);
    radio.send(id, 'focus', crew, false);
    expect(answer()).toBeNull();
    expect(hall.fault).toBe(id);
    expect(radio.send('all', 'hold', crew, true)).toBeNull();
    expect(radio.send(id, 'cable', crew, true)).toBeNull();
    expect(radio.send('all', 'status', crew, true)?.text).toContain('All cameras');
    expect(answer()?.text).toContain('Focus still off');
    expect(hall.fault).toBe(id);
    radio.send(id, 'focus', crew, true);
    expect(answer()?.channel).toBe(id);
    expect(hall.fault).toBeNull();
    expect(tick(7)).toBeNull();
    expect(tick(1)?.text).toContain('Focus drifted');
  });

  it('keeps focus, movement and cable cues in English on both channels and in history', () => {
    const { crew, radio, tick, call } = setup();
    setLang('en');
    const first = tick(8)!;
    expect(first.text).toBe(`Camera ${first.channel.slice(3)}: Focus drifted. Awaiting instruction.`);
    expect(call(first.channel, 'focus')?.text).toContain('Focus corrected');
    expect(call('all', 'hold')?.text).toBe('All cameras holding position.');
    expect(call('all', 'status')?.text).toBe('Pedestals on hold · 1, 2, 3');
    expect(call('all', 'resume')?.text).toBe('All cameras cleared to move.');
    const id = crew.motion!.cam, n = id.slice(3);
    expect(tick(60)?.text).toBe(`Camera ${n} stopped. The cable caught on the floor guard.`);
    expect(call('all', 'status')?.text).toContain('waiting for the instruction to free the cable');
    expect(call(id, 'cable')?.text).toBe(`Camera ${n} here. Cable free, continuing the move.`);
    expect(radio.history[1].text).toBe(`Camera ${n}, please free the cable.`);
    expect(radio.history.every(line => !/Kamera|Fokus|Kabel|Fahrt/.test(line.text))).toBe(true);
  });

  it('clears private history, filters, movement locks and pending replies on reset', () => {
    const { radio, call, crew, tick } = setup();
    radio.listen('all', false);
    call('all', 'hold');
    expect(radio.missed).toEqual(['all']);
    radio.send('cam3', 'status', crew, false);
    crew.enable(false);
    radio.reset();
    expect(radio.talking).toBeNull();
    expect(radio.history).toEqual([]);
    expect(radio.held).toEqual([]);
    expect(radio.missed).toEqual([]);
    expect(radio.listening('all')).toBe(true);
    expect(radio.send('all', 'hold', crew, false)).toBeNull();
    expect(tick(99)).toBeNull();
  });
});

describe('English intercom speech', () => {
  const de = { lang: 'de-DE', localService: true };
  const gb = { lang: 'en-GB', localService: true };
  const us = { lang: 'en_US', localService: true };
  const remote = { lang: 'en-US', localService: false };

  function platform() {
    vi.useFakeTimers();
    const voices: LocalVoice[] = [de, remote];
    const synth = Object.assign(new EventTarget(), {
      getVoices: () => voices,
      speak: vi.fn<(u: SpeechSynthesisUtterance) => void>(),
      cancel: vi.fn(),
    });
    vi.stubGlobal('speechSynthesis', synth);
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(readonly text: string) {} });
    setLang('en');
    const output = localCrewVoice(lang);
    const changed = () => synth.dispatchEvent(new Event('voiceschanged'));
    return { output, synth, voices, changed };
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('prefers a matching local locale and never substitutes cloud, malformed or foreign voices', () => {
    expect(chooseLocalVoice([de, remote, gb, us], 'EN-us')).toBe(us);
    expect(chooseLocalVoice([de, remote, gb], 'en_US')).toBe(gb);
    expect(chooseLocalVoice([de, remote, { lang: 'en-?', localService: true }], 'en')).toBeUndefined();
    expect(chooseLocalVoice([de, us], '')).toBeUndefined();
  });

  it('speaks the current English partyline call once when a local voice arrives late', () => {
    const { output, synth, voices, changed } = platform();
    const radio = intercom(), crew = crewPractice(1);
    const line = radio.send('all', 'status', crew, false)!;
    expect(line.text).toBe('All cameras, any problems?');
    expect(output.available).toBe(false);
    output.say(line.text);
    changed();
    expect(synth.speak).not.toHaveBeenCalled();
    voices.push(us);
    changed(); changed();
    expect(output.available).toBe(true);
    expect(synth.speak).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      text: line.text, voice: us, lang: 'en-US', volume: .75,
    }));
    const answer = radio.tick(2.2, crew, null, () => true, .1)!;
    expect(answer.text).toBe('All cameras ready.');
    expect(output.say(answer.text)).toBe(true);
    expect(synth.speak.mock.calls[1][0].text).toBe(answer.text);
    expect(synth.cancel).not.toHaveBeenCalled();
  });

  it.each(['stop', 'mute', 'volume', 'language', 'timeout'])('discards delayed speech after %s', reason => {
    const { output, synth, voices, changed } = platform();
    output.say('Camera 2, pull focus back please.');
    if (reason === 'stop') output.stop();
    if (reason === 'mute') { output.muted = true; output.muted = false; }
    if (reason === 'volume') { output.volume = 0; output.volume = .75; }
    if (reason === 'language') setLang('de');
    if (reason === 'timeout') vi.advanceTimersByTime(1800);
    voices.push(gb);
    changed();
    expect(synth.speak).not.toHaveBeenCalled();
    expect(synth.cancel).not.toHaveBeenCalled();
  });

  it('never plays an old request over a newer response and keeps urgent calls first', () => {
    const { output, synth, voices, changed } = platform();
    output.say('All cameras, any problems?');
    output.say('Camera 2: Focus still off.');
    voices.push(gb);
    changed();
    expect(synth.speak.mock.calls.map(([u]) => u.text)).toEqual(['Camera 2: Focus still off.']);
    output.say('All cameras, hold position.', true);
    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(synth.speak.mock.calls[1][0].voice).toBe(gb);
  });

  it('aligns a queued reply with the local engine, ignoring events after an interruption', () => {
    const { output, synth, voices } = platform();
    const operator = { ...us };
    voices.push(us, operator);
    const caption = vi.fn(), end = vi.fn();
    output.say('Camera 2, focus please.', false, { speaker: 'director' });
    output.say('Ready.', false, { speaker: 'operator', caption, end });
    const [request, reply] = synth.speak.mock.calls.map(([u]) => u);
    expect(request.voice).toBe(us);
    expect(reply.voice).toBe(operator);
    request.onstart!(new Event('start') as SpeechSynthesisEvent);
    vi.advanceTimersByTime(6000); // The next utterance must not time out behind this one.
    expect(caption).not.toHaveBeenCalled();
    request.onend!(new Event('end') as SpeechSynthesisEvent);
    reply.onstart!(new Event('start') as SpeechSynthesisEvent);
    expect(caption).toHaveBeenCalledExactlyOnceWith(true);
    output.muted = true;
    expect(output.state).toBe('muted');
    reply.onerror!(new Event('error') as SpeechSynthesisErrorEvent);
    reply.onend!(new Event('end') as SpeechSynthesisEvent);
    expect(end).toHaveBeenCalledTimes(1);
    expect(caption).toHaveBeenCalledTimes(1);
    expect(synth.cancel).toHaveBeenCalledOnce();
  });

  it.each(['error', 'timeout'])('keeps captions on %s and recovers after the next local start', mode => {
    const { output, synth, voices } = platform();
    voices.push(gb);
    const caption = vi.fn();
    output.say('Stand by.');
    output.say('Rolling.', false, { caption });
    if (mode === 'timeout') vi.advanceTimersByTime(5100);
    else for (const [u] of synth.speak.mock.calls) u.onerror!(new Event('error') as SpeechSynthesisErrorEvent);
    expect(caption).toHaveBeenCalledExactlyOnceWith(false);
    expect(output.state).toBe('failed');
    output.say('Again.');
    synth.speak.mock.calls[2][0].onstart!(new Event('start') as SpeechSynthesisEvent);
    expect(output.state).toBe('local');
    output.stop();
  });

  it('shows the full opening caption when muted, with no voice, and while resuming local speech', () => {
    const { output, synth, voices } = platform();
    const caption = vi.fn();
    const paused = Object.assign(synth, { paused: true, resume: vi.fn() });
    output.say('Stand by.', false, { caption });
    output.volume = 0;
    voices.push(us);
    output.say('Rolling.', false, { caption });
    expect(synth.speak).not.toHaveBeenCalled();
    output.volume = .4;
    output.say('Camera 3.', false, { caption });
    expect(paused.resume).toHaveBeenCalledOnce();
    expect(caption.mock.calls).toEqual([[false], [false], [false]]);
    expect(synth.speak.mock.calls[0][0].volume).toBe(.4);
    output.stop();
  });
});
