# Changelog

## 0.7.0 — 2026-12-30

Changed
- UI language now follows the device language: German when the device language
  starts with `de`, otherwise English (fallback). The Settings language select
  gets an "Automatisch (Gerät)" / "Automatic (device)" option and defaults to it;
  `BTLib.resolveLang()` does the tag mapping, `t()` falls back to English for
  unknown languages, and the app re-translates on `languagechange` while in auto.

## 0.6.0 — 2026-12-30

Added
- App icon: dark indigo squircle with the app's glass pane (blue + teal ambient
  glow, diagonal sheen) and a mint `>_` prompt; generated for Android (legacy +
  adaptive foreground/background), desktop PNG/ICO/ICNS and the Android mipmaps
  by `scripts/make-icon.py` + `cargo tauri icon icon-src/icon.json`.
- README rewritten with fresh device screenshots (terminal, key bar, copy sheet,
  SFTP, editor, profiles, settings, snippets, light theme).

Fixed
- Terminal rows now use `lineHeight: 1.2`: with 1.0 the DOM renderer clipped the
  glyph box at the row height and underscores (ssh_config) were invisible.
- Settings footer shows the real app version (read via `plugin:app|version`)
  instead of the hard-coded 0.2.0 string.

## 0.5.1 — 2026-12-30

Fixed
- "Kopieren" in the copy sheet now copies only the selected text. Tapping the
  button used to collapse the textarea selection, so the whole buffer was
  copied; the selection is now tracked continuously and the button shows
  "Nichts ausgewählt" when there is none. "Alles kopieren" remains explicit.

## 0.5.0 — 2026-12-30

Added
- Touch copy for the terminal: long-press on the terminal (or tap Copy in the
  toolbar when nothing is selected) opens a "Text kopieren" sheet with the full
  terminal buffer in a readonly textarea. Android's native long-press selection
  (handles + system Copy menu) works there; buttons: Kopieren (selection or
  all), Alles kopieren, Schließen.
- `BTLib.bufferLinesToText` helper (trim line ends, drop trailing empty lines).

## 0.4.0 — 2026-12-30

Changed
- Terminal special-key bar reduced to Esc, Ctrl, Alt, Tab and the four arrow
  keys; the symbol row and Home/End/PgUp/PgDn/^C/^D/^Z/^L/`/`/`-`/`|` are gone.
- The key bar is now collapsible: a slim "Sondertasten" handle at the bottom
  toggles it (default collapsed to give the terminal more room, state is
  remembered in localStorage).
- Terminal background is glassy: xterm renders transparent over the glass
  surface (`--glass` + backdrop blur) so the ambient background shows through.

## 0.3.0 — 2026-12-30

Added
- Glassmorphism design pass (NN/g-sparing): ambient radial gradients on the
  body, translucent blurred top bars, tab strip, SFTP path bar, key bar, cards,
  inputs, tabs, keys, status pills, menus, toasts and modal sheets (stronger
  blur + shadow), blurred modal backdrop, inset highlight edges and a soft
  sheen on cards. Terminal and editor surfaces stay solid for readability.
- Accessibility fallbacks: `prefers-reduced-transparency`, `prefers-contrast`
  and missing `backdrop-filter` fall back to solid theme surfaces, no ambient.
  Both dark and light themes have their own glass tokens.

## 0.2.1 — 2026-12-30

Fixed
- Connecting to an unreachable host no longer hangs silently forever: the SSH
  connection attempt (DNS + TCP + handshake) now times out after 12 s with the
  error "Zeitüberschreitung – Host nicht erreichbar".
- The terminal now shows a dim "Verbinde mit host:port …" line while connecting
  and keeps the error message as a red line in the terminal.
- The reconnect banner says "Verbindung fehlgeschlagen" after a failed first
  connect (instead of "Verbindung verloren").
- Backend errors are mapped to readable localized messages (timeout, auth
  failed, connection refused, host not found).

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