# Turns the control room of the tutorial films (Bildregie.blend) into a scene for the browser:
# closed room, moving parts split off, invisible faces removed, Cycles light baked into textures.
#   blender -b Bildregie.blend -P regie.py -- <out dir> [samples] [size]
import bpy as b, bmesh, json, math, os, random, sys
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import numpy as np

args = sys.argv[sys.argv.index('--') + 1:]
OUT = os.path.abspath(args[0]); SAMPLES = int(args[1]) if len(args) > 1 else 96; SIZE = int(args[2]) if len(args) > 2 else 4096
os.makedirs(OUT, exist_ok=True)
sc = b.context.scene
sc.frame_set(1)
random.seed(4)
C2 = -13.0                     # centre of panel 2, the one that is played
PANELS = [-23.63, -13.0, -2.37]

def gpu():
    p = b.context.preferences.addons['cycles'].preferences
    for kind in ('METAL', 'OPTIX', 'CUDA'):
        try: p.compute_device_type = kind
        except TypeError: continue
        p.get_devices()
        for d in p.devices: d.use = d.type == kind
        sc.cycles.device = 'GPU'; return
gpu()

M = b.data.materials
def material(name, col, metal=0, rough=.5, emit=0):
    a = M.new(name); a.use_nodes = True; s = a.node_tree.nodes['Principled BSDF']
    s.inputs['Base Color'].default_value = (*col, 1); s.inputs['Metallic'].default_value = metal; s.inputs['Roughness'].default_value = rough
    if emit: s.inputs['Emission Color'].default_value = (*col, 1); s.inputs['Emission Strength'].default_value = emit
    return a
def box(name, lo, hi, mat, bevel=0):
    me = b.data.meshes.new(name); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        for i in range(3): v.co[i] = (lo[i] + hi[i]) / 2 + v.co[i] * (hi[i] - lo[i])
    bm.to_mesh(me); bm.free(); o = b.data.objects.new(name, me); sc.collection.objects.link(o); me.materials.append(mat)
    if bevel:
        f = o.modifiers.new('Radius', 'BEVEL'); f.width = bevel; f.segments = 2
    return o
def area(name, loc, at, col, p, sx, sy=None):
    d = b.data.lights.new(name, 'AREA'); d.energy = p; d.color = col; d.size = sx
    if sy: d.shape = 'RECTANGLE'; d.size_y = sy
    o = b.data.objects.new(name, d); sc.collection.objects.link(o); o.location = loc
    o.rotation_euler = (Vector(at) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); return o

# ------------------------------------------------------------------ room
X0, X1, Y0, Y1, Z0, Z1 = -172, 152, -300, 42, -74, 142
b.data.objects.remove(b.data.objects['Cube'], do_unlink=True)      # the old backdrop
plaster = material('Wand', (.035, .041, .05), 0, .8); carpet = material('Teppich', (.018, .02, .024), 0, .95)
felt = material('Absorber', (.05, .056, .066), 0, .95); wood = material('Lamellen', (.17, .085, .04), 0, .45)
steel = material('Zarge', (.12, .13, .145), .7, .38); door = material('Tuer', (.075, .085, .1), 0, .5)
warm = material('Lichtlinie', (1, .62, .34), 0, .5, 3.2); sign = material('Schild', (.85, .03, .015), 0, .4, 3)
room = []
def r(*a, **k): o = box(*a, **k); room.append(o); return o
r('Boden', (X0, Y0, Z0 - 4), (X1, Y1, Z0), carpet); r('Decke', (X0, Y0, Z1), (X1, Y1, Z1 + 4), plaster)
r('Rueckwand', (X0, Y1, Z0), (X1, Y1 + 4, Z1), plaster); r('Stirnwand', (X0, Y0 - 4, Z0), (X1, Y0, Z1), plaster)
r('Links', (X0 - 4, Y0, Z0), (X0, Y1, Z1), plaster); r('Rechts', (X1, Y0, Z0), (X1 + 4, Y1, Z1), plaster)
for side, x, s in (('L', X0, 1), ('R', X1, -1)):
    for i in range(4):                                             # absorbers on the side walls
        y = Y1 - 34 - i * 82
        r(f'Absorber {side}{i}', (min(x, x + s * 5), y - 62, -22), (max(x, x + s * 5), y, 104), felt, bevel=1.2)
    r(f'Lichtlinie {side}', (min(x, x + s * 1.2), Y0 + 12, 118), (max(x, x + s * 1.2), Y1 - 12, 119.4), warm)
