# Concert stage of the simulator, exercise "Followspot": one panorama of the stage with its own light and
# the poses of the artist, each pose lit from five directions with white light. src/simulator/stage.ts mixes
# them: light adds up linearly, so the lamps of LAMPS below decide what the picture looks like.
#   blender -b Lichtstudio.blend -P buehne.py -- <out dir> stage [samples] [percent]    stage.exr
#   blender -b Lichtstudio.blend -P buehne.py -- <out dir> poses [samples] [from] [to]  pose-NN.exr
#   blender -b -P buehne.py -- <out dir> pack <asset dir>                               stage*.webp, stage.json (needs cwebp)
#   blender -b -P buehne.py -- <out dir> table <asset dir>                              only the lamps in stage.json
# Pictures: 8 bit, value = (linear / RANGE) ^ (1 / GAMMA), as in studio.py. The head is the CC0 model of the
# portrait set, everything else is built here. Lengths in the table: metres, x to the right as seen from the
# audience, y away from the audience, z up, floor = 0. In the scene: centimetres.
import bpy as b, glob, json, math, os, subprocess, sys, time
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
    lamp('F1', 'front', (-5, -6, 6.5), (-3.1, 0, 1.6), WARM, .66, 13, 44),
    lamp('F2', 'front', (-3, -6, 6.5), (-1.5, 0, 1.6), WARM, .68, 13, 44),
    lamp('F3', 'front', (-1, -6, 6.5), (-.3, 0, 1.6), WARM, .56, 13, 44),
    lamp('F4', 'front', (1, -6, 6.5), (1.1, 0, 1.6), COOL, 0, 13, 44),
    lamp('F5', 'front', (3, -6, 6.5), (2.7, 0, 1.6), COOL, .66, 13, 44),
    lamp('F6', 'front', (5, -6, 6.5), (3.6, 0, 1.6), COOL, .6, 13, 44),
    # back truss high up: coloured rim light
    lamp('B1', 'back', (-4, 4.6, 5.2), (-2, 0, 1.5), MAGENTA, .55, 24, 42),
    lamp('B2', 'back', (-1.4, 4.6, 5.2), (-.6, 0, 1.5), BLUE, .75, 24, 42),
    lamp('B3', 'back', (1.4, 4.6, 5.2), (.6, 0, 1.5), BLUE, .75, 24, 42),
    lamp('B4', 'back', (4, 4.6, 5.2), (2, 0, 1.5), MAGENTA, .55, 24, 42),
    # effect lamps in the picture: low truss behind the riser and the two towers
    *[lamp(f'E{i + 1}', 'effect', (x, 4.4, 2.28), (x * 1.25, -7, 5.4 + (i % 2) * 1.6), AMBER if i % 2 else BLUE, 1.6, 9, 16) for i, x in enumerate((-4.6, -3.3, -2, -.7, .7, 2, 3.3, 4.6))],
    *[lamp(f'T{i + 1}', 'effect', (x, 3.1, z), (x * -.2, -2, z + 2.2), MAGENTA, 1.3, 10, 18) for i, (x, z) in enumerate(((-6, 1.35), (-6, 2.1), (6, 1.35), (6, 2.1)))],
    # followspot at the back of the hall; it follows the person, `aim` is where it starts
    lamp('S1', 'followspot', (1.5, -20, 6.5), (-1.2, 0, 1.45), (.95, 1.0, 1.09), .62, 3.4, 5.2, 'spot'),
]
CAMERA = dict(pos=(0, -6.5, .75), centre=1.395, height=.85)            # height of the picture at the person
SPRITE = dict(w=336, h=360)                           # one light of one pose, pixels of the 640 × 360 picture
PPM = 360 / CAMERA['height']                                          # pixels per metre at the person
PXDEG = PPM * 6.5 * math.radians(1)
PANO = dict(w=2720, h=360); PANO['deg'] = PANO['w'] / PXDEG
# directions the person is lit from: azimuth (0 = from the camera, + = from the right) and elevation
BASES = [('left', -40, 36), ('right', 40, 36), ('spot', 4, 14), ('backL', -155, 40), ('backR', 155, 40)]

