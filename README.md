<div align="center">

# Better Terminal

**An SSH terminal, SFTP file browser and touch-friendly editor for Android — one app, no server, no cloud.**

[![Platform](https://img.shields.io/badge/Platform-Android%20(arm64)-3DDC84?logo=android&logoColor=white)](#installation)
[![Tauri](https://img.shields.io/badge/Shell-Tauri%202-24C8DB?logo=tauri&logoColor=white)](https://tauri.app)
[![Core](https://img.shields.io/badge/Core-Rust-000000?logo=rust&logoColor=white)](#architecture)
[![Version](https://img.shields.io/badge/Version-0.7.0-2DD4BF)](CHANGELOG.md)
[![License](https://img.shields.io/badge/License-CC%20BY--NC--SA%204.0-2DD4BF.svg)](LICENSE)

<img src="docs/screenshots/terminal.png" width="290" alt="Terminal with glass background">
&nbsp;
<img src="docs/screenshots/copy-sheet.png" width="290" alt="Copy text with native touch selection">
&nbsp;
<img src="docs/screenshots/sftp.png" width="290" alt="SFTP file browser">

</div>

## What it does

| | |
|---|---|
| **SSH terminal** | xterm.js + russh running directly on the phone: password, unencrypted or passphrase-protected keys, Ed25519 key generation, host-key dialog with SHA-256 fingerprint, known-hosts list, connect timeout with a clear error message, pinch zoom, scrollback |
| **Multiple tabs** | one xterm per tab, reconnect banner, keep-alive notification while a session is open |
| **Special keys** | collapsible bar above the keyboard: `Esc`, `Ctrl`, `Alt`, `Tab`, `← ↑ ↓ →` — `Ctrl`/`Alt` are sticky, the arrows honour the application cursor mode of vim/tmux |
| **Copy & paste** | long-press the terminal (or tap Copy in the toolbar) → a sheet with the terminal buffer, where Android's own text selection works (handles + system Copy menu); plus "Copy all" and paste from the system clipboard |
| **SFTP** | browse, open text files in the editor, details (size, mtime, mode, owner), download/upload via the system pickers, create, rename, recursive delete |
| **Touch editor** | line numbers, soft wrap, auto-indent, tab size 2/4/8, undo/redo, search with counter, go-to-line, save as, detects remote changes before overwriting, syntax highlighting (sh, py, json, yaml, ini, md), own symbol key row |
| **Snippets & history** | save commands as snippets, per-session history, tap to send into the active terminal |
| **Design** | dark/light glass theme (ambient gradient, backdrop blur, fallbacks for `prefers-reduced-transparency`/`prefers-contrast`), terminal on glass, font sizes, scrollback, `TERM`, German/English |

> The UI follows the device language: German when the device is set to German, English otherwise.
> A fixed language ("Automatic (device)", Deutsch, English) can be chosen in Settings; the screenshots show the German UI.

## Screenshots

All screenshots were taken on a real device (Huawei P10, Android 10).

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/terminal.png" width="210" alt="Terminal"><br><sub>Terminal · glass background</sub></td>
    <td align="center"><img src="docs/screenshots/terminal-keys.png" width="210" alt="Special keys"><br><sub>Special keys expanded</sub></td>
    <td align="center"><img src="docs/screenshots/copy-sheet.png" width="210" alt="Copy text"><br><sub>Copy via touch selection</sub></td>
    <td align="center"><img src="docs/screenshots/terminal-light.png" width="210" alt="Light theme"><br><sub>Light theme</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/sftp.png" width="210" alt="SFTP"><br><sub>SFTP file browser</sub></td>
    <td align="center"><img src="docs/screenshots/editor.png" width="210" alt="Editor"><br><sub>Editor with syntax highlighting</sub></td>
    <td align="center"><img src="docs/screenshots/snippets.png" width="210" alt="Snippets"><br><sub>Snippets & history</sub></td>
    <td align="center"><img src="docs/screenshots/profiles.png" width="210" alt="Profiles"><br><sub>Profiles</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/settings.png" width="210" alt="Settings"><br><sub>Settings</sub></td>
    <td align="center"><img src="icon-src/app-icon.png" width="210" alt="App icon"><br><sub>App icon</sub></td>
    <td colspan="2" valign="middle">

- **Copy:** long-press the terminal → "Text kopieren" → long-press a word → drag the handles → *Kopieren*
- **Keyboard on/off:** keyboard icon in the toolbar
- **Special keys:** tap "Sondertasten" (the state is remembered)
- **Back:** system back, asks before dropping a live session

</td>
  </tr>
</table>

## Installation

The signed APK (arm64-v8a) lives in [`dist/`](dist/):

```sh
adb install -r better-terminal-0.7.0-arm64.apk
```

Sideload only — not on the Play Store. Updates work with the same signature as long as the
release keystore is kept (backup under `~/.android/`).

## Building

Requirements: JDK 21, Android SDK (platform 37, build-tools 37.0.0), NDK 29.0.13846066,
Rust with the Android target (`aarch64-linux-android`), `cargo-tauri` 2.

```sh
./scripts/build-android.sh     # builds, signs and drops the APK into dist/
./scripts/build-aab.sh         # signed Play bundle (release keystore via keystore.properties)

python3 scripts/make-icon.py && cargo tauri icon icon-src/icon.json   # regenerate icons
```

The script exports `JAVA_HOME`, `ANDROID_HOME`, `NDK_HOME` itself (override via env).
With `keystore.properties` in the repo root Gradle signs with the release keystore directly,
otherwise the Android debug keystore is used (`-debugsigned` in the filename).

## Architecture

| Part | Location | Notes |
|---|---|---|
| Rust core | `src-tauri/src/` | `ssh` (russh), `sftp` (russh-sftp), `profiles`, `known_hosts`, `remote_path`, `text_file`, `keygen` — no Tauri types, testable on the host |
| Tauri glue | `src-tauri/src/commands.rs`, `lib.rs` | IPC commands + event channel `{type:"data" \| exit \| closed \| error}` |
| Web UI | `web/` | `lib.js` pure logic (Node-tested), `app.js` DOM + IPC, `vendor/` xterm.js 5.5 + addon-fit |
| Preview | `web/uitest.html` | no Tauri, sample data — `python3 -m http.server` in `web/` |
| Android shell | `src-tauri/gen/android/` | `MainActivity` without edge-to-edge, manifest `adjustResize` so the key bar stays above the keyboard |
| Icons | `scripts/make-icon.py`, `icon-src/`, `src-tauri/icons/` | one source icon (squircle + glass + `>_`), `cargo tauri icon` generates Android (legacy + adaptive) and desktop |

```
web/app.js ──invoke──▶ commands.rs ──▶ ssh.rs / sftp.rs ──▶ russh (TCP 22)
    ▲                      │
    └── Channel<SshEvent> ◀┘
```

Data stays on the device: `app_config_dir()/profiles.json`, `keys/<id>.key`, `known_hosts.json`
(all `0600`); settings, snippets and history live in the WebView's `localStorage`.

## Tests

```sh
node --test tests/lib.test.mjs                                         # i18n, highlighter, buffer helpers
cargo test --manifest-path src-tauri/Cargo.toml --no-default-features  # core incl. timeout test
# integration against a real sshd:
BT_SSH_TEST=127.0.0.1:2222:tester:secret \
  cargo test --manifest-path src-tauri/Cargo.toml --no-default-features --test ssh_integration -- --ignored
```

## Limitations

- Private keys must be unencrypted (OpenSSH/PEM); encrypted ones produce a clear error message.
- The editor is plain text only (UTF-8, ≤ 2 MiB), no binary files.
- No port forwarding, no agent forwarding, no mosh.
- The hidden input uses `inputmode="email"`: that is what stops SwiftKey/Gboard from
  auto-capitalising and autocorrecting commands. The keyboard therefore shows email-style
  suggestions (`@`, `.com`).
- APK is arm64-only and not distributed through the Play Store.

## Credits

- [xterm.js](https://xtermjs.org) (MIT) for the terminal emulation
- [russh](https://github.com/Eugeny/russh) / [russh-sftp](https://github.com/Eugeny/russh-sftp) for SSH and SFTP
- [Tauri](https://tauri.app) as the app shell
- Inspiration: Termius (feature set, no code)

## License

**Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0)** —
full text in [LICENSE](LICENSE).

- **Non-commercial only:** you may not sell it, offer paid access, or ship it bundled with advertising.
- **Attribution required:** any copy, fork or derivative must name the original project
  (*Better Terminal* by Steffen / St0pfen) and link to https://github.com/St0pfen/better-terminal.
- **Share-alike:** derivatives must be released under the same license.

Bundled third-party code keeps its own license (xterm.js: MIT, see the header in
`web/vendor/xterm.js`).