for i in range(26):                                                # wooden slats behind the seat
    if 8 <= i <= 13: continue
    x = X0 + 14 + i * 11.6
    r(f'Lamelle {i}', (x, Y0, Z0), (x + 5.4, Y0 + 4, Z1), wood, bevel=.5)
r('Tuer', (-76, Y0, Z0), (-14, Y0 + 2.4, 66), door, bevel=.4)
for lo, hi in (((-80, Y0, Z0), (-76, Y0 + 4, 70)), ((-14, Y0, Z0), (-10, Y0 + 4, 70)), ((-80, Y0, 66), (-10, Y0 + 4, 70))): r('Zarge', lo, hi, steel, bevel=.4)
r('Klinke', (-24, Y0 + 5, -8), (-17, Y0 + 6.4, -6.6), steel, bevel=.5); r('Klinke', (-19, Y0 + 2, -8.2), (-17, Y0 + 6, -6.4), steel, bevel=.5)
r('Schildkasten', (-63, Y0, 78), (-27, Y0 + 5, 92), M['Gummi'], bevel=.6); r('Schild', (-61.5, Y0 + 5, 79.5), (-28.5, Y0 + 5.3, 90.5), sign)
for x in (-88, 68): r('Tischbein', (x - 2.5, -26, Z0), (x + 2.5, 26, -5.4), M['Titan'], bevel=.6)
r('Sockelleiste', (X0, Y1 - 2, Z0), (X1, Y1, Z0 + 8), M['Gummi'])
area('Decke vorn', (-10, -120, 138), (-10, -120, 0), (.78, .87, 1), 150000, 150, 60)
area('Decke hinten', (-30, -235, 138), (-30, -240, 0), (1, .78, .58), 190000, 130, 50)

# ------------------------------------------------------------------ what moves or shows a picture
def at(o): return o.matrix_world.translation
def drop(o): b.data.objects.remove(o, do_unlink=True)
def mats(o): return [m.name for m in o.data.materials if m]
info = {'screens': {}, 'parts': {}}
for o in list(sc.objects):                                         # texts of the displays are drawn live
    if o.type == 'FONT' and at(o).z > 3.2 and at(o).y < 9 and -32 < at(o).x < 6: drop(o)
SCREENS = {'Multiview': 'multiview', 'Referenz': 'monitor', 'Waveform': 'wave', 'Vector': 'vector', 'LZ-Scopes': 'laptop'}
screens = []
for name, tag in SCREENS.items():
    o = b.data.objects[name]; o.name = 'screen_' + tag; screens.append(o)
def quad(name, x, y, z, w, h):
    me = b.data.meshes.new(name); me.from_pydata([(x - w / 2, y - h / 2, z), (x + w / 2, y - h / 2, z), (x + w / 2, y + h / 2, z), (x - w / 2, y + h / 2, z)], [], [(0, 1, 2, 3)])
    uv = me.uv_layers.new(name='UVMap')
    for n, p in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]): uv.data[n].uv = p
    o = b.data.objects.new(name, me); sc.collection.objects.link(o); me.materials.append(M['LCD']); screens.append(o); return o
for i, x in enumerate(PANELS):
    quad(f'screen_paint{i + 1}', x - .46, .75, 3.262, 7.7, 4.9)
    for j, y in enumerate((-12.3, -13.99, -15.68)): quad(f'screen_val{i + 1}{j + 1}', x - 3.1, y, 3.372, 2.76, 1.16)
near = lambda o, x, y, e=.75: abs(at(o).x - x) < e and abs(at(o).y - y) < e
parts = {}
KNOBS = {'gamma': (-3.43, -2.03), 'knee': (-1.49, -2.03), 'sat': (.45, -2.03), 'hue': (2.39, -2.03),
         'whiteR': (-3.62, -5.74), 'whiteG': (-1.38, -5.74), 'whiteB': (.86, -5.74), 'blackR': (-3.62, -8.08), 'blackG': (-1.38, -8.08), 'blackB': (.86, -8.08)}
for o in sc.objects:
    if o.type != 'MESH' or o in screens or o in room: continue
    p = at(o)
    if p.z > 3.3 and p.y < 9:
        for k, (dx, y) in KNOBS.items():
            if near(o, C2 + dx, y): parts.setdefault('knob_' + k, []).append(o)
    if near(o, C2 + .83, -15.4, 1.8) and p.z > 3.6: parts.setdefault('lever', []).append(o)
    if o.dimensions.x > 6 and abs(p.y + 23.1) < .1 and abs(p.z - 2.83) < .1: parts['tally_rcp%d' % (1 + min(range(3), key=lambda i: abs(PANELS[i] - p.x)))] = [o]
    if 46.5 < p.z < 47.4 and 2.8 < o.dimensions.x < 3.2 and mats(o)[0] in ('Tally', 'Vorschau'): parts['tally_multi' if p.x < -36 else 'tally_monitor'] = [o]
