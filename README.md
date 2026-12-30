# Better Terminal

An Android SSH/SFTP terminal with a virtual key bar and a touch-friendly
built-in text editor. Built with Tauri v2 (Rust core, WebView UI), so the whole
SSH/SFTP stack runs on the phone — no localhost server, no external SDK.

Inspiration: Termius (feature shape, not code).

<table>
  <tr>
    <td><img src="docs/screenshots/profiles.png" width="230" alt="Profiles"></td>
    <td><img src="docs/screenshots/terminal.png" width="230" alt="Terminal + virtual keys"></td>
    <td><img src="docs/screenshots/sftp.png" width="230" alt="SFTP browser"></td>
    <td><img src="docs/screenshots/editor.png" width="230" alt="Editor with syntax highlighting"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/settings.png" width="230" alt="Settings"></td>
    <td><img src="docs/screenshots/snippets.png" width="230" alt="Snippets and command history"></td>
    <td><img src="docs/screenshots/terminal-keyboard.png" width="230" alt="Terminal with key bar and keyboard"></td>
    <td></td>
  </tr>
</table>

## Features

- **SSH terminal** (xterm.js + russh): password, unencrypted or passphrase-protected
  private key auth, Ed25519 key generation (copy public key), PTY with configurable
  `TERM`, resize on rotation/soft keyboard, scrollback, host-key confirmation
  dialog on first connect (SHA256 fingerprint) with mismatch refusal, known-hosts
  view, cancel an in-flight connection.
- **Multi-session tabs**: one xterm per tab, reconnect banner with "Reconnect",
  keep-alive foreground service while a session is open.
- **Terminal toolbar**: keyboard on/off, Copy, Paste (system clipboard), overflow
  menu (font size, snippets, settings); pinch zoom.
- **Virtual key bar** above the soft keyboard: row 1 `Esc`, sticky `Ctrl` / `Alt`
  (one-shot), `Tab`, arrows (application cursor mode aware), `Home`/`End`/`PgUp`/`PgDn`,
  `^C`, `^D`, `^Z`, `^L`, `/`, `-`, `|`; row 2 `~ * ; : ! ? = $ & \`; press-and-hold
  key repeat; touch targets ≥ 44 px; does not steal terminal focus.
- **SFTP file browser**: browse, open text files (≤ 2 MiB, UTF-8) in the editor,
  details modal (size, mtime, mode, owner), download via system save dialog,
  upload via system file picker, create files/folders, rename, recursive delete.
- **Editor for touchscreens**: line-number gutter, soft wrap, auto-indent,
  Tab size 2/4/8, undo/redo, search with counter, go-to-line, Save as, detects
  remote changes before overwrite, syntax highlighting (sh/py/json/yaml/ini/md),
  symbol key row.
- **Snippets & command history**: save commands as snippets, per-session history,
  tap to send into the active terminal.
- **Settings** (German default, English selectable): language, terminal/editor
  font size, scrollback, tab size, dark/light theme, `TERM`.
- **Profiles**: stored on device in `app_config_dir()/profiles.json` (0600);
  private keys in `app_config_dir()/keys/<id>.key` (0600); known hosts in
  `app_config_dir()/known_hosts.json`.

## Install

APK (arm64-v8a, debug-key signed, sideload only) and Play bundle (release-signed):

```
dist/better-terminal-0.2.0-arm64-debugsigned.apk
dist/better-terminal-0.2.0-release.aab
```

`adb install -r dist/better-terminal-0.2.0-arm64-debugsigned.apk`

## Release bundle

`keystore.properties` in the repo root (gitignored) points at the release keystore
(`~/.android/better-terminal-release.keystore`, alias `better-terminal`; password
backup in `~/.android/better-terminal-release.properties`, 0600). Then:

```sh
./scripts/build-aab.sh      # cargo tauri android build --aab, signed release bundle -> dist/
```

Losing the keystore means you can never update the app on the Play Store again —
back it up.
## Architecture

| Part | Location | Notes |
|------|----------|-------|
| Rust core | `src-tauri/src/` | `profiles`, `known_hosts`, `remote_path`, `text_file`, `ssh` (russh 0.67), `sftp` (russh-sftp 4) — no Tauri types, host-testable |
| Tauri glue | `src-tauri/src/commands.rs`, `lib.rs` | 15 commands, feature `app`; host tests run with `--no-default-features` |
| Web UI | `web/` | `lib.js` pure logic (Node-tested), `app.js` DOM + IPC, `vendor/` = xterm.js 5.5.0 + addon-fit |
| UI preview | `web/uitest.html` | sample data, no Tauri — open via `python3 -m http.server` in `web/` |
| Android shell | `src-tauri/gen/android/` | generated; `MainActivity` without edge-to-edge, manifest `adjustResize` so the key bar stays above the keyboard |

```
web/app.js  ──invoke──▶  commands.rs  ──▶  ssh.rs / sftp.rs  ──▶  russh (TCP 22)
     ▲                         │
     └── Channel<SshEvent> ◀───┘   {type:"data", b64} | exit | closed | error
```

## Build

```sh
./scripts/build-android.sh        # builds, zipaligns, signs, verifies -> dist/
```

Needs JDK 21, Android SDK (platform 37, build-tools 37.0.0), NDK 29.0.13846066
(the script exports `JAVA_HOME`, `ANDROID_HOME`, `NDK_HOME`; override via env).

## Tests

```sh
cargo test --manifest-path src-tauri/Cargo.toml --no-default-features   # core unit tests
node --test tests/lib.test.mjs                                         # web logic (i18n, highlighter, keys)
# real-server integration test (needs an sshd):
BT_SSH_TEST=127.0.0.1:2222:tester:secret \
  cargo test --manifest-path src-tauri/Cargo.toml --no-default-features --test ssh_integration -- --ignored
```

## Known limits

- Private keys must be unencrypted (OpenSSH/PEM); encrypted keys produce a
  clear error.
- Editor is text-only (UTF-8, ≤ 2 MiB), no syntax highlighting, no binary
  upload/download.
- Single session at a time; no port forwarding, snippets or key generation.
- The terminal's hidden input uses `inputmode="email"` on Android: that is what
  stops SwiftKey/Gboard from auto-capitalising and autocorrecting commands. The
  keyboard layout therefore shows email-style suggestions (`@`, `.com`).
- APK is signed with the Android debug keystore — not Play-Store ready.

## Layout

```
src-tauri/src/{lib,commands,ssh,sftp,profiles,known_hosts,remote_path,text_file}.rs
src-tauri/tests/{core,ssh_integration}.rs
web/{index.html,app.js,lib.js,style.css,uitest.html,uitest.js,vendor/}
tests/lib.test.mjs
scripts/build-android.sh
docs/PLAN.md
```
