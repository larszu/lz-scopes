<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/lzm_hauptlogo_offwhite.svg" />
    <img src="docs/brand/lzm_hauptlogo_navy.svg" alt="Lars Zumpe Medienproduktion" width="220" />
  </picture>
</p>

<h1 align="center">LZ Scopes</h1>

<p align="center">
  <b>Software waveform monitor, vectorscope, histogram and CIE diagram, including RTSP streams and SDI sources.</b><br />
  Measure camera, screen, file, network stream or a built-in test pattern. In the browser or as a desktop app for macOS, Windows and Linux.
</p>

<p align="center">
  <a href="https://github.com/larszu/lz-scopes/releases/latest">
    <img src="https://img.shields.io/badge/Download-macOS%20%7C%20Windows%20%7C%20Linux-1D324F?style=for-the-badge&logo=github&logoColor=white" alt="Download LZ Scopes for macOS, Windows and Linux" height="40" />
  </a>
  &nbsp;
  <a href="https://larszu.github.io/lz-scopes/">
    <img src="https://img.shields.io/badge/Open%20in%20browser-web%20edition-5C6B85?style=for-the-badge" alt="Open the web edition" height="40" />
  </a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20web-1D324F" alt="Platforms" />
  <img src="https://img.shields.io/badge/license-proprietary%2C%20free%20to%20use-5C6B85" alt="License" />
  <img src="https://img.shields.io/badge/node-%E2%89%A520-132040" alt="Node 20+" />
  <img src="https://img.shields.io/badge/WebGL2-renderer-132040" alt="WebGL2" />
</p>

<p align="center"><sub><a href="README.de.md">Deutsche Fassung / German version</a></sub></p>

<p align="center">
  <img src="docs/screenshots/hero.png" alt="LZ Scopes: picture, luma waveform, vectorscope, RGB parade, histogram and CIE diagram docked in one window" width="860" />
</p>

Scopes that measure instead of guessing: waveform, parade, vectorscope, histogram, CIE diagram, false colour and readings – from a camera, a capture card, NDI, RTSP/SRT, DaVinci Resolve or a file. Up to 16 bit, unclipped Y′CbCr, HDR and log included.

## Screenshots

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/screenshots/colorchecker.png" alt="Four panel layout measuring a ColorChecker pattern" width="420" /><br /><b>ColorChecker, 2x2 layout</b></td>
    <td width="50%" align="center"><img src="docs/screenshots/hdr-pq.png" alt="PQ grey wedge with waveform in cd/m2" width="420" /><br /><b>HDR: PQ wedge in cd/m&sup2;</b></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/screenshots/lz-displaytest.png" alt="LZ display test image gamma" width="420" /><br /><b>LZ display test images</b></td>
    <td width="50%" align="center"><img src="docs/screenshots/gradbars.png" alt="Saturation ramps measured in the vectorscope" width="420" /><br /><b>Saturation ramps</b></td>
  </tr>
</table>

## Install

