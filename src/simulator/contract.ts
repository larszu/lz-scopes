// Shading simulator, the game: what its parts agree on. Every folder below src/simulator is built on its
// own against this file: regie (control room), studio, people, feeds (camera pictures, mixer output),
// devices (vision mixer, router, camera panels), laptop (the real LZ Scopes), footage (filmed lines),
// missions, player (walking, camera, head-up display, sound). game3d.ts puts them together.
//
// Units: centimetres, y up, angles in radians. yaw 0 looks towards −z, positive yaw turns left (three.js,
// rotation order YXZ). The floor is at FLOOR in the whole building; a desk top is at DESK.
// Light: linear BT.709, 1 = a perfect diffuse white at the presenter's place under the nominal light.

import type { Camera, Group, Object3D, Raycaster, Texture, Vector3 } from 'three';
import type { Bias, CameraId, Controls, Light } from './camera';
import type { LaptopGuide, LaptopMeasureScope } from '../simFeed';

export const FLOOR = -78;
export const DESK = -4;
export type V3 = readonly [number, number, number];
/** Footprint on the floor that nobody walks through; `top` = height above FLOOR (the camera may look over it). */
export interface Block { x: readonly [number, number]; z: readonly [number, number]; top: number }
export interface Spot { p: V3; yaw: number }

// ------------------------------------------------------------------ building
//
//        z = −300  monitor wall
//   ┌───────────────────────────┐ window ┌──────────────────────────────────────┐
//   │ control room              ║        ║  studio     set (1000, −450)           │
//   │   front desk: director,   ║        ║             looks towards +z           │
//   │   MIXER, sound            ║        ║                                        │
//   │   second desk: router,    ║        ║       cameras at z −150 … 120          │
//   │   CAMERA PANELS, laptop   │  door  │                                        │
//   │   seat                    ╞════════╡                                        │
//   └───────────────────────────┘ passage└──────────────────────────────────────┘
//        z = 330

/** Inside of the walls. `h` = height of the ceiling above FLOOR. */
export const ROOMS = {
  hall: { x: [-2250, -710], z: [-1180, 620], h: 720 },
  gallery: { x: [-710, -330], z: [92, 242], h: 232 },
  regie: { x: [-330, 330], z: [-300, 330], h: 270 },
  passage: { x: [330, 470], z: [195, 305], h: 225 },
  studio: { x: [470, 1670], z: [-750, 450], h: 600 },
} as const;
export type RoomId = keyof typeof ROOMS;
export const GALLERY_Z = (ROOMS.gallery.z[0] + ROOMS.gallery.z[1]) / 2;
/** Glass between control room and studio: a plane box from x = 330 to x = 470, open to look through. */
export const WINDOW = { z: [-190, 60], y: [FLOOR + 95, FLOOR + 215] } as const;

/** Desks of the control room: footprint, top at DESK. */
export const DESKS = {
  front: { x: [-230, 230], z: [-160, -80] },
  shading: { x: [-150, 150], z: [55, 135] },
} as const;

/** Where a device lies: middle of its underside, turned by yaw, then tilted up at the back by `tilt`. `w` × `d` = footprint. */
export interface Place3 { p: V3; yaw: number; tilt: number; w: number; d: number }
export const DEVICE_AT = {
  mixer: { p: [0, DESK, -118], yaw: 0, tilt: 0.1, w: 92, d: 46 },
  rcp: { p: [0, DESK, 98], yaw: 0, tilt: 0.12, w: 58, d: 40 },
  router: { p: [-88, DESK, 96], yaw: 0.32, tilt: 0.45, w: 50, d: 20 },
  laptop: { p: [84, DESK, 98], yaw: -0.34, tilt: 0, w: 36, d: 25 },
} as const satisfies Record<string, Place3>;

/** Screens the room has as flat rectangles: middle, size in cm, yaw, pitch (positive = leans back). */
export const SCREENS_AT = {
  /** multiviewers on the wall */
  wallL: { p: [-98, 62, -292], w: 186, h: 104.6, yaw: 0, pitch: 0 },
  wallR: { p: [98, 62, -292], w: 186, h: 104.6, yaw: 0, pitch: 0 },
  /** programme and preview below the multiviewers */
  pvw: { p: [-52, -24, -288], w: 96, h: 54, yaw: 0, pitch: 0 },
  pgm: { p: [52, -24, -288], w: 96, h: 54, yaw: 0, pitch: 0 },
  /** the picture monitor of the shading place: destination `monitor` of the router */
  shading: { p: [0, 21, 62], w: 60, h: 33.75, yaw: 0, pitch: 0.06 },
  /** clock and ON AIR sign */
  clock: { p: [0, 128, -296], w: 60, h: 14, yaw: 0, pitch: 0 },
  /** big LED wall behind the set and the monitor on the studio floor (destination `floor`) */
  led: { p: [1000, 90, -640], w: 480, h: 270, yaw: 0, pitch: 0 },
  floor: { p: [1330, -10, -120], w: 88, h: 49.5, yaw: 0.6, pitch: 0.12 },
} as const;
export type ScreenName = keyof typeof SCREENS_AT;

