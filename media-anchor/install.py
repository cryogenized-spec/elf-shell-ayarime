#!/usr/bin/env python3
# MPL-2.0
"""Per-user install; explicit --bind and --restore affect only OMEN P1-P3."""
import argparse
import json
from pathlib import Path
import shutil
import sys

HOME=Path.home()
DEST=HOME/".local/lib/elfshell-media-anchor"
CLI=HOME/".local/bin/ytmctl"
REG=HOME/".mozilla/native-messaging-hosts/com.elfshell.ayarime.media_anchor.json"
BACKUP=DEST/"cinnamon-bindings.json"
NAMES={
    "OMEN P1 - Play/Pause":"play-pause",
    "OMEN P2 - Next Track":"next",
    "OMEN P3 - Previous Track":"previous",
}


def bindings():
    from gi.repository import Gio
    root=Gio.Settings.new("org.cinnamon.desktop.keybindings")
    return Gio, [Gio.Settings.new_with_path(
        "org.cinnamon.desktop.keybindings.custom-keybinding",
        "/org/cinnamon/desktop/keybindings/custom-keybindings/"+key+"/")
        for key in root.get_strv("custom-list")]


def change(restore=False):
    Gio, entries=bindings()
    matches={name:[s for s in entries if s.get_string("name")==name] for name in NAMES}
    if any(len(s)!=1 for s in matches.values()):
        raise SystemExit("Expected one existing shortcut per OMEN P1-P3; no binding changed.")
    if restore:
        original=json.loads(BACKUP.read_text())
    else:
        if not BACKUP.exists():
            BACKUP.write_text(json.dumps({n:s[0].get_string("command") for n,s in matches.items()},indent=2))
            BACKUP.chmod(0o600)
        original={n:str(CLI)+" "+a for n,a in NAMES.items()}
    before={n:s[0].get_string("command") for n,s in matches.items()}
    try:
        for name,settings in matches.items():
            if not settings[0].set_string("command",original[name]):
                raise RuntimeError("Cinnamon rejected "+name)
        Gio.Settings.sync()
        if any(s[0].get_string("command")!=original[n] for n,s in matches.items()):
            raise RuntimeError("Binding readback failed")
    except Exception:
        for name,settings in matches.items():
            settings[0].set_string("command",before[name])
        Gio.Settings.sync()
        raise
    print("P1-P3 commands "+("restored" if restore else "updated")+"; P4-P6 untouched.")


def install():
    DEST.mkdir(parents=True,exist_ok=True)
    DEST.chmod(0o700)
    for target in (DEST/"host.py",CLI):
        target.parent.mkdir(parents=True,exist_ok=True)
        if target.is_symlink():
            raise SystemExit("Refusing to overwrite symlink "+str(target))
        shutil.copyfile(Path(__file__).resolve().with_name("host.py"),target)
        target.chmod(0o700)
    REG.parent.mkdir(parents=True,exist_ok=True)
    REG.write_text(json.dumps({"name":"com.elfshell.ayarime.media_anchor",
        "description":"Ayarime local YouTube Music media commands","path":str(DEST/"host.py"),
        "type":"stdio","allowed_extensions":["elf-shell-ayarime@local.theme"]},indent=2)+"\n")
    REG.chmod(0o600)
    print("Installed",CLI)
    print("Enable / reconnect Media Anchor in Ayarime add-on preferences; test ytmctl status before --bind.")


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    group=parser.add_mutually_exclusive_group()
    group.add_argument("--bind",action="store_true")
    group.add_argument("--restore",action="store_true")
    args=parser.parse_args()
    if sys.platform!="linux" or __import__("os").geteuid()==0:
        raise SystemExit("Run as your ordinary Linux desktop user, without sudo.")
    if args.bind:
        if not CLI.is_file(): raise SystemExit("Install the companion first")
        import subprocess
        subprocess.run([str(CLI),"status"],check=True)
        change()
    elif args.restore: change(True)
    else: install()
