# Changelog

## 0.2.0 — 2026-12-30

Added
- Host-key confirmation dialog on first connect (SHA256 fingerprint, algorithm,
  Trust & connect / Cancel); known + mismatching keys still refuse to connect.
- Encrypted private keys (passphrase field) and Ed25519 key generation
  (public key line with Copy).
- Known-hosts view (list, fingerprint, added date, delete).
- Cancel an in-flight connection from the terminal's Back button.
- Multi-session tabs (each tab owns its terminal, reconnect banner per tab).
- Terminal toolbar: keyboard toggle, Copy, Paste (clipboard plugin), overflow
  menu (font size, snippets, settings); second symbol key row (~ * ; : ! ? = $ & \)
  with press-and-hold key repeat; pinch zoom; reconnect banner.
- Settings screen: language (Deutsch/English, full i18n), terminal/editor font
  size, scrollback, tab size, theme (dark/light), TERM, known hosts, snippets.
- Snippets view with saved commands and per-session command history
  (localStorage); tap to send to the active session.
- SFTP: Upload (system file picker), per-file details modal (size, mtime, mode,
  owner) with Download (system save dialog), filename on its own row.
- Editor: Save as, external change detection before overwrite, search counter,
  go-to-line, configurable tab size, syntax highlighting overlay
  (sh/py/json/yaml/ini/md) with toggle.
- Foreground service ("Better Terminal" notification, channel bt_connection)
  while at least one session is open; keep-alive released on last disconnect.
- Release signing config (keystore.properties, gitignored) + AAB build script.

Changed
- Terminal and editor inputs use `inputmode=email` to stop SwiftKey/Gboard
  autocorrect and auto-capitalisation.
- Modal dialogs fit above the soft keyboard (sticky actions, blur on open).

## 0.1.0 — 2026-12-30

Added
- SSH terminal (russh): password + unencrypted private key auth, PTY, resize,
  host-key trust-on-first-use with mismatch refusal and "Forget host key".
- SFTP browser: list, open text files in the editor, save, create file/folder,
  rename, recursive delete.
- Virtual key bar above the soft keyboard: Esc, sticky Ctrl/Alt, Tab, arrows
  (application cursor mode aware), Home/End/PgUp/PgDn, ^C/^D/^Z/^L, / - |.
- Touch editor: line-number gutter, wrap, auto-indent, Tab = 2 spaces, undo/redo,
  search, dirty marker, symbol key row.
- Profiles and keys stored on device with 0600 permissions.
- Android arm64 debug-signed APK under `dist/`.