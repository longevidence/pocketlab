#!/usr/bin/env python3
"""Floating Longevidence Lab window for Linux and Windows, matching the Mac app.

    python3 -m pip install pywebview
    python3 pocketlab_app.py

The window reads the same CLI log and research rooms as the Mac app, or follows
another computer's read-only viewer. Only the JSON crosses the network.
"""
import json
import os
from pathlib import Path
import re
import sys
import threading
import time
from http.server import ThreadingHTTPServer
from urllib.parse import urlsplit
import urllib.error
import urllib.request

import lab

import webview
from webview.errors import JavascriptException

WIDTH, HEIGHT = 424, 478
SETTINGS = (Path(os.environ.get("APPDATA", Path.home())) / "Pocket Lab" if os.name == "nt"
            else Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "pocketlab")


def endpoint(text):
    """Return the feed URL for a host, host:port or viewer URL, or None."""
    parts = urlsplit(text if "://" in text else "http://" + text)
    try:
        port = parts.port or 8766
    except ValueError:
        return None
    host = parts.hostname or ""
    if (parts.scheme != "http" or parts.username is not None or parts.password is not None
            or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9.-]*", host) or not 1 <= port <= 65535):
        return None
    path = parts.path
    if path not in ("", "/") and not re.fullmatch(r"/view/[0-9a-f]{32}/?", path):
        return None
    return f"http://{host}:{port}{path.rstrip('/')}/feed"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class Viewer(lab.Lab):
    """Serve the bundled UI on loopback with the desktop flags set before lab.js runs."""
    # pywebview runs the host's calls through eval().
    policy = lab.Lab.policy.replace("default-src 'self'", "default-src 'self'; script-src 'self' 'unsafe-eval'")
    def asset(self, name):
        if name == "desktop.js":
            return self.server.app.flags().encode()
        body = super().asset(name)
        if name == "index.html" and body:
            body = body.replace(b"</head>", b'<script src="desktop.js"></script>\n</head>', 1)
        return body


class Api:
    def __init__(self, app):
        self._app = app

    def post(self, message):
        self._app.receive(message)


