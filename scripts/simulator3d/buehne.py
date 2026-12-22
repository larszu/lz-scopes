# Concert stage of the simulator, exercise "Followspot": one panorama of the stage with its own light and
# the poses of the artist, each pose lit from five directions with white light. src/simulator/stage.ts mixes
# them: light adds up linearly, so the lamps of LAMPS below decide what the picture looks like.
#   blender -b Lichtstudio.blend -P buehne.py -- <out dir> stage [samples] [percent]    stage.exr, spot.exr, depth.exr
#   blender -b --factory-startup -P buehne.py -- <out dir> dress <bundle.blend>         dress.npz: body, shirt and jacket for every pose (cloth simulation)
#   blender -b Lichtstudio.blend -P buehne.py -- <out dir> poses [samples] [from] [to]  pose-NN.exr
#   blender -b -P buehne.py -- <out dir> pack <asset dir>                               stage*.webp, stage.json (needs cwebp)
#   blender -b -P buehne.py -- <out dir> table <asset dir>                              only the lamps in stage.json
# Pictures: 8 bit, value = (linear / RANGE) ^ (1 / GAMMA), as in studio.py. The head is the CC0 model of the
# portrait set. The body under the clothes, the hands and the teeth come from the CC0 bundle "Human Base Meshes
# 1.4.1" of Blender Studio (download.blender.org/demo/asset-bundles/human-base-meshes). Everything else is built here. Lengths in the table: metres, x to the right as seen from the
# audience, y away from the audience, z up, floor = 0. In the scene: centimetres.
import bpy as b, bmesh, glob, json, math, os, struct, subprocess, sys, time
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
import numpy as np

args = sys.argv[sys.argv.index('--') + 1:]
OUT = os.path.abspath(args[0]); MODE = args[1]; num = lambda i, d: int(args[i]) if len(args) > i else d
os.makedirs(OUT, exist_ok=True)
RANGE, GAMMA = 2.0, 2.4

# ------------------------------------------------------------------ the rig
# level: light on a white surface facing the lamp at its aim, 1 = the nominal white of the camera.
# beam / field: full angle in degrees at half and at a tenth of the level.
WARM, COOL, BLUE, MAGENTA, AMBER = (1.12, .985, .78), (.92, 1.0, 1.16), (.12, .3, 1.5), (1.25, .16, .95), (1.5, .62, .12)
def lamp(id, use, pos, aim, colour, level, beam, field, kind='par'): return dict(id=id, use=use, kind=kind, pos=pos, aim=aim, colour=colour, level=level, beam=beam, field=field)
LAMPS = [
    # front truss: unevenly focused, F4 has failed, warm on the left and cool on the right
    lamp('F1', 'front', (-5, -6, 6.5), (-3.1, 0, 1.6), WARM, .64, 13, 44),
    lamp('F2', 'front', (-3, -6, 6.5), (-1.5, 0, 1.6), WARM, .68, 13, 44),
    lamp('F3', 'front', (-1, -6, 6.5), (-.3, 0, 1.6), WARM, .6, 13, 44),
    lamp('F4', 'front', (1, -6, 6.5), (1.1, 0, 1.6), COOL, 0, 13, 44),
    lamp('F5', 'front', (3, -6, 6.5), (2.7, 0, 1.6), COOL, .54, 13, 44),
    lamp('F6', 'front', (5, -6, 6.5), (3.6, 0, 1.6), COOL, .6, 13, 44),
    # back truss high up: coloured rim light
    lamp('B1', 'back', (-4, 4.6, 5.2), (-2, 0, 1.5), MAGENTA, .55, 24, 42),
    lamp('B2', 'back', (-1.4, 4.6, 5.2), (-.6, 0, 1.5), BLUE, .75, 24, 42),
    lamp('B3', 'back', (1.4, 4.6, 5.2), (.6, 0, 1.5), BLUE, .75, 24, 42),
    lamp('B4', 'back', (4, 4.6, 5.2), (2, 0, 1.5), MAGENTA, .55, 24, 42),
    # effect lamps in the picture: low truss behind the riser and the two towers
    *[lamp(f'E{i + 1}', 'effect', (x, 4.4, 2.28), (x * 1.25, -7, 5.4 + (i % 2) * 1.6), AMBER if i % 2 else BLUE, 1.6, 9, 16) for i, x in enumerate((-4.6, -3.3, -2, -.7, .7, 2, 3.3, 4.6))],
    *[lamp(f'T{i + 1}', 'effect', (x, 3.1, z), (x * -.2, -2, z + 2.2), MAGENTA, 1.3, 10, 18) for i, (x, z) in enumerate(((-6, 1.35), (-6, 2.1), (6, 1.35), (6, 2.1)))],
    # followspot on a low platform at the back of the hall, so that its circle meets the curtain within the
    # picture; it follows the person, `aim` is where it starts
    lamp('S1', 'followspot', (1.5, -20, 2.1), (-1.2, 0, 1.45), (.95, 1.0, 1.09), .6, 2.9, 4.4, 'spot'),
]
CAMERA = dict(pos=(0, -6.5, .75), centre=1.395, height=.85)            # height of the picture at the person
SPRITE = dict(w=336, h=360)                           # one light of one pose, pixels of the 640 × 360 picture
PPM = 360 / CAMERA['height']                                          # pixels per metre at the person
PXDEG = PPM * 6.5 * math.radians(1)
PANO = dict(w=2720, h=360); PANO['deg'] = PANO['w'] / PXDEG
# directions the person is lit from: azimuth (0 = from the camera, + = from the right) and elevation
BASES = [('left', -40, 36), ('right', 40, 36), ('spot', 4, 5), ('backL', -155, 40), ('backR', 155, 40)]

# Poses: idle loop, walk to the right and to the left (one cycle = two steps), turns in between. The clothes are
# simulated once for idle, walk and turn; both directions wear the same, only turned the other way.
IDLE, WALK, TURN, YAW = 12, 12, 3, 38
SING = dict(idle=(.3, .7, .95, .55, .15, .5, .85, .6, .2, 0, .1, .4), walk=(.3, .75, .9, .5, .1, .45, .8, .6, .15, 0, .25, .55))   # how far the mouth is open
def poses():
    """state: number in dress.npz; yaw: direction of the body; head, nod, tilt: of the head against the chest; degrees"""
    tau, p = 2 * math.pi, []
    for i in range(IDLE):
        f = i / IDLE * tau; p.append(dict(state=i, yaw=0, head=5 * math.sin(f + .6), nod=1.2 * math.sin(2 * f) - 2.5 * SING['idle'][i], tilt=-1.2 * math.sin(f), mouth=SING['idle'][i], lid=float(i == 9)))
    def walk(i, s): f = i / WALK * tau; return dict(state=IDLE + i, yaw=s * YAW, head=-s * 15 - 3 * math.sin(f), nod=1.2 * math.sin(2 * f) - 2.5 * SING['walk'][i], tilt=-1.2 * math.sin(f), mouth=SING['walk'][i], lid=float(i == 9))
    for s in (1, -1): p += [walk(i, s) for i in range(WALK)]
    for s in (1, -1):
        a, c = p[0], walk(0, s)
        for i in range(TURN):
            t = (i + 1) / (TURN + 1); p.append({**{k: a[k] + (c[k] - a[k]) * t for k in a}, 'state': IDLE + WALK + i})
    return p
POSES = poses()
CLIPS = dict(idle=[0, IDLE], right=[IDLE, WALK], left=[IDLE + WALK, WALK], turnRight=[IDLE + 2 * WALK, TURN], turnLeft=[IDLE + 2 * WALK + TURN, TURN])
def neighbours():
    """pairs of poses that are shown together"""
    out = []
    for at, n in (CLIPS['idle'], CLIPS['right'], CLIPS['left']): out += [(at + i, at + (i + 1) % n) for i in range(n)]
    for turn, walk in (('turnRight', 'right'), ('turnLeft', 'left')): q = [0, *range(CLIPS[turn][0], CLIPS[turn][0] + TURN), CLIPS[walk][0]]; out += list(zip(q, q[1:]))
    return out
# the body of the bundle in the frame of the figure: centimetres, z = 0 at the lower edge of the head model
BODY_AT, CHIN = (0, 5, -143), 148.5

# ------------------------------------------------------------------ helpers
sc = b.context.scene; sc.frame_set(39)
p = b.context.preferences.addons['cycles'].preferences
for kind in ('METAL', 'OPTIX', 'CUDA'):
    try: p.compute_device_type = kind
    except TypeError: continue
    p.get_devices()
    for d in p.devices: d.use = d.type == kind
    sc.cycles.device = 'GPU'; break

def material(name, col, rough=.6, emit=0, metal=0, spec=.3):
    a = b.data.materials.new(name); a.use_nodes = True; s = a.node_tree.nodes['Principled BSDF']
    s.inputs['Base Color'].default_value = (*col, 1); s.inputs['Roughness'].default_value = rough; s.inputs['Metallic'].default_value = metal; s.inputs['Specular IOR Level'].default_value = spec
    if emit: s.inputs['Emission Color'].default_value = (*col, 1); s.inputs['Emission Strength'].default_value = emit
    return a
