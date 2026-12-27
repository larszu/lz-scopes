import './panel.css';
import { h } from '../../ui/dom';
import { t, type Key } from '../../i18n';
import { CAMS, type CamId } from '../contract';
const k = (s: string) => t(`shplay.crew.${s}` as Key);
export function crewPanel(on: { enable(v: boolean): void; request(id: CamId, correct: boolean): void; volume(v: number): void }) {
  const enable = h('input', { type:'checkbox' }) as HTMLInputElement;
  enable.addEventListener('change',()=>on.enable(enable.checked));
  const target = h('select', {'aria-label':k('target')}, CAMS.map((id,i)=>h('option',{value:id},`${k('camera')} ${i+1}`))) as HTMLSelectElement;
  const vol = h('input',{type:'range',min:0,max:100,value:75,'aria-label':k('volume')}) as HTMLInputElement;
  vol.addEventListener('input',()=>on.volume(Number(vol.value)/100));
  const voice = h('small',null);
  const button = (text:string,cb:()=>void) => h('button',{type:'button',onclick:cb},text);
  const content = h('div',{class:'crew-content',hidden:true},
    h('label',null,enable,' ',k('incidents')),
    h('label',null,k('target'),target),
    h('div',{class:'crew-actions'},button(k('status'),()=>on.request(target.value as CamId,false)),button(k('correct'),()=>on.request(target.value as CamId,true))),
    h('label',null,k('volume'),vol),voice);
  const trigger = button(k('intercom'),()=>{content.hidden=!content.hidden;trigger.setAttribute('aria-expanded',String(!content.hidden));}); trigger.setAttribute('aria-expanded','false');
  const root = h('section',{class:'crew-practice',hidden:true,'aria-label':k('intercom')},trigger,content);
  return { root, show(on:boolean) {root.hidden=!on;if(!on){enable.checked=false;content.hidden=true;trigger.setAttribute('aria-expanded','false');}}, voice(on:boolean){voice.textContent=k(on?'local':'noLocal');} };
}