# poses: idle loop, walk to the right and to the left (one cycle = two steps), turns in between
IDLE, WALK, TURN, YAW = 12, 12, 3, 38
def poses():
    tau, p = 2 * math.pi, []
    for i in range(IDLE):
        f = i / IDLE * tau
        p.append(dict(yaw=2.5 * math.sin(f), head=5 * math.sin(f + .6), nod=1.5 * math.sin(2 * f), roll=1.4 * math.sin(f), z=.35 * math.sin(2 * f), arm=2.5 * math.sin(f), lid=float(i == 7)))
    def walk(i, s): f = i / WALK * tau; return dict(yaw=s * YAW + 4 * math.sin(f), head=-s * 15 - 3 * math.sin(f), nod=1.2 * math.sin(2 * f), roll=1.7 * math.sin(f), z=1.3 * math.cos(2 * f) - .6, arm=17 * math.sin(f), lid=0)
    for s in (1, -1): p += [walk(i, s) for i in range(WALK)]
    for s in (1, -1):
        a, c = p[0], walk(0, s)
        for i in range(TURN):
            t = (i + 1) / (TURN + 1); p.append({k: a[k] + (c[k] - a[k]) * t for k in a})
    return p
POSES = poses()
CLIPS = dict(idle=[0, IDLE], right=[IDLE, WALK], left=[IDLE + WALK, WALK], turnRight=[IDLE + 2 * WALK, TURN], turnLeft=[IDLE + 2 * WALK + TURN, TURN])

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
def pack(dst):
    import OpenImageIO as oiio
    W, H, PER = SPRITE['w'], SPRITE['h'], 6
    a = load(os.path.join(OUT, 'stage.exr'))[:, :, :3]; k = .8; webp('stage', np.where(a > k, k + .7 * (1 - np.exp(-np.maximum(a - k, 0) / .7)), a), dst, 96)
    marks = {}; [marks.update(json.load(open(f))) for f in glob.glob(os.path.join(OUT, 'marks-*.json'))]
    P = []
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
        back = webp(f'stage-poses-{files}', sheet, dst, 90); files += 1
        for r in range(len(g)):
            (lx, ly), (rx, ry) = marks[str(s + r)]; q = [lx * W, (ly + ry) / 2 * H - 10, rx * W, (ly + ry) / 2 * H + 9]; face.append([round(v, 1) for v in q])
            X0, Y0, X1, Y1 = math.ceil(q[0]) - x0, math.ceil(q[1]) - y0, math.floor(q[2]) - x0, math.floor(q[3]) - y0
            skin.append([[round(float(v), 4) for v in (back[r * h + Y0:r * h + Y1, c * w + X0:c * w + X1] ** .45).mean((0, 1)) ** (1 / .45)] for c in range(5)])  # mean of the signal, as it is measured
    write({**table(), 'sprite': dict(x=x0 - W // 2, y=y0, w=w, h=h, perFile=PER, count=len(P)), 'face': [[round(q[0] - W / 2, 1), q[1], round(q[2] - W / 2, 1), q[3]] for q in face], 'skin': skin}, os.path.join(dst, 'stage.json'))
if MODE == 'table': f = os.path.join(args[2], 'stage.json'); write({**json.load(open(f)), **table()}, f); sys.exit(0)
if MODE == 'pack': pack(args[2]); sys.exit(0)

HEAD = b.data.objects['Noah · Portrait / Grab3D CC0']; BODY = b.data.objects['Schultern']; NECK = b.data.objects['Rollkragen']
for o in list(sc.objects):
    if o not in (HEAD, BODY, NECK): b.data.objects.remove(o, do_unlink=True)
for o in (HEAD, BODY, NECK): o.animation_data_clear()
if HEAD.data.shape_keys: HEAD.data.shape_keys.animation_data_clear()
world = b.data.worlds.new('Dunkel'); world.use_nodes = True; world.node_tree.nodes['Background'].inputs[0].default_value = (0, 0, 0, 1); sc.world = world
sc.cycles.max_bounces = 5; sc.cycles.diffuse_bounces = 2; sc.cycles.use_adaptive_sampling = False; sc.cycles.sample_clamp_indirect = 4
sc.render.threads_mode = 'FIXED'; sc.render.threads = 3
im = sc.render.image_settings

# ------------------------------------------------------------------ the stage
def stage():
    for o in (HEAD, BODY, NECK): b.data.objects.remove(o, do_unlink=True)
    black = material('Schwarz', (.022, .022, .024), .45); alu = material('Traverse', (.52, .53, .55), .32, metal=.85); cloth = material('Vorhang', (.05, .05, .056), .95, spec=.1)
    grill = material('Gitter', (.035, .035, .038), .6); chrome = material('Chrom', (.75, .75, .77), .16, metal=1); brass = material('Becken', (.78, .56, .2), .24, metal=1); shell = material('Kessel', (.34, .035, .03), .25); skin = material('Fell', (.75, .73, .68), .6); wood = material('Boden', (.03, .03, .032), .3)
    box(0, 0, -5, 1900, 1500, 10, wood, 0)
    n, x = 900, np.linspace(-1100, 1100, 900); y = 640 + 4 * np.sin(x / 9 + 2.1 * np.sin(x / 93)) + 2 * np.sin(x / 4.7 + 1.3 * np.sin(x / 41))
    mesh('Vorhang', [(x[i], y[i], z) for z in (0, 700) for i in range(n)], [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)], cloth)
    box(0, 290, 30, 700, 260, 60, black, 1.5); box(0, 159, 56, 700, 2, 5, alu, .4)                # riser
    def truss(p0, p1, up, s=29):                                                                   # four chords and the diagonals
        p0, p1, up = Vector(p0), Vector(p1), Vector(up); d = (p1 - p0).normalized(); side = d.cross(up).normalized(); L = (p1 - p0).length; k = max(1, round(L / 50))
        c = [side * i * s / 2 + up * j * s / 2 for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        for q in c: tube(p0 + q, p1 + q, 2.5, alu, n=12)
        for i in range(k):
            a, e = p0 + d * L * i / k, p0 + d * L * (i + 1) / k
            for j in range(4): u, v = c[j], c[(j + 1) % 4]; tube(a + (u if i % 2 else v), e + (v if i % 2 else u), 1, alu, n=8)
    truss((-560, 440, 243), (560, 440, 243), (0, 0, 1))
    for s in (-1, 1): truss((s * 600, 340, 0), (s * 600, 340, 520), (0, 1, 0)); box(s * 600, 340, 1, 90, 90, 2, black)
    for x, w, h in ((-290, 72, 76), (-212, 72, 76), (235, 78, 60), (305, 58, 98)):                 # backline cabinets
        box(x, 330, 60 + h / 2, w, 38, h, black, 2)
        box(x, 310.4, 60 + h / 2 - 5, w - 7, 1, h - 17, grill, .4); box(x, 310.4, 60 + h - 6, w - 7, 1, 7, alu, .3)
        for i in range(5): tube((x - w / 2 + 10 + i * 6, 310, 60 + h - 6), (x - w / 2 + 10 + i * 6, 307.6, 60 + h - 6), 1.4, chrome, n=12)
    def drum(x, y, z, r, h, tilt=0):
        a = Matrix.Rotation(math.radians(tilt), 4, 'X').to_3x3() @ Vector((0, 0, h / 2)); q = Vector((x, y, z))
        tube(q - a, q + a, r, shell, n=48); tube(q + a, q + a * 1.03, r * .97, skin, n=48)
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
        L = b.data.lights.new(l['id'], 'SPOT'); L.energy = 4 * math.pi ** 2 * dist ** 2 * l['level']; L.color = l['colour']; L.spot_size = math.radians(l['field'] * 1.15); L.spot_blend = .8; L.shadow_soft_size = 4
        o = link(b.data.objects.new(l['id'], L)); o.location = q + d * 3; aim(o, a)
    b.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 350)); hz = b.context.object; hz.scale = (2000, 1500, 720); hz.name = 'Dunst'          # haze
    m = b.data.materials.new('Dunst'); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); v = t.nodes.new('ShaderNodeVolumeScatter'); v.inputs['Density'].default_value = .00011; v.inputs['Anisotropy'].default_value = .55
    t.links.new(v.outputs[0], t.nodes.new('ShaderNodeOutputMaterial').inputs['Volume']); hz.data.materials.append(m)
    camera(True, PANO['w'], PANO['h']); sc.render.resolution_percentage = num(3, 100); sc.cycles.samples = num(2, 160); sc.cycles.use_denoising = True; sc.cycles.volume_bounces = 0
    im.file_format = 'OPEN_EXR'; im.color_depth = '32'; im.color_mode = 'RGB'
    def shot(name):
        t0 = time.time(); f = os.path.join(OUT, name + '.exr'); sc.render.filepath = f; b.ops.render.render(write_still=True); a = load(f)[:, :, :3]
        print('STAGE', name, a.shape, 'PERC', np.percentile(a.mean(2), [1, 50, 90, 99, 99.9]).round(3), 'SEC', round(time.time() - t0)); return a
    shot('stage')

