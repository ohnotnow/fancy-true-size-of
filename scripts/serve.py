"""A little web server for working on this: python3 scripts/serve.py

Like python3 -m http.server, except that browsers always check for changes,
and hidden files and folders (.git and friends) aren't served.
"""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def send_head(self):
        if any(part.startswith(".") for part in unquote(self.path).split("/")):
            self.send_error(404)
            return None
        return super().send_head()


print("http://localhost:5173")
ThreadingHTTPServer(("0.0.0.0", 5173), partial(Handler, directory=ROOT)).serve_forever()
