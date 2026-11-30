#!/usr/bin/env python3
"""Print a watchface layout with Huawei's field names (from official/template_watch2.proto).
usage: python3 dump.py FILE.hwt"""
import io, os, re, struct, sys, zipfile
here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, here)
import hwbin

def schema(path):
    text = re.sub(r'//[^\n]*', '', open(path).read())
    msgs, enums, stack = {}, {}, []
    for m in re.finditer(r'(message|enum|oneof)\s+(\w+)\s*\{|\}|(?:(?:required|optional|repeated)\s+)?([\w.]+)\s+(\w+)\s*=\s*(\d+)[^;]*;|(\w+)\s*=\s*(\d+)\s*;', text):
        if m[1]:
            stack.append((m[1], m[2]))
            if m[1] == 'message': msgs[m[2]] = {}
            if m[1] == 'enum': enums[m[2]] = {}
        elif m[0] == '}':
            if stack: stack.pop()
        elif m[3]:
            owner = next(n for k, n in reversed(stack) if k == 'message')
            msgs[owner][int(m[5])] = (m[3], m[4])
        elif m[6] and stack and stack[-1][0] == 'enum':
            enums[stack[-1][1]][int(m[7])] = m[6]
    return msgs, enums

MSGS, ENUMS = schema(os.path.join(here, 'official', 'template_watch2.proto'))

def fields(b):
    i = 0
    def var():
        nonlocal i
        v = s = 0
        while True:
            c = b[i]; i += 1; v |= (c & 127) << s; s += 7
            if c < 128: return v
    while i < len(b):
        k = var()
        if k & 7 == 0: yield k >> 3, var()
        else:
            assert k & 7 == 2, 'wire type'
            n = var(); yield k >> 3, b[i:i + n]; i += n

def show(b, msg, depth=0, out=print):
    line = []
    for f, v in fields(b):
        typ, name = MSGS[msg].get(f, ('?', f'field{f}'))
        pad = '  ' * depth
        if typ in ('Point', 'Rect', 'Color'):
            out(f'{pad}{name}: ' + ' '.join(str(x) for _, x in fields(v)))
        elif typ in MSGS:
            out(f'{pad}{name}:'); show(v, typ, depth + 1, out)
        elif isinstance(v, int):
            out(f'{pad}{name}: {ENUMS.get(typ, {}).get(v, v)}')
        else:
            out(f'{pad}{name}: {v.decode(errors="replace")!r}')

if __name__ == '__main__':
    d = zipfile.ZipFile(sys.argv[1]).read('com.huawei.watchface')
    layout, _, images = hwbin.parse(d)
    show(layout, 'TemplateWatch2')
    for n, (fmt, w, h, _) in enumerate(images, 1):
        print(f'picture {n:03d}: {w}x{h} {"ARGB8888" if fmt == 0x8888 else "RGB565" if fmt == 0xF565 else hex(fmt)}')