def link(o, mat=None):
    if o.name not in sc.collection.objects: sc.collection.objects.link(o)
    if mat: o.data.materials.append(mat)
    return o
def mesh(name, v, f, mat, smooth=True):
    m = b.data.meshes.new(name); m.from_pydata(v, [], f); m.update()
    if smooth: m.polygons.foreach_set('use_smooth', [True] * len(m.polygons))
    return link(b.data.objects.new(name, m), mat)
def box(x, y, z, w, d, h, mat, bevel=.8):
    b.ops.mesh.primitive_cube_add(size=1, location=(x, y, z)); o = b.context.object; o.scale = (w, d, h); b.ops.object.transform_apply(location=False, rotation=False)
    if bevel: f = o.modifiers.new('Radius', 'BEVEL'); f.width = bevel; f.segments = 2
    o.data.materials.append(mat); return o
def tube(p0, p1, r, mat, r2=None, n=16):
    p0, p1 = Vector(p0), Vector(p1); d = p1 - p0
    b.ops.mesh.primitive_cone_add(vertices=n, radius1=r, radius2=r if r2 is None else r2, depth=d.length, location=(p0 + p1) / 2); o = b.context.object
    o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = d.to_track_quat('Z', 'Y'); o.data.polygons.foreach_set('use_smooth', [len(f.vertices) == 4 for f in o.data.polygons]); o.data.materials.append(mat); return o
def camera(pano, w, h, ss=1):
    c = b.data.objects.new('Bühnenkamera', b.data.cameras.new('Bühnenkamera')); link(c); sc.camera = c; d = c.data
    d.clip_start, d.clip_end = 5, 20000
    pos = Vector(CAMERA['pos']) * 100; c.location = pos; pitch = math.atan2(CAMERA['centre'] - CAMERA['pos'][2], -CAMERA['pos'][1])
    if pano:
        c.rotation_euler = (math.pi / 2, 0, 0); half = math.radians(PANO['deg'] / 2); hv = half * h / w
        d.type = 'PANO'; d.panorama_type = 'EQUIRECTANGULAR'; d.longitude_min, d.longitude_max, d.latitude_min, d.latitude_max = -half, half, pitch - hv, pitch + hv
        d.dof.use_dof = True; d.dof.focus_distance = 640; d.dof.aperture_fstop = .011
    else:
        c.rotation_euler = (math.pi / 2 + pitch, 0, 0); d.lens = d.sensor_width / 2 / math.tan(math.radians(w / PXDEG / 2)); d.dof.use_dof = False
    sc.render.resolution_x, sc.render.resolution_y = w * ss, h * ss
def load(path):
    im = b.data.images.load(path, check_existing=False); w, h = im.size; a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); b.data.images.remove(im); return a.reshape(h, w, 4)[::-1]
def save(name, a):
    h, w = a.shape[:2]; im = b.data.images.new('out', w, h, alpha=False); im.colorspace_settings.name = 'sRGB'
    px = np.ones((h, w, 4), np.float32); px[:, :, :3] = (np.clip(a / RANGE, 0, 1) ** (1 / GAMMA))[::-1]
    im.pixels.foreach_set(px.ravel()); im.filepath_raw = os.path.join(OUT, name); im.file_format = 'PNG'; im.save(); b.data.images.remove(im)
