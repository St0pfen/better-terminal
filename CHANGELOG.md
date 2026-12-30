# Changelog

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
