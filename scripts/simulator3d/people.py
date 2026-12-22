"""People of the shading simulator: Microsoft Rocketbox avatars and animations (MIT) → one binary file.

  Blender -b -P scripts/simulator3d/people.py -- <source> <out>

<source>/src/<role>__<file> = FBX and TGA of one avatar, <source>/anim/<m|f>_<clip>.fbx = animations
(scripts/simulator3d/people-files.py writes the download list). Written: <out>/people.bin with meshes, skeletons
and clips, layout in people.json; textures: scripts/simulator3d/people-textures.py.

Everything in centimetres, y up, looking towards -z. A clip holds rotations relative to the parent bone, so
it fits every avatar: they all have the bones of the same Biped. Faces are moved by the game, not by clips."""
import json, math, os, struct, sys
import bpy, numpy as np
from mathutils import Matrix, Quaternion

SRC, OUT = sys.argv[sys.argv.index('--') + 1:][:2]
# Blender: z up, avatars look to -y → three.js: y up, looking to -z
WORLD = Matrix.Rotation(math.pi, 4, 'Y') @ Matrix.Rotation(-math.pi / 2, 4, 'X') @ Matrix.Scale(100, 4)
FACE = ('Eye', 'Jaw', 'Lip', 'Tongue', 'Mouth', 'Masseter', 'Caninus', 'Cheek', 'brow', 'Nose')
# clip: (samples per second, longest length in seconds)
CLIPS = {'idle_neutral_01': (10, 12), 'idle_breathe_01': (10, 12), 'idle_look_around_01': (10, 12), 'walk_neutral': (30, 9), 'run_neutral': (30, 9),
         'sit_table_idle_neutral_01': (10, 10), 'sit_chair_idle_neutral_01': (10, 10), 'gestic_talk_neutral_01': (10, 36), 'gestic_talk_relaxed_01': (10, 36),
         'gestic_listen_neutral_01': (10, 14), 'gestic_listen_accept_01': (10, 14), 'moderate_01': (10, 36), 'work_table': (12, 16), 'work_mid': (12, 16),
         'claphands_01': (20, 8), 'wave_01': (15, 8), 'gestic_presentation_left_01': (12, 8), 'crouch_idle': (8, 8)}
blob = bytearray(); info = {'bones': None, 'parents': None, 'people': {}, 'clips': {'m': {}, 'f': {}}}

def put(a):
    while len(blob) % 4: blob.append(0)
    at = len(blob); blob.extend(a.tobytes()); return at

def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.fbx(filepath=path)
    return next(o for o in bpy.data.objects if o.type == 'ARMATURE')

def rigid(m):
    q = m.to_quaternion(); q.normalize(); return Matrix.Translation(m.to_translation()) @ q.to_matrix().to_4x4()

