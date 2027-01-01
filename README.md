# LZ Scopes

Monitor exposure and colour with waveform, RGB parade, vectorscope and histogram. LZ Scopes Pro lets you compare eight cameras from one ATEM multiview against a reference.

[Buy Pro · €49 once](https://lizenz.zumpelars.de/kaufen/lz-scopes?sprache=en) · [Try waveform in your browser](https://scopes.zumpelars.de/en/#live) · [See camera matching](https://scopes.zumpelars.de/en/#shading) · [My downloads](https://lizenz.zumpelars.de/konto?sprache=en)

**Before purchase.** Try the free, simplified browser demo with a test pattern or your camera. The Free edition supports RTSP and RTMP. Its public download is paused. Pro adds SDI, NDI, SRT, HDR, camera matching and recording.

**After purchase.** Your perpetual licence includes twelve months of updates. An optional extra year of updates costs €39. Your licence file arrives by email. Open My downloads and enter the one-time code sent to your purchase email address. Install the app and choose **Help → Licence … → Install licence file …** to select your `.lzlizenz` file.

## Live production with eight cameras

1. **Split the multiview.** Choose **Split …** on the input. For an ATEM multiview with two large and eight small pictures, choose **2 + 8**. Deselect program and preview, name the eight cameras and crop the borders to keep tally frames and labels out of the measurements.
2. **Match cameras.** **Overview** shows each camera’s number and name. Select a reference camera to see colour and level differences as traffic lights. In **Compare**, wipe between the active picture and the reference. With tally from LZ Camera Bridge, the selection can follow program or preview.
3. **Send two NDI feeds.** In the local desktop app with NDI support, use **NDI · 25p** to send the clean source picture alongside the full layout or a single panel. Assign different sender names and choose a resolution up to 1920 × 1080 for each.

The 2×2, 3×3, 4×4, 2 + 8 and 1 + 5 layouts split an existing multiview signal into up to 16 measurement areas. Each crop is limited by the resolution of its tile. Use the direct camera feed to check sharpness and noise.

**Reproduce the example.** Open the [before](https://scopes.zumpelars.de/screenshots/lz-test-before.png) and [after](https://scopes.zumpelars.de/screenshots/lz-test-after.png) test images separately as files in Pro. Choose 2 + 8 with the default border. Deselect the two large tiles and use the first small chart as the reference. Only the second small chart is darker in the first image. In the second image all eight match.

**SDI and NDI.** DeckLink, UltraStudio and AJA provide SDI capture here. To feed an SDI monitor from NDI, use a compatible NDI-to-SDI converter. The camera overview is a matching tool and has no dedicated SDI output.

**DaVinci Resolve.** With local scripting enabled, LZ Scopes can retrieve a graded 16-bit still when the timeline is paused. During playback, optional 8-bit window capture provides a preview. Judge colour from the still or a direct signal.

[Multiview layouts](src/cameras.ts) · [Camera overview](src/cameraStrip.ts) · [NDI senders](server/ndi-output.mjs) · [Nobe OmniScope comparison](https://scopes.zumpelars.de/en/nobe-omniscope-alternative/)

[Deutsch](README.de.md)

Proprietary, &copy; 2026 Lars Zumpe, all rights reserved. Redistribution and derivative works are not permitted ([LICENSE](LICENSE)). Not open source: the code is public to read. Bundled third-party components keep their own licences ([THIRD_PARTY.md](THIRD_PARTY.md)); every installer carries the full list as `THIRD_PARTY_NOTICES.md` ([generated](THIRD_PARTY_NOTICES.md) by `npm run notices`). Logo and signet are a trademark and not free to use.

[Previous technical guide (archived README)](https://github.com/larszu/lz-scopes/blob/48ee1f5f47296a36c409603d6a327af95264ec40/README.md)
