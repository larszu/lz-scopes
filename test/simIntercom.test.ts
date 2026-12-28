import { afterEach, describe, expect, it } from 'vitest';
import { lang, setLang } from '../src/i18n';
import { CAMS } from '../src/simulator/contract';
import { intercom, type Channel, type Command } from '../src/simulator/crew/intercom';
import { crewPractice } from '../src/simulator/crew/practice';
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
