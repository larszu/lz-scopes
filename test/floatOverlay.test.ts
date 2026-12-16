import { describe, expect, it } from 'vitest';
// @ts-expect-error CommonJS module of the desktop shell
import { floatOptions, usableBounds } from '../electron/floatOverlay.cjs';

const displays = [{ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }, { bounds: { x: 1920, y: 0, width: 1280, height: 720 } }];

describe('floating scope overlay (#302)', () => {
  it('only windows asked for with float=1 are floating; opacity stays within 20-100 %', () => {
    expect(floatOptions('http://127.0.0.1:4192/?view=overlay&name=out1')).toBeNull();
    expect(floatOptions('http://127.0.0.1:4192/?view=overlay&name=out1&float=1&op=60')).toMatchObject({ opacity: 0.6, name: 'out1' });
    expect(floatOptions('http://127.0.0.1:4192/?float=1&op=5').opacity).toBe(0.2);
    expect(floatOptions('http://127.0.0.1:4192/?float=1&op=900').opacity).toBe(1);
    expect(floatOptions('not a url')).toBeNull();
  });
  it('remembered bounds are used only while their screen is still connected', () => {
    expect(usableBounds({ x: 100, y: 100, width: 800, height: 450 }, displays)).toEqual({ x: 100, y: 100, width: 800, height: 450 });
    expect(usableBounds({ x: 2000, y: 50, width: 640, height: 360 }, displays)).not.toBeNull();
    expect(usableBounds({ x: 2000, y: 50, width: 640, height: 360 }, displays.slice(0, 1))).toBeNull();
    expect(usableBounds({ x: 0, y: 0, width: 50, height: 20 }, displays)).toBeNull();
    expect(usableBounds(undefined, displays)).toBeNull();
  });
});
