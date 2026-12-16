"""LAN viewing and same-owner quota and worker controls through the gateway from private LAN links and same-owner Tailscale devices to Pocket Lab."""
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import ipaddress
import plistlib
import re
import secrets
import subprocess
import sys
import threading
import time

from lab import ASSETS, Tailnet


def mac_feed(body):
    """Old native clients can only display one CLI timeline. Keep all Docker rooms intact."""
    data = json.loads(body)
    workers = data["sandbox"]
    if not workers:
        return body
    rooms = data["rooms"]
    key, label = next((pair for pair in workers if rooms[pair[0]]["phase"] == "running"), workers[0])
    room = rooms[key]
    events = [dict(json.loads(line), agent="miso") for line in room["log"].splitlines() if line]
    if not events or events[0]["action"] != "goal":
        events.insert(0, {"agent": "miso", "action": "goal", "text": label + " · " + room["phase"]})
    data["events"] = events
    return json.dumps(data, ensure_ascii=False).encode()


PRIVATE = tuple(map(ipaddress.ip_network, ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")))
ROOT = Path.home() / ".longevidence" / "viewer"
LABEL = "org.longevidence.pocketlab.docker"
PLIST = Path.home() / "Library" / "LaunchAgents" / (LABEL + ".plist")


def private(address):
    return any(ipaddress.ip_address(address) in block for block in PRIVATE)


def lan_ips():
    command = ["/sbin/ifconfig", "-a"] if sys.platform == "darwin" else ["ip", "-o", "-4", "addr", "show", "up"]
    try:
        text = subprocess.check_output(command, timeout=3, text=True)
    except (OSError, subprocess.SubprocessError):
        return set()
    return {ip for ip in re.findall(r"\binet (\d+\.\d+\.\d+\.\d+)", text) if private(ip)}


class LAN:
    def __init__(self, address, token):
        self.address = address
        self.prefix = "/view/" + token

    def allows(self, client, host):
        return host == self.address and private(client)


class DockerViewer(BaseHTTPRequestHandler):
    def do_POST(self):
        self.proxy(True)

    def do_GET(self):
        self.proxy(False)

    def proxy(self, write):
        host = self.headers.get("Host", "").partition(":")[0].lower().rstrip(".")
        secure = getattr(self.server, "https_port", None)
        network = self.server.network
        if secure:
            # Only the loopback Tailscale Serve listener trusts its verified identity header.
            if (self.client_address[0] != "127.0.0.1" or not network.allows(network.address, host)
                    or self.headers.get("Host", "") != f"{network.dns}:{secure}"
                    or not network.login or self.headers.get_all("Tailscale-User-Login") != [network.login]):
                return self.send_error(403)
        elif not network.allows(self.client_address[0], host):
            return self.send_error(403)
        prefix = getattr(self.server.network, "prefix", "")
        if prefix and not secrets.compare_digest(self.path[:len(prefix)].encode(), prefix.encode()):
            return self.send_error(403)
        target = self.path[len(prefix):]
        path = target.partition("?")[0]
        # Settings and worker switches answer same-owner Tailscale devices only. Private LAN links are view-only.
        quota = target in ("/quota", "/workers")
        if quota and (prefix or not isinstance(self.server.network, Tailnet)):
            return self.send_error(403)
        if write:
            if (not quota or self.headers.get("Origin") != ("https://" if secure else "http://") + self.headers.get("Host", "")
                    or self.headers.get("X-Lab-Settings") != "1" or self.headers.get_content_type() != "application/json"):
                return self.send_error(403)
            try:
                size = int(self.headers.get("Content-Length", 0))
                if not 0 < size <= 512:
                    return self.send_error(400)
                self.connection.settimeout(4)
                payload = self.rfile.read(size)
            except (ValueError, OSError):
                return self.send_error(400)
        if not quota and path not in ("/", "/feed", "/contributions", "/sandbox.js", "/quota.js", "/quota.css") and path not in {"/" + name for name in ASSETS}:
            return self.send_error(404)
        # Fixed loopback upstream. No credentials, remote URLs, redirects or host files.
        conn = http.client.HTTPConnection("127.0.0.1", self.server.docker_port, timeout=3)
        try:
            # Never forward a different localhost site that reuses the port.
            conn.request("GET", "/feed")
            probe = conn.getresponse()
            state = json.loads(probe.read(2_000_000))
            if probe.status != 200 or not isinstance(state.get("sandbox"), list) or not isinstance(state.get("rooms"), dict):
                return self.send_error(503, "Docker viewer unavailable")
            headers = {}
            if self.headers.get("If-None-Match"):
                headers["If-None-Match"] = self.headers["If-None-Match"]
            if write:
                conn.request("POST", target, payload, {"X-Lab-Settings":"1", "Content-Type":"application/json",
                             "Origin":f"http://127.0.0.1:{self.server.docker_port}"})
            else:
                conn.request("GET", target, headers=headers)
            upstream = conn.getresponse()
            body = upstream.read()
            if prefix and path == "/lab.js":
                # Older Docker images resolved the feed from the domain root.
                body = body.replace(b"fetch('/feed',", b"fetch('feed',")
            if upstream.status == 200 and path == "/feed" and "Mozilla/" not in self.headers.get("User-Agent", ""):
                body = mac_feed(body)
        except (OSError, http.client.HTTPException, ValueError, KeyError, TypeError, IndexError, AttributeError):
            return self.send_error(503, "Docker viewer unavailable")
        finally:
            conn.close()
        self.send_response(upstream.status)
        if upstream.status == 302 and path == "/":
            self.send_header("Location", prefix + "/?rooms")
        for name in ("ETag", "Content-Type", "Content-Security-Policy", "X-Content-Type-Options",
                     "Referrer-Policy", "Cross-Origin-Resource-Policy"):
            if upstream.getheader(name):
                self.send_header(name, upstream.getheader(name))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Vary", "User-Agent")
        if upstream.status != 304:
            self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def log_message(self, *args):
        pass  # LAN paths contain the private viewing token.


def start_https(network, port):
    # Explicit local opt-in. The foreground proxy is removed when this gateway stops.
    try:
        secure = int((ROOT / "https-port").read_text())
        if not 1024 <= secure <= 65535 or not network.login or not network.dns:
            return None
        server = ThreadingHTTPServer(("127.0.0.1", 0), DockerViewer)
        server.network, server.docker_port, server.https_port = network, port, secure
        process = subprocess.Popen([network.cli, "serve", f"--https={secure}",
                                    f"http://127.0.0.1:{server.server_port}"],
                                   env={**os.environ, "TAILSCALE_BE_CLI":"1"}, stdin=subprocess.DEVNULL,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        return server, process
    except (ValueError, OSError):
        return None


def serve(port, generation):
    # Reconcile interfaces after sleep, Wi-Fi changes, or signing into Tailscale.
    servers = {}
    network = None
    https = None
    while (ROOT / "generation").read_text() == generation:
        if network is None:
            try:
                network = Tailnet()
            except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
                pass
        elif time.monotonic() >= network.next_check and not network.allows(network.address, network.address):
            network = None
        if https and (https[0].network is not network or https[1].poll() is not None):
            https[1].terminate()
            https[0].shutdown()
            https[0].server_close()
            https = None
        if network and not https:
            https = start_https(network, port)
        wanted = lan_ips()
        if network:
            wanted.add(network.address)
        for ip in set(servers) - wanted:
            server = servers.pop(ip)
            server.shutdown()
            server.server_close()
        for ip in wanted - set(servers):
            try:
                server = ThreadingHTTPServer((ip, 8766), DockerViewer)
            except OSError:
                continue
            server.network = network if network and ip == network.address else LAN(ip, generation)
            server.docker_port = port
            threading.Thread(target=server.serve_forever, daemon=True).start()
            servers[ip] = server
        lines = []
        if https and https[1].poll() is None:
            lines.append(f"Install Lab  https://{network.dns}:{https[0].https_port}/")
        for ip, server in sorted(servers.items()):
            prefix = getattr(server.network, "prefix", "")
            label = "LAN (private link)" if prefix else "Tailscale"
            lines.append(f"{label}  http://{ip}:8766{prefix}/")
        if wanted - set(servers):
            lines.append("Some network addresses could not bind port 8766.")
        if not lines:
            lines.append("Waiting for a private LAN or Tailscale connection.")
        links = ROOT / "links"
        draft = ROOT / "links.new"
        draft.write_text("\n".join(lines) + "\n")
        draft.replace(links)
        for _ in range(20):
            time.sleep(0.5)
            if not (ROOT / "generation").exists() or (ROOT / "generation").read_text() != generation:
                if https:
                    https[1].terminate()
                return


def install(port):
    os.umask(0o077)
    ROOT.mkdir(mode=0o700, parents=True, exist_ok=True)
    generation = ROOT / "generation"
    generation.unlink(missing_ok=True)
    if sys.platform == "darwin" and PLIST.exists():
        subprocess.run(["launchctl", "bootout", f"gui/{os.getuid()}/{LABEL}"], stderr=subprocess.DEVNULL)
        PLIST.unlink()
    (ROOT / "links").unlink(missing_ok=True)
    if not port:
        return
    generation.write_text(secrets.token_hex(16))
    args = [sys.executable, "-I", str(Path(sys.argv[0]).resolve()), "serve", str(port)]
    if sys.platform == "darwin":
        PLIST.parent.mkdir(exist_ok=True, parents=True)
        PLIST.write_bytes(plistlib.dumps(dict(Label=LABEL, ProgramArguments=args, RunAtLoad=True,
                                              KeepAlive=True, ThrottleInterval=10)))
        if subprocess.run(["launchctl", "bootstrap", f"gui/{os.getuid()}", str(PLIST)]).returncode == 0:
            return
        PLIST.unlink()
    # Linux or a headless Mac without a graphical login session.
    subprocess.Popen(args, start_new_session=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                     stderr=subprocess.DEVNULL, env={"PATH": os.environ["PATH"], "HOME": str(Path.home())})


if __name__ == "__main__":
    os.umask(0o077)
    if sys.argv[1:] == ["stop"]:
        install(None)
    elif len(sys.argv) == 3 and sys.argv[1] in ("install", "serve"):
        port = int(sys.argv[2])
        if not 1 <= port <= 65535:
            raise SystemExit("Invalid Docker viewer port")
        if sys.argv[1] == "install":
            install(port)
        else:
            serve(port, (ROOT / "generation").read_text())
    else:
        raise SystemExit("Use install PORT or stop")
