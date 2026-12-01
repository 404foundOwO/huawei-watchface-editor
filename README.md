# Band Face Editor

A watchface editor for the Huawei Band 6-8 (and probably other 194×368 bands, screen code `HWHD07`).
It runs in the browser from local files, with no server, no install and nothing uploaded.

## Use it
Open `editor/index.html`. Pick a device under **New…**, or drop in an existing `.hwt` as a template.
**Export .hwt** downloads the face; install it from your phone with [Gadgetbridge](https://gadgetbridge.org).

**Gallery face** is the simple way: choose a photo, drag and zoom to crop it, pick colour and font, switch the
date on or off, choose battery, steps, heart rate or calories to show under the clock, drag the clock where you
want it, size it (one line or two) and export. Everything works with a mouse (drag, wheel, corner handle),
touch (drag, pinch), the sliders, or the keyboard (arrows move the clock, `+` and `-` resize it).

To use it from your phone, serve it over a private network such as Tailscale (only the addresses you list can
connect; the traffic is plain `http`):

    python3 tools/serve.py "$(tailscale ip -4)" PHONE_ADDRESS     # then open http://COMPUTER_ADDRESS:8123

- Layers, drag with snapping, multi-select, undo and redo
- Add and delete: text, digit pictures made from any font, numbers, progress bars, clock hands, arcs, images
- AOD (always-on display) with a lit-pixel meter (Huawei's limit is 20 %)

## Status
| Confirmed on a Band 8 | Built, not yet tried on a band |
|---|---|
| changed digit pictures | numbers made from pictures |
| added text (band fonts) | weekday and month pictures |
| AOD | imported images, photo backgrounds |
| a face made from nothing, with a progress bar | |

Not supported yet: graphs, and editing a face’s selectable styles (only the selected one is shown).
On 466×466 watches you need an existing face as the template, and faces made only of XML (no `watchface.bin`)
are refused.

## Devices
| Screen | Devices | State |
|---|---|---|
| 194×368 | Band 6–10, Watch Fit mini | tried on a Band 8 |
| 390×390, 454×454, 280×456, 336×480 | Watch GT 2, GT 2 Pro, Watch Fit, Fit 2, Watch D | matches Theme Studio’s output; never tried on a device |
| 466×466 | Watch GT 3/4, Watch 3/4 | faces holding both `watchface.bin` and XML; accepted by Theme Studio; never tried on a device |
| 320×360, 240×240 | kids watches | **not supported** |
| 408×480, 286×482 | Watch Fit 3–5, Band 11 | unknown format |

## Files
| Path | What |
|---|---|
| `editor/` | the editor (`index.html`, `style.css`, `core.js`, `editor.js`, `gallery.js`) |
| `FORMAT.md` | notes on the `.hwt` and binary format |
| `hwbin.py` | extract a face's pictures and check that it rebuilds (needs Pillow) |
| `dump.py` | print a face's layout with Huawei's field names |
| `to_bmp565.py` | make the 16-bit BMP Theme Studio wants for backgrounds |
| `tools/theme-studio.sh` | run Huawei Theme Studio on Linux with Steam's Proton 8.0 |
| `tools/serve.py` | serve the editor to chosen devices on a private network |
| `tools/build-page.py` | pack the editor into one HTML file (`dist/`) |

## Tests
    node editor/test-core.js EXAMPLE.hwt
    node editor/test-ui.mjs /tmp/bfe-test EXAMPLE.hwt     # needs Chromium

## Not in this repository
Huawei's files and other people's watchfaces are left out. For `dump.py`, copy
`template_watch2.proto` into `official/` from a Theme Studio install
(`resources/resources/watchface-template/`). If Theme Studio exports named `Woof.hwt`, `Lab.hwt`
or `Lab-widgets.hwt`, or any `.hwt` in `official/devices/`, `test-core.js` also compares the editor's output with them.

This project is not affiliated with Huawei.

## License
[MIT](LICENSE). It covers this project's own code and notes, not Huawei's software or files.