# ------------------------------------------------------------------ the artist
def person():
    """Head and polo neck of the portrait set, an open jacket and arms. Origin: middle of the body, z = 0 at the chin edge of the neck."""
    cloth = material('Jacke', (.05, .053, .062), .8, spec=.25); t = cloth.node_tree
    tc = t.nodes.new('ShaderNodeTexCoord'); mp = t.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (.13, .13, .085); nz = t.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 1; nz.inputs['Detail'].default_value = 3
    bp = t.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = .8; bp.inputs['Distance'].default_value = 3
    t.links.new(tc.outputs['Object'], mp.inputs[0]); t.links.new(mp.outputs[0], nz.inputs['Vector']); t.links.new(nz.outputs[0], bp.inputs['Height']); t.links.new(bp.outputs[0], t.nodes['Principled BSDF'].inputs['Normal'])
    b.context.view_layer.update(); dg = b.context.evaluated_depsgraph_get(); ev = BODY.evaluated_get(dg); tree = BVHTree.FromPolygons([BODY.matrix_world @ v.co for v in ev.data.vertices], [q.vertices[:] for q in ev.data.polygons])
    knit = b.data.materials['Anthrazit / Wolle'].node_tree.nodes['Principled BSDF'].inputs['Base Color']
    for l in list(knit.links): b.data.materials['Anthrazit / Wolle'].node_tree.links.remove(l)
    knit.default_value = (.2, .19, .18, 1); CY = 1.5
    def radius(th, z):                                               # shoulders of the set above, a waist below
        zz = max(z, -30); d = Vector((math.sin(th), -math.cos(th), 0)); hit = tree.ray_cast(Vector((0, CY, zz)) + d * 60, -d); r = (Vector((0, CY, zz)) - hit[0]).length if hit[0] else 9
        f = min(1, max(0, (-6 - z) / 11)); f = f * f * (3 - 2 * f); w = 1 - (.29 - .06 * min(1, max(0, (-46 - z) / 16))) * f * abs(math.sin(th))
        return r * w
    root = b.data.objects.new('Körper', None); link(root)
    zs = [-2.5, -4, -6, -8, -10, -12, -14, -17, -20, -24, -28, -33, -38, -44, -50, -56, -62, -70]; n = 72; v, f = [], []
    for z in zs:
        op = math.radians(23 + 30 * max(0, min(1, (z + 30) / 26)) ** 1.3)                         # half width of the opening
        for i in range(n + 1):
            u = i / n; th = op + u * (2 * math.pi - 2 * op); edge = min(u, 1 - u) * n; lap = max(0, 1 - edge / 5) if z > -34 else 0
            r = radius(th, z) + 1.3 + 1.1 * lap + (.5 if edge < 1 and z <= -34 else 0); v.append((r * math.sin(th), CY - r * math.cos(th), z))
    for j in range(len(zs) - 1):
        for i in range(n): q = j * (n + 1) + i; f.append((q, q + n + 1, q + n + 2, q + 1))
    jacket = mesh('Jacke', v, f, cloth); s = jacket.modifiers.new('S', 'SUBSURF'); s.levels = s.render_levels = 2; s = jacket.modifiers.new('D', 'SOLIDIFY'); s.thickness = .5; s.offset = -1
    # shirt below the polo neck down to the hips
    v, f = [], []; zz = [-1, -3, -5, -8, -12, -16, -20, -28, -36, -46, -58, -70]
    for z in zz:
        for i in range(n): th = i / n * 2 * math.pi; r = radius(th, z) * .985; v.append((r * math.sin(th), CY - r * math.cos(th), z))
    for j in range(len(zz) - 1):
        for i in range(n): q = j * n + i; e = j * n + (i + 1) % n; f.append((q, q + n, e + n, e))
    shirt = mesh('Hemd', v, f, b.data.materials['Anthrazit / Wolle'])
    parts, arms = [NECK, jacket, shirt], []; b.data.objects.remove(BODY, do_unlink=True)
    for s in (-1, 1):
        pts = [((s * 14.2, 2.2, -8.4), 4.6), ((s * 17.2, 2.4, -11.2), 7.3), ((s * 19.4, 2.6, -16), 7.6), ((s * 20.9, 2.8, -22), 6.8), ((s * 22.3, 3.2, -30), 6), ((s * 23.8, 3.2, -39), 5.3), ((s * 23.8, .8, -49), 4.9), ((s * 23.0, -3, -60), 4.3), ((s * 22.2, -6, -70), 3.9)]
        v, f, k = [], [], 28
        for j, (c, r) in enumerate(pts):
            d = (Vector(pts[min(j + 1, len(pts) - 1)][0]) - Vector(pts[max(j - 1, 0)][0])).normalized(); a = d.cross(Vector((0, 1, 0))).normalized(); e = d.cross(a)
            v += [tuple(Vector(c) + (a * math.cos(i / k * 2 * math.pi) + e * math.sin(i / k * 2 * math.pi) * 1.08) * r) for i in range(k)]
        for j in range(len(pts) - 1): f += [(j * k + i, j * k + (i + 1) % k, (j + 1) * k + (i + 1) % k, (j + 1) * k + i) for i in range(k)]
        f.append(tuple(range(k))); o = mesh('Arm', v, f, cloth); m = o.modifiers.new('S', 'SUBSURF'); m.levels = m.render_levels = 2
        pivot = b.data.objects.new('Schulter', None); link(pivot); pivot.location = (s * 19, 2.5, -13); pivot.parent = root; o.parent = pivot; o.matrix_parent_inverse = Matrix.Translation(-pivot.location); arms.append((pivot, s))
    for o in parts: o.parent = root
    neck = b.data.objects.new('Hals', None); link(neck); neck.location = (0, 2.5, 1); neck.parent = root
    HEAD.parent = neck; HEAD.matrix_parent_inverse = Matrix.Translation(-neck.location)
    # headset microphone along the cheek
    tree = BVHTree.FromPolygons([HEAD.matrix_world @ v.co for v in HEAD.data.vertices], [q.vertices[:] for q in HEAD.data.polygons]); pts = []
    for y, z in ((1.6, 11.6), (.2, 9.6), (-2, 7.9), (-4.2, 6.6), (-6.2, 5.7), (-7.8, 5.2)):
        hit = tree.ray_cast(Vector((30, y, z)), Vector((-1, 0, 0))); pts.append(hit[0] + hit[1] * .55)
    cu = b.data.curves.new('Bügel', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = .13; sp = cu.splines.new('NURBS'); sp.points.add(len(pts) - 1); sp.use_endpoint_u = True
    for q, c in zip(sp.points, pts): q.co = (*c, 1)
    dark = material('Mikrofon', (.03, .028, .026), .5); wire = link(b.data.objects.new('Bügel', cu), dark); b.ops.mesh.primitive_uv_sphere_add(radius=.5, location=pts[-1], segments=20, ring_count=12); tip = b.context.object; tip.scale = (.9, 1.5, .9); tip.data.materials.append(dark)
    for o in (wire, tip): o.parent = neck; o.matrix_parent_inverse = Matrix.Translation(-neck.location)
    cheek = {}                                                       # skin that is measured: centre of the face, between eyes and mouth
    for s in (-1, 1): hit = tree.ray_cast(Vector((s * 3.6, -40, 9.3)), Vector((0, 1, 0))); cheek[s] = hit[0] - neck.location
    root.location = (0, 0, 148.5)                                     # chin edge above the floor
    return root, neck, arms, cheek

def poses_run():
    from bpy_extras.object_utils import world_to_camera_view
    root, neck, arms, cheek = person(); W, H = SPRITE['w'], SPRITE['h']; camera(False, W, H, 2)

    sc.render.resolution_percentage = 100
    vl = b.context.view_layer
    for n_, az, el in BASES:
        a, e = math.radians(az), math.radians(el); d = 800; at = Vector((0, 0, 160)); q = at + d * Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
        L = b.data.lights.new(n_, 'AREA'); L.shape = 'DISK'; L.size = 45; L.energy = math.pi ** 2 * d * d; o = link(b.data.objects.new(n_, L)); o.location = q; aim(o, at); vl.lightgroups.add(name=n_); o.lightgroup = n_
    sc.render.film_transparent = True; sc.cycles.samples = num(2, 256); sc.cycles.use_denoising = False
    im.media_type = 'MULTI_LAYER_IMAGE' if hasattr(im, 'media_type') else im.media_type; im.file_format = 'OPEN_EXR_MULTILAYER'; im.color_depth = '32'
    marks = {}
    for i in range(num(3, 0), num(4, len(POSES))):
        P = POSES[i]; t0 = time.time(); r = math.radians
        root.rotation_euler = (0, r(P['roll']), r(P['yaw'])); root.location.z = 148.5 + P['z']; neck.rotation_euler = (r(P['nod']), -r(P['roll']) * .6, r(P['head']))
        for piv, s in arms: piv.rotation_euler = (r(P['arm']) * s, 0, 0)
        HEAD.data.shape_keys.key_blocks['Lidschluss'].value = P['lid']
        f = os.path.join(OUT, f'pose-{i:02d}.exr'); sc.render.filepath = f; b.ops.render.render(write_still=True); vl.update()
        q = [world_to_camera_view(sc, sc.camera, neck.matrix_world @ cheek[s]) for s in (-1, 1)]; marks[i] = [[round(c.x, 4), round(1 - c.y, 4)] for c in q]
        print('POSE', i, 'SEC', round(time.time() - t0, 1), 'CHEEKS', marks[i], flush=True)
    json.dump(marks, open(os.path.join(OUT, f'marks-{num(3, 0):02d}.json'), 'w'))

stage() if MODE == 'stage' else poses_run()
