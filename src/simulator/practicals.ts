import { AdditiveBlending, CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SpotLight, Sprite, SpriteMaterial, Vector3 } from 'three';
import { FLOOR } from './contract';
import { Kit } from './kit';

// Stage fixtures follow the existing lighting rig. Keep the hardware and lens glow
// on the visitor layer so they cannot occlude a chart or cast a second shadow.
export function studioPracticals(root: Group) {
  const hardware = new Kit(null), mounts = new Kit(null);
  for (const k of [hardware, mounts]) {
    k.mat('body', 0x20232b, 'plain', .45, .48);
    k.mat('steel', 0x74808a, 'plain', .34, .68);
  }
  hardware.box('body', 66, 39, 12, 0, -19.5, -8, {r:2});
  for (const i of [-1,1]) {
    hardware.box('body', 66, 1, 16, 0, i*23, 5, {tilt:-i*.45});
    hardware.box('body', 1, 39, 14, i*36, -19.5, 5, {turn:i*.39});
    hardware.box('steel', 2, 31, 4, i*35, -1, -8);
    hardware.bar('steel', 3.5, [i*33,0,-8], [i*39,0,-8]);
  }
  hardware.box('steel',72,2,4,0,29,-8);
  for (let x=-28;x<=28;x+=4) hardware.box('steel',1,27,3,x,-14,-15);
  const panel = hardware.build({cast:false}), face = new PlaneGeometry(61,34);
  const disk=document.createElement('canvas'); disk.width=disk.height=128;
  const c=disk.getContext('2d')!, grad=c.createRadialGradient(64,64,0,64,64,64);
  grad.addColorStop(0,'#fff');grad.addColorStop(.21,'#ffffff70');grad.addColorStop(.52,'#ffffff1d');grad.addColorStop(1,'#ffffff00');
  c.fillStyle=grad;c.fillRect(0,0,128,128);
  const map=new CanvasTexture(disk);
  const fixtures = root.children.filter((o): o is SpotLight => o instanceof SpotLight && o.position.y>=300 && o.position.y<440).map(lamp=>{
    const p=lamp.position, head=panel.clone();
    head.position.copy(p);head.lookAt(lamp.target.position);
    const emitter=new MeshBasicMaterial(), glow=new SpriteMaterial({map,blending:AdditiveBlending,depthWrite:false,transparent:true});
    const lens=new Mesh(face,emitter), halo=new Sprite(glow);
    halo.position.z=12;halo.scale.set(175,133,1);
    head.add(lens,halo);root.add(head);
    const bracket=new Vector3(0,30,-8).applyQuaternion(head.quaternion).add(p);
    const rail=FLOOR+520;
    mounts.bar('steel',2,bracket.toArray(),[bracket.x,rail,bracket.z]);
    if (bracket.z < -640) mounts.bar('steel',2,[bracket.x,rail,bracket.z],[bracket.x,rail,Math.max(-640,bracket.z)]);
    const x=Math.round((bracket.x-700)/200)*200+700;
    mounts.bar('steel',2,[bracket.x,rail,Math.max(-640,bracket.z)],[x,rail,Math.max(-640,bracket.z)]);
    const full=Math.PI*p.distanceToSquared(lamp.target.position);
    return {lamp,emitter,glow,full};
  });
  // Floor tape marks the clear aisle leading from the door to the camera positions.
  mounts.mat('tape',0xb39455,'plain',.86);
  for(const z of [202,298]) for(let x=495;x<1160;x+=62) mounts.box('tape',38,.15,3,x,FLOOR+.15,z);
  for (const x of [690,890,1090]) {
    mounts.box('tape',28,.14,3,x,FLOOR+.15,148);
    mounts.box('tape',3,.14,15,x,FLOOR+.15,156);
  }
  root.add(mounts.build({cast:false}));
  return () => {
    for(const {lamp,emitter,glow,full} of fixtures) {
      const power=Math.min(2,lamp.intensity/full);
      emitter.color.copy(lamp.color).multiplyScalar(power*3.4);
      glow.color.copy(lamp.color).multiplyScalar(power*.26);
    }
  };
}
