#!/usr/bin/env python3
# MPL-2.0
"""Firefox native port to a same-user Unix-domain socket; no network listener."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import select
import socket
import struct
import subprocess
import sys
import time
import uuid

ACTIONS = {"play-pause", "next", "previous"}
MAX_FRAME = 65536


def socket_path():
    root = Path(os.environ.get("XDG_RUNTIME_DIR", f"/run/user/{os.getuid()}"))
    st = root.stat()
    if st.st_uid != os.getuid() or st.st_mode & 0o077:
        raise RuntimeError("Unsafe runtime directory")
    return root / "ayarime-media-anchor.sock"


def read_exact(fd, length, deadline=None):
    data = bytearray()
    while len(data) < length:
        timeout = None if deadline is None else max(0, deadline - time.monotonic())
        if not select.select([fd], [], [], timeout)[0]:
            raise TimeoutError("Firefox response timed out")
        block = os.read(fd, length - len(data))
        if not block:
            raise EOFError("Firefox native port closed")
        data.extend(block)
    return bytes(data)


def read_native(deadline=None):
    length = struct.unpack("=I", read_exact(0, 4, deadline))[0]
    if length > MAX_FRAME:
        raise ValueError("Native frame too large")
    return json.loads(read_exact(0, length, deadline))


def write_native(value):
    data = json.dumps(value, separators=(",", ":")).encode()
    sys.stdout.buffer.write(struct.pack("=I", len(data)) + data)
    sys.stdout.buffer.flush()


def serve():
    path = socket_path()
    os.umask(0o077)
    with open(str(path) + ".lock", "a", encoding="utf-8") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        path.unlink(missing_ok=True)
        try:
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as server:
                server.bind(str(path))
                path.chmod(0o600)
                server.listen()
                while True:
                    ready = select.select([0, server], [], [])[0]
                    if 0 in ready:
                        # EOF or unexpected unsolicited response: close rather than misroute.
                        return
                    with server.accept()[0] as client:
                        client.settimeout(3)
                        try:
                            pid, uid, gid = struct.unpack("3i", client.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
                            if uid != os.getuid():
                                continue
                            with client.makefile("rb") as request:
                                action = request.readline(64).decode("ascii").strip()
                            if action == "status":
                                result = {"ok": True, "connected": True}
                            elif action in ACTIONS:
                                ident = uuid.uuid4().hex
                                write_native({"id": ident, "action": action})
                                result = read_native(time.monotonic() + 40)
                                if not isinstance(result, dict) or result.get("id") != ident:
                                    raise ValueError("Unexpected native response")
                            else:
                                result = {"ok": False, "error": "Unsupported action"}
                        except (EOFError, TimeoutError, BrokenPipeError, ValueError) as exc:
                            result = {"ok": False, "error": str(exc)}
                            try:
                                client.sendall(json.dumps(result).encode() + b"\n")
                            except OSError:
                                pass
                            return  # Never reuse a connection with ambiguous command delivery.
                        except OSError:
                            continue
                        try:
                            client.sendall(json.dumps(result).encode() + b"\n")
                        except OSError:
                            pass
        finally:
            path.unlink(missing_ok=True)


def request(action, wait=0):
    until = time.monotonic() + wait
    while True:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
            client.settimeout(45)
            try:
                client.connect(str(socket_path()))
            except (FileNotFoundError, ConnectionRefusedError):
                if time.monotonic() >= until:
                    raise
                time.sleep(.25)
                continue
            client.sendall(action.encode("ascii") + b"\n")
            with client.makefile("rb") as stream:
                raw = stream.readline(MAX_FRAME)
            if not raw:
                raise RuntimeError("Bridge closed without acknowledgement; command not retried")
            return json.loads(raw)


def firefox_running():
    for name in ("firefox", "firefox-bin"):
        if subprocess.run(["pgrep", "-u", str(os.getuid()), "-x", name],
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
            return True
    return False


def cli():
    parser = argparse.ArgumentParser(description="Ayarime YouTube Music controller")
    parser.add_argument("action", choices=sorted(ACTIONS | {"status"}))
    action = parser.parse_args().action
    try:
        try:
            result = request(action)
        except (FileNotFoundError, ConnectionRefusedError):
            if action == "play-pause" and not firefox_running():
                subprocess.Popen(["firefox"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                 stderr=subprocess.DEVNULL, start_new_session=True)
                result = request(action, wait=20)
            elif action == "play-pause":
                result = request(action, wait=2)
            else:
                raise
        if result.get("ok"):
            if action == "status":
                print("Media Anchor connected")
            return 0
        print(result.get("error", "Command failed"), file=sys.stderr)
    except (OSError, RuntimeError, ValueError) as exc:
        print("Media Anchor unavailable: enable/reconnect in Firefox preferences:", exc, file=sys.stderr)
    return 1


if __name__ == "__main__":
    if Path(sys.argv[0]).name == "ytmctl":
        sys.exit(cli())
    try:
        serve()
    except (OSError, RuntimeError) as exc:
        print("Media Anchor:", exc, file=sys.stderr)
        sys.exit(1)
