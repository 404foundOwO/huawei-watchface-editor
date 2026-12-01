# Band Face Editor

A watchface editor for the Huawei Band 6-8 (and probably other 194×368 bands, screen code `HWHD07`).
It runs in the browser from local files, with no server, no install and nothing uploaded.

## Use it
Open `editor/index.html`. Start with **New**, or drop in an existing `.hwt` as a template.
**Export .hwt** downloads the face; install it from your phone with [Gadgetbridge](https://gadgetbridge.org).

- Layers, drag with snapping, multi-select, undo and redo
- Add and delete: text, digit pictures made from any font, numbers, progress bars, images
- AOD (always-on display) with a lit-pixel meter (Huawei's limit is 20 %)

## Status
| Confirmed on a Band 8 | Built, not yet tried on a band |
|---|---|
| changed digit pictures | numbers made from pictures |
| added text (band fonts) | weekday and month pictures |
| AOD | imported images, photo backgrounds |
| a face made from nothing, with a progress bar | |

Not supported yet: clock hands, arcs, graphs.

## Files
| Path | What |
|---|---|
| `editor/` | the editor (`index.html`, `style.css`, `core.js`, `editor.js`) |
| `FORMAT.md` | notes on the `.hwt` and binary format |
| `hwbin.py` | extract a face's pictures and check that it rebuilds (needs Pillow) |
| `dump.py` | print a face's layout with Huawei's field names |
| `to_bmp565.py` | make the 16-bit BMP Theme Studio wants for backgrounds |
| `tools/theme-studio.sh` | run Huawei Theme Studio on Linux with Steam's Proton 8.0 |

## Tests
    node editor/test-core.js EXAMPLE.hwt
    node editor/test-ui.mjs /tmp/bfe-test EXAMPLE.hwt     # needs Chromium

## Not in this repository
Huawei's files and other people's watchfaces are left out. For `dump.py`, copy
`template_watch2.proto` into `official/` from a Theme Studio install
(`resources/resources/watchface-template/`). If Theme Studio exports named `Woof.hwt`, `Lab.hwt`
or `Lab-widgets.hwt` are in `official/`, `test-core.js` also compares the editor's output with them.

This project is not affiliated with Huawei.