class App:
    def __init__(self):
        self.settings = self.load()
        self.remote = self.settings.get("Computer", "")
        port = str(self.settings.get("DockerPort", ""))
        if port.isdigit() and 1 <= int(port) <= 65535:
            self.remote = f"127.0.0.1:{port}"
            self.settings["Computer"] = self.remote
        self.pinned = self.settings.get("Pinned", True)
        self.ready = threading.Event()
        self.generation = 0
        self.opener = urllib.request.build_opener(NoRedirect)
        self.server = self.listen()

    def load(self):
        try:
            return json.loads((SETTINGS / "settings.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}

    def save(self):
        SETTINGS.mkdir(parents=True, exist_ok=True)
        (SETTINGS / "settings.json").write_text(json.dumps(self.settings, indent=2), encoding="utf-8")

    def listen(self):
        # Theme and closed rooms live in localStorage, which is keyed by origin.
        # Reuse the last port so they survive a restart.
        for port in (self.settings.get("Port", 0), 0):
            try:
                server = ThreadingHTTPServer(("127.0.0.1", port), Viewer)
                break
            except OSError:
                continue
        server.network = server.feed = None
        server.app = self
        self.settings["Port"] = server.server_port
        self.save()
        threading.Thread(target=server.serve_forever, daemon=True).start()
        return server

    def display_host(self):
        return self.remote.split("/", 1)[0]

    def flags(self):
        return ("window.pocketDesktop = true; window.pocketShortcuts = true; "
                f"window.pocketLocalName = 'This computer'; window.pocketPinned = {json.dumps(self.pinned)}; "
                f"window.pocketRemote = {json.dumps(self.display_host())};")

    def run(self):
        x = self.settings.get("X")
        y = self.settings.get("Y")
        if x is None or y is None:
            try:
                screen = webview.screens[0]
                x, y = screen.x + screen.width - WIDTH - 18, screen.y + 18
            except (IndexError, AttributeError):
                pass
        self.window = webview.create_window(
            self.title(), self.url(), js_api=Api(self),
            width=self.settings.get("Width", WIDTH), height=self.settings.get("Height", HEIGHT),
            x=x, y=y, min_size=(320, 230), on_top=self.pinned, background_color="#FFFCF0",
            text_select=True)
        self.window.events.loaded += self.loaded
        self.window.events.closing += self.closing
        threading.Thread(target=self.watch, daemon=True).start()
        storage = SETTINGS / "webview"
        storage.mkdir(parents=True, exist_ok=True)
        webview.start(private_mode=False, storage_path=str(storage), icon=str(lab.ROOT / "flask.svg"))
        self.server.shutdown()

    def title(self):
        return "Longevidence Lab · " + self.display_host() if self.remote else "Longevidence Lab"

    def url(self):
        return f"http://127.0.0.1:{self.server.server_port}/?v={self.generation}"

    def closing(self):
        try:
            self.settings.update(X=self.window.x, Y=self.window.y, Width=self.window.width, Height=self.window.height)
            self.save()
        except (OSError, TypeError, AttributeError):
            pass

    def receive(self, message):
        if not isinstance(message, dict):
            return
        if message.get("action") == "pin":
            self.pinned = not self.pinned
            self.window.on_top = self.pinned
            self.settings["Pinned"] = self.pinned
            self.save()
            self.window.evaluate_js(f"updatePin({json.dumps(self.pinned)})")
        elif message.get("action") == "computer" and isinstance(message.get("host"), str):
            text = message["host"].strip()
            if not text:
                self.remote = ""
            else:
                url = endpoint(text)
                if not url:
                    self.window.evaluate_js("document.getElementById('hostError').textContent = "
                                            "'Enter a host name or IP with an optional port.'")
                    return
                parts = urlsplit(url)
                self.remote = parts.hostname if parts.port == 8766 else f"{parts.hostname}:{parts.port}"
                if parts.path != "/feed":
                    self.remote += parts.path.removesuffix("feed")
            self.settings["Computer"] = self.remote
            self.save()
            # Reload after pywebview has answered the call on the current page.
            threading.Timer(0.2, self.load_source).start()

    # A source change reloads the view to drop the previous log.
    def load_source(self):
        self.ready.clear()
        self.generation += 1
        self.window.set_title(self.title())
        self.window.load_url(self.url())

    def loaded(self):
        self.ready.set()

    def watch(self):
        while True:
            self.ready.wait()
            generation = self.generation
            self.tag = self.changed = None
            self.connected = False
            self.versions = {}
            self.next_rooms = 0
            self.run_dir = lab.room_root()
            feed = endpoint(self.remote) if self.remote else None
            while self.ready.is_set() and generation == self.generation:
                try:
                    if feed:
                        self.follow(feed)
                    else:
                        self.update()
                        self.check_rooms()
                except JavascriptException as error:
                    print("Longevidence Lab:", error, file=sys.stderr)
                time.sleep(2.5 if feed else 1)

    def call(self, function, value):
        if self.ready.is_set():
            self.window.evaluate_js(f"{function}({json.dumps(value, ensure_ascii=False)})")

    def follow(self, url):
        request = urllib.request.Request(url, headers={"If-None-Match": self.tag} if self.tag else {})
        try:
            with self.opener.open(request, timeout=6) as reply:
                text = reply.read().decode("utf-8")
                self.call("window.receiveFeed", json.loads(text))
                self.tag = reply.headers.get("ETag")
        except urllib.error.HTTPError as error:
            if error.code != 304 or not self.tag:
                return self.lost()
        except (OSError, ValueError, JavascriptException):
            return self.lost()
        if not self.connected:
            self.call("window.connectionStatus", "")
            self.connected = True

    def lost(self):
        self.connected = False
        self.call("window.connectionStatus", f"Reconnecting to {self.display_host()}…")

    def update(self):
        try:
            changed = lab.LOG.stat().st_mtime_ns
            if changed == self.changed:
                return
            text = lab.LOG.read_text(encoding="utf-8")
        except OSError:
            return
        if text.endswith("\n"):
            self.changed = changed
            self.call("window.loadSession", text)

    # The five independent jobs have a heartbeat and a progress log per room.
    def check_rooms(self):
        if time.monotonic() < self.next_rooms:
            return
        self.next_rooms = time.monotonic() + 4
        changes = {}
        for key in lab.JOBS:
            room = lab.room_snapshot(self.run_dir, key)
            if room and self.versions.get(key) != room:
                self.versions[key] = changes[key] = room
        if changes:
            self.call("window.loadRooms", changes)


if __name__ == "__main__":
    App().run()
