# Green screen panel and social safe zones (#283, #284)

Notes on how the numbers are made. Both issues are suggestions from outside (#283 a user, #284 from looking at tethery.app): **only the principle** is taken over – no code, graphics, texts or data of Green Screener or of any platform.

## Chroma plane and keyer

All maths works in the plane n = (Cb, Cr) / 0.5, the same scale as the vectorscope (a pure primary reaches about 1.2). `chromaOf` in `src/greenscreen/core.ts` and the shader (`gsChroma` in `src/renderer.ts`) use the picture's own Kr/Kb.

- Matte (foreground opacity): `smoothstep(tol, tol + soft, |n − n0|)`, n0 = key colour found in the picture. 0 = screen, 1 = subject. The shader and `matte()` are the same formula.
- Screen finder: samples (at most ~60 000 per frame) with chroma above 0.12 within ±50° of pure green (or blue) are candidates; those within 0.35 of the candidates' median form the screen. Less than 1 % of the picture: "no screen found".
- Evenness: brightness of the screen pixels against their median in stops, 5th and 95th percentile; the larger magnitude is the verdict value (≤ ¼ stop even, ≤ ½ usable, above uneven). The score is 100 · (1 − stops), floored at 0. The ¼/½ stop limits are our own working values, not a standard.
- Spill: key channel above the other two (green: G′ − max(R′, B′)) on every pixel that is not clean screen (matte above 2 %), so skin, clothes and edge fringes. Threshold adjustable (default 0.06).
- Edges and leaks: share of half-transparent matte pixels; share of screen pixels the matte leaks into (matte 5–50 % inside the screen).
- Live key: the same matte, the subject with the key channel limited to the larger of the other two (simple despill, optional) over a colour, checkerboard, gradient or image.

Limits: the matte works on the decoded signal, not on linear light; fine hair, motion blur and reflections are not modelled. The panel is a check for the lighting and the camera, not a keyer for production.

## Test pattern

`src/greenscreen/scene.ts` draws an unevenly lit screen (bright middle, far corner about a stop darker), a head and body with soft edges and a rim of the key colour. It is the "Greenscreen" and "Bluescreen" pattern, and the synthetic frame of the unit tests and the e2e.

## Safe zones

`public/safe-zones.json` (format: [../safe-zones.md](../safe-zones.md)) – boxes in fractions of the delivery frame. The numbers are our own, chosen so that faces and text stay clear of the usual controls (top bar, bottom text, action column on the right); platforms change their layouts, so the masks are a guide, not a guarantee.

## Phone page

`server/phone.mjs`: `/phone` shows `/out/<name>.mjpeg` (the picture an output window sends to the bridge) at the aspect of the format, centre-cropped like the desktop overlay, with the masks drawn from `/safe-zones.json`. `/api/phone` lists the URLs per network interface for the QR code (`qrcode-generator`, MIT). The bridge listens on 127.0.0.1 by default; for a phone it must be started with `--host 0.0.0.0` (desktop app: `LZS_HOST`). Anyone in that network can then see the output picture and the API of the bridge; use the control token (`--control-token`) on networks you do not trust.
