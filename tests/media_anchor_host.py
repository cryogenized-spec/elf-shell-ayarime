#!/usr/bin/env python3
"""Exercise real Unix socket and native-message framing with fake Firefox."""
import json
import os
from pathlib import Path
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time

host=Path(__file__).resolve().parents[1]/"media-anchor"/"host.py"
with tempfile.TemporaryDirectory() as root:
    os.chmod(root,0o700)
    env=dict(os.environ,XDG_RUNTIME_DIR=root)
    proc=subprocess.Popen([sys.executable,str(host)],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=env)
    path=Path(root)/"ayarime-media-anchor.sock"
    try:
        for _ in range(100):
            if path.exists(): break
            time.sleep(.02)
        assert path.exists(),"host failed to bind"
        assert path.stat().st_mode & 0o777 == 0o600
        def request(action):
            with socket.socket(socket.AF_UNIX) as s:
                s.settimeout(5);s.connect(str(path));s.sendall(action.encode()+b"\n")
                with s.makefile("rb") as f: return json.loads(f.readline())
        assert request("status")["ok"]
        assert not request("unknown")["ok"]
        result=[]
        worker=threading.Thread(target=lambda:result.append(request("play-pause")))
        worker.start()
        size=struct.unpack("=I",proc.stdout.read(4))[0]
        message=json.loads(proc.stdout.read(size))
        assert message["action"]=="play-pause"
        reply=json.dumps({"id":message["id"],"ok":True}).encode()
        proc.stdin.write(struct.pack("=I",len(reply))+reply);proc.stdin.flush()
        worker.join(5)
        assert result and result[0]["ok"]
        proc.stdin.close()
        assert proc.wait(timeout=5)==0
        assert not path.exists()
    finally:
        if proc.poll() is None: proc.kill();proc.wait()
print("Media Anchor native socket/framing tests passed")