/** Places where the player sits or stands to work: the body, and the eye with what it looks at. */
export const STATIONS = {
  shading: { body: { p: [0, FLOOR, 172], yaw: 0 }, eye: [0, 52, 158], at: [0, 6, 72], fov: 58, seated: true },
  rcp: { body: { p: [0, FLOOR, 160], yaw: 0 }, eye: [0, 46, 138], at: [0, 0, 96], fov: 46, seated: true },
  router: { body: { p: [-72, FLOOR, 162], yaw: 0.2 }, eye: [-74, 40, 138], at: [-88, 4, 96], fov: 40, seated: true },
  laptop: { body: { p: [72, FLOOR, 164], yaw: -0.2 }, eye: [76.1, 18, 113.2], at: [86.7, 8, 83], fov: 41, seated: true },
  mixer: { body: { p: [0, FLOOR, -52], yaw: 0 }, eye: [0, 54, -60], at: [0, 6, -122], fov: 60, seated: true },
  wall: { body: { p: [0, FLOOR, -20], yaw: 0 }, eye: [0, 62, -30], at: [0, 32, -292], fov: 58, seated: false },
} as const;
export type StationId = keyof typeof STATIONS;

/** Fixed places of the crew. The mixer's chair is empty: that one is the player's. */
export const CREW_AT = {
  director: { p: [-140, FLOOR, -36], yaw: 0 },
  sound: { p: [140, FLOOR, -36], yaw: 0 },
  presenter: { p: [950, FLOOR, -430], yaw: Math.PI },
  guest: { p: [1090, FLOOR, -430], yaw: Math.PI },
  floorManager: { p: [1230, FLOOR, -60], yaw: 0.5 },
  /** where the chart stands for lining up, facing the cameras */
  chart: { p: [1005, FLOOR, -380], yaw: Math.PI },
  chartHome: { p: [1420, FLOOR, 210], yaw: 0 },
} as const satisfies Record<string, Spot>;

// ------------------------------------------------------------------ signals

export const CAMS = ['cam1', 'cam2', 'cam3', 'cam4'] as const;
export type CamId = (typeof CAMS)[number];
/** Distance behind the calibrated mark, in cm. CAM 4 stays on its crane. */
export interface PedestalMove { cam: Exclude<CamId, 'cam4'>; cm: number; caught: boolean; /** Intercom release progress (0–1) */ release?: number }
/** What each studio camera is there for: place, what it frames, focal length on a 2/3 inch chip (9.59 mm wide). */
export const SHOTS = {
  /** both of them, from the middle */
  cam1: { at: [1010, 58, 70], to: [1020, 22, -430], mm: 17, frame: 'two' },
  /** close on the presenter, from the guest's side */
  cam2: { at: [1235, 52, 20], to: [950, 45, -430], mm: 62, frame: 'presenter' },
  /** close on the guest, from the presenter's side */
  cam3: { at: [790, 52, 20], to: [1090, 49, -430], mm: 54, frame: 'guest' },
  /** the whole studio from above, on a crane */
  cam4: { at: [640, 240, 120], to: [1040, 40, -470], mm: 7.5, frame: 'wide' },
} as const satisfies Record<CamId, { at: V3; to: V3; mm: number; frame: 'two' | 'presenter' | 'guest' | 'wide' }>;
/** Where the cable of a camera is plugged in; the one of the crane lies at the foot of its counterweight. */
export const plugOf = (cam: CamId): V3 => { const [x, , z] = SHOTS[cam].at; return [x, 40, z + (cam === 'cam4' ? 250 : 30)]; };
export const CHIP_W = 9.59;
/** Vertical angle of view in degrees of a 16 : 9 picture. */
export const viewAngle = (mm: number) => (2 * Math.atan((CHIP_W * 9) / 16 / 2 / mm) * 180) / Math.PI;
/** Everything that is a picture of its own. line1 = filmed scene from outside, line2 = concert hall. */
export const SOURCES = [...CAMS, 'line1', 'line2', 'gfx', 'bars', 'black', 'lyrics', 'studioBg'] as const;
export type SourceId = (typeof SOURCES)[number];
/** What the vision mixer puts out. `clean` = programme without the captions. */
export const BUSES = ['pgm', 'pvw', 'clean', 'aux'] as const;
export type BusId = (typeof BUSES)[number];
/** Inputs of the router, in the order of its keys. */
export const INPUTS = ['cam1', 'cam2', 'cam3', 'cam4', 'line1', 'line2', 'gfx', 'bars', 'pgm', 'pvw', 'clean', 'aux', 'split', 'lyrics', 'studioBg'] as const;
/** `split` = wipe between the two cameras that are being matched (Signals.split). */
export type InputId = (typeof INPUTS)[number];
/** Outputs of the router. `scope` feeds LZ Scopes on the laptop, `tx` is the line to the transmitter. */
export const OUTPUTS = ['scope', 'monitor', 'floor', 'led', 'rec', 'tx'] as const;
export type OutputId = (typeof OUTPUTS)[number];