[Latest release](https://github.com/larszu/lz-scopes/releases/latest) for macOS, Windows and Linux (x64 and arm64). The desktop app brings everything with it, ffmpeg included – RTSP and SRT work straight away. Without installing: the [web version](https://larszu.github.io/lz-scopes/) (test patterns, camera, screen, files).

Linux packages, iPhone/iPad, Android and the fine print: [details → install](docs/details.md#download-and-install).

Windows installers and portable builds currently ship without Authenticode signatures. SmartScreen may display a warning.

The desktop app retries a transient local-interface startup failure automatically. If it still cannot open, the error shows the local HTTP check and browser route without changing proxy or firewall settings. Include those details when reporting a startup problem.

## System requirements

| | Requirement |
|---|---|
| macOS | 13 Ventura or later, Apple Silicon or Intel (one universal app). Electron 44, on which the app runs, needs macOS 13. |
| Windows | 10 or 11, x64. There is no build for Windows on ARM. |
| Linux x64 | glibc 2.38 or later (Ubuntu 24.04, Debian 13, Fedora 39 or later), because of the shipped ffmpeg |
| Linux arm64 | glibc 2.35 or later (Raspberry Pi 5 with 64-bit Raspberry Pi OS 12, Jetson with JetPack 6, Ubuntu 22.04 or later) |
| Graphics | WebGL2 with float render targets (`EXT_color_buffer_float` or `EXT_color_buffer_half_float`); without them the app reports it instead of drawing scopes |
| Processor, memory | No minimum has been measured. *Help → Performance test* checks display, graphics card, processor and ffmpeg on your computer and gives a verdict. |
| Web edition | A current browser with WebGL2 (test patterns, camera, screen, files) |

Optional hardware and the software it needs (not shipped, installed by you):

| Device | Needs | Tested |
|---|---|---|
| Blackmagic DeckLink / UltraStudio | Blackmagic Desktop Video | not tested with hardware; the Windows helper is only compiled |
| AJA KONA, Io, U-TAP | AJA driver | not tested with hardware |
| NDI® sources | NDI runtime 6 | not tested with real network sources |
| Cameras, capture cards (UVC, V4L2), screens | the system's drivers | Windows and Linux on real hardware: not tested |

CI builds the app for macOS, Windows and Linux (x64 and arm64) and runs the end-to-end tests and a start test on Linux. The open hardware tests are collected in [issue #116](https://github.com/larszu/lz-scopes/issues/116).

## Quick start

1. Start the app – the first source is a test pattern. DeckLink, AJA and NDI inputs the app detects show at the top under *Found*; one click adds them.
2. *+ Source* (devices · network · files & this computer · test & sound) adds more. Every panel measures its own source; *All panels: …* in a panel's source menu switches them all.
3. For a stream, type the URL, e.g. `rtsp://user:pass@host:554/stream`.
4. Drag a rectangle in the picture to measure that area only.
5. Arrange the panels by drag and drop, save them under *File → Layouts …*.

Keys: `1`–`6` layout · `Space` freeze or play · `←`/`→` one frame · `J`/`K`/`L` shuttle · `C` measuring stage · `F` full screen · `S` PNG. All of them under *Help → Keyboard shortcuts*.

## What it does

- **Scopes**: waveform (luma, colour, RGB; filter Flat, Flat reconstructed (sin(x)/x) or Low Pass as on Tektronix), RGB/YRGB/YCbCr parade, vectorscope (also split by tonal range, fixed centre box), HLS, CIE, diamond (magnifier, split diamond), 3D colour volume, hectorscope (level as relief), histogram, picture history (stills with waveform), saturation vs luma, channel plot, readings. The list is grouped; false colour, zebra and focus peaking sit under *Picture*.
- **Several signals at once**: every panel with its own source, an identity colour per source (card, panel head, tab), ⌥1…⌥9 switches all panels. Cameras cut from a multiviewer picture (in the bridge before scaling, one decoder per input), a camera strip with keys 1–9, compare and overview views and “follow the switcher”; an A/B split as a source of its own. Workspaces as tabs, share links and embeddable widgets; a tablet layout with long press. Delay per source *fastest* or *fixed* (100–500 ms, always the same).
- **Inputs**: camera, screen, file (through the bridge up to 16 bit, with transport), folder, RTSP, SRT, RTMP, NDI, the Windows screen in HDR, DeckLink/UltraStudio, AJA (KONA, Io, U-TAP), SDI VANC (SCTE 104, CEA-608/708 with captions on the picture, OP-47/OP-42 teletext, EDH), ST 2110-20/-22 (JPEG XS)/-30/-40 and 2022-6/-7 received in software, on Linux with kernel or hardware time stamps (RGB/4:4:4/UHD; with pcap, packet timing panel, generator, NMOS), DaVinci Resolve. Interlaced sources with field order and deinterlacing per source.
- **Measuring properly**: unclipped Y′CbCr (sub-black, super-white; DeckLink/AJA at native width as v210 without ffmpeg), EBU R 103, PQ/HLG in cd/m², the manufacturers' log curves, CST and LUTs per source, scale in %, 8/10 bit, nits or stops.
- **Matching lamps**: white-balance the camera on the front light, click *Color match*, and LZ Scopes adjusts the other lamps through the lighting desk (grandMA3 or ETC Eos over OSC) until they look the same on camera. A macro on the desk can start it too. Needs grandMA3 1.9.7 or newer. Not yet tested on real desks. [Guide (German)](docs/research/lampen-abgleich.md)
- **Matching cameras**: reference camera with ghost trace, colour chart match with ΔE and a matrix proposal, skin tones of every camera in one vectorscope, drift guard, green screen check (evenness, spill, key quality, live key), Touch Shading through the [LZ Camera Bridge](https://github.com/larszu/lz-camera-bridge), directly or over NMOS IS-12, or through a Bitfocus Companion module you installed yourself. Camera colour match that drives the camera itself (Blackmagic REST, Panasonic and Sony CGI, Sony VISCA over IP in the desktop app, bridge, or step-by-step guide) against built-in or imported chart definitions (JSON, kept locally), with step-by-step tips for a Blackmagic next to broadcast cameras.
- **Shading simulator** ([open in the browser](https://larszu.github.io/lz-scopes/simulator.html?view=2d)): a game about camera shading, no camera needed. You work in a small broadcast building: a control room, a corridor and a studio where a talk show is lit and shot. Four studio cameras with their own places and focal lengths look at the same scene, and every monitor shows their live pictures. **Walk** with WASD and the mouse, in the third or first person (**V**), **E** uses things and sits you down; a gamepad works too. At the shading desk you ride iris, black, white, gamma and knee of all four cameras; **pressing the iris lever** puts that camera on your monitor and on the scopes. The **vision mixer** has program, preset, cut, auto, T-bar, wipe, a lower third and fade to black, the **router** sends any source to any destination, tally lamps follow. The **laptop** on the desk runs the real LZ Scopes on the routed signal. When seated, drag empty space or right-drag to turn your head; reset the view with the on-screen button. At the shading desk use the arrows or drag the grip on the laptop base; **Picture + scopes** frames both displays. In free practice, carry a coffee from the studio to the desk. If it spills, reset the virtual desk with the on-screen button. **Ten missions** lead from the first day through lining up, white balance, black with the cap on, matching two cameras, cutting, routing and a window in the back to two live shows in which a lamp fades, the sun comes out or a cable fails; free practice comes on top. **2D exercises** in the menu opens the flat page with nine short exercises, also for devices without WebGL 2. In its concert exercise you can practise with your own light: **Load show file** reads the lamps from an MVR file (grandMA3, Vectorworks, Capture, LZ Light Planner) and camera names from LZ MultiCam Planner; brightness and colours are preset, because an MVR file holds no cues. Nothing is uploaded. The cameras are a calculated model, not a particular product. As one offline file, `shading-simulator.html` hangs on every release; build it yourself with `npm run build:simulator`. In the app it sits under *Help → Practise: Shading Simulator* and opens in a window of its own. The browser link starts with 2D exercises. Select 3D from there to start the game with reduced graphics load.
  - **Bonus mission 11, On air in the control room** unlocks after the routing exercise. Route preview to SHADING, clean feed to REC and program to TX. Lock TX, fix the broken camera cable on the studio floor and follow the director using preview and CUT. In free practice, choose a private line or the crew group. Listen and talk are independent. In the concert hall, each eight-shot round shortens the call window by one second down to five seconds.
  - [Explore the 3D studio with cinematic lighting](https://larszu.github.io/lz-scopes/simulator.html?view=3d&quality=full) on a desktop GPU. The menu switches between full and lightweight graphics. The camera handles show framing, focus and depth of field. Visitor-view diffusion and halation stay out of the measured feeds. The simulation runs locally and never sends commands to production devices.
  In 3D, **Check** reviews measured values. Laptop guidance covers RGB Parade and chart selection. The LED wall has an animated background.
- **Share with an iPad** (*Output → Share with iPad …*): one switch, one QR code, and an iPad in the same Wi-Fi becomes a second screen (the scopes with their own layout), a picture monitor with the measuring overlays, or a remote control panel for sources, cameras, layouts, freeze and recording. Nothing to install on the iPad, no address to type; the pairing token lives only while the share is on. [docs/ipad-share.md](docs/ipad-share.md)
- **On the desk**: alarm frames per panel with a hold time, QC log as CSV, HTML/PDF report and SQLite file, recording with ring buffer and synchronised playback, output window for the second screen, control from Companion.
- **Also**: *Help → Performance test* (display, graphics card, processor, ffmpeg per picture – with a verdict), test patterns (SMPTE, PLUGE, zone plate, HDR, LED wall), display calibration, light meter, clock and time code, audio with loudness, surround star, stereo field per band, sound level (dBA/dBC, Leq) and RTA, ST 337 (Dolby E decoding, AC-3, E-AC-3 + JOC), room meter 7.1.4/9.1.6/22.2, A/V offset over 24 h with a second counter, event log (SNMP traps, automatic pcap on events) and Prometheus metrics of the bridge.

Every feature in detail, including what has been tried on real hardware: **[docs/details.md](docs/details.md)**.

## Read on

| | |
|---|---|
| [Details](docs/details.md) | every feature, install, limits, tests |
| [Manual: inputs](docs/manual/inputs.md) | Resolve, windows, folders, capture cards, files |
| [Control API](docs/control-api.md) | HTTP and WebSocket, Companion module |
| [Share with an iPad](docs/ipad-share.md) | second screen, picture with overlays, remote control |
| [Frame protocol](docs/frame-protocol.md) | feed your own source into the scopes |
| [docs/research](docs/research) | measurement methods, standards, sources |

## Author

Built and maintained by **Lars Zumpe**, Lars Zumpe Medienproduktion.

## FAQ

**Is LZ Scopes free?**  
Yes. Using the published builds is free of charge. The licence is proprietary, not open source: the source code is public to read, but redistribution and derivative works are not permitted.

**Which inputs are supported?**  
Camera, screen, video files and folders, RTSP, SRT, RTMP, NDI (with the NDI runtime installed), Blackmagic DeckLink/UltraStudio and AJA capture cards through native helpers, ST 2110 and 2022-6/-7 received in software, DaVinci Resolve, and about 40 built-in test patterns. Which inputs have been tried on real hardware is listed in docs/details.md in the repository.

**Does it run in the browser?**  
Yes. The web edition at https://larszu.github.io/lz-scopes/ works with test patterns, camera, screen and files. RTSP, SRT and other network streams need the desktop app, because a browser cannot open them.

**Can a software waveform monitor replace a hardware scope?**  
LZ Scopes measures the decoded picture in software, including unclipped Y′CbCr (sub-black and super-white) up to 16 bit, HDR (PQ/HLG in cd/m²) and log curves. What it shows depends on the source and the capture path, and not every input has been verified on real hardware. Check the tested status in docs/details.md before relying on it for a given signal chain.

## Controls and AI shading in version 1.20

- **Since 1.20.4** DeckLink and UltraStudio scopes stay live while recording. Direct capture records video only. If the encoder or drive cannot keep up, the affected recording stops with a warning.
- Open **Scopes → Touch Shading → Add camera**, then choose **Shade this one** and enable **Shading active**. To try it without a camera, use **Start simulator**. Drag the title bar to move the window. Double-click the title to reset its position.
- The interface uses one neutral grey palette, including when you open older layouts. Search for a section at the top of **Settings**. Press Esc to clear the search. On a DeckLink source, the recording format appears next to **Pre-roll** and **Record**, above the preview controls. Narrow panels show the source number. Hover or open the picker to see its full name. Look under the gear for pinning and grouping when space is limited. The CIE diagram shows the percentage outside the target gamut below the axis labels.
- Drag an empty part of a panel header. Drop in the centre of another panel to swap them or at an edge to split the area. Press Esc to cancel.
- **1080i50** carries 50 fields per second. Select **25p** for one progressive frame per pair or **50p · Every field** to keep both phases of motion. Recording and pre-roll follow the setting at source resolution regardless of the preview fps cap. **Off · original** preserves both fields.

- Toggle **Picture info → Show technical readings on the right** for each picture panel. Markers stay visible. Name up to nine probes and combine a colour qualifier with a drawn mask.
- Open **Touch Shading**, select the simulator and share one input under **MCP off**. The [local MCP server](docs/ki-shading.md) needs **Allow AI shading** for changes. By default, inspection returns measurements only. Requesting an image also shares a JPEG with the AI client.
- Use **Cmd/Ctrl + Alt + O** to hide or show the floating overlay and **Cmd/Ctrl + Alt + P** to toggle click-through. Send clean video and the scope layout to independent NDI® outputs.
- The bundled FFmpeg supports RIST Simple and Main. Use the [RIST test sender](scripts/rist-test-sender.mjs) to check the input locally. The [test report in German](docs/pruefbericht.md) covers the preview build, alpha, black-bar QC and outstanding hardware checks.

## License

Proprietary, &copy; 2026 Lars Zumpe, all rights reserved. Using the published builds is free; redistribution and derivative works are not ([LICENSE](LICENSE)). Not open source: the code is public to read. Bundled third-party components keep their own licences ([THIRD_PARTY.md](THIRD_PARTY.md)); every installer carries the full list as `THIRD_PARTY_NOTICES.md` ([generated](THIRD_PARTY_NOTICES.md) by `npm run notices`). Logo and signet are a trademark and not free to use.

**Edition (Free / Pro):** Free covers RTSP and RTMP inputs with waveform, parade, vectorscope and histogram. Every other input (camera, screen, files, SRT, test patterns, SDI, NDI®, DeckLink, AJA, ST 2110), all LZ Camera Bridge functions, HDR, CIE, log/LUT, camera matching, QC log, recording and remote control (control API, Companion) are Pro; Pro functions carry a quiet "Pro" mark. **The licence duty is still off: every function works without activation until sales start.** The licence check runs offline (signed licence file, *Help → Licence …*, no account, no telemetry); the bridge checks the same functions as the page. Preview of the later behaviour: `LZ_LIZENZPFLICHT=1` for the bridge/desktop app, `?lizenzpflicht=1` in the page. The web edition keeps the licence duty off. Updates, crash behaviour and the installer's licence page: [details → updates, crashes, licence](docs/details.md#updates-crashes-licence).

NDI® is a registered trademark of Vizrt NDI AB.

### Direct ColorChecker match

Open Scopes → Touch Shading → ColorChecker match. Use two picture sources
and a connected target in the camera bridge. For Classic 24, keep the greys
at the bottom, white on the left. Check the target camera assignment before
starting. The arrow swaps the pictures and resolves the new control by
name or previous assignment. Only the target is adjusted. Use Set corners
when automatic detection fails. A reported program tally blocks writes.
A serial Sony 700 needs known paint values first. Cancel requests restoration
of the initial values. Check the live image because a command is not proof
of camera response. Other charts and a single switched capture are available
in the full colour match tool.

### One capture input and saved screenshots

Select 1 input · Screenshot in ColorChecker match. Identify the input and reference camera and optionally add the lighting setup. The local profile stores the screenshot, 24 patch values, colour space, bit depth and time. PNG export contains the picture only. Switch the AUX manually, confirm the live feed against the Bridge target and match automatically. Next camera keeps the screenshot. Scopes cannot infer AUX routing.
