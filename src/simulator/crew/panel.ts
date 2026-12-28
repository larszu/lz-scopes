import './panel.css';
import { h } from '../../ui/dom';
import { t, type Key } from '../../i18n';
import { CAMS, type CamId } from '../contract';
import type { CrewRequest } from './practice';
const k = (s: string) => t(`shplay.crew.${s}` as Key);
export function crewPanel(on: { enable(v: boolean): void; request(id: CamId, action: CrewRequest): void; volume(v: number): void; slapstick(v: boolean): void; tap(): void }) {
  const enable = h('input', { type:'checkbox' }) as HTMLInputElement;
  enable.addEventListener('change',()=>on.enable(enable.checked));
  const target = h('select', {'aria-label':k('target')}, CAMS.map((id,i)=>h('option',{value:id},`${k('camera')} ${i+1}`))) as HTMLSelectElement;
  const vol = h('input',{type:'range',min:0,max:100,value:75,'aria-label':k('volume')}) as HTMLInputElement;
  vol.addEventListener('input',()=>on.volume(Number(vol.value)/100));
  const voice = h('small',null);
  const button = (text:string,cb:()=>void) => h('button',{type:'button',onclick:cb},text);
  const slapstick = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const help = h('small', { hidden: true }, k('slapstickHelp'));
  const tap = button('', on.tap) as HTMLButtonElement;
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
  const cable = button(k('release'), () => on.request(target.value as CamId, 'cable'));
  cable.hidden = true;
  enable.addEventListener('change', () => { cable.hidden = !enable.checked; });
  const content = h('div',{class:'crew-content',hidden:true},
    h('label',null,enable,' ',k('incidents')),
    h('label',null,k('target'),target),
    h('div',{class:'crew-actions'},button(k('status'),()=>on.request(target.value as CamId,'status')),button(k('correct'),()=>on.request(target.value as CamId,'focus')), cable),
    h('label',null,k('volume'),vol),voice,
    h('label', null, slapstick, ' ', k('slapstick')), help);
  const trigger = button(k('intercom'),()=>{content.hidden=!content.hidden;trigger.setAttribute('aria-expanded',String(!content.hidden));}); trigger.setAttribute('aria-expanded','false');
  const root = h('section', { class: 'crew-practice', hidden: true, 'aria-label': k('intercom') }, trigger, content, tap, reply);
  let lastCue = '';
  return {
    root,
    studioControls(active: boolean) {
      enable.closest('label')!.hidden = slapstick.closest('label')!.hidden = !active;
      help.hidden = !active || !slapstick.checked;
      cable.hidden = !active || !enable.checked;
      if (!active) {
        tap.hidden = reply.hidden = true;
        lastCue = '';
      }
    },
    show(on: boolean) {
      root.hidden = !on;
      if (!on) {
        enable.checked = slapstick.checked = false;
        content.hidden = help.hidden = tap.hidden = reply.hidden = cable.hidden = true;
        lastCue = '';
        trigger.setAttribute('aria-expanded', 'false');
      }
    },
    voice(on: boolean) { voice.textContent = k(on ? 'local' : 'noLocal'); },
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
