// Shading simulator: moving through the control room like in a game, with keyboard and mouse or
// with a gamepad (W3C "standard" mapping). The page hands in what can be done (PilotHost); this file
// only turns input into it. The pure part (stick, speed, buttons) is tested in test/pilot.test.ts.

import { RANGE, type ControlId, type Controls } from './camera';
import type { EyeMode } from './player';
import type { Aim, World } from './world';

export interface PilotHost {
  world(): World | null;
  values(): Controls;
  usable(): readonly ControlId[];
  turn(c: ControlId, v: number): void;
  nextView(): void; setCam(n: 1 | 2): void; nextScope(): void; loupe(): void; check(): void; hint(): void;
  /** the view switched between first and third person */
  eye(mode: EyeMode): void;
  /** Esc: the game takes it for its pause menu, and the walk stays as it is; false ends the walk. */
  menu(): boolean;
  /** One of the screens of the game is open: the room waits, the gamepad only presses its main button. */
  waiting(): boolean; confirm(): void;
  /** a screen that is operated lies under the crosshair */
  press(screen: 'mixer' | 'router' | 'laptop', x: number, y: number): void;
  /** switched on or off; what is under the crosshair or in the hand */
  state(on: boolean): void;
  target(a: Aim | null, held: ControlId | null): void;
}

/** Radial dead zone with the rest stretched to 0 … 1, then squared: small moves stay fine. */
export function stick(x: number, y: number, dead = 0.16): [number, number] {
  const r = Math.hypot(x, y);
  if (r <= dead) return [0, 0];
  const q = Math.min(1, (r - dead) / (1 - dead)) ** 2 / r;
  return [x * q, y * q];
}
/** Steps: walking 1.3 m/s, running 3 m/s, in centimetres. Diagonal is not faster. */
export const SPEED = { walk: 130, run: 300, look: 2.4 } as const;
export function stride(forward: number, right: number, run: boolean, dt: number): [number, number] {
  const n = Math.max(1, Math.hypot(forward, right)), s = ((run ? SPEED.run : SPEED.walk) * dt) / n;
  return [forward * s, right * s];
}
/** The next usable control in the order of the panel; from nothing the first or last one. */
export function cycle(list: readonly ControlId[], from: ControlId | null, dir: 1 | -1): ControlId | null {
  if (!list.length) return null;
  const i = from ? list.indexOf(from) : -1;
  return list[i < 0 ? (dir > 0 ? 0 : list.length - 1) : (i + dir + list.length) % list.length];
}
/** Turns smaller than one step add up until a whole step is reached. */
export class Turner {
  private rest = 0; private id: ControlId | null = null;
  add(c: ControlId, now: number, by: number): number | null {
    if (c !== this.id) { this.id = c; this.rest = 0; }
    const sum = this.rest + by, whole = Math.trunc(sum);
    this.rest = sum - whole;
    if (!whole) return null;
    const v = Math.min(RANGE[c].max, Math.max(RANGE[c].min, now + whole));
    return v === now ? null : v;
  }
}
/** Buttons of the W3C standard gamepad. */
export const PAD = { take: 0, seat: 1, view: 2, scope: 3, prev: 4, next: 5, less: 6, more: 7, hint: 8, check: 9, run: 10, eye: 11, up: 12, down: 13, left: 14, right: 15 } as const;
/** Which buttons went down since the last look. */
export function pressed(now: readonly boolean[], before: readonly boolean[]): number[] {
  return now.flatMap((b, i) => (b && !before[i] ? [i] : []));
}

const MOVE: Record<string, [number, number]> = {
  KeyW: [1, 0], KeyS: [-1, 0], KeyA: [0, -1], KeyD: [0, 1], ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1],
};

export class Pilot {
  on = false;
  held: ControlId | null = null;
  private keys = new Set<string>();
  private was: boolean[] = [];
  private frame = 0; private last = 0;
  private turner = new Turner();
  private dragging = false;
  private aim: Aim | null = null;
  private seen = '';
  /** paused: the mouse belongs to the pointer again, the walk waits */
  private frozen = false;
  /** walking was started with the mouse, so the mouse is caught again after a pause (not for a gamepad) */
  private wantsMouse = false;
  private lostAt = -Infinity;

