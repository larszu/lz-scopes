// Optional free-practice Easter egg. State lives here, never in the mission,
// simulator store, real scopes or a device. All side effects are visual.
import { CircleGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, RingGeometry, SphereGeometry, TorusGeometry, type Raycaster } from 'three';
import { t } from '../../i18n';
import { DESK, FLOOR, LAYER, type Hit, type Touchable, type V3 } from '../contract';
import './coffee.css';

export type CoffeePhase = 'home' | 'carried' | 'desk' | 'spilled';
export type CoffeeAction = 'pickup' | 'place' | 'tip' | 'reset';
export function coffeeNext(phase: CoffeePhase, action: CoffeeAction, enabled: boolean): CoffeePhase {
  if (action === 'reset' || !enabled) return 'home';
  if (action === 'pickup' && (phase === 'home' || phase === 'desk')) return 'carried';
  if (action === 'place' && phase === 'carried') return 'desk';
  if (action === 'tip' && phase === 'desk') return 'spilled';
  return phase;
}
export const COFFEE_HOME: V3 = [1035, FLOOR + 46, -374]; // front-right tabletop edge, clear of the chart interaction
export const COFFEE_DESK: V3 = [39, DESK, 100]; // clear strip between RCP and laptop; above the bottom navigation
export function deskBlocked(phase: CoffeePhase, id: string): boolean { return phase === 'spilled' && (id === 'rcp' || id === 'router'); }

