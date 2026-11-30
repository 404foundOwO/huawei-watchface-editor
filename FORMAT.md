# Huawei Band watchface format (194×368, screen code HWHD07)

Learned from a Band 6 community face and from Huawei Theme Studio 11.0.20.310 (its exports,
its converter code and its definition files, copied to `official/`).

## `.hwt` (zip)
| File | Note |
|---|---|
| `description.xml` | title, author, `<screen>HWHD07</screen>`, version. Faces with an AOD are 2.2.x |
| `com.huawei.watchface` | the binary below (older faces: a zip holding `watchface.bin`) |
| `preview/cover.jpg` 506×960, `icon_small.jpg` 206×390, `aod.jpg` 506×960 | pictures for the phone |
| `hashCode` | upper-case SHA-256 of some files, comma separated |
| `ability.xml` | bit masks of data used. Gadgetbridge does not send it |

Gadgetbridge sends only the binary to the band.

## Binary (little endian)
`u16 2 | u16 layout length | u32 table length | u32 data length | u32 0`
then layout (protobuf), picture table, picture data.

- Table: `(u32 offset, u32 length)` per picture, offsets from the start of the data.
- Data starts `55 55 55 55 01 00 00 01`.
- Picture: `u16 0x2345 | u16 format | u16 width | u16 height | words`.
  Format `0x8888` = BGRA (straight alpha), `0xF565` = RGB565.
- Compression on 32-bit words: `0x23456789, value, count` is a run (used for 4 or more); other words are literal.
- Picture "001" is the first. 001 is the band's 126×238 thumbnail. (Theme Studio reads its 24-bit input as
  16-bit, so its thumbnails come out scrambled. Our editor writes a correct one.)

## Layout
Schema: `official/template_watch2.proto`. Print any face with `python3 dump.py FILE.hwt`.

- Element groups: label 0 background, 1 time, 2 date, 3 widgets (containers).
- Layer: index, draw type, content. Types used here: 0 text, 1 picture, 2 picture chosen by value,
  3 number from pictures, 6 progress bar. (Also hands, arcs, graphs: not handled by the editor.)
- `ambient_mode`: absent or 0 normal screen, 1 AOD only, 2 both.
- Widget container: tap rectangle, layers, preview picture, tap app (10 steps, 11 heart, 17 battery, as seen).
- Text colour is R, G, B, A.

## Value codes (from `official/fara-watch-spec-1.0.json`)
0 steps, 1 calories, 2 heart rate, 9 battery, 12 hour, 13 minute, 17 date, 51 month, 52 weekday,
59–62 hour/minute digits, 63–64 second digits, 70–71 date digits, 153 minute ratio, 157 heart ratio,
161 steps ratio, 163 battery ratio, 231 weekday text, 232 month text, 233 AM/PM text.

## Band text fonts (code = size)
127 HYQiHei 20, 132 HYQiHei 38, 134/135 Roboto Condensed 20/23, 146/148/149 Roboto 20/23/26,
163/164 Russo One 22/30, 169 Roboto 30 (seen in an export).

## Theme Studio's limits for this band
25 layers, 750–790 KB of pictures, 800 KB file. AOD: at most 20 % of pixels lit.

## Confirmed on the band
On a Band 8: changed digit pictures show (2026-11-30). AOD works, both from a Theme Studio export and
from our editor (`tests/test2-aod.hwt`, 2026-12-01). Added text with the band's fonts (`test1-text`) and a from-scratch
face with new digits and a progress bar (`test3-new`) work. A face without AOD layers gets the band's generic AOD.