def shrink(a, n): h, w = a.shape[:2]; return a.reshape(h // n, n, w // n, n, -1).mean((1, 3))
def aim(o, at): o.rotation_euler = (Vector(at) - o.location).to_track_quat('-Z', 'Y').to_euler()

# ------------------------------------------------------------------ files for the browser
def table():
    r = lambda v: [round(x, 3) for x in v]
    return dict(unit='m', axes='x right, y away from the audience, z up', camera={**CAMERA, 'pos': r(CAMERA['pos'])}, pano={k: round(v, 4) for k, v in PANO.items()}, pxPerMetre=round(PPM, 3),
                bases=[dict(id=n, azimuth=a, elevation=e) for n, a, e in BASES], clips=CLIPS, lamps=[{**l, 'pos': r(l['pos']), 'aim': r(l['aim'])} for l in LAMPS])
def write(d, path):
    flat = lambda v: json.dumps(v, separators=(', ', ': '), ensure_ascii=False)
    open(path, 'w').write('{\n' + ',\n'.join(f'  {flat(k)}: ' + ('[\n' + ',\n'.join('    ' + flat(x) for x in v) + '\n  ]' if isinstance(v, list) and v and isinstance(v[0], (dict, list)) else flat(v)) for k, v in d.items()) + '\n}\n')
def webp(name, a, dst, q):
    save(name + '.png', a); subprocess.run(['cwebp', '-quiet', '-m', '6', '-q', str(q), '-sharp_yuv', os.path.join(OUT, name + '.png'), '-o', os.path.join(dst, name + '.webp')], check=True)
    im = b.data.images.load(os.path.join(dst, name + '.webp'), check_existing=False); im.colorspace_settings.name = 'Non-Color'; w, h = im.size; x = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(x); b.data.images.remove(im)
    return RANGE * x.reshape(h, w, 4)[::-1, :, :3] ** GAMMA            # what the browser will see
def flow(points, x, y):
    """How the picture moves from each pose to its neighbour, half pixels in a grid over the sprite: mean way of the points that are seen."""
    G = 28; w, h = math.ceil(SPRITE['w'] / G) + 1, math.ceil(SPRITE['h'] / G) + 1; gx, gy = np.meshgrid(np.arange(w) * G, np.arange(h) * G); pairs = {}
    def seen(q):
        c = np.floor(q[:, :2] / 6).astype(int); c = np.clip(c, -9, 99); c = (c[:, 0] + 9) * 200 + c[:, 1] + 9; near = np.full(40000, 1e9); np.minimum.at(near, c, q[:, 2]); return q[:, 2] < near[c] + 4
    for a, e in neighbours():
        p, q = points[a][2:], points[e][2:]; ok = seen(p) & seen(q); mid, way = (p + q)[ok, :2] / 2, (q - p)[ok, :2]
        d2 = (gx.ravel()[:, None] - mid[:, 0]) ** 2 + (gy.ravel()[:, None] - mid[:, 1]) ** 2; k = np.exp(-d2 / 2 / 13 ** 2) + 1e-4 * np.exp(-d2 / 2 / 40 ** 2) + 1e-7 / (1 + d2) ** 2
        pairs[f'{a}-{e}'] = np.round(2 * (k @ way) / k.sum(1, keepdims=True)).astype(int).ravel().tolist()
    return dict(step=G, w=w, h=h, x=x, y=y, pairs=pairs)
def pack(dst):
    import OpenImageIO as oiio
    W, H, PER = SPRITE['w'], SPRITE['h'], 6; exr = lambda n: load(os.path.join(OUT, n + '.exr'))[:, :, :3]; soft = lambda a, k=.8: np.where(a > k, k + .7 * (1 - np.exp(-np.maximum(a - k, 0) / .7)), a)
    webp('stage', soft(exr('stage')), dst, 96)
    # what the followspot meets: the loss of light on the way is taken out again, stage.ts puts it in for every place of the lamp
    y = exr('depth')[:, :, 0] * 10; l = LAMPS[-1]; lon = (np.arange(PANO['w']) - PANO['w'] / 2) / (PPM * 6.5); at = np.stack([CAMERA['pos'][0] + np.tan(lon) * (y - CAMERA['pos'][1]), y], 2) - l['pos'][:2]; far = ((at ** 2).sum(2) + 1) / ((l['pos'][1]) ** 2 + 1)
    spot = np.concatenate([soft(exr('spot') * far[:, :, None], .9), np.zeros((H // 2, PANO['w'], 3), np.float32)]); spot[H:, :PANO['w'] // 2] = (RANGE * np.clip(shrink(y[:, :, None], 2) / 7, 0, 1) ** GAMMA)
    webp('stage-spot', spot, dst, 88)
    points = [np.load(os.path.join(OUT, f'points-{i:02d}.npy')) for i in range(len(POSES))]; P = []
    for i in range(len(POSES)):
        f = oiio.ImageInput.open(os.path.join(OUT, f'pose-{i:02d}.exr')); L, k = {}, 0
        while f.seek_subimage(k, 0): L[f.spec().channelnames[0].split('.')[1]] = shrink(np.array(f.read_image(k, 0, 0, f.spec().nchannels, 'float')), 2); k += 1
        P.append([L['Combined_' + n][:, :, :3] for n, _, _ in BASES] + [np.repeat(L['Combined'][:, :, 3:4], 3, 2) * RANGE])
    seen = np.max([p[5][:, :, 0] for p in P], 0) > .01; ys, xs = np.where(seen); x0, x1, y0 = int(xs.min()), int(xs.max()) + 1, int(ys.min()); w, h = x1 - x0, H - y0
    skin, face, files = [], [], 0
    for s in range(0, len(P), PER):
        g = P[s:s + PER]; sheet = np.zeros((h * PER, w * 6, 3), np.float32)
        for r, p in enumerate(g):
            for c, t in enumerate(p): sheet[r * h:(r + 1) * h, c * w:(c + 1) * w] = t[y0:, x0:x1]
        back = webp(f'stage-poses-{files}', sheet, dst, 88); files += 1
        for r in range(len(g)):
            (lx, ly, _), (rx, ry, _) = points[s + r][:2]; q = [float(v) for v in (lx, (ly + ry) / 2 - 7, rx, (ly + ry) / 2 + 8)]; face.append([round(v, 1) for v in q])
            X0, Y0, X1, Y1 = math.ceil(q[0]) - x0, math.ceil(q[1]) - y0, math.floor(q[2]) - x0, math.floor(q[3]) - y0
            skin.append([[round(float(v), 4) for v in (back[r * h + Y0:r * h + Y1, c * w + X0:c * w + X1] ** .7).mean((0, 1)) ** (1 / .7)] for c in range(5)])  # what is measured is the mean of the signal of all lights together; the means of the single lights add up to it best with this exponent (within 0.07 stops)
    write({**table(), 'sprite': dict(x=x0 - W // 2, y=y0, w=w, h=h, perFile=PER, count=len(P)), 'face': [[round(q[0] - W / 2, 1), q[1], round(q[2] - W / 2, 1), q[3]] for q in face], 'skin': skin, 'flow': flow(points, -W // 2, 0)}, os.path.join(dst, 'stage.json'))
if MODE == 'table': f = os.path.join(args[2], 'stage.json'); write({**json.load(open(f)), **table()}, f); sys.exit(0)
if MODE == 'pack': pack(args[2]); sys.exit(0)

HEAD = b.data.objects.get('Noah · Portrait / Grab3D CC0')          # not there when the clothes are made
for o in list(sc.objects):
    if o is not HEAD: b.data.objects.remove(o, do_unlink=True)
if HEAD: HEAD.animation_data_clear(); HEAD.data.shape_keys.animation_data_clear()
world = b.data.worlds.new('Dunkel'); world.use_nodes = True; world.node_tree.nodes['Background'].inputs[0].default_value = (0, 0, 0, 1); sc.world = world
sc.cycles.max_bounces = 5; sc.cycles.diffuse_bounces = 2; sc.cycles.use_adaptive_sampling = False; sc.cycles.sample_clamp_indirect = 4
sc.render.threads_mode = 'FIXED'; sc.render.threads = 3
im = sc.render.image_settings

# ------------------------------------------------------------------ the stage
def stage():
    b.data.objects.remove(HEAD, do_unlink=True)
    black = material('Schwarz', (.022, .022, .024), .45); alu = material('Traverse', (.52, .53, .55), .32, metal=.85); cloth = material('Vorhang', (.6, .6, .62), .95, spec=.1)
    grill = material('Gitter', (.035, .035, .038), .6); chrome = material('Chrom', (.75, .75, .77), .16, metal=1); brass = material('Becken', (.78, .56, .2), .24, metal=1); shell = material('Kessel', (.34, .035, .03), .25); skin = material('Fell', (.45, .44, .41), .6); wood = material('Boden', (.03, .03, .032), .3)
    box(0, 0, -5, 1900, 1500, 10, wood, 0)
    doors = b.data.collections.new('ohne Vorhang')                                                 # barn doors keep the front light off the curtain, only the followspot gets there
    n, x = 900, np.linspace(-1100, 1100, 900); y = 640 + 4 * np.sin(x / 9 + 2.1 * np.sin(x / 93)) + 2 * np.sin(x / 4.7 + 1.3 * np.sin(x / 41))
    curtain = mesh('Vorhang', [(x[i], y[i], z) for z in (0, 700) for i in range(n)], [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)], cloth)
    box(0, 290, 30, 700, 260, 60, black, 1.5); box(0, 159, 56, 700, 2, 5, alu, .4)                # riser
    bars = []
    def truss(p0, p1, up, s=29):                                                                   # four chords and the diagonals; without a shadow from the front light, it would draw waves on the curtain
        p0, p1, up = Vector(p0), Vector(p1), Vector(up); d = (p1 - p0).normalized(); side = d.cross(up).normalized(); L = (p1 - p0).length; k = max(1, round(L / 50))
        c = [side * i * s / 2 + up * j * s / 2 for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        for q in c: bars.append(tube(p0 + q, p1 + q, 2.5, alu, n=12))
        for i in range(k):
            a, e = p0 + d * L * i / k, p0 + d * L * (i + 1) / k
            for j in range(4): u, v = c[j], c[(j + 1) % 4]; bars.append(tube(a + (u if i % 2 else v), e + (v if i % 2 else u), 1, alu, n=8))
    truss((-560, 440, 243), (560, 440, 243), (0, 0, 1))
    for s in (-1, 1): truss((s * 600, 340, 0), (s * 600, 340, 520), (0, 1, 0)); box(s * 600, 340, 1, 90, 90, 2, black)
    for x, w, h in ((-290, 72, 76), (-212, 72, 76), (235, 78, 60), (305, 58, 98)):                 # backline cabinets
        box(x, 330, 60 + h / 2, w, 38, h, black, 2)
        box(x, 310.4, 60 + h / 2 - 5, w - 7, 1, h - 17, grill, .4); box(x, 310.4, 60 + h - 6, w - 7, 1, 7, alu, .3)
        for i in range(5): tube((x - w / 2 + 10 + i * 6, 310, 60 + h - 6), (x - w / 2 + 10 + i * 6, 307.6, 60 + h - 6), 1.4, chrome, n=12)
    def drum(x, y, z, r, h, tilt=0):
        a = Matrix.Rotation(math.radians(tilt), 4, 'X').to_3x3() @ Vector((0, 0, h / 2)); q = Vector((x, y, z))
        tube(q - a, q + a, r, shell, n=48); tube(q + a, q + a * 1.075, r * .97, skin, n=48)
        for t in (-1, 1): tube(q + a * t * .97, q + a * t * 1.06, r * 1.035, chrome, n=48)
    X, Y = 20, 290                                                                                 # drum kit
    drum(X, Y, 88, 28, 40, 90); drum(X - 20, Y + 4, 133, 13, 20, 22); drum(X + 16, Y + 4, 133, 14, 22, 22); drum(X - 48, Y + 40, 118, 18, 15, 5); drum(X + 58, Y + 30, 106, 21, 38, 6)
    for x, y, z, r, t in ((-60, 0, 176, 23, 14), (54, 6, 182, 25, -13), (84, 40, 160, 27, -9), (-84, 40, 143, 18, 3)):
        q = Vector((X + x, Y + y, z)); up = Matrix.Rotation(math.radians(t), 3, 'Y') @ Matrix.Rotation(math.radians(16), 3, 'X') @ Vector((0, 0, 1))
        tube(q, q + up * 1.8, r, brass, r * .16, n=64); tube((q.x, q.y, 60), q + up * 3, 1.1, chrome, n=10)
    mx, my = 30, 75                                                                                # microphone stand
    tube((mx, my, 0), (mx, my, 2.5), 13, black, n=40); tube((mx, my, 2), (mx, my, 136), 1.1, chrome, n=12); tube((mx + 9, my + 9, 131), (mx - 13, my - 14, 147), .85, black, n=12)
    m0, md = Vector((mx - 13, my - 14, 147)), Vector((-.55, -.6, .45)).normalized(); tube(m0 - md * 6, m0 + md * 9, 1.4, black, 2, n=20)
    b.ops.mesh.primitive_uv_sphere_add(radius=2.6, location=m0 + md * 11, segments=24, ring_count=16); b.context.object.data.materials.append(grill)
    for l in LAMPS:                                                                                # lamps
        if l['use'] == 'followspot': continue
        q, a = Vector(l['pos']) * 100, Vector(l['aim']) * 100; d = (a - q).normalized(); dist = (a - q).length
        if l['use'] != 'front':
            glass = material('Linse ' + l['id'], tuple(c / max(l['colour']) for c in l['colour']), .4, 2.6 if l['level'] else 0)
            tube(q - d * 24, q, 9.5, black, 11, n=32); tube(q - d * 27, q - d * 24, 5, black, 9.5, n=32); tube(q, q + d * .6, 9.8, glass, n=32)
            s = d.cross(Vector((0, 0, 1))).normalized(); m = q - d * 15; up = Vector((0, 0, 1)) if l['pos'][2] > 2.2 else Vector((0, 1, 0)); up = (up - d * (up.dot(d) + .7)).normalized() * 15
            for t in (-1, 1): tube(m + s * 12.5 * t, m + s * 12.5 * t + up, .9, black, n=8)
            tube(m + up - s * 12.5, m + up + s * 12.5, .9, black, n=8)
        if not l['level']: continue
        L = b.data.lights.new(l['id'], 'SPOT'); L.energy = 4 * math.pi ** 2 * dist ** 2 * l['level']; L.color = l['colour']; L.spot_size = math.radians(l['field'] * 1.15); L.spot_blend = .8; L.shadow_soft_size = 10 if l['use'] == 'front' else 4
        o = link(b.data.objects.new(l['id'], L)); o.location = q + d * 3; aim(o, a)
        if l['use'] == 'front': o.light_linking.receiver_collection = doors
    b.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 350)); hz = b.context.object; hz.scale = (2000, 1500, 720); hz.name = 'Dunst'          # haze
    m = b.data.materials.new('Dunst'); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); v = t.nodes.new('ShaderNodeVolumeScatter'); v.inputs['Density'].default_value = .00004; v.inputs['Anisotropy'].default_value = .55
    t.links.new(v.outputs[0], t.nodes.new('ShaderNodeOutputMaterial').inputs['Volume']); hz.data.materials.append(m)
    camera(True, PANO['w'], PANO['h']); sc.render.resolution_percentage = num(3, 100); sc.cycles.samples = num(2, 160); sc.cycles.use_denoising = True; sc.cycles.volume_bounces = 0
    sc.cycles.diffuse_bounces = 0                                                                  # the glow of the haze on the curtain would only be blotches, and hide the circle of the followspot
    im.file_format = 'OPEN_EXR'; im.color_depth = '32'; im.color_mode = 'RGB'
    def shot(name):
        t0 = time.time(); f = os.path.join(OUT, name + '.exr'); sc.render.filepath = f; b.ops.render.render(write_still=True); a = load(f)[:, :, :3]
        print('STAGE', name, a.shape, 'PERC', np.percentile(a.mean(2), [1, 50, 90, 99, 99.9]).round(3), 'SEC', round(time.time() - t0)); return a
    for o in bars: o.visible_shadow = False
    for o in sc.objects:
        if o.type == 'MESH' and o is not curtain: doors.objects.link(o)
    if 'spot' not in args: shot('stage')
    for o in bars: o.visible_shadow = True
    # the same view lit only by the followspot, wide open and with level 1: what its circle will meet. No haze, stage.ts adds the beam
    for o in list(sc.objects):
        if o.type == 'LIGHT' or o is hz: b.data.objects.remove(o, do_unlink=True)
    for m in b.data.materials:
        if m.name.startswith('Linse'): m.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = 0
    l = LAMPS[-1]; q, a = Vector(l['pos']) * 100, Vector((0, 0, l['aim'][2])) * 100; dist = (a - q).length
    L = b.data.lights.new('S', 'SPOT'); L.energy = 4 * math.pi ** 2 * dist ** 2; L.spot_size = math.radians(120); L.spot_blend = 0; L.shadow_soft_size = 8; o = link(b.data.objects.new('S', L)); o.location = q; aim(o, a)
    shot('spot')
    # how far away everything is: y in units of 10 m
    m = b.data.materials.new('Tiefe'); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); e = t.nodes.new('ShaderNodeEmission'); g = t.nodes.new('ShaderNodeNewGeometry'); x = t.nodes.new('ShaderNodeSeparateXYZ'); d = t.nodes.new('ShaderNodeMath'); d.operation = 'DIVIDE'; d.inputs[1].default_value = 1000
    t.links.new(g.outputs['Position'], x.inputs[0]); t.links.new(x.outputs['Y'], d.inputs[0]); t.links.new(d.outputs[0], e.inputs['Strength']); t.links.new(e.outputs[0], t.nodes.new('ShaderNodeOutputMaterial').inputs['Surface'])
    b.data.objects.remove(o, do_unlink=True); b.context.view_layer.material_override = m; sc.camera.data.dof.use_dof = False; sc.cycles.samples = 16; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 0
    shot('depth')

# ------------------------------------------------------------------ the clothes
smooth_ = lambda x: (lambda t: t * t * (3 - 2 * t))(np.clip(x, 0, 1))
def dress(bundle):
    """Sews a shirt and an open jacket out of the surface of the CC0 body, lets them fall and moves the body through all poses. Metres."""
    b.ops.wm.read_factory_settings(use_empty=True); sc = b.context.scene; sc.render.threads_mode = 'FIXED'; sc.render.threads = 3; sc.render.fps = FPS = 20
    with b.data.libraries.load(bundle) as (src, d): d.objects = ['GEO-body_male_realistic', 'Jaw - Realistic']
    B, TEETH = d.objects; sc.collection.objects.link(B); B.parent = None; B.matrix_world = Matrix(); m = B.data
    # hands: the fine level of the scan, moved as a whole with the forearm
    mr = B.modifiers[0]; mr.levels = 1; hm = b.data.meshes.new_from_object(B.evaluated_get(b.context.evaluated_depsgraph_get())); hv = np.array([x.co for x in hm.vertices]); hq = np.array([q.vertices[:] for q in hm.polygons]); hq = hq[(hv[hq].mean(1)[:, 2] < .93) & (abs(hv[hq].mean(1)[:, 0]) > .3)]
    use, hq = np.unique(hq, return_inverse=True); extra = dict(hands=hv[use], hands_q=hq.reshape(-1, 4)); B.modifiers.clear(); m = TEETH.data
    extra.update(teeth=np.array([x.co for x in m.vertices]), teeth_q=np.array([(*q.vertices, q.vertices[0])[:4] for q in m.polygons]), teeth_part=np.array([x.value for x in m.attributes['.sculpt_face_set'].data])); m = B.data
    v = np.array([x.co for x in m.vertices]); part = np.array([x.value for x in m.attributes['.sculpt_face_set'].data]); P = [tuple(q.vertices) for q in m.polygons]
    k = np.clip((v[:, 2] - 1.395) / .045, 0, 1); k = k * k * (3 - 2 * k) * (abs(v[:, 0]) < .12); v[:, 0] *= 1 + .06 * k; v[:, 1] = (v[:, 1] + .029) * (1 + .13 * k) - .029   # the neck of the head model is thicker
    near = [[] for _ in v]
    for h in m.edges: i, j = h.vertices; near[i].append(j); near[j].append(i)
    chest = [i for i in np.unique([q for f, n in zip(P, part) if n in (1, 18, 19) for q in f]) if v[i, 2] < 1.36]
    for _ in range(14): v[chest] = .4 * v[chest] + .6 * np.array([v[near[i]].mean(0) for i in chest])                                                  # an ordinary build under the shirt
    m.vertices.foreach_set('co', v.astype(np.float32).ravel()); J = dict(hips=((0, 0, .9), (0, -.02, 1.05)), spine=((0, -.02, 1.05), (0, 0, 1.2)), chest=((0, 0, 1.2), (0, .02, 1.4)), neck=((0, .02, 1.4), (0, -.02, 1.52))); PAR = dict(spine='hips', chest='spine', neck='chest')
    for q, n in ((1, 'L'), (-1, 'R')):
        J.update({'clav' + n: ((q * .03, .01, 1.36), (q * .17, .015, 1.335)), 'arm' + n: ((q * .18, .015, 1.33), (q * .295, 0, 1.094)), 'fore' + n: ((q * .295, 0, 1.094), (q * .372, -.08, .875)), 'hand' + n: ((q * .372, -.08, .875), (q * .41, -.12, .77))})
        PAR.update({'clav' + n: 'chest', 'arm' + n: 'clav' + n, 'fore' + n: 'arm' + n, 'hand' + n: 'fore' + n})
    A = b.data.armatures.new('Skelett'); AO = b.data.objects.new('Skelett', A); sc.collection.objects.link(AO); b.context.view_layer.objects.active = AO; b.ops.object.mode_set(mode='EDIT')
    for n, (h, t) in J.items(): x = A.edit_bones.new(n); x.head = h; x.tail = t
    for n, q in PAR.items(): A.edit_bones[n].parent = A.edit_bones[q]
    b.ops.object.mode_set(mode='OBJECT'); b.ops.object.select_all(action='DESELECT'); B.select_set(True); AO.select_set(True); b.context.view_layer.objects.active = AO; b.ops.object.parent_set(type='ARMATURE_AUTO')
    names = [g.name for g in B.vertex_groups]; W = np.zeros((len(v), len(names)))
    for i, x in enumerate(m.vertices):
        for g in x.groups: W[i, g.group] = g.weight
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9); R = lambda a, axis: Matrix.Rotation(math.radians(a), 3, axis)
    def turn(n, M): pb = AO.pose.bones[n]; K = A.bones[n].matrix_local.to_3x3(); pb.rotation_mode = 'QUATERNION'; pb.rotation_quaternion = (K.inverted() @ M @ K).to_quaternion()
    # The scan holds its arms away from the body. They are taken down first: clothes cut for hanging arms fold less at the chest.
    DOWN = 11
    for q, n in ((1, 'L'), (-1, 'R')): turn('arm' + n, R(q * DOWN, 'Y'))
    b.context.view_layer.update(); keep = {n: np.array(AO.pose.bones['fore' + n].matrix @ A.bones['fore' + n].matrix_local.inverted()) for n in 'LR'}
    for n in 'LR': q = (extra['hands'][:, 0] > 0) == (n == 'L'); extra['hands'][q] = extra['hands'][q] @ keep[n][:3, :3].T + keep[n][:3, 3]
    x = B.evaluated_get(b.context.evaluated_depsgraph_get()).data; q = np.empty(len(v) * 3, np.float32); x.vertices.foreach_get('co', q); v = q.reshape(-1, 3).astype(float); m.vertices.foreach_set('co', q); m.update()
    b.ops.object.mode_set(mode='POSE'); b.ops.pose.armature_apply(); b.ops.object.mode_set(mode='OBJECT'); J = {x.name: (tuple(x.head_local), tuple(x.tail_local)) for x in A.bones}; cen = np.array([v[list(q)].mean(0) for q in P])

    def group(o, name, w):
        g = o.vertex_groups.new(name=name)
        for i in np.nonzero(w > .001)[0]: g.add([int(i)], float(w[i]), 'REPLACE')
    def garment(name, keep, offset, times_, wide, cut=None):
        """copy of a part of the body, moved outwards, smoothed until no muscle is left, divided once"""
        idx = np.where(keep)[0]; used = sorted({q for i in idx for q in P[i]}); to = {q: i for i, q in enumerate(used)}
        me = b.data.meshes.new(name); me.from_pydata(v[used], [], [tuple(to[q] for q in P[i]) for i in idx]); o = b.data.objects.new(name, me); sc.collection.objects.link(o)
        bm = bmesh.new(); bm.from_mesh(me); lay = [bm.verts.layers.float.new('w_' + n) for n in names]; bm.verts.ensure_lookup_table()
        for i, q in enumerate(used):
            for k in np.nonzero(W[q])[0]: bm.verts[i][lay[k]] = W[q, k]
        for _ in range(2):                                                                         # longer than the hips
            low = [h for h in bm.edges if h.is_boundary and all(x.co.z < .9 and abs(x.co.x) < .22 for x in h.verts)]
            for x in [x for x in bmesh.ops.extrude_edge_only(bm, edges=low)['geom'] if isinstance(x, bmesh.types.BMVert)]: x.co.z -= .04
        if cut: cut(bm)
        bm.normal_update()
        for x in bm.verts: x.co += x.normal * offset(x.co)
        def relax(times, f, border):
            for _ in range(times):
                to = {}
                for x in bm.verts:
                    if x.is_boundary and not border: continue
                    near = [h.other_vert(x).co for h in x.link_edges if h.is_boundary or not x.is_boundary]; to[x] = sum(near, Vector()) / len(near)
                for x, c in to.items(): x.co = x.co.lerp(c, f)
        relax(times_, .5, True); bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=1, use_grid_fill=True); relax(2, .6, False)
        for x in bm.verts: k = 1 + wide * float(smooth_((1.27 - x.co.z) / .3)) * (abs(x.co.x) < .2); x.co.x *= k; x.co.y = (x.co.y + .015) * k - .015          # hangs loose below the chest
        bm.verts.index_update(); link_ = [[h.other_vert(x).index for h in x.link_edges] for x in bm.verts]; w = np.array([[x[l] for l in lay] for x in bm.verts]); at = np.array([x.co for x in bm.verts])
        for _ in range(8): w = .5 * w + .5 * np.array([w[q].mean(0) for q in link_])
        k = (smooth_((.14 - abs(at[:, 0])) / .04) * smooth_((at[:, 2] - 1.3) / .06))[:, None]; w = w * (1 - k); w[:, names.index('chest')] += k[:, 0]                # neck and collar go with the chest alone
        bm.to_mesh(me); bm.free(); w /= np.maximum(w.sum(1, keepdims=True), 1e-9)
        for k, n in enumerate(names): group(o, n, w[:, k])
        a = o.modifiers.new('Skelett', 'ARMATURE'); a.object = AO; return o
    torso = np.isin(part, (1, 19, 18)) | ((part == 17) & (abs(cen[:, 0]) < .2) & (cen[:, 2] < 1.5)); upper, lower = {1: part == 21, -1: part == 20}, {1: part == 12, -1: part == 11}
    along = lambda s: (lambda h, t: (cen - h) @ (t - h) / ((t - h) @ (t - h)))(*(np.array(q) for q in J['armL' if s > 0 else 'armR'])); neckline = lambda up: cen[:, 2] < 1.432 + up + .22 * (cen[:, 1] + .02)
    SHIRT = torso & neckline(.025) & (cen[:, 2] > .87); JACKET = torso & neckline(.004) & (cen[:, 2] > .87)
    for q in (1, -1): SHIRT |= upper[q] & (along(q) < .72); JACKET |= upper[q] | (lower[q] & (along(q) < 1.86))

    # movement of the body, seconds and degrees; the arms start away from the body as in the scan and come down
    IDLE_T, WALK_T, TURN_T = 3.4, 2.0, .45; T0 = 1.2; T1 = T0 + .25 * IDLE_T; T2 = T1 + IDLE_T; T3 = T2 + TURN_T; T4 = T3 + WALK_T; END = int(T4 * FPS) + 2
    tau, sin = 2 * math.pi, math.sin; ease = lambda x: (lambda q: q * q * (3 - 2 * q))(min(1, max(0, x))); mix = lambda p, q, t: {k: p[k] + (q[k] - p[k]) * t for k in p}
    def idle(f): f *= tau; return dict(yaw=3 * sin(f), sway=.018 * sin(f), roll=1.6 * sin(f + .3), lean=1.2 + sin(2 * f), z=.004 * sin(2 * f), aL=2 + 2 * sin(f + .5), aR=2 - 3 * sin(f + .9), eL=16 + 4 * sin(f), eR=15 + 6 * sin(f + 1.1), out=0)
    def walk(f): f *= tau; return dict(yaw=5 * sin(f), sway=.012 * sin(f + .4), roll=1.8 * sin(f), lean=3, z=.013 * math.cos(2 * f) - .006, aL=11 * sin(f) + 2, aR=2 - 11 * sin(f), eL=13 + 5 * sin(f), eR=13 - 5 * sin(f), out=0)          # the hands swing below the picture
    REST = dict.fromkeys(idle(0), 0) | dict(out=1)
    def at(t): return mix(REST, idle(max(t, T0) / IDLE_T - T1 / IDLE_T), ease(t / T0)) if t < T1 else idle((t - T1) / IDLE_T) if t < T2 else mix(idle(0), walk(0), (t - T2) / TURN_T) if t < T3 else walk((t - T3) / WALK_T)
    for i in range(1, END + 1):
        q = at((i - 1) / FPS); M = dict(hips=R(-.4 * q['yaw'], 'Z') @ R(-.5 * q['roll'], 'Y'), spine=R(.6 * q['yaw'], 'Z') @ R(.7 * q['roll'], 'Y') @ R(-.5 * q['lean'], 'X'), chest=R(.8 * q['yaw'], 'Z') @ R(.8 * q['roll'], 'Y') @ R(-.5 * q['lean'], 'X'))
        for s, n in ((1, 'L'), (-1, 'R')): M['arm' + n] = R(-q['a' + n], 'X') @ R(s * (5 - 9 * q['out']), 'Y'); M['fore' + n] = R(-q['e' + n], 'X') @ R(s * 4 * (1 - q['out']), 'Y')
        for n, x in M.items(): turn(n, x); AO.pose.bones[n].keyframe_insert('rotation_quaternion', frame=i)
        pb = AO.pose.bones['hips']; pb.location = A.bones['hips'].matrix_local.to_3x3().inverted() @ Vector((q['sway'], 0, q['z'])); pb.keyframe_insert('location', frame=i)

    bm = bmesh.new(); bm.from_mesh(m); bmesh.ops.delete(bm, geom=[x for x in bm.verts if x.co.z > 1.49 or x.co.z < (.8 if abs(x.co.x) > .22 else .88)], context='VERTS'); bm.to_mesh(m); bm.free()
    def obstacle(o, outer, friction): o.modifiers.new('Hindernis', 'COLLISION'); o.collision.thickness_outer = outer; o.collision.thickness_inner = .02; o.collision.cloth_friction = friction
    def cloth(o, pin, loose, shrink, mass, tension, shear, bend, quality, dist, own):
        group(o, 'fest', pin); group(o, 'weit', loose); c = o.modifiers.new('Stoff', 'CLOTH'); q = c.settings; q.quality = quality; q.mass = mass; q.vertex_group_mass = 'fest'; q.vertex_group_shrink = 'weit'; q.shrink_min = 0; q.shrink_max = shrink
        q.tension_stiffness = q.compression_stiffness = tension; q.shear_stiffness = shear; q.bending_stiffness = bend; q.tension_damping = q.compression_damping = 8; q.shear_damping = 5; q.bending_damping = .6; q.air_damping = 1.5
        h = c.collision_settings; h.collision_quality = 3; h.distance_min = dist; h.friction = 5; h.use_self_collision = own; h.self_distance_min = .004; h.self_friction = 2; c.point_cache.frame_start = 1; c.point_cache.frame_end = 2000
    def run(o, name):
        """simulates frame by frame; a finished garment is kept in a file and not calculated again"""
        path = os.path.join(OUT, name + '.npz')
        if not os.path.exists(path):
            fr, M, t0 = [], [], time.time()
            for i in range(1, END + 1):
                sc.frame_set(i); dg = b.context.evaluated_depsgraph_get(); x = o.evaluated_get(dg).data; q = np.empty(len(x.vertices) * 3, np.float32); x.vertices.foreach_get('co', q); fr.append(q.reshape(-1, 3))
                M.append([np.array(p.matrix @ A.bones[p.name].matrix_local.inverted()) for p in AO.evaluated_get(dg).pose.bones])
                if i % 20 == 0: print('DRESS', name, i, '/', END, 'SEC', round(time.time() - t0), flush=True)
            np.savez(path, f=np.array(fr), m=np.array(M), bones=[p.name for p in AO.pose.bones], q=np.array([(*p.vertices, p.vertices[0])[:4] for p in o.data.polygons]), rest=np.array([x.co for x in o.data.vertices]))
        return dict(np.load(path))
    verts = lambda o: np.array([x.co for x in o.data.vertices]); loose = lambda z: np.clip((1.41 - z[:, 2]) / .09, 0, 1)
    def band(o):
        """evens out the neckline and grows a ribbed band out of it"""
        bm = bmesh.new(); bm.from_mesh(o.data); dv = bm.verts.layers.deform.verify(); near = {}
        for h in bm.edges:
            if h.is_boundary and all(abs(x.co.x) < .12 and x.co.z > 1.38 for x in h.verts):
                for x in h.verts: near.setdefault(x, []).append(h.other_vert(x))
        path = [next(iter(near))]; path.append(near[path[0]][0])
        while (q := next(x for x in near[path[-1]] if x is not path[-2])) is not path[0]: path.append(q)
        base = np.array([x.co for x in path]); n = len(path)
        for _ in range(60): base = (np.roll(base, 1, 0) + np.roll(base, -1, 0)) / 4 + base / 2
        for x, c in zip(path, base): x.co = c
        mid = base.mean(0); rows = [path]
        for up, out in ((.0015, .0025), (.009, .0015), (.0165, -.0005), (.018, -.0025), (.015, -.004)):
            d = base - mid; d[:, 2] = 0; d /= np.linalg.norm(d, axis=1)[:, None]; row = [bm.verts.new(c) for c in base + (0, 0, up) + d * out]
            for x, y in zip(row, path):
                for g, w in y[dv].items(): x[dv][g] = w
            for i in range(n): bm.faces.new((rows[-1][i], rows[-1][(i + 1) % n], row[(i + 1) % n], row[i]))
            rows.append(row)
        bm.verts.index_update(); pin = np.zeros(len(bm.verts)); pin[[x.index for row in rows for x in row]] = 1; bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free(); return pin
    obstacle(B, .002, .5); shirt = garment('Hemd', SHIRT, lambda c: .010, 30, .09); pin = band(shirt); z = verts(shirt)
    cloth(shirt, np.maximum(pin, .4 * smooth_((z[:, 2] - 1.40 - .22 * (z[:, 1] + .02)) / .04)), loose(z), -.01, .2, 15, 5, .7, 7, .002, False); S = run(shirt, 'shirt')
    # the finished shirt is the obstacle for the jacket
    path = os.path.join(OUT, 'shirt.pc2'); f = S['f']; open(path, 'wb').write(struct.pack('<12siiffi', b'POINTCACHE2\0', 1, f.shape[1], 1., 1., len(f)) + f.astype('<f4').tobytes())
    shirt.modifiers.clear(); c = shirt.modifiers.new('Ablauf', 'MESH_CACHE'); c.cache_format = 'PC2'; c.filepath = path; c.frame_start = 1; obstacle(shirt, .003, 3)
    def front(bm):
        side = lambda f: f.calc_center_median().x > 0
        bmesh.ops.split_edges(bm, edges=[h for h in bm.edges if len(h.link_faces) == 2 and side(h.link_faces[0]) != side(h.link_faces[1]) and h.verts[0].co.y + h.verts[1].co.y < -.02])
        for x in bm.verts:
            if x.co.y < 0 and abs(x.co.x) < .16: s = 1 if sum(f.calc_center_median().x for f in x.link_faces) > 0 else -1; g = np.interp(x.co.z, (.9, 1.1, 1.25, 1.36, 1.42), (.045, .045, .042, .05, .06)); x.co.x = s * (g + max(0, s * x.co.x) * (1 - g / .16))
    jacket = garment('Jacke', JACKET, lambda c: .017 if abs(c.x) < .17 else .015, 12, .05, front)
    def collar(o):
        """stand and fall of the collar, grown from the edge of the neck; returns how firmly it is held"""
        bm = bmesh.new(); bm.from_mesh(o.data); dv = bm.verts.layers.deform.verify(); near = {}
        for h in bm.edges:
            if h.is_boundary and all(abs(x.co.x) < .135 and x.co.z > 1.375 for x in h.verts) and abs((h.verts[0].co - h.verts[1].co).normalized().z) < .75:
                for x in h.verts: near.setdefault(x, []).append(h.other_vert(x))
        path = [max((x for x, q in near.items() if len(q) == 1), key=lambda x: (-x.co.y, x.co.x))]
        while q := [x for x in near[path[-1]] if x not in path[-2:]]: path.append(q[0])
        base = np.array([x.co for x in path]); n = len(path)
        for _ in range(40): base[1:-1] = (base[:-2] + base[2:]) / 4 + base[1:-1] / 2
        for x, c in zip(path, base): x.co = c
        s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(base, axis=0), axis=1))]; s /= s[-1]; out = base - (0, base[:, 1].mean(), 0); out[:, 2] = 0; out /= np.linalg.norm(out, axis=1)[:, None]
        tip = np.clip(1 - np.minimum(s, 1 - s) / .16, 0, 1); H, F = .034 - .010 * tip, .062 + .016 * tip ** 2; rows = [path]
        for h, d, w in [(.35, 0, 0), (.7, 0, 0), (1, 0, 0), (1, .1, .004), (1, .3, .010), (1, .5, .015), (1, .7, .020), (1, .85, .0245), (1, 1, .029)]:      # height of the stand, way down the fall, distance
            q = base + np.outer(H * h - F * d * .92, (0, 0, 1)) + out * (w - .004 * h + .004 * (d > 0)) + np.stack([np.sign(base[:, 0]) * tip * d * .018, -tip * d * .010, 0 * tip], 1); row = [bm.verts.new(c) for c in q]
            for x, y in zip(row, path):
                for g, w_ in y[dv].items(): x[dv][g] = w_
            for i in range(n - 1): bm.faces.new((rows[-1][i], rows[-1][i + 1], row[i + 1], row[i]))
            rows.append(row)
        bm.verts.index_update(); pin = np.zeros(len(bm.verts))
        for r, row in enumerate(rows): pin[[x.index for x in row]] = 1 if r < 5 else .9
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free(); return pin
    pin = collar(jacket); z = verts(jacket); pin = np.maximum(pin, .6 * smooth_((z[:, 2] - 1.29) / .1) * smooth_((.2 - abs(z[:, 0])) / .06))      # interfacing: yoke and upper front hold their shape
    cloth(jacket, pin, loose(z) * (1 - pin), -.012, .45, 30, 10, 4, 8, .003, True); K = run(jacket, 'jacket')

    # the poses out of the run: loops are closed by spreading what is left between end and start over the first poses
    def pick(a):
        def q(t): t *= FPS; i = min(len(a) - 2, int(t)); return a[i] + (a[i + 1] - a[i]) * (t - i)
        def loop(t, d, n): p = [q(t + d * i / n) for i in range(n)]; rest = q(t + d) - p[0]; return [x + rest * (1 - ease(i / 4)) for i, x in enumerate(p)]
        I, G = loop(T1, IDLE_T, IDLE), loop(T3, WALK_T, WALK); rest = G[0] - q(T3); return np.array(I + G + [q(T2 + TURN_T * (i + 1) / (TURN + 1)) + rest * ease((i + 1) / (TURN + 1)) for i in range(TURN)], np.float32)
    np.savez(os.path.join(OUT, 'dress.npz'), shirt=pick(S['f']), shirt_q=S['q'], shirt_rest=S['rest'], jacket=pick(K['f']), jacket_q=K['q'], jacket_rest=K['rest'], bones=pick(K['m']), names=K['bones'], **extra); print('DRESS done')

