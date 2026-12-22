# Pictures and people of the shading simulator

The files in `src/simulator/assets` are generated with Blender 5.2 from `Lichtstudio.blend`, a scene of the
tutorial films. The scene is not in this repository. Work on a copy. Building, set and devices of the game are
not made here: they are drawn in code (`src/simulator/kit.ts`).

```sh
# camera pictures: presenter, board and card (about a minute each)
blender -b Lichtstudio.blend -P scripts/simulator3d/studio.py -- out/feed studio 128
blender -b Lichtstudio.blend -P scripts/simulator3d/studio.py -- out/feed window 128
ffmpeg -i out/feed/studio.png -vf scale=640:360:flags=area -pix_fmt rgb24 src/simulator/assets/plate-studio.png
ffmpeg -i out/feed/window.png -vf scale=640:360:flags=area -pix_fmt rgb24 src/simulator/assets/plate-window.png

# concert stage: clothes (20 to 60 minutes, the CPU counts), panorama (two minutes), 42 poses (about 25 s each,
# can be split with from/to), pack (needs cwebp)
blender -b -P scripts/simulator3d/buehne.py -- out/stage dress human_base_meshes_bundle.blend
blender -b Lichtstudio.blend -P scripts/simulator3d/buehne.py -- out/stage stage 320
blender -b Lichtstudio.blend -P scripts/simulator3d/buehne.py -- out/stage poses 256 0 42
blender -b -P scripts/simulator3d/buehne.py -- out/stage pack src/simulator/assets
```

`plates.json` holds the places of the chart, the card and the window in the picture (`out/feed/*.json`).

## People (`people-files.py`, `people.py`, `people-textures.py`)

Avatars and animations come from the Microsoft Rocketbox library (MIT). `people-files.py` lists the files to
download, then:

```sh
blender -b -P scripts/simulator3d/people.py -- <source> src/simulator/people/assets
python3 scripts/simulator3d/people-textures.py <source> src/simulator/people/assets   # needs Pillow
```

## Film on the outside line

`src/simulator/line/assets/tears-of-steel.webm` holds five shots of *Tears of Steel* (CC BY 3.0) without people:
city, domes, robot, view through a spyglass, light grid; middle of the picture 16:9, 960 × 540, 25 fps, VP9.

## Concert stage (`buehne.py`, `src/simulator/stage.ts`)

The stage is not a film but a set of parts that the browser mixes in linear light, 640 × 360, with the
same coding as the plates (`linear = 2 · (code / 255) ^ 2.4`):

- `stage.webp`: panorama of the stage with haze and the lamps you see, without the followspot. The camera
  pans in it.
- `stage-spot.webp`: the same panorama, upper 360 rows: the light the scenery sends back when the followspot
  lights it with level 1. Below it, half as large, the distance of the scenery from the front edge
  (`7 m · code / 255`). From both and the place, colour, level and angle of the lamp, `followspotLight` in
  `stage.ts` draws the circle on curtain and drums, the shadow of the artist in it and the beam in the haze,
  also for a followspot out of a loaded show file.
- `stage-poses-*.webp`: standing, walking and turning, a row per pose. Each row holds the artist lit with
  white light from five directions (front left, front right, followspot, back left, back right) and the
  coverage. The brightness and colour of each direction come from the lamps in the table.
- `stage.json`: the table. `flow` says for each pair of poses that follow each other how far each field of
  28 × 28 pixels moves from one to the other; `mixStage` pushes both pictures towards each other before it
  mixes them, so that a turning head does not show twice. Lengths in metres, x to the right as seen from the
  audience, y away from the audience, z up, stage floor = 0.

`lamps` in `stage.json` is written from `LAMPS` in `buehne.py`:

| Field | Meaning |
|---|---|
| `id`, `kind` | name and kind of the lamp |
| `use` | `front` and `back` light the artist, `effect` is only part of the panorama, `followspot` moves with the artist |
| `pos`, `aim` | place of the lamp and the point it is focused on, `[x, y, z]`; for the followspot `aim` is the start |
| `colour` | linear BT.709 |
| `level` | light on a white surface that faces the lamp at `aim`, 1 = nominal white, 0 = the lamp is out |
| `beam`, `field` | full angle in degrees at half and at a tenth of the level |

### The artist

The head is the portrait of `Lichtstudio.blend`. Its closed lips are cut open along their crease, lined on
the inside and turned about the joint of the jaw (`mouth`, `jaw`). Hands, teeth and the shape of the body
come from “Human Base Meshes 1.4.1” by Blender Studio (CC0,
<https://download.blender.org/demo/asset-bundles/human-base-meshes/>, SHA-256 of the ZIP
`811f43accbb31a88266d932f8f5563b2d13586fca0ba2693aad1f5fe582b3515`). `dress` cuts a shirt and an open jacket
out of the surface of this body and lets them fall and swing with Blender's cloth simulation while the body
breathes, turns and walks. The result is `dress.npz`; `shirt.npz` and `jacket.npz` are kept as well and used
again, so delete them after a change of the cut. The area that is measured lies between eyes and mouth, where
singing does not move the skin.

### Lamps

`lightAt(x, spotX, lamps)` in `stage.ts` takes any list of such lamps. After a change of the table,
`-- out/stage table src/simulator/assets` writes the lamps into `stage.json` without rendering. The light on
the artist follows at once; the panorama and the shadows on the face stay as rendered. `skin` in
`stage.json` is the colour of the face per pose and direction, `face` its place; both are written by `pack`
and used by the exercise and its tests.
