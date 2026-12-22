# 3D control room and camera pictures of the shading simulator

The files in `src/simulator/assets` are generated with Blender 5.2 from the two scenes of the tutorial
films, `Bildregie.blend` and `Lichtstudio.blend`. The scenes are not in this repository. Work on copies.

```sh
# camera pictures: presenter, board and card (about a minute each)
blender -b Lichtstudio.blend -P scripts/simulator3d/studio.py -- out/feed studio 128
blender -b Lichtstudio.blend -P scripts/simulator3d/studio.py -- out/feed window 128
ffmpeg -i out/feed/studio.png -vf scale=640:360:flags=area -pix_fmt rgb24 src/simulator/assets/plate-studio.png
ffmpeg -i out/feed/window.png -vf scale=640:360:flags=area -pix_fmt rgb24 src/simulator/assets/plate-window.png

# room: split off the moving parts, bake the light, pack for the browser (needs cwebp)
blender -b Bildregie.blend -P scripts/simulator3d/regie.py -- out/room 64 2048
blender -b out/room/regie-gebacken.blend -P scripts/simulator3d/export.py -- out/room src/simulator/assets
```

`plates.json` holds the places of the chart, the card and the window in the picture (`out/feed/*.json`).