  constructor(private canvas: HTMLCanvasElement, private host: PilotHost) {
    // capture: in this mode W is a step forward, not the waveform
    document.addEventListener('keydown', (e) => this.key(e, true), true);
    document.addEventListener('keyup', (e) => this.key(e, false), true);
    addEventListener('blur', () => this.keys.clear());
    document.addEventListener('pointerlockchange', () => {
      const lost = this.wasLocked && !this.locked;
      this.wasLocked = this.locked;
      // asked for before a screen opened, granted after it: the player needs the pointer there
      if (this.locked && (this.frozen || !this.on)) { document.exitPointerLock(); return; }
      // the browser takes Esc for itself and only lets go of the mouse; that is the pause as well
      if (lost && this.on && !this.frozen) { this.lostAt = performance.now(); if (!this.host.menu()) this.stop(); }
    });
    // right after Esc a browser may refuse the mouse for a moment: a click into the room takes it again
    canvas.addEventListener('click', () => { if (this.on && this.wantsMouse && !this.frozen && !this.locked) this.grab(); });
    document.addEventListener('mousemove', (e) => this.mouse(e));
    document.addEventListener('mousedown', (e) => { if (this.on && this.locked && !e.button) { e.preventDefault(); const c = this.under(); if (c) { this.hold(c); this.dragging = true; } else this.use(); } });
    document.addEventListener('mouseup', () => { if (this.dragging) { this.dragging = false; this.hold(null); } });
    document.addEventListener('wheel', (e) => {
      if (!this.on || !this.locked) return;
      const c = this.held ?? this.under();
      if (c) this.by(c, -Math.sign(e.deltaY) * (e.shiftKey ? 5 : 1));
    }, { passive: true });
    addEventListener('gamepadconnected', () => this.run());
    if (this.pad()) this.run();
  }
  private wasLocked = false;
  private get locked() { return document.pointerLockElement === this.canvas; }

  /** `code`: the movement key that got the player up; it is still held down. */
  start(code?: string) {
    if (!this.host.world()) return;
    if (!this.on) { this.on = true; this.host.world()?.enterWalk(); this.host.state(true); }
    if (code && MOVE[code]) this.keys.add(code);
    this.wantsMouse = true;
    // started from the pause menu: stand up now, take the mouse when the menu closes
    if (this.host.waiting()) this.frozen = true; else this.grab();
    this.run();
  }
  private grab() {
    this.canvas.focus({ preventScroll: true });
    // a frame may refuse the pointer lock; walking and the gamepad work without it, looking then by dragging
    try { void Promise.resolve(this.canvas.requestPointerLock?.() as unknown).catch(() => undefined); } catch { /* refused */ }
  }
  /** The pause menu: the mouse goes back to the pointer, standing and view stay as they are. */
  freeze(on: boolean) {
    if (!this.on || this.frozen === on) return;
    this.frozen = on; this.keys.clear(); this.dragging = false; this.hold(null);
    if (on) { if (this.locked) document.exitPointerLock(); } else if (this.wantsMouse) this.grab();
  }
  stop() {
    if (!this.on) return;
    this.on = false; this.frozen = false; this.wantsMouse = false; this.keys.clear(); this.dragging = false; this.hold(null); this.wasLocked = false; this.seen = '';
    this.host.world()?.leaveWalk();
    if (this.locked) document.exitPointerLock();
    this.host.target(null, null); this.host.state(false);
  }
  toggle() { if (this.on) this.stop(); else this.start(); }

  // ---------------------------------------------------------------- what the hand does

  private hold(c: ControlId | null) { this.held = c; }
  private under(): ControlId | null { return this.aim?.use[0] ?? null; }
  private by(c: ControlId, n: number) {
    if (!this.host.usable().includes(c)) return;
    const v = this.turner.add(c, this.host.values()[c], n);
    if (v !== null) this.host.turn(c, v);
  }
  /** take or let go of a control, or press on a screen */
  private use() {
    if (this.held) { this.hold(null); return; }
    const c = this.under(), a = this.aim;
    if (c) this.hold(c);
    else if (a?.screen === 'monitor') this.host.nextView();
    else if (a?.screen === 'wave' || a?.screen === 'vector') this.host.nextScope();
    else if (a?.screen === 'multiview') this.host.setCam(a.u < 0.5 ? 1 : 2);
    else if (a?.screen === 'laptop' || a?.screen === 'mixer' || a?.screen === 'router') this.host.press(a.screen, a.u, a.v);
  }
  private seat() { this.hold(null); this.host.world()?.go('seat'); }
  /** First person ↔ over the shoulder. */
  flip() {
    const w = this.host.world();
    if (!w) return;
    const m: EyeMode = w.eye === 'first' ? 'third' : 'first';
    w.setEye(m); this.host.eye(m);
  }

  // ---------------------------------------------------------------- keyboard and mouse