print('PARTS', {k: len(v) for k, v in parts.items()})
moving = {o for v in parts.values() for o in v}

# ------------------------------------------------------------------ plain meshes
for o in sc.objects:
    for m in o.modifiers:
        if m.type == 'BEVEL': m.segments = min(m.segments, 2)
    if o.type == 'CURVE': o.data.bevel_resolution = 1; o.data.resolution_u = 8
    if o.type == 'FONT': o.data.resolution_u = 2
dg = b.context.evaluated_depsgraph_get()
texts = []
for o in [o for o in sc.objects if o.type in ('MESH', 'CURVE', 'FONT') and o not in screens]:
    me = b.data.meshes.new_from_object(o.evaluated_get(dg)); me.transform(o.matrix_world)
    n = b.data.objects.new(o.name + '·', me); sc.collection.objects.link(n)
    for key, v in parts.items():
        if o in v: v[v.index(o)] = n
    if o in room: room[room.index(o)] = n
    if o.type == 'FONT': texts.append(n)
    n['alt'] = 1
for o in [o for o in sc.objects if o.type in ('MESH', 'CURVE', 'FONT') and o not in screens and not o.get('alt')]: drop(o)

def join(name, objs):
    b.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    b.context.view_layer.objects.active = objs[0]
    if len(objs) > 1: b.ops.object.join()
    o = b.context.view_layer.objects.active; o.name = name; o.data.name = name
    for uv in list(o.data.uv_layers): o.data.uv_layers.remove(uv)
    return o
def centre(o):
    c = np.array([v.co for v in o.data.vertices]); return (c.min(0) + c.max(0)) / 2
groups = {'rcp': [], 'rack': [], 'desk': [], 'room': list(room)}
moved = {o for v in parts.values() for o in v}
for o in [o for o in sc.objects if o.type == 'MESH' and o not in screens and o not in room and o not in texts and o not in moved]:
    x, y, z = centre(o)
    if o.dimensions.x > 150: groups['room'].append(o)              # table top: large and smooth
    elif -31 < x < 5 and y < 12 and z < 12: groups['rcp'].append(o)
    elif y > 14: groups['rack'].append(o)
    else: groups['desk'].append(o)
print('GROUPS', {k: len(v) for k, v in groups.items()})
static = {k: join(k, v) for k, v in groups.items()}
static['text'] = join('text', texts)
part = {k: join(k, v) for k, v in parts.items()}

# ------------------------------------------------------------------ faces nobody can see
def eyes():
    pts = []
    for x in (-95, -60, -30, -12, 15, 45, 80):
        for y in (-34, -62, -110, -170): 
            for z in (12, 34, 62): pts.append(Vector((x, y, z)))
    for x in (-24, -13, -2): pts += [Vector((x, -14, 34)), Vector((x, 4, 22)), Vector((x, -40, 14))]
    for x in (-61, -11, 39): pts += [Vector((x, -14, 30)), Vector((x + 14, -6, 18)), Vector((x - 14, -6, 18))]
    return pts
EYES = eyes()
allv, allf, off = [], [], 0
for o in [*static.values(), *part.values()]:
    if o.name == 'lever': continue
    allv += [v.co.copy() for v in o.data.vertices]; allf += [[i + off for i in p.vertices] for p in o.data.polygons]; off = len(allv)
tree = BVHTree.FromPolygons(allv, allf, all_triangles=False)
def cull(o):
    bm = bmesh.new(); bm.from_mesh(o.data); dead = []
    for f in bm.faces:
        c = f.calc_center_median(); n = f.normal; pts = [c] + ([c.lerp(l.vert.co, .85) for l in f.loops] if f.calc_area() > .05 else [])
        ok = False
        for e in EYES:
            if (e - c).dot(n) <= 0 and len(f.verts) > 0: continue
            for p in pts:
                d = e - p; L = d.length; d /= L
                if tree.ray_cast(p + n * .004 + d * .004, d, L - .01)[0] is None: ok = True; break
            if ok: break
        if not ok: dead.append(f)
    k = len(bm.faces); bmesh.ops.delete(bm, geom=dead, context='FACES')
    bm.to_mesh(o.data); bm.free(); print('CULL', o.name, k, '->', k - len(dead), flush=True)