/** A studio camera with its control unit. The picture is worked out as in camera.ts. */
export interface Ccu {
  controls: Controls;
  /** how far its paint is off, and the colour filters of its make */
  bias: Bias; make: CameraId;
  /** lens cap on / cable pulled: no picture */
  cap: boolean; dead: boolean;
}

/** Mixer with one mix effect, one key in it and one downstream key. devices/mixer.ts owns the rules. */
export interface MixerState {
  pgm: SourceId; pvw: SourceId; aux: SourceId;
  /** the transition that comes next, its rate in frames (25 per second) */
  style: 'mix' | 'wipe' | 'dip'; rate: number;
  /** what the next transition takes along: background and/or key 1 */
  next: { bg: boolean; key: boolean };
  /** T-bar 0 … 1 and whether AUTO moves it */
  pos: number; auto: boolean;
  /** key 1 = lower third (gfx), keyed downstream key = station logo */
  key: boolean; keyPos: number; dsk: boolean; dskPos: number;
  /** fade to black: 0 = picture, 1 = black, and where it is going */
  ftb: number; ftbOn: boolean;
}
/** Router: what every output gets. `ask` = output and input chosen on the panel but not taken yet. devices/router.ts owns the rules. */
export interface RouterState { out: Record<OutputId, InputId>; locked: Partial<Record<OutputId, boolean>>; ask: { out: OutputId; in: InputId | null }; names: Partial<Record<InputId, string>> }

export type Lamp = 'air' | 'preview' | 'off';

/** The studio as the missions set it. */
export interface StudioState {
  /** light on the set: the key light and, through the window of the set, the daylight */
  light: Light; daylight: number;
  /** a light that has failed: 0 = off, 1 = full */
  lamps: { key: number; fill: number; back: number };
  /** where the chart is: at home, on its mark, or carried by the player */
  chart: 'home' | 'mark' | 'carried';
  pattern?: 'colour' | 'grey' | 'steps';
  /** Board left in the shot while bringing its replacement. */
  mounted?: 'colour' | 'grey' | 'steps';
  /** what happens on the set: nobody, lining up, interview, applause at the end */
  act: 'empty' | 'lineup' | 'talk' | 'end';
  /** seconds since the act began (stands still in the pause) */
  t: number;
  /** programme is on air: red lamps, the crew works */
  air: boolean;
}

/** All of it: one plain object. Parts read it every frame; only the owners named above change their part. */
export interface GameState {
  ccu: Record<CamId, Ccu>;
  /** camera whose panel the player has in hand (keys, head-up display) */
  hand: CamId;
  mixer: MixerState; router: RouterState; studio: StudioState;
  /** the comparison picture: left camera, right camera, place of the line 0 … 1 */
  split: { a: CamId; b: CamId; at: number };
  /** where a camera looks: into the studio next door, or outside at the concert or a filmed scene */
  view: Record<CamId, 'studio' | 'concert' | 'film'>;
}
/** The one place where the state lives. `changed` tells the others (sound, head-up display) what was touched. */
export interface Store { s: GameState; changed(what: 'ccu' | 'mixer' | 'router' | 'studio' | 'hand' | 'split', detail?: string): void }

// ------------------------------------------------------------------ parts

