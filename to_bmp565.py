#!/usr/bin/env python3
"""Convert any picture to the 16-bit R5G6B5 BMP that Theme Studio wants for backgrounds.
usage: python3 to_bmp565.py IN.png OUT.bmp"""
import struct, sys
from PIL import Image

im = Image.open(sys.argv[1]).convert('RGB')
w, h = im.size
assert w % 2 == 0 and h % 2 == 0, 'width and height must be even'
px = im.load()
rows = bytearray()
for y in range(h - 1, -1, -1):          # BMP rows go bottom to top
    row = b''.join(struct.pack('<H', (r >> 3) << 11 | (g >> 2) << 5 | b >> 3)
                   for r, g, b in (px[x, y] for x in range(w)))
    rows += row + bytes(-len(row) % 4)
offset = 14 + 56                         # Photoshop-style header with four colour masks
head = struct.pack('<2sIHHI', b'BM', offset + len(rows), 0, 0, offset)
info = struct.pack('<IiiHHIIiiII', 56, w, h, 1, 16, 3, len(rows), 2835, 2835, 0, 0)
masks = struct.pack('<IIII', 0xF800, 0x07E0, 0x001F, 0)
open(sys.argv[2], 'wb').write(head + info + masks + rows)
