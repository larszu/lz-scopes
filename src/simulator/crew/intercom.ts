// Local beltpack. Each command keys one predefined line, then the operator
// replies on that channel. Listening and speaking are independent.
import { t } from '../../i18n';
import { CAMS, type CamId } from '../contract';
import type { CrewRequest, crewPractice } from './practice';

export type Channel = CamId | 'all';
export type Command = CrewRequest | 'hold' | 'resume';
export interface Line { channel: Channel; speaker: 'you' | 'operator'; text: string }
type Studio = ReturnType<typeof crewPractice>;
type Hall = { readonly fault: CamId | null; correct(id: CamId): boolean };
const replySeconds = 2.2;
const staffed = CAMS.filter(id => id !== 'cam4');
export const channelName = (id: Channel) => id === 'all' ? t('shcrew.all') : t('shplay.crew.camera') + ' ' + id.slice(3);

function request(channel: Channel, action: Command) {
  const n = channel.slice(3), target = channelName(channel);
  switch (action) {
    case 'status': return channel === 'all' ? t('shcrew.ask') : t('shplay.crew.ask', { n });
    case 'focus': return t('shplay.crew.request', { n });
    case 'cable': return t('shplay.crew.releaseRequest', { n });
    case 'hold': return t('shcrew.stopRequest', { target });
    case 'resume': return t('shcrew.goRequest', { target });
  }
}

export function intercom(refresh: () => void = () => {}) {
  let pending: { channel: Channel; action: Command; left: number; live: boolean } | null = null;
  const muted = new Set<Channel>(), missed = new Set<Channel>(), held = new Set<CamId>();
  const history: Line[] = [];

  function record(channel: Channel, speaker: Line['speaker'], text: string): Line | null {
    if (speaker === 'operator') {
      if (muted.has(channel)) { missed.add(channel); refresh(); return null; }
      missed.delete(channel);
    }
    const line = { channel, speaker, text };
    history.unshift(line);
    if (history.length > 6) history.pop();
    refresh();
    return line;
  }

  function answer(id: Channel, action: Command, crew: Studio, hall: Hall | null): string {
    const fault = hall ? hall.fault && { kind: 'focus', cam: hall.fault } : crew.incident;
    const addressed = fault && (id === 'all' || fault.cam === id);
    if (action === 'hold' || action === 'resume') {
      for (const cam of id === 'all' ? staffed : [id]) {
        if (action === 'hold') held.add(cam);
        else held.delete(cam);
      }
      if (action === 'resume' && addressed && fault.kind === 'cable') return t('shcrew.blocked', { n: fault.cam.slice(3) });
      return t(action === 'hold' ? 'shcrew.stopped' : 'shcrew.go', { target: channelName(id) });
    }
    if (id !== 'all' && action !== 'status') {
      const n = id.slice(3);
      if (hall ? action === 'focus' && hall.correct(id) : crew.correct(id, action)) {
        if (action === 'focus') return t('shplay.crew.fixed', { n });
        return t(held.has(id) ? 'shcrew.holdCable' : 'shplay.crew.released', { n });
      }
    }
    if (addressed) return t(fault.kind === 'focus' ? 'shplay.crew.faultStatus' : 'shplay.crew.snagStatus', { n: fault.cam.slice(3) });
    if (action === 'status' && !hall && (id === 'all' ? held.size : held.has(id))) {
      return t('shcrew.held', { cams: (id === 'all' ? [...held] : [id]).map(cam => cam.slice(3)).join(', ') });
    }
    return id === 'all' ? t('shcrew.ready') : t('shplay.crew.ready', { n: id.slice(3) });
  }

  return {
    get talking() { return pending?.channel ?? null; },
    get history(): readonly Line[] { return history; },
    get missed(): readonly Channel[] { return [...missed]; },
    get held(): readonly CamId[] { return [...held]; },
    listening(id: Channel) { return !muted.has(id); },
    listen(id: Channel, on: boolean) { if (on) muted.delete(id); else muted.add(id); refresh(); },
    holding(id: Channel) { return id === 'all' ? staffed.every(cam => held.has(cam)) : held.has(id); },
    reset() { pending = null; history.length = 0; muted.clear(); missed.clear(); held.clear(); refresh(); },
    release(id: CamId) {
      return pending?.channel === id && pending.action === 'cable' ? 1 - pending.left / replySeconds : 0;
    },
    send(channel: Channel, action: Command, crew: Studio, live: boolean): Line | null {
      if (pending) return null;
      if (channel === 'all' && (action === 'focus' || action === 'cable')) return null;
      if (action !== 'status' && action !== 'focus' && (live || !crew.enabled)) return null;
      if ((action === 'hold' || action === 'resume') && channel === 'cam4') return null;
      pending = { channel, action, left: replySeconds, live };
      return record(channel, 'you', request(channel, action));
    },
    tick(dt: number, crew: Studio, hall: Hall | null, clear: (id: CamId) => boolean, physics: number): Line | null {
      if (!(dt > 0) || !Number.isFinite(dt)) return null;
      if (pending) {
        if (pending.live !== !!hall) { pending = null; refresh(); return null; }
        if ((pending.left -= dt) > 0) return null;
        const { channel, action } = pending;
        pending = null;
        return record(channel, 'operator', answer(channel, action, crew, hall));
      }
      if (hall) return null;
      const fault = crew.tick(dt, id => !held.has(id) && clear(id), physics);
      if (!fault) return null;
      return record(fault.cam, 'operator', t(fault.kind === 'cable' ? 'shplay.crew.snag' : 'shplay.crew.fault', { n: fault.cam.slice(3) }));
    },
  };
}