for k in ('rcp', 'rack', 'desk'): cull(static[k])

# ------------------------------------------------------------------ texture space
def unwrap(o, margin):
    b.ops.object.select_all(action='DESELECT'); o.select_set(True); b.context.view_layer.objects.active = o
    b.ops.object.mode_set(mode='EDIT'); b.ops.mesh.select_all(action='SELECT')
    b.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=margin, area_weight=0, correct_aspect=True, scale_to_bounds=False)
    b.ops.object.mode_set(mode='OBJECT')
for k, o in static.items():
    if k != 'text': unwrap(o, .0006 if k != 'room' else .002)
# knobs and lever share one texture: joined for unwrapping, split again by a vertex group
pk = [k for k in part if k.startswith('knob') or k == 'lever']
for k in pk:
    g = part[k].vertex_groups.new(name=k); g.add(range(len(part[k].data.vertices)), 1, 'REPLACE')
unw = join('parts', [part[k] for k in pk]); unwrap(unw, .002)
b.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'regie-vorbereitet.blend'), compress=True)

# ------------------------------------------------------------------ bake
sc.cycles.samples = SAMPLES; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 6; sc.cycles.diffuse_bounces = 3; sc.cycles.glossy_bounces = 3
sc.cycles.sample_clamp_indirect = 4; sc.render.use_persistent_data = True
bk = sc.render.bake; bk.view_from = 'ACTIVE_CAMERA'; bk.margin = 6; bk.use_pass_direct = bk.use_pass_indirect = True
cam = sc.camera; cam.animation_data_clear(); cam.data.animation_data_clear()
VIEW = {'rcp': (C2, -44, 40), 'parts': (C2, -44, 40), 'rack': (-20, -92, 34), 'desk': (-10, -80, 48), 'room': (-10, -92, 44), 'text': (-14, -70, 40)}
def look(k):
    cam.location = VIEW[k]; cam.rotation_euler = (Vector((-12, 0, 8)) - cam.location).to_track_quat('-Z', 'Y').to_euler(); b.context.view_layer.update()
def bake(o, k, size):
    im = b.data.images.new('bake_' + k, size, size, float_buffer=True); im.colorspace_settings.name = 'Linear Rec.709'
    for m in {s.material for s in o.material_slots if s.material}:
        t = m.node_tree; n = t.nodes.get('Backziel') or t.nodes.new('ShaderNodeTexImage'); n.name = 'Backziel'; n.image = im
        for q in t.nodes: q.select = False
        n.select = True; t.nodes.active = n
    b.ops.object.select_all(action='DESELECT'); o.select_set(True); b.context.view_layer.objects.active = o
    look(k); bk.target = 'IMAGE_TEXTURES'; b.ops.object.bake(type='COMBINED')
    im.filepath_raw = os.path.join(OUT, k + '.exr'); im.file_format = 'OPEN_EXR'; im.save(); print('BAKED', k, size, flush=True)
unw.hide_render = False
sizes = {'rcp': SIZE * 2, 'rack': SIZE, 'desk': SIZE, 'room': SIZE, 'parts': SIZE // 4}
for k in ('parts', 'rcp', 'rack', 'desk', 'room'):
    # the lever moves, so its shadow must not stay on the panel
    if k == 'rcp':
        lev = unw.copy(); lev.data = unw.data.copy(); sc.collection.objects.link(lev); bm = bmesh.new(); bm.from_mesh(lev.data)
        gi = unw.vertex_groups['lever'].index; dl = bm.verts.layers.deform.active
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if gi in v[dl]], context='VERTS'); bm.to_mesh(lev.data); bm.free(); unw.hide_render = True
    bake(unw if k == 'parts' else static[k], k, sizes[k])
tx = static['text']; tx.data.color_attributes.new('Licht', 'BYTE_COLOR', 'CORNER'); tx.data.color_attributes.active_color_index = 0
b.ops.object.select_all(action='DESELECT'); tx.select_set(True); b.context.view_layer.objects.active = tx; look('text')
bk.target = 'VERTEX_COLORS'; b.ops.object.bake(type='COMBINED'); bk.target = 'IMAGE_TEXTURES'
unw.hide_render = False; b.data.objects.remove(lev, do_unlink=True)
b.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'regie-gebacken.blend'), compress=True)
print('DONE')
