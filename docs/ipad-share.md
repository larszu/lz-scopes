[Deutsch](ipad-share.de.md) | **English**

# Share with an iPad

An iPad in the same Wi-Fi becomes a second screen, a picture monitor with the overlays, or a control panel for LZ Scopes on the computer. Nothing has to be installed on the iPad and no address has to be typed: **Output → Share with iPad …**, scan the QR code, done.

## How it works

The bridge inside the desktop app normally listens on `127.0.0.1` only – no other device can reach it. Sharing opens a **second listener of the same bridge** on the local network, announces it via Bonjour and hands out a **pairing token**. The QR code carries that token. Switching the share off closes the listener, voids the token and drops the pages that were open.

The port is the bridge's port + 1 (so 4193 with the usual 4192), and any free one when that is taken; `LZS_SHARE_PORT` sets it by hand. The dialog, the QR code and the short address always carry the port that is really in use.

Nothing of this needs an environment variable or a restart. `LZS_HOST=0.0.0.0` (docs/ios.md) still works and is the older, permanent way; the share is the one you switch on for a job and off afterwards.

## On the computer

1. **Output → Share with iPad …**
2. **Share** – the dialog then shows the QR code, the short address and the pairing code.
3. Hold the iPad camera over the QR code and open the page it offers.

The dialog lists the iPads that are there right now and the job each of them is doing. “Share again when LZ Scopes starts” brings the share back at the next start, with a new token and a new code.

With more than one network (Wi-Fi and Ethernet) a list appears above the QR code: pick the network the iPad is on.

Without a scanner you can type the short address into Safari instead: `http://<address>:<port>/t/<pairing code>`, e.g. `http://192.168.1.20:4193/t/481502`. It leads to the same page.

## On the iPad

The page asks what this iPad should be. The choice is remembered; “Change job” at the bottom asks again.

| Job | What you get | What it costs |
|---|---|---|
| **Second screen** | LZ Scopes itself, with its own layout, its own panels and touch. Sources: “+ Source → Found” lists the computer's capture cards, NDI senders and network inputs – they open through the bridge. | the iPad renders the scopes itself and pulls the picture over Wi-Fi |
| **Picture with overlays** | What the computer renders: the picture of an output window with the measuring overlays over it, as MJPEG. “Request picture” asks the computer to open an output window if none is streaming. | little – the iPad only shows a picture; an output window opens on the computer |
| **Remote control** | Sources, cameras, layout presets, scenes, freeze, recording, test patterns, and the live values (clipping, black, white, loudness) of the active source. | nothing worth mentioning |

The page runs in Safari. “Add to Home Screen” makes it full screen without the browser bars.

**iPad app:** the Capacitor app (docs/ios.md) finds a shared computer by itself – Settings → Bridge → “Find bridge on the network”. Sharing is what makes that announcement happen when the bridge otherwise listens on `127.0.0.1` only.

## What the iPad may do

The pairing token is what the share hands out, and the share listener checks it in front of everything:

- **Without the token** the shared port serves the page (`/tablet`, `/ipad`, `/t/<code>`) and the files of the app – nothing else. Pictures, streams, recordings, devices and control (`/api/…`, `/out/…`, `/rec/…`, every WebSocket) answer `403`.
- The page puts the token into a **cookie** (`lzs_share`, HttpOnly, SameSite=Lax) the moment it is opened, so the second screen, the picture and the control panel work without hanging it onto one address after another.
- Switching the share **on or off** (`/api/tablet`) stays with the computer the bridge runs on, token or not.
- A page from a **foreign origin** is refused even with the token (origin check, as in the control API).
- The token is 32 hex characters, the pairing code six digits; both are new with every switch-on and gone when the share stops. The short address stops answering after ten wrong codes – the QR code keeps working, and a fresh code comes from switching off and on again.
- This is the one difference to `LZS_HOST=0.0.0.0` (docs/ios.md), where the whole bridge is open to everyone on the network.

Remote control is a Pro function (`companion`, the same gate as Bitfocus Companion and the control API). The second screen and watching the picture are not gated by themselves; letting the iPad **ask the computer to open an output window** goes through the control API and is Pro like the remote control – opening that window by hand on the computer keeps the mirror free.

## Limits

- Tested with unit tests and the bridge end to end (`test/tablet.test.ts`): the second listener on the network, the gate in front of it, the pairing cookie, the pairing code and its limit, the heartbeat and switching off. **Not tested with a real iPad** – no device here, like the rest of docs/ios.md.
- The second screen needs the network to carry the picture. How well that works on 5 GHz Wi-Fi with 1080p or UHD sources is open; the picture mirror is the cheap way and the fallback.
- “Picture with overlays” opens an output window on the computer (that is where the picture is rendered). Closing it on the computer stops the mirror.
- Sound is not shared.
- The share is `http://`, not `https://`: a local network address cannot have a certificate. Safari shows no warning for plain pages; nothing on the page needs a secure context.

## For scripts

| Path | What |
|---|---|
| `GET /api/tablet` | state, addresses, pairing code, token, devices (this computer only) |
| `POST /api/tablet` `{"on":true\|false}` | switch the share on or off (this computer only) |
| `GET /api/tablet/ping?mode=<job>&token=<token>` | heartbeat of a tablet, so the dialog can list it |
| `GET /tablet`, `GET /ipad` | the page (takes the token as `?k=` and sets the `lzs_share` cookie) |
| `GET /t/<code>` | the typed short address; answers `302` to `/tablet?k=<token>` |

```bash
B=http://127.0.0.1:4192/api/tablet
curl -s -H 'content-type: application/json' -d '{"on":true}' $B | jq '{port, code, urls}'
curl -s $B | jq '.devices'
curl -s -H 'content-type: application/json' -d '{"on":false}' $B | jq .on
```
