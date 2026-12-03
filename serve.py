#!/usr/bin/env python3
"""Tiny web server for the dashboards.

Same as `python3 -m http.server 8000`, but it tells the browser never to keep an old
copy of a file. Without this, the browser can keep showing an OLD dashboard after you
replace the files, which looks like blank pages and missing features.
"""
import http.server


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()


if __name__ == "__main__":
    server = http.server.ThreadingHTTPServer(("0.0.0.0", 8000), NoCacheHandler)
    print("Serving on http://0.0.0.0:8000  (Ctrl+C to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
