#!/usr/bin/env python3
"""Pack the editor into one file: dist/huawei-watchface-editor.html (opens on its own, and can be hosted)."""
import os, re
here = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
read = lambda name: open(os.path.join(here, 'editor', name), encoding='utf-8').read()
page = read('index.html')
body = re.search(r'<body>(.*)</body>', page, re.S)[1]
names = re.findall(r'<script src="([^"]+)"></script>', body)
body = re.sub(r'<script src="[^"]+"></script>', '', body)
scripts = ''
for name in names:
    code = read(name)
    assert '</script' not in code.lower(), name
    scripts += f'<script>\n{code}</script>\n'
os.makedirs(os.path.join(here, 'dist'), exist_ok=True)
out = os.path.join(here, 'dist', 'huawei-watchface-editor.html')
open(out, 'w', encoding='utf-8').write(
    f'<meta charset="utf-8">\n<title>Huawei Watchface Editor</title>\n<style>\n{read("style.css")}</style>\n{body.strip()}\n{scripts}')
print(out, os.path.getsize(out), 'bytes')