/** Something the player can touch: device, laptop, chart, door. */
export interface Hit { part: Touchable; key: string; dist: number }
export interface Touchable {
  readonly id: string;
  readonly root: Object3D;
  /** station the player goes to when they use it from further away */
  readonly station?: StationId;
  /** nearest touchable thing on the ray, or null */
  pick(ray: Raycaster): Hit | null;
  /** short text for the crosshair, e.g. "CAM 2 · Iris F 5.6"; empty = nothing to say */
  label(key: string): string;
  /** what a hand can do with it */
  kind(key: string): 'press' | 'turn' | 'slide' | 'use';
  down(key: string): void;
  /** movement of the pointer in CSS pixels since the last call, y down */
  drag(key: string, dx: number, dy: number): void;
  up(key: string): void;
  /** steps of the wheel or of the gamepad cross, positive = more */
  step(key: string, n: number): void;
  hover(key: string | null): void;
}

/** A part that lives in the building. `update` gets seconds since the last frame, at most 0.1. */
export interface Part {
  readonly root: Group;
  readonly blocks: readonly Block[];
  readonly touch: readonly Touchable[];
  update(dt: number, s: Readonly<GameState>): void;
  dispose(): void;
}

/** three.js layers. Each production sees just its own stage. The player can see both. */
export const LAYER = { world: 0, studio: 1, hall: 3, /** seen by the studio cameras but not by the player and the other way round */ playerOnly: 2 } as const;

/** Studio camera: where it stands and what it frames, set by the studio, read by the feeds. */
export interface StudioCam {
  id: CamId;
  camera: Camera;
  /** Only while the player operates this physical head. Angles in radians, zoom in mm, focus in cm. */
  manual?: { pan: number; tilt: number; mm: number; focus: number };
  /** focal length in mm and distance in cm of what is in focus, now */ lens: { mm: number; focus: number; /** Optional crew focus fault, rendered with a simple blur in software-only view. */ trainingFocusFault?: boolean };
}

/** Rectangle in a picture, as fractions, x0 y0 x1 y1 from the top left corner. */
export type Rect = readonly [number, number, number, number];
/** Areas that can be measured in the picture of a camera; null = not in the picture. */
export type AreaId = 'white' | 'grey' | 'black' | 'card' | 'skin' | 'window';

export interface StudioPart extends Part {
  readonly cams: Record<CamId, StudioCam>;
  /** measuring areas of a camera, projected for the current frame */
  area(cam: CamId, id: AreaId): Rect | null;
  /** screens whose texture comes from the feeds */
  readonly screens: Partial<Record<ScreenName, Object3D>>;
}
export interface RegiePart extends Part {
  readonly screens: Partial<Record<ScreenName, Object3D>>;
}

export const FEED_W = 960, FEED_H = 540;
export interface Feeds {
  /** draws what is needed in this frame; `seen` = pictures that somebody looks at (the others at a lower rate) */
  update(now: number, s: Readonly<GameState>, seen: ReadonlySet<SourceId | BusId | InputId>): void;
  /** picture as a texture, ready for a MeshBasicMaterial with toneMapped = false */
  texture(id: SourceId | BusId | InputId | 'multi1' | 'multi2'): Texture;
  /** what the router sends to LZ Scopes: exact 8 bit R′G′B′A, full range, rows from the top; the receiver may keep the buffer */
  onScope: ((rgba: ArrayBuffer, w: number, h: number) => void) | null;
  /** latest picture of a camera for judging, RGBA, `w` × `h`; null until there is one */
  pixels(cam: CamId): { data: Uint8ClampedArray; w: number; h: number } | null;
  /** Ask for pixels of these cameras in the coming frames. */
  watch(cams: readonly CamId[]): void;
  dispose(): void;
}
/** A filmed scene: linear light, 1 = diffuse white. Drawn into the feeds like a camera picture. */
export interface Footage { readonly id: string; readonly texture: Texture; readonly range: number; readonly gamma: number; readonly credit: string; update(now: number): void; play(on: boolean): void; dispose(): void }

