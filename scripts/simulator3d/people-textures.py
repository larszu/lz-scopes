"""Textures of the simulator's people: Rocketbox TGA → WebP. python3 people-textures.py <source> <out> (needs Pillow)

One file per role and part: colour 1024, normals 512, hair and glasses 1024 with alpha."""
import os, re, sys
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageFilter
SRC, OUT = sys.argv[1:3]
def job(f):
    role, name = f.split('__'); part = re.sub(r'^[mf]\d+_', '', name)[:-4]
    im = Image.open(f'{SRC}/src/{f}'); alpha = 'opacity' in part and 'color' in part
    size = 512 if 'normal' in part or 'glasses' in part else 1024
    im = im.convert('RGBA' if alpha else 'RGB').resize((size, size), Image.LANCZOS)
    if not alpha and 'normal' not in part: im = im.filter(ImageFilter.UnsharpMask(0.8, 60, 0))
    out = f'{OUT}/{role}-{part.replace("_", "-")}.webp'; im.save(out, quality=78 if 'normal' in part else 84, method=6, exact=alpha); return os.path.getsize(out), os.path.basename(out)
os.makedirs(OUT, exist_ok=True)
with ThreadPoolExecutor(4) as ex: done = sorted(ex.map(job, [f for f in os.listdir(SRC + '/src') if f.endswith('.tga')]), key=lambda x: x[1])
for s, n in done: print(s // 1024, 'KB', n)
print('total', sum(s for s, _ in done) // 1024, 'KB')