export function createCoffee(onOutage: (on: boolean) => void, notice: (text: string) => void) {
  const root = new Group(), mug = new Group(); root.add(mug);
  mug.name = 'studio-coffee';
  const ceramic = new MeshStandardMaterial({ color: 0xe7ded2, roughness: 0.34 });
  const liquid = new MeshStandardMaterial({ color: 0x4b2210, roughness: 0.12 });
  const body = new Mesh(new CylinderGeometry(4.1, 3.5, 9.2, 24, 1, true), ceramic); body.position.y = 4.6;
  const rim = new Mesh(new TorusGeometry(4.1, 0.37, 7, 24), ceramic); rim.rotation.x = Math.PI / 2; rim.position.y = 9.1;
  const base = new Mesh(new CylinderGeometry(3.55,3.55,0.7,24), ceramic); base.position.y = 0.35;
  const handle = new Mesh(new TorusGeometry(2.5, 0.65, 8, 24), ceramic); handle.position.set(4.5, 4.9, 0);
  const fill = new Mesh(new CircleGeometry(3.82, 24), liquid); fill.rotation.x = -Math.PI / 2; fill.position.y = 7.7;
  mug.add(body, rim, base, handle, fill);
  const marker = new Mesh(new RingGeometry(5, 6.4, 32), new MeshBasicMaterial({ color: 0xcbb580, transparent: true, opacity: 0.8, depthWrite: false })); marker.rotation.x = -Math.PI / 2; marker.position.set(COFFEE_DESK[0], DESK + 0.18, COFFEE_DESK[2]); root.add(marker);
  const puddle = new Group(); root.add(puddle);
  const stains = [[39, DESK + 0.45, 102, 13, 7], [27, DESK + 5.2, 100, 9, 4], [19, DESK + 7, 97, 12, 3], [36, DESK + 0.6, 95, 6, 10]];
  for (const [x,y,z,rx,rz] of stains) { const m = new Mesh(new CircleGeometry(1, 28), liquid); m.rotation.x = -Math.PI / 2; m.position.set(x,y,z); m.scale.set(rx,rz,1); puddle.add(m); }
  const drops = Array.from({length: 7}, (_, i) => { const m = new Mesh(new SphereGeometry(0.7 - (i % 3) * 0.12, 8, 6), liquid); puddle.add(m); return m; });
  const panel = document.createElement('div'); panel.className = 'coffee-notice'; panel.hidden = true;
  const message = document.createElement('p'); message.setAttribute('role','status'); message.textContent = t('shcoffee.outage');
  const button = document.createElement('button'); button.type = 'button'; button.textContent = t('shcoffee.reset'); panel.append(message, button);
  let phase: CoffeePhase = 'home', enabled = false, drag = 0, armed = false, spillAt = 0;
  function sync() {
    root.userData.phase = phase; marker.visible = enabled && phase === 'carried'; puddle.visible = phase === 'spilled'; panel.hidden = phase !== 'spilled';
    fill.visible = phase !== 'spilled'; mug.rotation.set(0,0,0);
    if (phase === 'home') { mug.position.set(...COFFEE_HOME); mug.traverse(o => o.layers.set(LAYER.studio)); }
    else { if (phase !== 'carried') mug.position.set(...COFFEE_DESK); mug.traverse(o => o.layers.set(LAYER.world)); }
  }
  function transition(action: CoffeeAction) {
    const next = coffeeNext(phase, action, enabled); if (next === phase) return;
    const wasOff = phase === 'spilled'; phase = next; sync();
    if (phase === 'spilled') { spillAt = 0; onOutage(true); notice(t('shcoffee.spilled')); }
    else if (wasOff) { onOutage(false); notice(t('shcoffee.restored')); }
    else if (phase === 'carried') notice(t('shcoffee.carry'));
    else if (phase === 'desk') notice(t('shcoffee.placed'));
  }
  function reset() { armed = false; drag = 0; transition('reset'); }
  button.onclick = reset;
  const touch: Touchable = {
    id: 'coffee', root,
    pick(ray: Raycaster): Hit | null {
      if (!enabled) return null;
      const target = phase === 'carried' ? marker : mug; if (phase === 'home') return null; // standing pickup uses proximity
      const hit = ray.intersectObject(target, true)[0];
      return hit ? { part: touch, key: phase === 'carried' ? 'place' : phase === 'desk' ? 'tip' : 'reset', dist: hit.distance } : null;
    },
    label(key) { return key === 'pickup' ? t('shcoffee.pickup') : key === 'place' ? t('shcoffee.place') : key === 'reset' ? t('shcoffee.reset') : t('shcoffee.tip'); },
    kind(key) { return key === 'tip' ? 'turn' : 'use'; },
    down(key) { if (!enabled) return; if (key === 'tip' && phase === 'desk') { armed = true; drag = 0; } else if (key === 'pickup' || key === 'place' || key === 'reset') transition(key); },
    drag(key, dx, dy) { if (armed && key === 'tip' && phase === 'desk') { drag += Math.hypot(dx,dy); if (drag >= 24) { armed = false; transition('tip'); } } },
    up(key) { if (key === 'tip' && armed) { armed = false; transition('pickup'); } },
    step() {}, hover() {},
  };
  sync();
  return { root, mug, marker, panel, touch,
    get phase() { return phase; }, get enabled() { return enabled; }, get outage() { return phase === 'spilled'; },
    setEnabled(on: boolean) { reset(); enabled = on; sync(); }, reset,
    blocks(id: string) { return deskBlocked(phase,id); },
    nearby(): { key: string; p: V3 } | null { if (!enabled) return null; return phase === 'home' ? { key:'pickup',p:COFFEE_HOME } : phase === 'carried' ? {key:'place',p:COFFEE_DESK} : phase === 'desk' ? {key:'pickup',p:COFFEE_DESK} : {key:'reset',p:COFFEE_DESK}; },
    update(dt: number, x: number, z: number, yaw: number, seated: boolean) {
      if (phase === 'carried') { const forward = seated ? 27 : 36; mug.position.set(x + Math.cos(yaw)*19 - Math.sin(yaw)*forward, FLOOR + (seated ? 88 : 106), z - Math.sin(yaw)*19 - Math.cos(yaw)*forward); }
      if (phase === 'spilled') { spillAt = Math.min(1.6, spillAt + dt); const u = Math.min(1,spillAt / 0.38); mug.rotation.z = u * 1.48; mug.position.y = DESK + u * 4;
        for (let i=0;i<stains.length;i++) { const scale = Math.max(0.001, Math.min(1, (spillAt-i*0.09)/0.7)); const [,,,rx,rz]=stains[i]; puddle.children[i].scale.set(rx*scale,rz*scale,1); }
        drops.forEach((d,i)=>{const a = Math.max(0,Math.min(1,(spillAt-i*0.045)/0.6));d.visible=a>0&&a<1;d.position.set(39-17*a,DESK+6+4*Math.sin(a*Math.PI),100-3*a+(i%3-1)*3);});
      }
    },
  };
}