# ------------------------------------------------------------------ the artist
def mouth():
    """Cuts the closed lips of the scan along their crease and gives them an inside. Returns the vertices of the head for an opening of the mouth and of the lids, 0 … 1."""
    me = HEAD.data; me.transform(HEAD.matrix_world.copy(), shape_keys=True); HEAD.matrix_world = Matrix(); HALF = 2.5; crease = lambda x: 8.48 - .03 * x * x
    bm = bmesh.new(); bm.from_mesh(me); lid = bm.verts.layers.shape['Lidschluss']; tag = bm.verts.layers.int.new('Lippe'); uv = bm.loops.layers.uv.active
    F = {f for x in bm.verts if abs(x.co.x) < HALF + .35 and x.co.y < -7 and 7 < x.co.z < 9.8 for f in x.link_faces}; E = {h for f in F for h in f.edges}; V = {x for f in F for x in f.verts}
    for x in V: x.co.z -= crease(x.co.x)
    cut = bmesh.ops.bisect_plane(bm, geom=list(V) + list(E) + list(F), dist=1e-4, plane_co=(0, 0, 0), plane_no=(0, 0, 1))['geom_cut']
    for x in V | {x for x in cut if isinstance(x, bmesh.types.BMVert)}: x.co.z += crease(x.co.x)
    rim = [h for h in bmesh.ops.split_edges(bm, edges=[h for h in cut if isinstance(h, bmesh.types.BMEdge) and all(abs(x.co.x) < HALF for x in h.verts)])['edges'] if h.is_boundary]; side = {}
    for h in rim:
        c = h.link_faces[0].calc_center_median()
        for x in h.verts: side.setdefault(x, set()).add(1 if c.z > crease(c.x) else -1)
    for x, q in side.items(): x[tag] = sum(q)                                                      # 1 upper lip, -1 lower lip, 0 corner
    colour = {x: x.link_loops[0][uv].uv.copy() for x in side}; last = {x: x for x in side}
    for dy, dz in ((.18, 0), (.5, .12), (.9, .5)):                                                 # the lips roll inwards
        row = {}
        for x in side: y = bm.verts.new(x.co + Vector((0, dy, dz * x[tag]))); y[tag] = 2 * x[tag]; y[lid] = y.co; row[x] = y
        for h in rim:
            l = h.link_loops[0]; p, q = l.link_loop_next.vert, l.vert; f = bm.faces.new((last[p], last[q], row[q], row[p])); f.smooth = True
            for l, k in zip(f.loops, (p, q, q, p)): l[uv].uv = colour[k]
        last = row
    bm.to_mesh(me); T = np.array([x[tag] for x in bm.verts]); bm.free(); K = []
    for k in me.shape_keys.key_blocks: q = np.empty(len(me.vertices) * 3, np.float32); k.data.foreach_get('co', q); K.append(q.reshape(-1, 3).astype(float))
    HEAD.shape_key_clear(); K[1][K[0][:, 2] < 10] = K[0][K[0][:, 2] < 10]; x, y, z = K[0].T; u = np.minimum(abs(x) / HALF, 1)
    d = z - np.where(abs(x) < HALF, crease(x), crease(HALF) + np.maximum(0, y + 8.2) * .32); low = np.where(T != 0, T < 0, d < 0); p, q = .5 + .5 * (1 - u * u) ** .6, .5 * u ** 3
    share = np.where(low, p + (1 - p) * smooth_(-d / 3.5), q * (1 - smooth_(d / 2.5))) * smooth_((z - .5) / 3) * (1 - smooth_((y + 1.5) / 3))      # how far the skin follows the jaw
    lift = np.where(low, 0, (1 - u * u) * np.exp(-np.maximum(d, 0) / .8) * (y < -6)) * .16
    slim = 1 - .13 * smooth_((3.1 - z) / 1.2)                                                      # the end of the neck disappears in the neckband
    def shape(open_, lids): v = jaw(K[0] + (K[1] - K[0]) * lids, open_ * share); v[:, 2] += lift * open_; v[:, 0] *= slim; v[:, 1] = (v[:, 1] - 2) * slim + 2; return v
    return shape
