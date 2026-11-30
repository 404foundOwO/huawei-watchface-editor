#!/usr/bin/env python3
"""Read/write Huawei Band watchface binaries (the com.huawei.watchface file, 02 00 04 02 header).

Layout: header(u16 2, u16 layout_len, u32 table_len, u32 data_len, u32 0) | protobuf layout | (offset,size) table | image data
Data:   8-byte preamble, then images. Image: u16 0x2345, u16 format, u16 w, u16 h, RLE words.
RLE:    32-bit words; MARKER, value, count = a run; anything else is literal.

usage: python3 -I hwbin.py FILE.hwt OUTDIR     (decodes to PNGs and checks the rebuild)
"""
import io, os, struct, sys, zipfile
from PIL import Image, ImageDraw

VERSION, MARKER = 2, 0x23456789
RGB565, ARGB8888 = 0xF565, 0x8888

def unrle(b):
    w = struct.unpack('<%dI' % (len(b) // 4), b)
    out, i = [], 0
    while i < len(w):
        if w[i] == MARKER:
            out += [w[i + 1]] * w[i + 2]; i += 3
        else:
            out.append(w[i]); i += 1
    return struct.pack('<%dI' % len(out), *out)

def rle(raw, min_run):
    w = struct.unpack('<%dI' % (len(raw) // 4), raw)
    out, i = [], 0
    while i < len(w):
        j = i
        while j < len(w) and w[j] == w[i]:
            j += 1
        n = j - i
        if n >= min_run or w[i] == MARKER:
            out += [MARKER, w[i], n]
        else:
            out += [w[i]] * n
        i = j
    return struct.pack('<%dI' % len(out), *out)

def parse(d):
    ver, ll, tl, dl, zero = struct.unpack_from('<HHIII', d, 0)
    assert ver == VERSION and zero == 0 and ll == len(d) - 16 - tl - dl, 'unknown header'
    layout = d[16:len(d) - tl - dl]
    table = list(struct.iter_unpack('<2I', d[-dl - tl:-dl]))
    data = d[-dl:]
    images = []
    for off, size in table:
        blob = data[off:off + size]
        m, fmt, w, h = struct.unpack_from('<4H', blob)
        assert m == 0x2345, 'bad image header'
        images.append((fmt, w, h, unrle(blob[8:])))
    return layout, data[:8], images

def build(layout, preamble, images, min_run):
    data, table = bytearray(preamble), []
    for fmt, w, h, raw in images:
        blob = struct.pack('<4H', 0x2345, fmt, w, h) + rle(raw, min_run)
        table.append((len(data), len(blob))); data += blob
    tab = b''.join(struct.pack('<2I', *t) for t in table)
    return struct.pack('<HHIII', VERSION, len(layout), len(tab), len(data), 0) + layout + tab + bytes(data)

def to_png(fmt, w, h, raw):
    if fmt == ARGB8888:
        return Image.frombytes('RGBA', (w, h), raw[:w * h * 4], 'raw', 'BGRA')
    if fmt == RGB565:
        return Image.frombytes('RGB', (w, h), raw[:w * h * 2], 'raw', 'BGR;16').convert('RGBA')
    raise ValueError('unknown pixel format %#x' % fmt)

def main(src, out):
    with zipfile.ZipFile(src) as z:
        d = z.read('com.huawei.watchface')
    if d[:2] == b'PK':
        d = zipfile.ZipFile(io.BytesIO(d)).read('watchface.bin')
    layout, pre, images = parse(d)
    os.makedirs(out, exist_ok=True)
    pics = [to_png(*im) for im in images]
    for n, p in enumerate(pics):
        p.save(os.path.join(out, '%03d.png' % n))
    # contact sheet on a coloured backdrop so transparent parts are visible
    cols, cw, ch = 6, 210, 390
    sheet = Image.new('RGB', (cols * cw, -(-len(pics) // cols) * ch), (40, 60, 90))
    draw = ImageDraw.Draw(sheet)
    for n, p in enumerate(pics):
        x, y = n % cols * cw, n // cols * ch
        sheet.paste(p, (x + 6, y + 18), p)
        draw.text((x + 6, y + 4), '%d  %dx%d' % (n, p.width, p.height), fill='white')
    sheet.save(os.path.join(out, 'sheet.png'))
    print(len(images), 'images;', len(layout), 'layout bytes')
    for m in range(2, 9):
        b = build(layout, pre, images, m)
        same = b == d
        print('rebuild min_run=%d: %d bytes (original %d) identical=%s pixels_match=%s'
              % (m, len(b), len(d), same, parse(b)[2] == images))
        if same:
            break

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
