# Camera pictures of the simulator from the portrait set of the tutorial films (Lichtstudio.blend):
# the presenter next to a board for the 24 colour fields and a grey card, scene-linear BT.709.
#   blender -b Lichtstudio.blend -P studio.py -- <out dir> <studio|window> [samples] [reuse]
# reuse: only the last step again, from the EXR of an earlier run.
# Board and card are rendered with a plain 50 % surface; src/simulator/scene.ts puts the published
# colour values on top. Output: 8 bit PNG, value = (linear / RANGE) ^ (1 / GAMMA).
import bpy as b, json, math, os, sys
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view
import numpy as np

args = sys.argv[sys.argv.index('--') + 1:]
OUT = os.path.abspath(args[0]); WHICH = args[1]; SAMPLES = int(args[2]) if len(args) > 2 else 256
W, H, RANGE, GAMMA = 960, 540, 2.0, 2.4
SET = .7                                                            # the set against the boards: the key light is closer to the face
os.makedirs(OUT, exist_ok=True)
sc = b.context.scene; sc.frame_set(39)
p = b.context.preferences.addons['cycles'].preferences
for kind in ('METAL', 'OPTIX', 'CUDA'):
    try: p.compute_device_type = kind
    except TypeError: continue
    p.get_devices()
    for d in p.devices: d.use = d.type == kind
    sc.cycles.device = 'GPU'; break

def material(name, col, rough=1, emit=0):
    a = b.data.materials.new(name); a.use_nodes = True; s = a.node_tree.nodes['Principled BSDF']
    s.inputs['Base Color'].default_value = (*col, 1); s.inputs['Roughness'].default_value = rough; s.inputs['Specular IOR Level'].default_value = 0 if rough == 1 else .3
    if emit: s.inputs['Emission Color'].default_value = (*col, 1); s.inputs['Emission Strength'].default_value = emit
    return a
def box(name, x, y, z, w, d, h, mat, bevel=0):
    b.ops.mesh.primitive_cube_add(size=1, location=(x, y, z)); o = b.context.object; o.name = name; o.scale = (w, d, h); b.ops.object.transform_apply(location=False, rotation=False)
    if bevel: f = o.modifiers.new('Radius', 'BEVEL'); f.width = bevel; f.segments = 3
    o.data.materials.append(mat); return o

for c in ('Grautreppe · 11', 'Farbtafel · 24 + 4'):
    for o in list(b.data.collections[c].objects): b.data.objects.remove(o, do_unlink=True)
for o in list(sc.objects):                                          # old board, its stand stays
    if o.type == 'MESH' and abs(o.matrix_world.translation.x + 18.7) < .1 and o.dimensions.x > 10: b.data.objects.remove(o, do_unlink=True)
half = material('Halb', (.5, .5, .5)); frame = b.data.materials['Klemmbrett']; rim = material('Kartenrand', (.72, .72, .7))
CHART = dict(x=-18.9, z=4.6, w=18.6, h=12.4); CARD = dict(x=-18.9, z=-5.3, w=9.2, h=5); Y = -13.9
box('Tafel', CHART['x'], Y + .2, CHART['z'], CHART['w'] + .8, .35, CHART['h'] + .8, frame, .12)
box('Felder', CHART['x'], Y, CHART['z'], CHART['w'], .02, CHART['h'], half)
box('Karte', CARD['x'], Y + .2, CARD['z'], CARD['w'] + .5, .3, CARD['h'] + .5, rim, .1)
box('Grau', CARD['x'], Y, CARD['z'], CARD['w'], .02, CARD['h'], half)