def jaw(v, share):
    """turns points about the joint of the jaw, 11° for share 1"""
    a = np.radians(11) * share; y, z = v[:, 1] - .5, v[:, 2] - 12; return np.stack([v[:, 0], .5 + np.cos(a) * y - np.sin(a) * z, 12 + np.sin(a) * y + np.cos(a) * z], 1)
def teeth(D):
    """teeth, gums, tongue and throat: objects, vertices and how far they follow the jaw"""
    v, part, P, out = D['teeth'] * 95 + (.12, -5.75, 8.27), D['teeth_part'], [tuple(dict.fromkeys(q)) for q in D['teeth_q'].tolist()], []
    white, red, dark = material('Zahn', (.62, .56, .46), .3), material('Mund', (.36, .09, .075), .35), material('Rachen', (.1, .02, .018), .5); UP = (*range(159, 165), 171, *range(173, 179), 185)
    for sets, mat, low in ((UP, white, 0), ([k for k in range(158, 186) if k not in UP], white, 1), ((93,), red, 0), ((155, 31), red, 1), ((157,), dark, .5)):
        F = [P[i] for i in np.where(np.isin(part, sets))[0]]; use = sorted({q for f in F for q in f}); to = {q: i for i, q in enumerate(use)}; out.append((mesh('Mund', v[use].tolist(), [[to[q] for q in f] for f in F], mat), v[use], low))
    return out

