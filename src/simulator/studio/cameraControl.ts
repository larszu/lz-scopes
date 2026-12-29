// Take over one optical head, never its CCU, routing, or the real camera bridge.
import { Vector3 } from 'three';
import { CHIP_W, type StudioCam } from '../contract';

const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
const rad = Math.PI / 180;

export function takeCamera(cam: StudioCam) {
  const dir = cam.camera.getWorldDirection(new Vector3());
  const initial = {
    pan: Math.atan2(-dir.x, -dir.z), tilt: Math.asin(clamp(dir.y, -1, 1)),
    mm: cam.lens.mm, focus: cam.lens.focus,
  };
  const head = cam.manual = { ...initial };
  // Match a drag across the frame to its angular field. A long lens needs finer moves.
  function aim(across: number, down: number) {
    if (!Number.isFinite(across) || !Number.isFinite(down)) return;
    const field = 2 * Math.atan(CHIP_W / (2 * head.mm));
    head.pan = clamp(head.pan - across * field, initial.pan - 75 * rad, initial.pan + 75 * rad);
    head.tilt = clamp(head.tilt - down * field * 9 / 16, -60 * rad, 60 * rad);
  }
  function adjust(key: 'zoom' | 'focus', steps: number) {
    if (!Number.isFinite(steps) || steps === 0) return;
    if (key === 'zoom') head.mm = clamp(head.mm * Math.pow(1.075, steps), Math.min(8, initial.mm), 176);
    else head.focus = clamp(head.focus * Math.pow(1.05, steps), 80, 5000);
  }
  return {
    id: cam.id, head, aim, adjust,
    key(code: string, value: string) {
      const n = .045;
      if (code === 'ArrowLeft' || code === 'KeyA') aim(-n, 0);
      else if (code === 'ArrowRight' || code === 'KeyD') aim(n, 0);
      else if (code === 'ArrowUp' || code === 'KeyW') aim(0, -n);
      else if (code === 'ArrowDown' || code === 'KeyS') aim(0, n);
      else if (value === '+' || value === '-') adjust('zoom', value === '+' ? 1 : -1);
      else if (code === 'BracketLeft' || code === 'BracketRight') adjust('focus', code === 'BracketLeft' ? -1 : 1);
      else if (code === 'KeyR') Object.assign(head, initial);
      else return false;
      return true;
    },
    reset() { Object.assign(head, initial); },
    release() {
      if (cam.manual !== head) return;
      delete cam.manual;
      // The next rig update resumes its original framing and servo settings.
      cam.lens.mm = initial.mm;
      cam.lens.focus = initial.focus;
    },
  };
}
