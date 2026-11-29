# Media Anchor (development)
Optional YouTube Music-only global control for native Firefox on Linux Mint.
Uses the existing Ayarime add-on ID; separate native messaging host from the
one-shot telemetry bridge. No kernel changes, HTTP listener, network service,
history permission, or remote code. Same-user Unix socket (0600) under XDG_RUNTIME_DIR.
Only play-pause, next, previous and local status are accepted; no arbitrary commands.

## Test and installation
1. From this branch, run npm test and python3 scripts/package.py. Load the
   unpacked manifest in a separate Firefox test profile via about:debugging.
   Do not replace the installed signed add-on before backing up settings.
2. Run /usr/bin/python3 media-anchor/install.py without sudo.
3. In Firefox about:addons, open Ayarime Preferences; choose Enable / reconnect.
   Approve optional nativeMessaging, scripting, and music.youtube.com access.
4. Run ~/.local/bin/ytmctl status and ~/.local/bin/ytmctl play-pause.
   With a music tab and another playing tab, verify only music changes.
5. Run /usr/bin/python3 media-anchor/install.py --bind to replace the three
   existing Cinnamon OMEN shortcut commands. This requires an active native
   connection, checks for exactly one entry per name and saves the old commands.
   P4-P6 and the kernel module remain unchanged.
6. Test P1/P2/P3, close music tab and press P1, then close Firefox and press P1.
   If autoplay is blocked, allow audio autoplay specifically for YouTube Music.
   An empty account queue, login prompt or unsupported player UI may require a
   manual initial selection. No unrelated media is ever toggled.

## Behavior and limitations
P1 toggles the anchored Music tab, even in the background. If it is gone, open
Music in an inactive tab, try the service's restored queue and explicitly play
(not toggle). If the player fails to initialize, retry with the last locally
observed valid watch URL when available. P2/P3 do not launch a missing tab;
press P1 first. When Firefox is closed, P1 launches native Firefox and waits
for its enabled extension to connect. Multiple browser profiles: the first
enabled native host owns the socket; not a multi-profile router. No private
tab interaction. The URL fallback stores a track/playlist URL, not a guaranteed
queue, playback timestamp or full history. Website DOM and autoplay behavior
need real Firefox/YouTube Music verification. A disconnected host can be
reconnected through preferences or Firefox restart. No silent fallback to
Firefox-wide MPRIS. No unsigned add-on is installed permanently.

## Removal
Run /usr/bin/python3 media-anchor/install.py --restore to revert the original
P1-P3 commands, then disable Media Anchor in add-on preferences. This does not
revoke shared grants used by other features; the Firefox permission UI can
revoke them if desired. Remove the companion registration and files only
after restoring: ~/.mozilla/native-messaging-hosts/com.elfshell.ayarime.media_anchor.json,
~/.local/bin/ytmctl and ~/.local/lib/elfshell-media-anchor/.
Use Forget last track in preferences to delete the fallback URL.