cam = sc.camera; cam.animation_data_clear(); cam.data.animation_data_clear()
cam.location = (0, -124, 13); cam.rotation_euler = (math.pi / 2, 0, 0); cam.data.lens = 60; cam.data.shift_y = -.045; cam.data.dof.use_dof = True
cam.data.dof.focus_distance = 114; cam.data.dof.aperture_fstop = .16
L = b.data.objects
tube = [o for o in sc.objects if o.type == 'MESH' and abs(o.matrix_world.translation.x - 25) < .1 and abs(o.matrix_world.translation.y - 11) < .1]
glow = b.data.materials['RGB · Diffusion'].node_tree.nodes['Principled BSDF']
b.data.materials['RGB · Diffusion'].node_tree.animation_data_clear()
glow.inputs['Emission Color'].default_value = (1, 1, 1, 1); glow.inputs['Base Color'].default_value = (.6, .6, .6, 1); glow.inputs['Emission Strength'].default_value = 1
win = None
if WHICH == 'window':
    for o in tube: b.data.objects.remove(o, do_unlink=True)
    white = b.data.materials.new('Rahmen'); white.use_nodes = True; white.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.32, .31, .3, 1)
    x0, x1, z0, z1, y = 23, 43, 0, 33, 47.5
    n = 256; u, v = np.meshgrid((np.arange(n) + .5) / n, (np.arange(n) + .5) / n)          # v runs up in the texture
    cloud = .5 + .5 * np.sin(5 * u + 3 * np.sin(4 * (1 - v) + 1)) * np.cos(6 * (1 - v) - 2 * u)
    t = np.clip((cloud - .15) / .75, 0, 1); l = 1.1 + .4 * t * t * (3 - 2 * t)
    im = b.data.images.new('Himmel', n, n, float_buffer=True); im.colorspace_settings.name = 'Linear Rec.709'
    im.pixels.foreach_set(np.stack([l * .965, l * .99, l, np.ones_like(l)], -1).astype(np.float32).ravel())
    b.ops.mesh.primitive_plane_add(size=1, location=((x0 + x1) / 2, y, (z0 + z1) / 2), rotation=(math.pi / 2, 0, 0)); win = b.context.object; win.scale = (x1 - x0, z1 - z0, 1)
    m = b.data.materials.new('Himmel'); m.use_nodes = True; t = m.node_tree; t.nodes.clear()
    tex = t.nodes.new('ShaderNodeTexImage'); tex.image = im; em = t.nodes.new('ShaderNodeEmission'); em.name = 'E'; o = t.nodes.new('ShaderNodeOutputMaterial'); t.links.new(tex.outputs[0], em.inputs[0]); t.links.new(em.outputs[0], o.inputs[0]); win.data.materials.append(m)
    for a in ((x0 - 1.6, x0, z0 - 1.6, z1 + 1.6), (x1, x1 + 1.6, z0 - 1.6, z1 + 1.6), (x0, x1, z1, z1 + 1.6), (x0 - 3, x1 + 3, z0 - 2.4, z0 - .02), ((x0 + x1) / 2 - .5, (x0 + x1) / 2 + .5, z0, z1), (x0, x1, 15, 16)):
        box('Rahmen', (a[0] + a[1]) / 2, 46.3, (a[2] + a[3]) / 2, a[1] - a[0], {z0 - 2.4: 3.6, 15: 1.2, z0: 1.6}.get(a[2], 2.6), a[3] - a[2], white, .2)
    for n_ in ('LED · Rückwand', 'LED · Streiflicht'): L[n_].data.animation_data_clear(); L[n_].data.color = (.86, .93, 1)
for o in sc.objects:
    if o.type == 'LIGHT': o.data.animation_data_clear(); o.animation_data_clear()
L['LED · Rückwand'].data.energy = 5200; L['LED · Streiflicht'].data.energy = 1900 if WHICH == 'window' else 1100

sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W * 2, H * 2, 100
sc.cycles.samples = SAMPLES; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 6; sc.cycles.diffuse_bounces = 3
sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '32'; sc.render.image_settings.color_mode = 'RGB'
REUSE = 'reuse' in args
def render(pct=100):
    f = os.path.join(OUT, WHICH + '.exr'); sc.render.filepath = f; sc.render.resolution_percentage = pct
    if not REUSE: b.ops.render.render(write_still=True)
    im = b.data.images.load(f, check_existing=False); w, h = im.size; a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); b.data.images.remove(im)
    return a.reshape(h, w, 4)[::-1, :, :3].copy()