  private key(e: KeyboardEvent, down: boolean) {
    if (!this.on || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.('select, input, textarea')) return;
    // in the pause menu the keys belong to the page, only Esc still comes here
    if (this.frozen && e.code !== 'Escape') return;
    // a knob in the strip has the focus: the arrows turn it, WASD still walks
    if (e.code.startsWith('Arrow') && (e.target as HTMLElement).closest?.('[role="slider"]')) return;
    // the same Esc that already let go of the mouse
    if (e.code === 'Escape' && performance.now() - this.lostAt < 300) { this.eat(e); return; }
    const act: Record<string, () => void> = {
      KeyE: () => this.use(), KeyQ: () => this.seat(), KeyF: () => this.stop(), Escape: () => { if (!this.host.menu()) this.stop(); }, Enter: () => this.host.check(), KeyV: () => this.flip(),
    };
    if (e.code === 'KeyC' || e.code === 'Space') { this.host.world()?.setCrouch(down && e.code === 'KeyC'); this.eat(e); return; }
    if (MOVE[e.code] || e.code.startsWith('Shift')) { if (down) this.keys.add(e.code); else this.keys.delete(e.code); if (MOVE[e.code]) this.eat(e); } else if (act[e.code]) { if (down && !e.repeat) act[e.code](); this.eat(e); }
  }
  private eat(e: Event) { e.preventDefault(); e.stopImmediatePropagation(); }
  private mouse(e: MouseEvent) {
    if (!this.on || !this.locked) return;
    if (this.held) {
      // the lever has two axes as on the panel: up and down iris, sideways black
      const lever = this.held === 'iris' || this.held === 'masterBlack', side = Math.abs(e.movementX) > Math.abs(e.movementY);
      if (lever && this.dragging && this.host.usable().includes('masterBlack') && this.host.usable().includes('iris')) this.by(side ? 'masterBlack' : 'iris', side ? e.movementX * 0.3 : -e.movementY * 0.5);
      else this.by(this.held, (e.movementX - e.movementY) * 0.3);
    } else this.host.world()?.face(-e.movementX * 0.0022, -e.movementY * 0.0022);
  }

  // ---------------------------------------------------------------- gamepad and movement, once per frame

  private pad(): Gamepad | null { try { return [...navigator.getGamepads()].find((p) => p?.connected && p.mapping === 'standard') ?? null; } catch { return null; } }
  private run() { if (!this.frame) this.frame = requestAnimationFrame((t) => this.tick(t)); }
  private tick(now: number) {
    this.frame = 0;
    const dt = Math.min(0.1, this.last ? (now - this.last) / 1000 : 0.016), p = this.pad(), w = this.host.world();
    this.last = now;
    if (p && w) this.play(p, dt);
    if (this.on && w && !this.frozen) {
      let f = 0, r = 0;
      for (const k of this.keys) { const m = MOVE[k]; if (m) { f += m[0]; r += m[1]; } }
      if (f || r) { const [a, b] = stride(Math.sign(f), Math.sign(r), this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'), dt); w.walk(a, b); }
      this.aim = w.aim();
      const key = JSON.stringify([this.aim?.ids, this.aim?.screen, this.held, this.held && this.host.values()[this.held], this.aim?.use.map((c) => this.host.values()[c])]);
      if (key !== this.seen) { this.seen = key; this.host.target(this.aim, this.held); }
    }
    if (this.on || p) this.run(); else this.last = 0;
  }
  private play(p: Gamepad, dt: number) {
    const now = p.buttons.map((b) => b.pressed), down = pressed(now, this.was), w = this.host.world()!;
    this.was = now;
    if (this.host.waiting()) {
      if (down.includes(PAD.take) || down.includes(PAD.check)) this.host.confirm(); else if (down.includes(PAD.seat)) this.host.menu();
      return;
    }
    const [mx, my] = stick(p.axes[0] ?? 0, p.axes[1] ?? 0), [lx, ly] = stick(p.axes[2] ?? 0, p.axes[3] ?? 0);
    if (!this.on) {
      // the first touch of the gamepad takes over, without the mouse
      if (!down.length && !mx && !my && !lx && !ly) return;
      this.on = true; this.host.state(true);
    }
    if (mx || my) { const [f, r] = stride(-my, mx, !!now[PAD.run], dt); w.walk(f, r); }
    if (lx || ly) w.face(-lx * SPEED.look * dt, -ly * SPEED.look * 0.7 * dt);
    const c = this.held ?? this.under(), amount = (p.buttons[PAD.more]?.value ?? 0) ** 2 - (p.buttons[PAD.less]?.value ?? 0) ** 2;
    if (c && amount) this.by(c, amount * 70 * dt);
    if (now[PAD.up] !== now[PAD.down]) this.by('iris', (now[PAD.up] ? 1 : -1) * 25 * dt);
    if (now[PAD.left] !== now[PAD.right]) this.by('masterBlack', (now[PAD.right] ? 1 : -1) * 25 * dt);
    const act: Partial<Record<number, () => void>> = {
      [PAD.take]: () => this.use(), [PAD.seat]: () => this.seat(), [PAD.view]: () => this.host.nextView(), [PAD.scope]: () => this.host.nextScope(),
      [PAD.prev]: () => this.hold(cycle(this.host.usable(), this.held, -1)), [PAD.next]: () => this.hold(cycle(this.host.usable(), this.held, 1)),
      [PAD.check]: () => this.host.check(), [PAD.hint]: () => this.host.hint(), [PAD.eye]: () => this.flip(),
    };
    for (const b of down) act[b]?.();
  }
}
