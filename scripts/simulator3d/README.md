# 3D control room and camera pictures of the shading simulator

The files in `src/simulator/assets` are generated with Blender 5.2 from the two scenes of the tutorial
films, `Bildregie.blend` and `Lichtstudio.blend`. The scenes are not in this repository. Work on copies.

```sh
# camera pictures: presenter, board and card (about a minute each)
blender -b Lichtstudio.blend -P scripts/simulator3d/studio.py -- out/feed studio 128
blender -b Lichtstudio.blend -P scripts/simulator3d/studio.py -- out/feed window 128
ffmpeg -i out/feed/studio.png -vf scale=640:360:flags=area -pix_fmt rgb24 src/simulator/assets/plate-studio.png
ffmpeg -i out/feed/window.png -vf scale=640:360:flags=area -pix_fmt rgb24 src/simulator/assets/plate-window.png

# concert stage: panorama (a minute), 42 poses (about 12 s each, can be split with from/to), pack (needs cwebp)
blender -b Lichtstudio.blend -P scripts/simulator3d/buehne.py -- out/stage stage 200
blender -b Lichtstudio.blend -P scripts/simulator3d/buehne.py -- out/stage poses 256 0 42
blender -b -P scripts/simulator3d/buehne.py -- out/stage pack src/simulator/assets

# room: split off the moving parts, bake the light, pack for the browser (needs cwebp)
blender -b Bildregie.blend -P scripts/simulator3d/regie.py -- out/room 64 2048
blender -b out/room/regie-gebacken.blend -P scripts/simulator3d/export.py -- out/room src/simulator/assets
```

`plates.json` holds the places of the chart, the card and the window in the picture (`out/feed/*.json`).

## Concert stage (`buehne.py`, `src/simulator/stage.ts`)

The stage is not a film but a set of parts that the browser mixes in linear light, 640 × 360, with the
same coding as the plates (`linear = 2 · (code / 255) ^ 2.4`):

- `stage.webp`: panorama of the stage with haze and the lamps you see. The camera pans in it.
- `stage-poses-*.webp`: standing, walking and turning, a row per pose. Each row holds the artist lit with
  white light from five directions (front left, front right, followspot, back left, back right) and the
  coverage. The brightness and colour of each direction come from the lamps in the table.
- `stage.json`: the table. Lengths in metres, x to the right as seen from the audience, y away from the
  audience, z up, stage floor = 0.

`lamps` in `stage.json` is written from `LAMPS` in `buehne.py`:

| Field | Meaning |
|---|---|
| `id`, `kind` | name and kind of the lamp |
| `use` | `front` and `back` light the artist, `effect` is only part of the panorama, `followspot` moves with the artist |
| `pos`, `aim` | place of the lamp and the point it is focused on, `[x, y, z]`; for the followspot `aim` is the start |
| `colour` | linear BT.709 |
| `level` | light on a white surface that faces the lamp at `aim`, 1 = nominal white, 0 = the lamp is out |
| `beam`, `field` | full angle in degrees at half and at a tenth of the level |

`lightAt(x, spotX, lamps)` in `stage.ts` takes any list of such lamps. After a change of the table,
`-- out/stage table src/simulator/assets` writes the lamps into `stage.json` without rendering. The light on
the artist follows at once; the panorama and the shadows on the face stay as rendered. `skin` in
`stage.json` is the colour of the face per pose and direction, `face` its place; both are written by `pack`
and used by the exercise and its tests.
