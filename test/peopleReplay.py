"""Offline MJPEG test stimulus for #414. Uses only repository assets."""
import json
import math
from pathlib import Path
from time import perf_counter_ns

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'src/simulator/people/assets'
DATA = json.loads((ASSETS / 'people.json').read_text())
GEOMETRY = (ASSETS / 'people.bin').read_bytes()
cv2.setNumThreads(1)
cv2.ocl.setUseOpenCL(False)


def actor(role, yaw):
    """Render the local actors' textured head meshes in the rest pose."""
    meta = DATA['people'][role]
    def vertices(n, attr, dtype='<u2'):
        return np.frombuffer(GEOMETRY, dtype, n * meta['verts'], meta[attr]).reshape((-1, n))
    xyz = vertices(3, 'pos') / 65535 * meta['size'] + meta['lo']
    uv = vertices(2, 'uv') / 65535 * meta['uvSize'] + meta['uvLo']
    offset, count = meta['index']
    faces = np.frombuffer(GEOMETRY, '<u2', count, offset).reshape((-1, 3))
    c, s = math.cos(yaw), math.sin(yaw)
    x, y, z = xyz.T
    screen = np.column_stack((180 - (x*c + z*s)*10, 25 + (meta['size'][1] - y)*10))
    pixels = np.round(screen).astype('int32')
    layers, start = [], 0
    for part, size in meta['groups']:
        indices = faces[start:start + size // 3]
        start += size // 3
        if part == 'body':
            continue
        name = 'glasses-opacity' if part == 'glasses' else part
        texture = cv2.imread(str(ASSETS / f'{role}-{name}-color.webp'), cv2.IMREAD_UNCHANGED)
        u, v = uv[indices].mean(axis=1).T
        h, w = texture.shape[:2]
        colours = texture[np.round((1-v)*(h-1)).astype(int), np.round(u*(w-1)).astype(int)]
        for depth, tri, colour in zip((z*c-x*s)[indices].mean(axis=1), pixels[indices], colours):
            if len(colour) == 4 and colour[3] < 128:
                continue
            layers.append((depth, tri, colour[:3].tolist()))
    sprite = np.zeros((340, 360, 4), np.uint8)
    for _, tri, colour in sorted(layers, key=lambda a: -a[0]):
        cv2.fillConvexPoly(sprite, tri, colour + [255])
    return sprite


# BlazeFace short-range 128: two repeated anchors on 16x16, six on 8x8.
ANCHORS = np.asarray([[(x+.5) * 128 / n, (y+.5) * 128 / n]
                      for n, repeat in [(16, 2), (8, 6)]
                      for y in range(n) for x in range(n) for _ in range(repeat)])
NET = cv2.dnn.readNetFromTFLite(str(ROOT / 'public/models/blaze_face_short_range.tflite'))


def detect(frame):
    h, w = frame.shape[:2]
    box = np.zeros((128, 128, 3), np.uint8)
    box[28:100] = cv2.resize(frame, (128, 72), interpolation=cv2.INTER_AREA)
    NET.setInput(cv2.dnn.blobFromImage(box, 1/127.5, mean=(127.5,)*3, swapRB=True))
    scores, coords = NET.forward(['classificators', 'regressors'])
    scores = scores[0, :, 0]
    keep = scores > 0
    x, y = (ANCHORS[keep] + coords[0, keep, :2]).T
    dx, dy = coords[0, keep, 2:4].T
    candidates = np.column_stack((x-dx/2, y-dy/2-28, dx, dy)) * w/128
    conf = 1/(1+np.exp(-scores[keep]))
    return [candidates[i].tolist() for i in cv2.dnn.NMSBoxes(candidates.tolist(), conf.tolist(), .5, .3)]


def frame_at(source, number, actors, background):
    h, w = background.shape[:2]
    frame = background.copy()
    t = number // 5
    scale = h / 720 * (1.0, .86, 1.06, .94)[source]
    light = .81 + .16 * math.sin(number * .06 + source)
    if 20 <= t < 25 or (source == 0 and 10 <= t < 15):
        return frame
    for person in (0, 1):
        right = (person == 1) ^ bool(source % 2) ^ (t >= 25 or (source in (0, 2) and t >= 15))
        x = int(w * ((.7 if right else .3) + .022 * math.sin(number * .055 + source + person)))
        y = int(h * (.08 + .013 * math.sin(number * .13 + source)))
        role = 2 if person == 0 and 33 <= t < 38 else person
        sprite = actors[role]
        a, b = sprite.shape[:2]
        x0 = x - b//2
        coat = np.array([(35, 40, 211), (203, 67, 29), (40, 196, 53)][role])
        col = (coat * light).astype(int).tolist()
        cv2.ellipse(frame, (x, y + a + int(scale*128)), (int(225*scale), int(142*scale)), 0, 0, 360, col, -1)
        cv2.rectangle(frame, (x-int(225*scale), y + a + int(scale*128)), (x+int(225*scale), h), col, -1)
        cv2.copyTo(cv2.convertScaleAbs(sprite[:,:,:3], alpha=light), sprite[:,:,3], frame[y:y+a,x0:x0+b])
        if source == 2 and person == 0 and 10 <= t < 15:
            cv2.rectangle(frame, (x-b//4, 0), (x+b//8,h), (60, 58, 60), -1)
    return frame


def produce(pipe):
    import base64
    actors, backgrounds = [], []
    for i, (h, angle, zoom) in enumerate([(1080, -.26, 1.), (720, .30, .86), (1080, .18, 1.06), (720, -.13, .94)]):
        actors.append([cv2.resize(actor(role, angle), None, fx=h/720*zoom, fy=h/720*zoom)
                       for role in ['guest', 'presenter', 'sound']])
        w = h * 16 // 9
        backdrop = np.full((h, w, 3), (61, 43, 29), np.uint8)
        for x in range(0, w, w//12):
            cv2.rectangle(backdrop, (x, 0), (x + 14, h), (104, 73, 55), -1)
        backgrounds.append(backdrop)
    # The model and decoder are already warm during the timed run.
    for i in range(4):
        for _ in range(3):
            detect(frame_at(i, 0, actors[i], backgrounds[i]))
    for number in range(250):
        batch = []
        for i in range(4):
            frame = frame_at(i, number, actors[i], backgrounds[i])
            ok, jpeg = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 86])
            assert ok
            start = perf_counter_ns()
            decoded = cv2.imdecode(jpeg, cv2.IMREAD_COLOR)
            after_decode = perf_counter_ns()
            if number % 5:
                continue
            boxes = detect(decoded)
            after_detect = perf_counter_ns()
            # Preserve the decoded garment samples for the real TS hue sampler.
            # Only synthetic fixtures cross this in-memory subprocess pipe.
            small = cv2.cvtColor(cv2.resize(decoded, (128, 72), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2RGBA)
            batch.append(dict(w=frame.shape[1], h=frame.shape[0], boxes=boxes,
                              decode=(after_decode-start)/1e6, infer=(after_detect-after_decode)/1e6,
                              pixels=base64.b64encode(small).decode('ascii') if pipe else None))
        if batch and pipe:
            print(json.dumps(batch))
        if batch and not pipe:
            print(number//5, [len(b['boxes']) for b in batch])


if __name__ == '__main__':
    import sys
    if sys.argv[1:] == ['--sprites'] and not sys.stdout.isatty():
        import base64
        print(json.dumps([[base64.b64encode(cv2.imencode('.png', actor(role, yaw))[1]).decode('ascii')
                           for role in ['guest', 'presenter', 'sound']] for yaw in [-.26, .30, .18, -.13]]))
    else:
        produce(sys.argv[1:] == ['--pipe'] and not sys.stdout.isatty())
