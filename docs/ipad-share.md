[Deutsch](ipad-share.de.md) | **English**

# Share with an iPad

An iPad in the same Wi-Fi becomes a second screen, a picture monitor with the overlays, or a control panel for LZ Scopes on the computer. Nothing has to be installed on the iPad and no address has to be typed: **Output → Share with iPad …**, scan the QR code, done.

## How it works

The bridge inside the desktop app normally listens on `127.0.0.1` only – no other device can reach it. Sharing opens a **second listener of the same bridge** on the local network and hands out a **pairing token**. The QR code carries that token. Switching the share off closes the listener, voids the token and drops the pages that were open.

The port is the bridge's port + 1 (so 4193 with the usual 4192), and any free one when that is taken; `LZS_SHARE_PORT` sets it by hand. The dialog, the QR code and the short address always carry the port that is really in use.

Nothing of this needs an environment variable or a restart. `LZS_HOST=0.0.0.0` (docs/ios.md) still works and is the older, permanent way; the share is the one you switch on for a job and off afterwards.

## On the computer

1. **Output → Share with iPad …**
2. **Share** – the dialog then shows the QR code, the short address and the pairing code.
3. Hold the iPad camera over the QR code and open the page it offers.

The dialog lists the iPads that are there right now and the job each of them is doing. “Share again when LZ Scopes starts” brings the share back at the next start with the same pairing: iPads that were paired reconnect without a new code. Switching the share off by hand ends the pairing.

With more than one network (Wi-Fi and Ethernet) a list appears above the QR code: pick the network the iPad is on. The choice is remembered.

Without a scanner you can type the short address into Safari instead: `http://<address>:<port>/t/<pairing code>`, e.g. `http://192.168.1.20:4193/t/481502`. It leads to the same page.

## On the iPad

The page asks what this iPad should be. “Change job” asks again; a reload stays with the job.

| Job | What you get | What it needs |
|---|---|---|
| **Second screen** | LZ Scopes itself in its own window with touch. It starts with the arrangement and the sources of the computer and goes its own way from there. | The iPad calculates the scopes itself and pulls the picture uncompressed over Wi-Fi: 640 px wide at 25 fps are about 184 Mbit/s, 960 px about 415 Mbit/s. |
| **Picture with overlays** | What the computer renders: the active source with the measuring overlays, or the scopes of the computer (“Picture” / “Scopes”). | Little, the iPad only shows JPEG pictures. In the desktop app no window opens on the computer; in the browser version a window opens there. |
| **Remote control** | Sources, cameras, own layouts and arrangements, scenes, freeze, recording, test patterns and the live values of the active source. | Next to nothing. |

The page runs in Safari. “Add to Home Screen” makes it full screen without the browser bars. For longer jobs switch off the auto-lock of the iPad (Settings → Display & Brightness): a page over `http://` cannot keep the screen awake.

The **iPhone and iPad app** (docs/ios.md) cannot pair with a share yet. Use Safari.

## What the iPad may do

The pairing token is what the share hands out, and the share listener checks it in front of everything:

- **Without the token** the shared port serves the pairing page (`/tablet`, `/ipad`, `/t/<code>`) and its icons, nothing else. Every other address answers `403`, as does every WebSocket; opening one in the browser leads to the pairing page.
- The page puts the token into a **cookie** (`lzs_share`, HttpOnly, SameSite=Strict) the moment it is opened, so the second screen, the picture and the control panel work without hanging it onto one address after another.
- Switching the share **on or off** (`/api/tablet`) stays with the computer the bridge runs on, token or not.
- A page from a **foreign origin** is refused even with the token (origin check, as in the control API).
- The token is 32 hex characters, the pairing code six digits; both are new with every switch-on by hand and gone when the share stops. The short address stops answering after ten wrong codes – the QR code keeps working, and a fresh code comes from switching off and on again.
- This is the one difference to `LZS_HOST=0.0.0.0` (docs/ios.md), where the whole bridge is open to everyone on the network.

Remote control and the picture go through the control API and therefore count as Pro functions (`companion`). At present the app locks nothing.

## Limits

- Tested with unit tests (`test/tablet.test.ts`) and with the desktop app and a second browser window in the place of the iPad (`e2e/share.spec.ts`). All three jobs were opened in Safari in the iPad simulator (iPadOS 27.3). **Not yet tested with a real iPad over Wi-Fi.**
- **A computer without a graphics card** (virtual machine, remote desktop) renders “Picture with overlays” very slowly: measured on a test server, one picture every 4 s with a single panel in the main window and every 5 to 20 s with six. Fewer panels on the computer make it faster.
- **Second screen and capture cards:** a DeckLink or AJA card can be opened by one window only. If the computer is already showing it, use “Picture with overlays”.
- **Sources that live in the computer's own window** (webcam, screen capture, a file from the disk) cannot be handed to the second screen. “Picture with overlays” shows them.
- The second screen itself cannot use the iPad's camera, microphone or a capture card on the iPad: Safari allows that only over `https://`, and an address in the local network has no certificate.
- Sound is not shared.

**The page does not open?** Both devices must be in the same network – a guest Wi-Fi usually separates its devices from each other. The firewall of the computer must allow LZ Scopes incoming connections.

## For scripts

| Path | What |
|---|---|
| `GET /api/tablet` | state, addresses, pairing code, token, devices (this computer only) |
| `POST /api/tablet` `{"on":true\|false}` | switch the share on or off (this computer only); `token` optional: keep an earlier pairing |
| `GET /api/tablet/ping?mode=<job>&id=<page>` | heartbeat of a tablet, so the dialog can list it; `bye` instead of `mode` signs off |
| `GET /api/tablet/workspace` | arrangement and sources of the computer as the end of a link (`#ws=…`) |
| `GET /tablet`, `GET /ipad` | the page (takes the token as `?k=` and sets the `lzs_share` cookie) |
| `GET /t/<code>` | the typed short address; answers `302` to `/tablet?k=<token>`, a wrong code `404` |

```bash
B=http://127.0.0.1:4192/api/tablet
curl -s -H 'content-type: application/json' -d '{"on":true}' $B | jq '{port, code, urls}'
curl -s $B | jq '.devices'
curl -s -H 'content-type: application/json' -d '{"on":false}' $B | jq .on
```
