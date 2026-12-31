# Google Play store listing — Better Terminal

Copy for Play Console. Default listing language: German (de-DE); English (en-US)
translation below. Package name `de.st0pfen.betterterminal`, version 0.7.0,
upload artifact `dist/better-terminal-0.7.0-release.aab` (versionCode 7000).

## Assets

| Asset | File | Spec |
|---|---|---|
| App icon | `docs/play/icon-512.png` | 512x512, 32-bit PNG with alpha, < 1 MB |
| Feature graphic | `docs/play/feature-graphic-1024x500.png` | 1024x500, 24-bit PNG, no alpha |
| Phone screenshots | `docs/play/screenshots/*.png` | 720x1496 real device (Huawei P10), 6 files, no frames, no added text |

Regenerate with `python3 scripts/make-store-assets.py` (needs Pillow).

## German (default listing)

**App name:** Better Terminal

**Short description (80 chars max):**
SSH-Terminal, SFTP-Browser und Touch-Editor – ohne Cloud.

**Full description:**

Better Terminal bringt ein vollwertiges SSH-Terminal, einen SFTP-Dateibrowser
und einen für Touchscreens gebauten Texteditor in einer App auf dein
Android-Gerät. Kein Server, kein Konto, keine Cloud: SSHs laufen direkt auf
dem Telefon mit russh und xterm.js.

SSH-TERMINAL
• Verbindung per Passwort, unverschlüsseltem oder passphrasen-geschütztem Schlüssel
• Ed25519-Schlüssel direkt auf dem Gerät erzeugen
• Host-Key-Dialog mit SHA-256-Fingerprint und bekannte-Hosts-Liste
• Verbindungs-Timeout mit klarer Fehlermeldung
• Pinch-Zoom und Scrollback

MEHRERE TABS & SONDERTASTEN
• Ein Terminal pro Tab, Reconnect-Banner, Keep-Alive-Benachrichtigung während einer Sitzung
• Einklappbare Leiste über der Tastatur: Esc, Ctrl, Alt, Tab und Pfeiltasten
• Ctrl/Alt haften, die Pfeiltasten beachten den Application-Cursor-Modus von vim und tmux

KOPIEREN & EINFÜGEN
• Long-Press im Terminal öffnet ein Blatt mit dem kompletten Puffer, in dem Androids
  eigene Textauswahl mit Griffen und System-Kopiermenü funktioniert
• „Alles kopieren“ und Einfügen aus der System-Zwischenablage

SFTP-DATEIBROWSER
• Durchsuchen, Textdateien im Editor öffnen, Details (Größe, Änderungszeit, Rechte, Besitzer)
• Download und Upload über die System-Dateiauswahl
• Anlegen, Umbenennen, rekursiv löschen

TOUCH-EDITOR
• Zeilennummern, weicher Zeilenumbruch, Auto-Einrückung, Tab-Größe 2/4/8
• Undo/Redo, Suche mit Trefferzähler, Gehe-zu-Zeile, Speichern unter
• Erkennt Änderungen auf dem Server, bevor überschrieben wird
• Syntax-Highlighting für sh, py, json, yaml, ini und md, eigene Symboltastenleiste

SNIPPETS & VERLAUF
• Befehle als Snippets speichern und mit einem Tipp ins aktive Terminal senden
• Verlauf pro Sitzung

DESIGN & SPRACHE
• Dunkles und helles Glas-Theme mit Ambient-Verlauf und Backdrop-Blur
• Oberfläche automatisch auf Deutsch oder Englisch (Gerätesprache), fest einstellbar in den Einstellungen

KEINE DATENSAMMLUNG
• Keine Benutzerkonten, keine Werbung, keine Analyse- oder Crash-Dienste
• Zugangsdaten, Schlüssel und Sitzungsinhalte bleiben ausschließlich auf dem Gerät
• Kein Quellcode-Server des Anbieters wird kontaktiert — nur die Server, die du selbst einträgst

Open Source (CC BY-NC-SA 4.0): https://github.com/St0pfen/better-terminal
Datenschutzerklärung: https://www.behrends.xyz/better-terminal/datenschutz.html

## English (en-US translation)

**App name:** Better Terminal

**Short description (80 chars max):**
SSH terminal, SFTP browser and touch editor for Android. No cloud.

**Full description:**

Better Terminal packs a full SSH terminal, an SFTP file browser and a
touch-friendly text editor into one Android app. No server, no account, no
cloud: SSH runs directly on the phone with russh and xterm.js.

SSH TERMINAL
• Connect with a password, an unencrypted key or a passphrase-protected key
• Generate Ed25519 keys on the device
• Host-key dialog with SHA-256 fingerprint and a known-hosts list
• Connect timeout with a clear error message
• Pinch zoom and scrollback

MULTIPLE TABS & SPECIAL KEYS
• One terminal per tab, reconnect banner, keep-alive notification while a session is open
• Collapsible bar above the keyboard: Esc, Ctrl, Alt, Tab and arrow keys
• Ctrl/Alt are sticky, the arrows honour the application cursor mode of vim and tmux

COPY & PASTE
• Long-press the terminal to open a sheet with the full buffer, where Android's
  own text selection with handles and system Copy menu works
• "Copy all" and paste from the system clipboard

SFTP FILE BROWSER
• Browse, open text files in the editor, details (size, mtime, mode, owner)
• Download and upload through the system pickers
• Create, rename, recursive delete

TOUCH EDITOR
• Line numbers, soft wrap, auto-indent, tab size 2/4/8
• Undo/redo, search with counter, go-to-line, save as
• Detects remote changes before overwriting
• Syntax highlighting for sh, py, json, yaml, ini and md, own symbol key row

SNIPPETS & HISTORY
• Save commands as snippets and tap to send them into the active terminal
• Per-session history

DESIGN & LANGUAGE
• Dark and light glass theme with ambient gradient and backdrop blur
• UI follows the device language: German or English, or pick one in Settings

NO DATA COLLECTION
• No accounts, no ads, no analytics or crash services
• Credentials, keys and session content stay on the device only
• No vendor server is contacted — only the servers you enter yourself

Open source (CC BY-NC-SA 4.0): https://github.com/St0pfen/better-terminal
Privacy policy: https://www.behrends.xyz/better-terminal/datenschutz.html

## Play Console fields

- **App category:** Tools
- **Contact email:** behrends-steffen@gmx.de
- **Privacy policy URL:** https://www.behrends.xyz/better-terminal/datenschutz.html
- **Ads:** No
- **App access:** no login required — all features work without an account
- **Content rating:** questionnaire → no violence, no user-generated content, no ads
- **Target audience:** 18+ (developer tool; no child-directed design)
- **Data safety:** no data collected, no data shared; data is only processed
  locally and transmitted to SSH/SFTP servers the user enters
- **Pricing:** Free, no in-app purchases
- **License note:** CC BY-NC-SA 4.0 → distribution must stay free and
  non-commercial (no ads, no paid features)
