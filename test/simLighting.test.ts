import { expect, test } from 'vitest';
import { Group, Layers, Points, RectAreaLight, ShaderMaterial, Vector3 } from 'three';
import { LAYER } from '../src/simulator/contract';
import { practicals } from '../src/simulator/regie/lighting';

test('practical lights face the desk and stay outside studio feeds along with dust', () => {
  const root = new Group(), feed = new Layers();
  feed.set(LAYER.studio);
  const scene = practicals(root);
  scene.update(23);
  const objects = root.children[0].children;
  expect(objects.filter(o => o instanceof RectAreaLight)).toHaveLength(2);
  for (const o of objects) {
    expect(o.layers.test(feed)).toBe(false);
    if (o instanceof RectAreaLight) expect(new Vector3(0, 0, -1).applyQuaternion(o.quaternion).y).toBeCloseTo(-1);
  }
  const dust = objects.find(o => o instanceof Points) as Points;
  expect((dust.material as ShaderMaterial).uniforms.elapsed.value).toBe(23);
  expect((dust.material as ShaderMaterial).depthWrite).toBe(false);
  scene.dispose();
  expect(root.children).toHaveLength(0);
});