export const ROLES = ['playerF', 'playerM', 'director', 'sound', 'presenter', 'guest', 'floorManager', 'operator1', 'operator2', 'operator3'] as const;
export type RoleId = (typeof ROLES)[number];
export type Pose = 'stand' | 'sit' | 'walk' | 'run' | 'talk' | 'talkSit' | 'listenSit' | 'operate' | 'carry' | 'crouch' | 'clap' | 'point' | 'wave';
export interface Person {
  readonly root: Group;
  /** height of the eyes above the feet, standing */
  readonly eyes: number;
  /** cross-fades to a pose; signed walking speed in cm/s allows an operator to step backwards */
  pose(p: Pose, speed?: number): void;
  /** turns head and eyes to a point in the world, null = straight on */
  lookAt(p: V3 | null): void;
  /** moves the lips */
  speaking(on: boolean): void;
  /** a hand goes to a point in the world (a key, a pan bar), null = back to the pose */
  reach(side: 'l' | 'r', p: V3 | null): void;
  layers(mask: number): void;
  /** world-space joint from the animated pose */
  joint(n: 'handL' | 'handR' | 'head' | 'footL' | 'footR', out: Vector3): Vector3;
  /** without head: for the view out of the own eyes */
  headless(on: boolean): void;
  readonly headHidden: boolean;
  update(dt: number): void;
  dispose(): void;
}
export interface People { spawn(role: RoleId): Person; dispose(): void }

export interface LaptopPart extends Part {
  /** DOM layer with the real LZ Scopes; it lies below the transparent canvas, the screen is a hole in it */
  readonly layer: HTMLElement;
  /** puts the layer into the perspective of the player's camera; call after the camera is set */
  place(camera: Camera, width: number, height: number): void;
  /** true = the pointer works in LZ Scopes (the player sits at the laptop) */
  focus(on: boolean, takeKeyboard?: boolean): void;
  /** Controller shortcut changes a visible measurement pane on the real scopes display. */
  measure(scope: LaptopMeasureScope): void;
  /** which scopes a mission opens and which part of the picture they measure */
  guide(p: LaptopGuide | null): void;
  preset(p: { scopes: readonly ('waveform' | 'parade' | 'vectorscope' | 'falsecolor' | 'histogram')[]; area?: Rect | null }): void;
  readonly state: 'loading' | 'ready' | 'failed';
  /** a new picture for LZ Scopes; dropped while the one before is still being taken over */
  feed(rgba: ArrayBuffer, w: number, h: number, name: string): void;
  /** the player pressed Escape in LZ Scopes and wants to get up */
  onLeave: (() => void) | null;
}

// ------------------------------------------------------------------ missions

export interface MissionCard { id: string; no: number; title: string; /** two or three sentences */ brief: string; minutes: number; stars: 0 | 1 | 2 | 3; locked: boolean }
export interface Objective { id: string; text: string; done: boolean; /** 0 … 1 */ progress: number; /** where to go for it: the marker in the room */ where: StationId | V3 | null; /** measured value beside the wanted one */ detail?: string }
export type Speaker = 'director' | 'sound' | 'floorManager' | 'presenter' | 'operator' | 'you';
export type MissionEvent =
  | { kind: 'say'; who: Speaker; text: string; urgent?: boolean }
  | { kind: 'step'; id: string }
  | { kind: 'preset'; scopes: readonly ('waveform' | 'parade' | 'vectorscope' | 'falsecolor' | 'histogram')[]; area: AreaId | null; cam: CamId }
  | { kind: 'end'; won: boolean; stars: 0 | 1 | 2 | 3; score: number; rows: readonly { text: string; value: string; ok: boolean }[]; /** what to remember */ learn: string };
/** What a mission sees in every frame. */
export interface MissionView {
  dt: number;
  s: Readonly<GameState>;
  player: { p: V3; room: RoomId; station: StationId | null; together?: boolean; walking: boolean };
  /** levels of an area in the picture of a camera, R′G′B′ in percent; null = not visible or no picture yet */
  level(cam: CamId, area: AreaId): { r: number; g: number; b: number; y: number } | null;
  /** share of the picture with a channel at 100 % or more, 0 … 1 */
  clipped(cam: CamId): number | null;
}
export interface MissionReview { ok: boolean; message: string }
export interface MissionRun {
  readonly id: string;
  /** Explicit mixer CUT after the two buses swapped, including between render ticks. */
  cut?(m: MixerState): void;
  objectives(): readonly Objective[];
  tick(v: MissionView): readonly MissionEvent[];
  /** next hint; costs a star from the second one on; null = there is none left */
  hint(): string | null;
  /** Inspect the same measured conditions as automatic scoring, without advancing or resetting. */
  review(): MissionReview;
  /** seconds left on air, null = no clock */
  clock(): number | null;
  /** how good the show looks to the audience, 0 … 1, null = not on air */
  audience(): number | null;
}