def fabric(name, col, rough, spec, weave, dents, marks=(), zip_=None, hang=1):
    """cloth: fine structure, soft dents, seams from attributes that hold the distance to the seam in metres; the edge attribute is the zip"""
    a = material(name, col, rough, spec=spec); t = a.node_tree; new = t.nodes.new; bsdf = t.nodes['Principled BSDF']; tc = new('ShaderNodeAttribute'); tc.attribute_name = 'schnitt'
    def noise(scale, detail, z=1):
        n = new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail; g = new('ShaderNodeMapping'); g.inputs['Scale'].default_value = (1, 1, z); g.inputs['Rotation'].default_value = (0, .25 * (z < 1), 0)
        t.links.new(tc.outputs['Vector'], g.inputs['Vector']); t.links.new(g.outputs[0], n.inputs['Vector']); return n.outputs[0]
    def bump(h, strength, dist, before=None):
        n = new('ShaderNodeBump'); n.inputs['Strength'].default_value = strength; n.inputs['Distance'].default_value = dist; t.links.new(h, n.inputs['Height'])
        if before: t.links.new(before, n.inputs['Normal'])
        return n.outputs[0]
    def ramp(x, lo, hi): n = new('ShaderNodeMapRange'); n.inputs['From Min'].default_value = lo; n.inputs['From Max'].default_value = hi; n.interpolation_type = 'SMOOTHSTEP'; t.links.new(x, n.inputs['Value']); return n.outputs[0]
    def math_(op, x, y): n = new('ShaderNodeMath'); n.operation = op; t.links.new(x, n.inputs[0]); t.links.new(y, n.inputs[1]) if not isinstance(y, float) else setattr(n.inputs[1], 'default_value', y); return n.outputs[0]
    normal = bump(noise(*dents[:2], hang), .6, dents[2]); normal = bump(noise(*weave[:2]), .35, weave[2], normal); seam = None
    for k in marks:
        n = new('ShaderNodeAttribute'); n.attribute_name = k; q = ramp(math_('ABSOLUTE', n.outputs['Fac'], 0.), .0006, .0032); seam = math_('MINIMUM', seam, q) if seam else q
    if seam:
        normal = bump(seam, 1, .28, normal); c = new('ShaderNodeMix'); c.data_type = 'RGBA'; c.inputs['A'].default_value = (*(x * .45 for x in col), 1); c.inputs['B'].default_value = (*col, 1); t.links.new(seam, c.inputs['Factor']); t.links.new(c.outputs['Result'], bsdf.inputs['Base Color'])
    if zip_:                                                                                       # teeth of metal along the front edge
        n = new('ShaderNodeAttribute'); n.attribute_name = zip_; q = ramp(n.outputs['Fac'], .0058, .0042); t.links.new(q, bsdf.inputs['Metallic'])
        c = new('ShaderNodeMix'); c.data_type = 'RGBA'; t.links.new(bsdf.inputs['Base Color'].links[0].from_socket, c.inputs['A']); c.inputs['B'].default_value = (.2, .2, .205, 1); t.links.new(q, c.inputs['Factor']); t.links.new(c.outputs['Result'], bsdf.inputs['Base Color'])
    t.links.new(normal, bsdf.inputs['Normal']); return a