def rect(cx, cz, w, h, y=Y - .01):
    q = [world_to_camera_view(sc, cam, Vector((cx + s * w / 2, y, cz + t * h / 2))) for s, t in ((-1, 1), (1, -1))]
    return [q[0].x, 1 - q[0].y, q[1].x, 1 - q[1].y]
b.context.view_layer.update()
rects = {'chart': rect(**dict(cx=CHART['x'], cz=CHART['z'], w=CHART['w'], h=CHART['h'])), 'card': rect(CARD['x'], CARD['z'], CARD['w'], CARD['h'])}
if win: rects['window'] = rect((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, 47.4)
rects['face'] = [round(c, 4) for c in (lambda q: (q.x, 1 - q.y))(world_to_camera_view(sc, cam, Vector((0, -9, 11))))]
def white(a):                                                       # light on the white field (bottom left)
    h, w = a.shape[:2]; x0_, y0_, x1_, y1_ = rects['chart']; cw, ch = (x1_ - x0_) / 6, (y1_ - y0_) / 4
    return a[int((y0_ + 3.25 * ch) * h):int((y0_ + 3.75 * ch) * h), int((x0_ + .25 * cw) * w):int((x0_ + .75 * cw) * w)].mean((0, 1)) / .5
wl = white(render(35)); print('WHITE', wl)
glow.inputs['Emission Strength'].default_value = .80 * wl.mean() / SET
if win: win.data.materials[0].node_tree.nodes['E'].inputs['Strength'].default_value = float(wl.mean()) / SET
a = render(); a /= white(a)
a = a.reshape(H, 2, W, 2, 3).mean((1, 3))                           # 1920 → 960
board = np.zeros((H, W, 1), bool)
for r in ('chart', 'card'):
    x0_, y0_, x1_, y1_ = rects[r]; board[int(y0_ * H):int(np.ceil(y1_ * H)), int(x0_ * W):int(np.ceil(x1_ * W))] = True
# reflections on the lamp and shiny skin roll off below white, only the window is brighter
def roll(x, k=.75, r=.2): return np.where(x > k, k + r * (1 - np.exp(-np.maximum(x - k, 0) / r)), x)
sky = np.zeros((H, W, 1), bool)
if win: x0_, y0_, x1_, y1_ = rects['window']; sky[int(y0_ * H):int(np.ceil(y1_ * H)), int(x0_ * W):int(np.ceil(x1_ * W))] = True
a = np.where(board, a, np.where(sky, a * SET, roll(a * SET)))
for r in ('chart', 'card'):                                         # the light on the boards is levelled to a quarter of its fall-off
    x0_, y0_, x1_, y1_ = rects[r]; s = np.s_[int(y0_ * H) + 1:int(y1_ * H), int(x0_ * W) + 1:int(x1_ * W)]
    print(r, 'light', (a[s] / .5).min((0, 1)), (a[s] / .5).max((0, 1))); a[s] = .5 * (1 + .25 * (a[s] / .5 - 1))
v = np.clip(a / RANGE, 0, 1) ** (1 / GAMMA)
im = b.data.images.new('out', W, H, alpha=False); im.colorspace_settings.name = 'sRGB'
px = np.ones((H, W, 4), np.float32); px[:, :, :3] = v[::-1]; im.pixels.foreach_set(px.ravel()); im.filepath_raw = os.path.join(OUT, WHICH + '.png'); im.file_format = 'PNG'; im.save()
json.dump({k: [round(c, 5) for c in q] for k, q in rects.items()}, open(os.path.join(OUT, WHICH + '.json'), 'w'))
print('RECTS', rects); print('PERC', np.percentile(a.mean(2), [1, 10, 50, 90, 99, 99.9]))
