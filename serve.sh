#!/bin/sh
# Opens Pahina on this Mac only: http://localhost:8732
cd "$(dirname "$0")/app" && exec python3 -I -c '
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler as H
class S(H):
    extensions_map = {**H.extensions_map, ".mjs": "text/javascript", ".wasm": "application/wasm", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2"}
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()
    def log_message(self, *a): pass
print("Pahina: http://localhost:8732  (Ctrl+C stops it)", flush=True)
ThreadingHTTPServer(("127.0.0.1", 8732), S).serve_forever()'
