# Packs the baked control room for the browser: src/simulator/world.ts reads the result.
#   blender -b <out dir>/regie-gebacken.blend -P export.py -- <bake dir> <target dir>
# room.bin (gzip): u32 length of the JSON, JSON, then 16 bit positions, UVs and 32 bit indices.
# room-*.webp: the baked light with the view transform of the films (AgX).
import bpy as b, gzip, json, os, struct, subprocess, sys
import numpy as np
SRC, DST = [os.path.abspath(a) for a in sys.argv[sys.argv.index('--') + 1:][:2]]
os.makedirs(DST, exist_ok=True); sc = b.context.scene
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGB'; sc.render.image_settings.color_depth = '8'
sc.view_settings.exposure += .25                                    # a screen at a desk is brighter than a film
C2 = -13.0
PIVOT = {'gamma': (-3.43, -2.03), 'knee': (-1.49, -2.03), 'sat': (.45, -2.03), 'hue': (2.39, -2.03),
         'whiteR': (-3.62, -5.74), 'whiteG': (-1.38, -5.74), 'whiteB': (.86, -5.74), 'blackR': (-3.62, -8.08), 'blackG': (-1.38, -8.08), 'blackB': (.86, -8.08)}

def tonemap(im, png): im.save_render(png, scene=sc)
def denoise(f):                                                     # Open Image Denoise through the compositor is overkill: 3 x 3 clamp of fireflies
    im = b.data.images.load(f); w, h = im.size; a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(h, w, 4)
    n = np.stack([np.roll(np.roll(a[:, :, :3], dy, 0), dx, 1) for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0))]); m = n.max(0) * 1.6 + .01
    a[:, :, :3] = np.minimum(a[:, :, :3], m); im.pixels.foreach_set(a.ravel()); return im
Q = {'rcp': 90, 'rack': 82, 'desk': 82, 'room': 84, 'parts': 90}
for k, q in Q.items():
    png = os.path.join(SRC, k + '.png'); tonemap(denoise(os.path.join(SRC, k + '.exr')), png)
    subprocess.run(['cwebp', '-quiet', '-q', str(q), '-m', '6', '-sharp_yuv', png, '-o', os.path.join(DST, f'room-{k}.webp')], check=True)

blob, meshes = bytearray(), []
def put(a):
    while len(blob) % 4: blob.append(0)
    o = len(blob); blob.extend(a.tobytes()); return o
def add(name, tex, me, keep=None, colour=None, pivot=None):
    me.calc_loop_triangles(); nt = len(me.loop_triangles)
    if not nt: return
    lt = np.empty(nt * 3, np.int64); me.loop_triangles.foreach_get('loops', lt); vt = np.empty(nt * 3, np.int64); me.loop_triangles.foreach_get('vertices', vt)
    if keep is not None: s = np.repeat(keep[vt].reshape(-1, 3).all(1), 3); lt, vt = lt[s], vt[s]
    co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); p = co.reshape(-1, 3)[vt]
    p = np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1)                   # z up -> y up
    if pivot is not None: p = p - np.array(pivot, np.float32)
    lo, hi = p.min(0), p.max(0); span = np.maximum(hi - lo, 1e-4); cols = [np.round((p - lo) / span * 65535).astype(np.uint16)]
    if tex:
        uv = np.empty(len(me.loops) * 2, np.float32); me.uv_layers.active.data.foreach_get('uv', uv); cols.append(np.round(np.clip(uv.reshape(-1, 2)[lt], 0, 1) * 65535).astype(np.uint16))
    if colour is not None: cols.append(colour[lt].astype(np.uint16))
    u, inv = np.unique(np.concatenate(cols, 1), axis=0, return_inverse=True); inv = inv.ravel()
    m = dict(name=name, tex=tex, n=len(u), lo=[round(float(v), 4) for v in lo], span=[round(float(v), 4) for v in span], pos=put(u[:, :3].astype(np.uint16)), idx=put(inv.astype(np.uint32)), ni=len(inv))
    if tex: m['uv'] = put(u[:, 3:5].astype(np.uint16))
    if colour is not None: m['col'] = put(u[:, -3:].astype(np.uint8))
    if pivot is not None: m['at'] = [round(float(v), 4) for v in pivot]
    meshes.append(m); print('MESH', name, len(u), len(inv) // 3)

O = b.data.objects
for k in ('room', 'rack', 'desk', 'rcp'): add(k, k, O[k].data)
t = O['text'].data; ca = t.color_attributes[0]; n = len(ca.data); c = np.empty(n * 4, np.float32); ca.data.foreach_get('color', c)
w = 256; h = (n + w - 1) // w; im = b.data.images.new('tx', w, h, float_buffer=True); im.colorspace_settings.name = 'Linear Rec.709'
a = np.ones((h * w, 4), np.float32); a[:n] = c.reshape(-1, 4); a[:, 3] = 1; im.pixels.foreach_set(a.ravel()); f = os.path.join(SRC, 'text.png'); tonemap(im, f)
im = b.data.images.load(f); im.colorspace_settings.name = 'Non-Color'; q = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(q)
add('text', None, t, colour=np.round(q.reshape(-1, 4)[:n, :3] * 255))
P = O['parts']; me = P.data; grp = np.full(len(me.vertices), -1)
for v in me.vertices:
    for g in v.groups:
        if g.weight > .5: grp[v.index] = g.group
for g in P.vertex_groups:
    if not (g.name.startswith('knob') or g.name == 'lever'): continue
    pv = (C2 + .83, 3.4, 15.0) if g.name == 'lever' else (C2 + PIVOT[g.name[5:]][0], 3.0, -PIVOT[g.name[5:]][1])
    add(g.name, 'parts', me, keep=grp == g.index, pivot=pv)
for o in sc.objects:
    if o.name.startswith('tally_'): add(o.name, None, o.data)
    if o.name.startswith('screen_'):
        me = o.data.copy(); me.transform(o.matrix_world); add(o.name, 'live', me)
head = json.dumps({'meshes': meshes}, separators=(',', ':')).encode()
while (len(head) + 4) % 4: head += b' '
raw = struct.pack('<I', len(head)) + head + bytes(blob)
open(os.path.join(DST, 'room.bin'), 'wb').write(gzip.compress(raw, 9, mtime=0))
print('EXPORT', len(raw), {f: os.path.getsize(os.path.join(DST, f)) for f in sorted(os.listdir(DST))})