def person():
    """Head of the portrait set on the dressed body; returns a function that puts everything into a pose."""
    D = np.load(os.path.join(OUT, 'dress.npz')); names = list(D['names']); S = np.diag([100, 100, 100, 1.]); S[:3, 3] = BODY_AT; Si = np.linalg.inv(S)
    root = link(b.data.objects.new('Körper', None)); parts = []
    def wear(key, mat, thick, levels, marks={}, only=lambda x: True):
        R_ = D[key + '_rest']; o = mesh(key, (R_ * 100 + BODY_AT).tolist(), [tuple(dict.fromkeys(q)) for q in D[key + '_q'].tolist() if only(R_[q].mean(0))], mat); o.parent = root; me = o.data; n = len(me.vertices)
        a = me.attributes.new('schnitt', 'FLOAT_VECTOR', 'POINT'); a.data.foreach_set('vector', D[key + '_rest'].astype(np.float32).ravel())
        for k, x in marks.items(): a = me.attributes.new(k, 'FLOAT', 'POINT'); a.data.foreach_set('value', x.astype(np.float32))
        m = o.modifiers.new('S', 'SUBSURF'); m.levels = m.render_levels = levels; m = o.modifiers.new('D', 'SOLIDIFY'); m.thickness = thick; m.offset = -1; parts.append((o, D[key] * 100 + BODY_AT)); return o
    x, y, z = D['jacket_rest'].T
    q = D['jacket_q']; one, count = np.unique(np.concatenate([np.sort(q[:, [k, (k + 1) % 4]], 1) for k in range(4)]), axis=0, return_counts=True); edge = np.unique(one[(count == 1) & (one[:, 0] != one[:, 1])])
    edge = D['jacket_rest'][edge]; edge = edge[(edge[:, 1] < -.03) & (abs(edge[:, 0]) < .1)]; edge = np.min([np.linalg.norm(D['jacket_rest'] - q, axis=1) for q in edge], 0)                        # way to the front edge
    marks = dict(naht1=np.where(abs(x) < .19, z - np.where(y < 0, 1.300, 1.30), 1), naht2=edge - .021, naht3=np.where((z > 1.16) & (z < 1.40), abs(x) - (.150 + .06 * (z - 1.2) / .15), 1), rand=edge)
    wear('jacket', fabric('Jacke', (.03, .0305, .032), .55, .35, (1500, 2, .02), (28, 3, .4), ('naht1', 'naht2', 'naht3'), 'rand'), .28, 2, marks); wear('shirt', fabric('Hemd', (.12, .12, .12), .9, .15, (900, 2, .04), (17, 1, 6), hang=.3), .12, 2, only=lambda c: abs(c[0]) < .15)          # its sleeves are never seen
    skin = material('Haut', (.34, .17, .11), .5, spec=.3); hands = mesh('Hände', (D['hands'] * 100 + BODY_AT).tolist(), D['hands_q'].tolist(), skin); hands.parent = root; m = hands.modifiers.new('S', 'SUBSURF'); m.levels = m.render_levels = 1
    # the trousers, of which only the waist can come into the picture
    a = np.linspace(0, 2 * math.pi, 48, endpoint=False); belt = np.concatenate([np.stack([14 * np.cos(a), 10 * np.sin(a) + 1, np.full(48, z_)], 1) for z_ in (70, 90, 97)]) + BODY_AT
    trousers = mesh('Hose', belt.tolist(), [(k * 48 + i, k * 48 + (i + 1) % 48, k * 48 + 48 + (i + 1) % 48, k * 48 + 48 + i) for k in range(2) for i in range(48)], material('Hose', (.02, .021, .024), .8)); trousers.parent = root
    shape = mouth(); HEAD.parent = root; inside = teeth(D)
    for o, _, _ in inside: o.parent = root
    # headset microphone along the cheek
    v0 = shape(0, 0); tree = BVHTree.FromPolygons([Vector(x) for x in v0], [q.vertices[:] for q in HEAD.data.polygons]); pts = []
    for y_, z_ in ((1.6, 11.6), (.2, 9.6), (-2, 7.9), (-4.2, 6.6), (-6.2, 5.7), (-7.8, 5.2)): hit = tree.ray_cast(Vector((30, y_, z_)), Vector((-1, 0, 0))); pts.append(hit[0] + hit[1] * .55)
    cu = b.data.curves.new('Bügel', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = .13; sp = cu.splines.new('NURBS'); sp.points.add(len(pts) - 1); sp.use_endpoint_u = True
    for q, c in zip(sp.points, pts): q.co = (*c, 1)
    dark = material('Mikrofon', (.03, .028, .026), .5); wire = link(b.data.objects.new('Bügel', cu), dark); b.ops.mesh.primitive_uv_sphere_add(radius=.5, location=pts[-1], segments=20, ring_count=12); tip = b.context.object; tip.scale = (.9, 1.5, .9); tip.data.materials.append(dark); b.context.view_layer.update()
    neck = link(b.data.objects.new('Hals', None)); neck.parent = root
    for o in (wire, tip): w = o.matrix_world.copy(); o.parent = neck; o.matrix_parent_inverse = Matrix(); o.matrix_basis = w
    # the skin that is measured: cheeks and nose, between eyes and mouth, so that singing does not move it
    cheek = np.array([tree.ray_cast(Vector((s * 3.4, -40, 12.4)), Vector((0, 1, 0)))[0] for s in (-1, 1)])
    def put(o, v): o.data.vertices.foreach_set('co', np.asarray(v, np.float32).ravel()); o.data.update()
    def pose(P):
        """moves everything; returns the measured cheeks and points all over the figure, in the frame of the scene"""
        i = P['state']; bones = {n: S @ D['bones'][i][k] @ Si for k, n in enumerate(names)}; root.location = (0, 0, CHIN); root.rotation_euler = (0, 0, math.radians(P['yaw'])); b.context.view_layer.update(); W = np.array(root.matrix_world)
        def head(v):                                                                               # turned about the neck, the lower edge stays with the chest
            t = smooth_(v[:, 2] / 7); p = v - (0, 2.5, 1)
            for deg, (i_, j) in ((P['nod'], (1, 2)), (P['tilt'], (2, 0)), (P['head'], (0, 1))): a = np.radians(deg) * t; c, s = np.cos(a), np.sin(a); x, y = p[:, i_].copy(), p[:, j].copy(); p[:, i_] = c * x - s * y; p[:, j] = s * x + c * y
            return (p + (0, 2.5, 1)) @ bones['chest'][:3, :3].T + bones['chest'][:3, 3]
        every = []; v = head(shape(P['mouth'], P['lid'])); put(HEAD, v); every.append(v[::40])
        for o, q, low in inside: put(o, head(jaw(q, np.full(len(q), P['mouth'] * low))))
        for o, q in parts: put(o, q[i]); every.append(q[i])
        put(trousers, belt @ bones['hips'][:3, :3].T + bones['hips'][:3, 3])
        q = D['hands'] * 100 + BODY_AT; left = q[:, 0] > 0; w = np.where(left[:, None], q @ bones['foreL'][:3, :3].T + bones['foreL'][:3, 3], q @ bones['foreR'][:3, :3].T + bones['foreR'][:3, 3]); put(hands, w); every.append(w[::4])
        c = head(np.array([(0, 2.5, 8), (1, 2.5, 8), (0, 3.5, 8), (0, 2.5, 9)], float)); M = Matrix([[*(c[1 + k][r] - c[0][r] for k in range(3)), c[0][r] - sum((c[1 + k][r] - c[0][r]) * (0, 2.5, 8)[k] for k in range(3))] for r in range(3)] + [[0, 0, 0, 1]]); neck.matrix_local = M
        to = lambda v: v @ W[:3, :3].T + W[:3, 3]; return to(head(cheek)), to(np.concatenate(every))
    return pose

def poses_run():
    from bpy_extras.object_utils import world_to_camera_view
    pose = person(); W, H = SPRITE['w'], SPRITE['h']; camera(False, W, H, 2)
    sc.render.resolution_percentage = 100; vl = b.context.view_layer
    for n_, az, el in BASES:
        a, e = math.radians(az), math.radians(el); d = 800; at = Vector((0, 0, 160)); q = at + d * Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
        L = b.data.lights.new(n_, 'AREA'); L.shape = 'DISK'; L.size = 45; L.energy = math.pi ** 2 * d * d; o = link(b.data.objects.new(n_, L)); o.location = q; aim(o, at); vl.lightgroups.add(name=n_); o.lightgroup = n_
    sc.render.film_transparent = True; sc.cycles.samples = num(2, 256); sc.cycles.use_denoising = False
    im.media_type = 'MULTI_LAYER_IMAGE' if hasattr(im, 'media_type') else im.media_type; im.file_format = 'OPEN_EXR_MULTILAYER'; im.color_depth = '32'
    for i in range(num(3, 0), num(4, len(POSES))):
        t0 = time.time(); cheeks, points = pose(POSES[i]); f = os.path.join(OUT, f'pose-{i:02d}.exr'); sc.render.filepath = f; b.ops.render.render(write_still=True)
        # in pixels of the sprite: x, y and the distance from the camera
        M = np.array(sc.camera.matrix_world.inverted()); k = W / 2 / math.tan(math.radians(W / PXDEG / 2)); q = np.concatenate([cheeks, points]) @ M[:3, :3].T + M[:3, 3]; q = np.stack([W / 2 + k * q[:, 0] / -q[:, 2], H / 2 - k * q[:, 1] / -q[:, 2], -q[:, 2]], 1)
        np.save(os.path.join(OUT, f'points-{i:02d}.npy'), q.astype(np.float32)); print('POSE', i, 'SEC', round(time.time() - t0, 1), 'CHEEKS', q[:2].round(1).tolist(), flush=True)

if MODE == 'dress': dress(os.path.abspath(args[2]))
else: stage() if MODE == 'stage' else poses_run()