def person(role, path):
    arm = load(path); mesh = next(o for o in bpy.data.objects if o.type == 'MESH')
    names = [b.name for b in arm.data.bones]
    if info['bones'] is None:
        info['bones'] = names; info['parents'] = [names.index(b.parent.name) if b.parent else -1 for b in arm.data.bones]
    miss = [n for n in info['bones'] if n not in names]
    if miss: print('BONES MISSING', role, miss)
    glob = {b.name: rigid(WORLD @ arm.matrix_world @ b.matrix_local) for b in arm.data.bones}
    rest = np.zeros((len(info['bones']), 7), np.float32)
    for i, n in enumerate(info['bones']):
        if n not in glob: rest[i, 6] = 1; continue
        par = info['parents'][i]; loc = glob[info['bones'][par]].inverted() @ glob[n] if par >= 0 else glob[n]
        q = loc.to_quaternion(); rest[i] = [*loc.to_translation(), q.x, q.y, q.z, q.w]
    me = mesh.data; me.calc_loop_triangles(); M = WORLD @ mesh.matrix_world; N = M.to_3x3().inverted().transposed()
    uv = me.uv_layers[0].data; group = {g.index: info['bones'].index(g.name) for g in mesh.vertex_groups if g.name in info['bones']}
    seen, P, NO, UV, SI, SW, parts = {}, [], [], [], [], [], {}
    normals = me.corner_normals
    for tri in me.loop_triangles:
        for li in tri.loops:
            vi = me.loops[li].vertex_index; u = uv[li].uv; no = (N @ normals[li].vector).normalized()
            k = (vi, round(u[0], 5), round(u[1], 5), round(no.x, 2), round(no.y, 2), round(no.z, 2), tri.material_index)
            if k not in seen:
                seen[k] = len(P); P.append((M @ me.vertices[vi].co)[:]); NO.append(no[:]); UV.append((u[0], u[1]))
                w = sorted(((g.weight, group[g.group]) for g in me.vertices[vi].groups if g.group in group and g.weight > 0), reverse=True)[:4] or [(1, 0)]
                s = sum(x[0] for x in w); w = [(x[0] / s, x[1]) for x in w] + [(0, 0)] * (4 - len(w))
                q = [int(round(x[0] * 255)) for x in w]; q[0] += 255 - sum(q); SI.append([x[1] for x in w]); SW.append(q)
            parts.setdefault(tri.material_index, []).append(seen[k])
    P = np.array(P); lo = P.min(0); size = P.max(0) - lo; UV = np.array(UV); assert len(P) < 65536
    mats = [me.materials[i].name for i in sorted(parts)]; idx = np.concatenate([np.array(parts[i], np.uint16) for i in sorted(parts)])
    uvlo = UV.min(0); uvs = np.maximum(UV.max(0) - uvlo, 1e-6)
    info['people'][role] = {
        'verts': len(P), 'index': [put(idx), len(idx)], 'groups': [[mats[n].split('_', 1)[1], len(parts[i])] for n, i in enumerate(sorted(parts))],
        'pos': put(np.round((P - lo) / size * 65535).astype(np.uint16)), 'lo': lo.round(4).tolist(), 'size': size.round(4).tolist(),
        'normal': put(np.round(np.array(NO) * 127).astype(np.int8)), 'uv': put(np.round((UV - uvlo) / uvs * 65535).astype(np.uint16)), 'uvLo': uvlo.round(5).tolist(), 'uvSize': uvs.round(5).tolist(),
        'si': put(np.array(SI, np.uint8)), 'sw': put(np.array(SW, np.uint8)), 'rest': put(rest),
        'hip': round(float(glob['Bip01 Pelvis'].to_translation().y), 3), 'sex': 'f' if os.path.basename(path).split('__')[1].find('Female') >= 0 else 'm'}
    print('PERSON', role, len(P), 'verts', len(idx) // 3, 'tris', mats, 'height', round(float(size[1]), 1))

def close(Q, rate):
    """A clip that was cut off returns to its beginning in the last second."""
    m = min(len(Q) // 3, int(rate * 1.2))
    if np.abs(Q[-1] - Q[0]).max() < 0.02: return
    for k in range(m):
        u = (k + 1) / m; u = u * u * (3 - 2 * u); n = len(Q) - m + k; a = Q[0] * np.where(np.sum(Q[0] * Q[n], 1) < 0, -1, 1)[:, None]
        Q[n] = Q[n] * (1 - u) + a * u; Q[n] /= np.linalg.norm(Q[n], axis=1)[:, None]

def clip(sex, name, rate, longest):
    path = f'{SRC}/anim/{sex}_{name}.fbx'
    if not os.path.exists(path): print('NO CLIP', sex, name); return
    arm = load(path); sc = bpy.context.scene; fps = sc.render.fps
    act = next(a for a in bpy.data.actions if a.name.startswith('Bip01|')); a, b = act.frame_range
    moving = [i for i, n in enumerate(info['bones']) if n in arm.pose.bones and not any(f in n for f in FACE)]
    count = max(2, int(round(min((b - a) / fps, longest) * rate)) + 1); step = fps / rate
    if (b - a) / fps <= longest: step = (b - a) / (count - 1)
    Q = np.zeros((count, len(moving), 4)); HIP = np.zeros((count, 3)); helper = bpy.data.objects.get('MotionExtractionHelper'); go = []
    for n in range(count):
        f = a + n * step; sc.frame_set(int(f), subframe=f % 1)
        g = {i: rigid(WORLD @ arm.matrix_world @ arm.pose.bones[info['bones'][i]].matrix) for i in moving}
        for j, i in enumerate(moving):
            par = info['parents'][i]; q = (g[par].inverted() @ g[i] if par in g else g[i]).to_quaternion()
            Q[n, j] = [q.x, q.y, q.z, q.w]
        HIP[n] = g[0].to_translation()[:]
        if helper: go.append((WORLD @ helper.matrix_world).to_translation()[:])
    for n in range(1, count): Q[n][np.sum(Q[n] * Q[n - 1], 1) < 0] *= -1
    close(Q, rate)
    T = (count - 1) * step / fps; still = np.abs(Q - Q[:1]).max((0, 2)) < 0.004
    # hips relative to where the body stands; a helper carries the way of walking clips
    go = np.array(go) if go else np.zeros((count, 3)); way = go[-1] - go[0]; HIP[:, [0, 2]] -= (go - go[0])[:, [0, 2]] if np.abs(HIP[-1, 2] - HIP[0, 2]) > 20 else 0
    q16 = lambda x: np.round(x * 32767).astype(np.int16)
    fix = [moving[j] for j in range(len(moving)) if still[j]]; run = [moving[j] for j in range(len(moving)) if not still[j]]
    info['clips'][sex][name] = {'n': count, 't': round(T, 4), 'way': round(float(np.hypot(way[0], way[2])), 2), 'hip': put(HIP.astype(np.float32)), 'hipRest': round(float((WORLD @ arm.matrix_world @ arm.data.bones['Bip01 Pelvis'].matrix_local).to_translation().y), 3),
        'fix': fix, 'fixQ': put(q16(Q[0][still])), 'run': run, 'runQ': put(q16(Q[:, ~still].transpose(1, 0, 2)))}
    print('CLIP', sex, name, count, 'samples', round(T, 2), 's, way', [round(float(v), 1) for v in way], 'moving', len(run), 'hip', HIP[0].round(1).tolist(), 'loop error', round(float(np.abs(Q[-1] - Q[0]).max()), 3))

for f in sorted(os.listdir(SRC + '/src')):
    if f.endswith('.fbx'): person(f.split('__')[0], f'{SRC}/src/{f}')
for sex in 'mf':
    for name, (rate, longest) in CLIPS.items(): clip(sex, name, rate, longest)
os.makedirs(OUT, exist_ok=True)
open(OUT + '/people.bin', 'wb').write(blob); json.dump(info, open(OUT + '/people.json', 'w'), separators=(',', ':'))
print('WRITTEN', len(blob), 'bytes')
