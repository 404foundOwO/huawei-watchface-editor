# Huawei Watchface Editor

A watchface editor for Huawei bands and watches: Band 6–10, Watch Fit and Fit 2, Watch D, Watch GT 2, GT 2 Pro,
GT 3/4 and Watch 3/4. So far only a Band 8 has been tried on real hardware: see [Devices](#devices).
It runs entirely in your browser: no install, and nothing is uploaded.

**[Open the editor](https://404foundowo.github.io/huawei-watchface-editor/)**

## Use it
Open the website above, or `editor/index.html` from a copy of this repository. Pick a device under **New…**, or drop
in an existing `.hwt` as a template.
**Export .hwt** downloads the face; install it from your phone with [Gadgetbridge](https://gadgetbridge.org).

**Gallery face** is the simple way: choose a photo, drag and zoom to crop it, pick colour and font, switch the
date on or off, choose battery, steps, heart rate or calories to show under the clock, drag the clock where you
want it, size it (one line or two) and export. Everything works with a mouse (drag, wheel, corner handle),
touch (drag, pinch), the sliders, or the keyboard (arrows move the clock, `+` and `-` resize it).

**Shadow** puts a soft or hard shadow behind the clock, date and number so they stand out on a busy photo. **Behind it**
adds a gradient shadow (a soft dark oval) or a blur of the photo under the clock, with a strength slider. Both
add to the file size, which the size preview shows. The main editor's digit pictures have a shadow choice too.

**File size** sets how hard the photo is compressed: *Best picture*, *Balanced* (usual), *Smaller*, or redrawn in
a few colours (*Flat colours*, *3 colours*). Each has a small preview with the size sent to the watch, and **Compare
with original** shows the chosen one large, split by a line you can drag. Smooth pictures shrink a lot with any
setting; very detailed ones mainly in few colours.
**Blank preview** leaves the small picture in the watch’s own face list black, which saves more space.

To try your own changes from a phone, serve your copy over a private network such as Tailscale (only the addresses
you list can connect; the traffic is plain `http`):

    python3 tools/serve.py "$(tailscale ip -4)" PHONE_ADDRESS     # then open http://COMPUTER_ADDRESS:8123

- Layers, drag with snapping, multi-select, undo and redo
- Add and delete: text, digit pictures made from any font, numbers, progress bars, clock hands, arcs, images
- AOD (always-on display) with a lit-pixel meter (Huawei’s limit is 20 % of pixels, 10 % on Watch Fit and Watch D)

## Status
| Confirmed on a Band 8 | Built, not yet tried on any device |
|---|---|
| changed digit pictures | numbers made from pictures |
| added text (built-in fonts) | weekday and month pictures |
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
| `.github/workflows/pages.yml` | publishes `editor/` to the website on every change |

## Tests
    node editor/test-core.js EXAMPLE.hwt
    node editor/test-ui.mjs /tmp/hwe-test EXAMPLE.hwt     # needs Chromium

## Not in this repository
Huawei's files and other people's watchfaces are left out. For `dump.py`, copy
`template_watch2.proto` into `official/` from a Theme Studio install
(`resources/resources/watchface-template/`). If Theme Studio exports named `Woof.hwt`, `Lab.hwt`
or `Lab-widgets.hwt`, or any `.hwt` in `official/devices/`, `test-core.js` also compares the editor's output with them.

This project is not affiliated with Huawei.

## License
[MIT](LICENSE). It covers this project's own code and notes, not Huawei's software or files.
