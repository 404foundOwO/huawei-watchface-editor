#!/usr/bin/env python3
"""Serve the editor over a private network (for example Tailscale) to the devices you name, and nobody else.

usage: python3 tools/serve.py ADDRESS ALLOWED_IP [ALLOWED_IP ...] [--port 8123]
example: python3 tools/serve.py "$(tailscale ip -4)" <your phone's tailscale ip>
"""
import argparse, http.server, os

FILES = {'/', '/index.html', '/style.css', '/core.js', '/editor.js', '/gallery.js'}
ap = argparse.ArgumentParser()
ap.add_argument('address', help='address of this computer to listen on')
ap.add_argument('allow', nargs='+', help='device addresses that may connect')
ap.add_argument('--port', type=int, default=8123)
args = ap.parse_args()
allowed = set(args.allow) | {args.address}
folder = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'editor')


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=folder, **kw)

    def send_head(self):
        if self.path.split('?')[0] not in FILES:
            self.send_error(404)
            return None
        return super().send_head()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()


class Server(http.server.ThreadingHTTPServer):
    def verify_request(self, request, client):
        if client[0] in allowed:
            return True
        print(f'refused {client[0]}', flush=True)
        return False


print(f'serving http://{args.address}:{args.port}/ to {", ".join(sorted(allowed))}', flush=True)
Server((args.address, args.port), Handler).serve_forever()
