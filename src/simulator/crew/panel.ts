import './panel.css';
import { h } from '../../ui/dom';
import { t, type Key } from '../../i18n';
import { CAMS, type CamId } from '../contract';
import { channelName, intercom, type Channel, type Command } from './intercom';

const k = (s: string) => t(`shplay.crew.${s}` as Key);
export function crewPanel(on: {
  enable(v: boolean): void; request(id: Channel, action: Command): void;
  volume(v: number): void; slapstick(v: boolean): void; tap(): void;
}) {
  const button = (text: string, cb: () => void) => h('button', { type: 'button', onclick: cb }, text);
  const radio = intercom(render);
  let studio = true, lastCue = '';
  const enable = h('input', { type: 'checkbox' });
  const enableLabel = h('label', null, enable, ' ', k('incidents'));
  enable.addEventListener('change', () => {
    on.enable(enable.checked);
    if (!enable.checked) radio.reset();
    else render();
  });
  const channels: Channel[] = [...CAMS, 'all'];
  const target = h('select', { 'aria-label': k('target') },
    channels.map(id => h('option', { value: id }, channelName(id))));
  const selected = () => target.value as Channel;
  target.addEventListener('change', render);
  const listen = h('input', { type: 'checkbox', checked: true });
  listen.addEventListener('change', () => radio.listen(selected(), listen.checked));
  const status = h('div', { class: 'crew-radio-state', role: 'status' });
  const missed = h('div', { class: 'crew-radio-missed', role: 'status', hidden: true });
  const held = h('div', { class: 'crew-radio-held', hidden: true });
  const transcript = h('ol', { class: 'crew-transcript' });
  const log = h('details', null, h('summary', null, t('shcrew.history')), transcript);
  const ask = button(k('status'), () => on.request(selected(), 'status'));
  const focus = button(k('correct'), () => on.request(selected(), 'focus'));
  const cable = button(k('release'), () => on.request(selected(), 'cable'));
  const move = button('', () => on.request(selected(), radio.holding(selected()) ? 'resume' : 'hold'));
  const vol = h('input', { type: 'range', min: 0, max: 100, value: 75, 'aria-label': k('volume') });
  vol.addEventListener('input', () => on.volume(Number(vol.value) / 100));
  const voice = h('small', null);
  const slapstick = h('input', { type: 'checkbox' });
  const slapstickLabel = h('label', null, slapstick, ' ', k('slapstick'));
  const help = h('small', { hidden: true }, k('slapstickHelp'));
  const tap = button('', on.tap);
  const reply = h('small', { class: 'crew-reply', role: 'status', hidden: true });
  tap.hidden = true;
  slapstick.addEventListener('change', () => {
    help.hidden = !slapstick.checked;
    on.slapstick(slapstick.checked);
    if (!slapstick.checked) {
      tap.hidden = reply.hidden = true;
      lastCue = '';
    }
  });
  const content = h('div', { class: 'crew-content', hidden: true },
    h('label', null, k('target'), target), h('label', null, listen, t('shcrew.monitor')),
    status, missed, held,
    h('div', { class: 'crew-actions' }, ask, focus, cable, move),
    log, h('label', null, k('volume'), vol), voice, enableLabel, slapstickLabel, help);
  const trigger = button(k('intercom'), () => {
    content.hidden = !content.hidden;
    trigger.setAttribute('aria-expanded', String(!content.hidden));
  });
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-label', k('intercom'));
  const root = h('section', { class: 'crew-practice', hidden: true, 'aria-label': k('intercom') }, trigger, content, tap, reply);
  // Space and arrows belong to focused beltpack controls, never to the mixer.
  root.addEventListener('keydown', e => {
    if (['Tab', 'Space', 'Enter', 'Home', 'End'].includes(e.code) || e.code.startsWith('Arrow')) e.stopPropagation();
  });

  function render() {
    const id = selected(), speaking = radio.talking;
    listen.checked = radio.listening(id);
    status.dataset.mode = speaking ? 'talk' : listen.checked ? 'listen' : 'off';
    status.textContent = speaking ? t('shcrew.talking', { target: channelName(speaking) })
      : !listen.checked ? t('shcrew.silent') : id === 'all' ? t('shcrew.group') : t('shcrew.direct', { target: channelName(id) });
    const calls = radio.missed;
    missed.hidden = !calls.length;
    missed.textContent = calls.length ? t('shcrew.missed', { target: calls.map(channelName).join(', ') }) : '';
    trigger.textContent = k('intercom') + (calls.length ? ' · ' + calls.length : '');
    held.hidden = !radio.held.length;
    held.textContent = t('shcrew.held', { cams: radio.held.map(cam => cam.slice(3)).join(', ') });
    for (const control of [ask, focus, cable, move]) control.disabled = !!speaking;
    focus.hidden = id === 'all';
    cable.hidden = !studio || !enable.checked || id === 'all';
    move.hidden = !studio || !enable.checked || id === 'cam4';
    move.textContent = t(radio.holding(id) ? 'shcrew.resume' : 'shcrew.hold');
    log.hidden = !radio.history.length;
    transcript.replaceChildren(...radio.history.map(line => h('li', null,
      h('strong', null, line.speaker === 'you' ? t('shcrew.me') : channelName(line.channel)), ' · ', line.text)));
  }

  return {
    root, radio,
    studioControls(active: boolean) {
      studio = active;
      enableLabel.hidden = slapstickLabel.hidden = !active;
      help.hidden = !active || !slapstick.checked;
      if (!active) {
        tap.hidden = reply.hidden = true;
        lastCue = '';
      }
      target.value = CAMS[0];
      log.open = false;
      radio.reset();
    },
    show(on: boolean) {
      root.hidden = !on;
      if (!on) {
        enable.checked = slapstick.checked = false;
        content.hidden = help.hidden = tap.hidden = reply.hidden = true;
        lastCue = '';
        target.value = CAMS[0];
        log.open = false;
        trigger.setAttribute('aria-expanded', 'false');
        radio.reset();
      } else render();
    },
    voice(message: string, volume: number) { voice.textContent = message; vol.value = String(Math.round(volume * 100)); },
    cue(id: CamId | null, seconds: number, reacting: CamId | null) {
      const current = [id, seconds, reacting].join('/');
      if (current === lastCue) return;
      lastCue = current;
      tap.hidden = !id;
      tap.disabled = seconds > 0;
      if (id) tap.textContent = seconds > 0 ? t('shplay.crew.wait', { seconds }) : t('shplay.crew.tap', { n: id.slice(3) });
      reply.hidden = !reacting;
      reply.textContent = reacting ? t('shplay.crew.reply', { n: reacting.slice(3) }) : '';
    },
  };
}
