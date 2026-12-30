<div align="center">

# Better Terminal

**SSH-Terminal, SFTP-Dateibrowser und Touch-Editor für Android — eine App, kein Server, keine Cloud.**

[![Platform](https://img.shields.io/badge/Platform-Android%20(arm64)-3DDC84?logo=android&logoColor=white)](#installation)
[![Tauri](https://img.shields.io/badge/Shell-Tauri%202-24C8DB?logo=tauri&logoColor=white)](https://tauri.app)
[![Core](https://img.shields.io/badge/Core-Rust-000000?logo=rust&logoColor=white)](#architektur)
[![Version](https://img.shields.io/badge/Version-0.6.0-2DD4BF)](CHANGELOG.md)

<img src="docs/screenshots/terminal.png" width="290" alt="Terminal mit Glas-Hintergrund">
&nbsp;
<img src="docs/screenshots/copy-sheet.png" width="290" alt="Text kopieren per Touch-Auswahl">
&nbsp;
<img src="docs/screenshots/sftp.png" width="290" alt="SFTP-Dateibrowser">

</div>

## Was kann sie?

| | |
|---|---|
| **SSH-Terminal** | xterm.js + russh direkt auf dem Gerät: Passwort, unverschlüsselter oder passphrase-geschützter Schlüssel, Ed25519-Schlüssel erzeugen, Host-Key-Dialog mit SHA-256-Fingerprint, Known-Hosts-Liste, Verbindungs-Timeout mit klarer Fehlermeldung, Pinch-Zoom, Scrollback |
| **Mehrere Tabs** | ein xterm pro Tab, Reconnect-Banner, Keep-Alive-Benachrichtigung solange eine Sitzung offen ist |
| **Sondertasten** | einklappbare Leiste über der Tastatur: `Esc`, `Ctrl`, `Alt`, `Tab`, `← ↑ ↓ →` — `Ctrl`/`Alt` sind sticky, die Pfeile kennen den Application-Cursor-Mode von vim/tmux |
| **Kopieren & Einfügen** | lange aufs Terminal drücken (oder Werkzeugleiste „Kopieren“) → Sheet mit dem Puffer, dort greift Androids eigene Text-Auswahl mit Griffen und Kopieren-Menü; zusätzlich „Alles kopieren“ und Einfügen aus der System-Zwischenablage |
| **SFTP** | Stöbern, Textdateien im Editor öffnen, Details (Größe, mtime, Modus, Owner), Download/Upload über die System-Dialoge, Anlegen, Umbenennen, rekursiv Löschen |
| **Touch-Editor** | Zeilennummern, Soft-Wrap, Auto-Indent, Tab 2/4/8, Undo/Redo, Suche mit Zähler, Springen zu Zeile, Speichern unter, Änderungs-Erkennung vor dem Überschreiben, Syntax-Highlighting (sh, py, json, yaml, ini, md), eigene Symbol-Leiste |
| **Snippets & Verlauf** | Befehle als Snippet speichern, Pro-Session-Verlauf, Antippen sendet in das aktive Terminal |
| **Design** | dunkles/helles Glas-Theme (Ambient-Verlauf, Backdrop-Blur, Fallbacks für `prefers-reduced-transparency`/`prefers-contrast`), Terminal auf Glas, Schriftgrößen, Scrollback, `TERM`, Deutsch/Englisch |

## Screenshots

Alle Bilder sind auf dem Gerät entstanden (Huawei P10, Android 10).

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/terminal.png" width="210" alt="Terminal"><br><sub>Terminal · Glas-Hintergrund</sub></td>
    <td align="center"><img src="docs/screenshots/terminal-keys.png" width="210" alt="Sondertasten"><br><sub>Sondertasten ausgeklappt</sub></td>
    <td align="center"><img src="docs/screenshots/copy-sheet.png" width="210" alt="Text kopieren"><br><sub>Kopieren per Touch-Auswahl</sub></td>
    <td align="center"><img src="docs/screenshots/terminal-light.png" width="210" alt="Helles Theme"><br><sub>Helles Theme</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/sftp.png" width="210" alt="SFTP"><br><sub>SFTP-Dateibrowser</sub></td>
    <td align="center"><img src="docs/screenshots/editor.png" width="210" alt="Editor"><br><sub>Editor mit Highlighting</sub></td>
    <td align="center"><img src="docs/screenshots/snippets.png" width="210" alt="Snippets"><br><sub>Snippets & Verlauf</sub></td>
    <td align="center"><img src="docs/screenshots/profiles.png" width="210" alt="Profile"><br><sub>Profile</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/settings.png" width="210" alt="Einstellungen"><br><sub>Einstellungen</sub></td>
    <td align="center"><img src="icon-src/app-icon.png" width="210" alt="App-Icon"><br><sub>App-Icon</sub></td>
    <td colspan="2" valign="middle">

- **Kopieren:** lange aufs Terminal drücken → „Text kopieren“ → Wort lange drücken → Griffe ziehen → *Kopieren*
- **Tastatur aus/ein:** Tastatur-Symbol in der Werkzeugleiste
- **Sondertasten:** auf „▴ Sondertasten“ tippen (Zustand bleibt gespeichert)
- **Zurück:** System-Zurück, bei offener Sitzung mit Rückfrage

</td>
  </tr>
</table>

## Installation

Fertige APK (arm64-v8a, release-signiert) liegt im [`dist/`](dist/)-Ordner:

```sh
adb install -r better-terminal-0.6.0-arm64.apk
```

Nur Sideload — kein Play Store. Updates über dieselbe Signatur sind möglich, solange der
Release-Keystore erhalten bleibt (Backup unter `~/.android/`).

## Bauen

Voraussetzungen: JDK 21, Android SDK (Platform 37, Build-Tools 37.0.0), NDK 29.0.13846066,
Rust mit Android-Targets (`aarch64-linux-android`), `cargo-tauri` 2.

```sh
./scripts/build-android.sh     # baut, signiert und legt die APK in dist/ ab
./scripts/build-aab.sh         # signiertes Play-Bundle (Release-Keystore via keystore.properties)

python3 scripts/make-icon.py && cargo tauri icon icon-src/icon.json   # Icons neu erzeugen
```

Das Skript exportiert `JAVA_HOME`, `ANDROID_HOME`, `NDK_HOME` selbst (per Umgebung überschreibbar).
Mit `keystore.properties` im Repo-Root signiert Gradle direkt mit dem Release-Keystore, sonst
wird mit dem Android-Debug-Keystore signiert (`-debugsigned` im Dateinamen).

## Architektur

| Teil | Ort | Hinweis |
|---|---|---|
| Rust-Kern | `src-tauri/src/` | `ssh` (russh), `sftp` (russh-sftp), `profiles`, `known_hosts`, `remote_path`, `text_file`, `keygen` — ohne Tauri-Typen, auf dem Host testbar |
| Tauri-Glue | `src-tauri/src/commands.rs`, `lib.rs` | IPC-Kommandos + Event-Channel `{type:"data" \| exit \| closed \| error}` |
| Web-UI | `web/` | `lib.js` reine Logik (Node-getestet), `app.js` DOM + IPC, `vendor/` xterm.js 5.5 + addon-fit |
| Vorschau | `web/uitest.html` | ohne Tauri, mit Beispieldaten — `python3 -m http.server` in `web/` |
| Android-Shell | `src-tauri/gen/android/` | `MainActivity` ohne Edge-to-Edge, Manifest `adjustResize`, damit die Sondertasten über der Tastatur bleiben |
| Icons | `scripts/make-icon.py`, `icon-src/`, `src-tauri/icons/` | ein Quell-Icon (Squircle + Glas + `>_`), `cargo tauri icon` erzeugt Android (legacy + adaptiv) und Desktop |

```
web/app.js ──invoke──▶ commands.rs ──▶ ssh.rs / sftp.rs ──▶ russh (TCP 22)
    ▲                      │
    └── Channel<SshEvent> ◀┘
```

Daten bleiben auf dem Gerät: `app_config_dir()/profiles.json`, `keys/<id>.key`, `known_hosts.json`
(jeweils `0600`), Einstellungen/Snippets/Verlauf im WebView-`localStorage`.

## Tests

```sh
node --test tests/lib.test.mjs                                         # i18n, Highlighter, Puffer-Helfer
cargo test --manifest-path src-tauri/Cargo.toml --no-default-features  # Kern inkl. Timeout-Test
# Integration gegen einen echten sshd:
BT_SSH_TEST=127.0.0.1:2222:tester:secret \
  cargo test --manifest-path src-tauri/Cargo.toml --no-default-features --test ssh_integration -- --ignored
```

## Grenzen

- Private Schlüssel müssen unverschlüsselt vorliegen (OpenSSH/PEM); verschlüsselte bekommen eine klare Fehlermeldung.
- Editor ist reiner Text (UTF-8, ≤ 2 MiB), keine Binärdateien.
- Kein Port-Forwarding, kein Agent-Forwarding, kein Mosh.
- Das versteckte Eingabefeld nutzt `inputmode="email"`: So schalten SwiftKey/Gboard Autokorrektur
  und Großschreibung von Befehlen ab. Die Tastatur zeigt deshalb E-Mail-Vorschläge (`@`, `.com`).
- APK ist arm64-only und wird nicht über den Play Store verteilt.

## Danke

- [xterm.js](https://xtermjs.org) (MIT) für die Terminal-Emulation
- [russh](https://github.com/Eugeny/russh) / [russh-sftp](https://github.com/Eugeny/russh-sftp) für SSH und SFTP
- [Tauri](https://tauri.app) als App-Shell
- Inspiration: Termius (Funktionsumfang, kein Code)