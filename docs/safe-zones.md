# safe-zones.json

[`public/safe-zones.json`](../public/safe-zones.json) holds the masks for the social safe-zone overlays of LZ Scopes (#284) and the phone page of the bridge. The same file is meant for [larszu/lz-resolve-tools#2](https://github.com/larszu/lz-resolve-tools/issues/2), so Resolve and Scopes show the same numbers. The shapes are our own and neutral; they are not copies of any platform's interface.

```json
{
  "version": 1,
  "formats": {
    "9:16": {
      "aspect": [9, 16],
      "rects": [
        { "id": "top", "kind": "ui", "x": 0, "y": 0, "w": 1, "h": 0.1 },
        { "id": "captions", "kind": "caption", "x": 0.05, "y": 0.62, "w": 0.77, "h": 0.15 }
      ]
    }
  },
  "thirds": { "lines": [0.3333333333, 0.6666666667] },
  "letterbox": { "ratios": [2.39, 2.35, 1.85, 1.78] }
}
```

- `version`: 1. A reader refuses other versions.
- `formats`: key = name of the delivery format (`9:16`, `4:5`, `1:1`); `aspect` = width, height.
- `rects`: boxes in **fractions of the delivery frame** (0 = left/top, 1 = right/bottom; `x + w` and `y + h` at most 1). `kind`:
  - `ui`: platform controls (top bar, bottom text area, action column on the right). Keep faces and text out.
  - `margin`: thin safety margin at the sides.
  - `caption`: the area where captions stay readable and clear of the `ui` boxes.
- `thirds.lines`: positions of the rule-of-thirds lines (both directions).
- `letterbox.ratios`: picture ratios (width / height) of the letterbox overlay.

**Placing the frame.** A picture wider than the format is cut to its centre (a vertical cut keeps the middle); a narrower one fills the width and loses the same amount top and bottom (`deliveryWindow` in [src/greenscreen/zones.ts](../src/greenscreen/zones.ts)). The rects are then laid over that window.

The bridge serves the file at `/safe-zones.json` (no network access needed for the phone page beyond the bridge itself). `validateZones` in `zones.ts` checks a file; a test makes sure the app and the file on disk agree.
