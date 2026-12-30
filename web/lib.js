/* Better Terminal — pure logic, shared by browser and Node tests. */
(function (root) {
  'use strict';

  function applyCtrl(ch) {
    if (typeof ch !== 'string' || ch.length === 0) return ch;
    const c = ch[0];
    const code = c.toUpperCase().charCodeAt(0);
    if (code >= 65 && code <= 90) return String.fromCharCode(code - 64);
    switch (c) {
      case '[': return '\x1b';
      case '\\': return '\x1c';
      case ']': return '\x1d';
      case '^': return '\x1e';
      case '_':
      case '-': return '\x1f';
      case '@':
      case ' ': return '\x00';
      default: return ch;
    }
  }

  function applyAlt(ch) {
    return '\x1b' + ch;
  }

  // Persisted keybar collapse state: '1' = expanded, '0' = collapsed.
  function keybarToggle(current) {
    return current === '1' ? '0' : '1';
  }

  function resolveSoftKey(modifiers, ch) {
    const mods = modifiers || {};
    let out = ch;
    if (mods.ctrl) out = applyCtrl(out);
    if (mods.alt) out = applyAlt(out);
    return out;
  }

  const ARROWS = {
    up: ['\x1b[A', '\x1bOA'],
    down: ['\x1b[B', '\x1bOB'],
    right: ['\x1b[C', '\x1bOC'],
    left: ['\x1b[D', '\x1bOD'],
  };

  function arrowKey(dir, appMode) {
    const pair = ARROWS[String(dir).toLowerCase()];
    if (!pair) return '';
    return appMode ? pair[1] : pair[0];
  }

  function normalizeRemotePath(path) {
    const raw = String(path == null ? '' : path);
    const parts = raw.split('/');
    const out = [];
    for (const part of parts) {
      if (!part || part === '.') continue;
      if (part === '..') {
        if (out.length) out.pop();
      } else {
        out.push(part);
      }
    }
    return '/' + out.join('/');
  }

  function parentPath(path) {
    const norm = normalizeRemotePath(path);
    if (norm === '/') return '/';
    const idx = norm.lastIndexOf('/');
    return idx <= 0 ? '/' : norm.slice(0, idx);
  }

  function joinRemote(dir, name) {
    const base = normalizeRemotePath(dir);
    const clean = String(name == null ? '' : name).replace(/^\/+/, '');
    return normalizeRemotePath((base === '/' ? '' : base) + '/' + clean);
  }

  function sortEntries(entries) {
    return (entries || []).slice().sort((a, b) => {
      const ad = a.kind === 'dir' ? 0 : 1;
      const bd = b.kind === 'dir' ? 0 : 1;
      if (ad !== bd) return ad - bd;
      const an = String(a.name || '').toLowerCase();
      const bn = String(b.name || '').toLowerCase();
      if (an < bn) return -1;
      if (an > bn) return 1;
      return 0;
    });
  }

  const SIZE_UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];

  function formatSize(bytes) {
    let n = Number(bytes);
    if (!Number.isFinite(n) || n < 0) n = 0;
    if (n < 1024) return Math.round(n) + ' B';
    let i = 0;
    while (n >= 1024 && i < SIZE_UNITS.length - 1) {
      n /= 1024;
      i++;
    }
    return n.toFixed(1) + ' ' + SIZE_UNITS[i];
  }

  function pad2(v) {
    return String(v).padStart(2, '0');
  }

  function formatMtime(epochSec) {
    if (epochSec == null || epochSec === '') return '';
    const sec = Number(epochSec);
    if (!Number.isFinite(sec) || sec <= 0) return '';
    const d = new Date(sec * 1000);
    if (Number.isNaN(d.getTime())) return '';
    return (
      d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())
    );
  }

  function formatMode(mode) {
    if (mode == null || mode === '') return '';
    const m = Number(mode);
    if (!Number.isFinite(m) || m < 0) return '';
    const bits = ['r', 'w', 'x'];
    let out = '';
    for (let i = 8; i >= 0; i--) {
      out += (m & (1 << i)) ? bits[(8 - i) % 3] : '-';
    }
    return out;
  }

  function b64ToBytes(b64) {
    if (!b64) return new Uint8Array(0);
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    if (typeof Buffer !== 'undefined') {
      const buf = Buffer.from(b64, 'base64');
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
    throw new Error('no base64 decoder available');
  }

  function bytesToText(bytes) {
    if (!bytes || bytes.length === 0) return '';
    return new TextDecoder('utf-8').decode(bytes);
  }

  function lineStartOf(value, pos) {
    const idx = value.lastIndexOf('\n', Math.max(0, pos - 1));
    return idx + 1;
  }

  function leadingWhitespace(line) {
    const m = /^[ \t]*/.exec(line);
    return m ? m[0] : '';
  }

  function editorAutoIndent(value, selStart, selEnd) {
    const start = Math.max(0, Math.min(selStart, value.length));
    const end = Math.max(start, Math.min(selEnd == null ? start : selEnd, value.length));
    const lineStart = lineStartOf(value, start);
    const indent = leadingWhitespace(value.slice(lineStart, start));
    const insert = '\n' + indent;
    const next = value.slice(0, start) + insert + value.slice(end);
    const caret = start + insert.length;
    return { value: next, start: caret, end: caret };
  }

  function editorIndentTab(value, start, end, size) {
    const width = size == null ? 2 : size;
    const spaces = ' '.repeat(width);
    const s = Math.max(0, Math.min(start == null ? 0 : start, value.length));
    const e = Math.max(s, Math.min(end == null ? s : end, value.length));
    if (s === e) {
      const next = value.slice(0, s) + spaces + value.slice(s);
      return { value: next, start: s + width, end: s + width };
    }
    const firstLineStart = lineStartOf(value, s);
    const lastLineStart = lineStartOf(value, e === s ? s : e - 1);
    const lines = value.split('\n');
    const firstLineIdx = value.slice(0, firstLineStart).split('\n').length - 1;
    const lastLineIdx = value.slice(0, lastLineStart).split('\n').length - 1;
    const shifted = lines
      .map((line, i) => (i >= firstLineIdx && i <= lastLineIdx ? spaces + line : line))
      .join('\n');
    const count = lastLineIdx - firstLineIdx + 1;
    return {
      value: shifted,
      start: s + width,
      end: e + width * count,
    };
  }

  function findNext(text, query, fromIndex, caseSensitive) {
    if (!query) return -1;
    const from = Math.max(0, fromIndex == null ? 0 : fromIndex);
    if (caseSensitive) return text.indexOf(query, from);
    return text.toLowerCase().indexOf(query.toLowerCase(), from);
  }

  function editorStats(text) {
    const value = String(text == null ? '' : text);
    return {
      lines: value === '' ? 1 : value.split('\n').length,
      chars: value.length,
    };
  }

  // Terminal buffer lines -> copyable text: trim line ends, drop trailing blanks.
  function bufferLinesToText(lines) {
    if (!lines || !lines.length) return '';
    const out = Array.from(lines, (line) => String(line == null ? '' : line).replace(/\s+$/, ''));
    while (out.length && out[out.length - 1] === '') out.pop();
    return out.join('\n');
  }

  // ---------- i18n ----------

  const STRINGS = {
    de: {
      'common.ok': 'OK',
      'common.cancel': 'Abbrechen',
      'common.close': 'Schließen',

      'profiles.title': 'Profile',
      'profiles.add': 'Hinzufügen',
      'profiles.empty': 'Noch keine Profile. Tippe auf Hinzufügen, um deine erste SSH-Verbindung zu erstellen.',
      'profiles.connect': 'Verbinden',
      'profiles.edit': 'Bearbeiten',
      'profiles.delete': 'Löschen',
      'profiles.newTitle': 'Neues Profil',
      'profiles.editTitle': 'Profil bearbeiten',
      'profiles.cancel': 'Abbrechen',
      'profiles.save': 'Speichern',
      'profiles.name': 'Name',
      'profiles.host': 'Host',
      'profiles.port': 'Port',
      'profiles.username': 'Benutzername',
      'profiles.auth': 'Anmeldung',
      'profiles.authPassword': 'Passwort',
      'profiles.authKey': 'Privater Schlüssel',
      'profiles.password': 'Passwort',
      'profiles.keyLabel': 'Privater Schlüssel (PEM / OpenSSH)',
      'profiles.keyHint': 'Leer lassen, um den gespeicherten Schlüssel zu behalten.',
      'profiles.passphrase': 'Passphrase (optional)',
      'profiles.generateKey': 'Ed25519-Schlüssel erzeugen',
      'profiles.forgetHost': 'Host-Schlüssel vergessen',
      'profiles.deleteProfile': 'Profil löschen',
      'profiles.hostPlaceholder': 'example.com',
      'profiles.saved': 'Profil gespeichert',
      'profiles.deleted': 'Profil gelöscht',
      'profiles.hostRequired': 'Host ist erforderlich',
      'profiles.deleteTitle': 'Profil löschen',
      'profiles.deleteMsg': '„{name}“ löschen?',
      'profiles.hostForgotten': 'Host-Schlüssel vergessen',
      'profiles.hostForgetTitle': 'Host-Schlüssel vergessen',
      'profiles.hostForgetMsg': 'Gespeicherten Host-Schlüssel für {host}:{port} vergessen?',
      'profiles.keyGeneratedTitle': 'Schlüssel erzeugt',
      'profiles.keyGeneratedMsg': 'Öffentlicher Schlüssel ({algorithm}):',
      'profiles.copy': 'Kopieren',
      'profiles.close': 'Schließen',
      'profiles.settings': 'Einstellungen',

      'terminal.title': 'Terminal',
      'terminal.back': 'Zurück',
      'terminal.statusConnecting': 'verbinde',
      'terminal.statusConnected': 'verbunden',
      'terminal.statusDisconnected': 'getrennt',
      'terminal.kb': 'Tastatur umschalten',
      'terminal.extraKeys': 'Sondertasten',
      'terminal.copy': 'Kopieren',
      'terminal.paste': 'Einfügen',
      'terminal.sftp': 'SFTP',
      'terminal.more': 'Mehr',
      'terminal.copied': 'Kopiert',
      'terminal.nothingSelected': 'Nichts ausgewählt',
      'terminal.pasteFailed': 'Einfügen fehlgeschlagen',
      'terminal.clipboardUnavailable': 'Zwischenablage nicht verfügbar',
      'terminal.disconnected': 'Getrennt',
      'terminal.disconnectedReason': 'Getrennt: {reason}',
      'terminal.connectionError': 'Verbindungsfehler',
      'terminal.notConnected': 'Nicht verbunden',
      'terminal.hostKeyPinned': 'Neuer Host-Schlüssel gespeichert: {fp}',
      'terminal.connectionLost': 'Verbindung verloren',
      'terminal.reconnect': 'Neu verbinden',
      'terminal.close': 'Schließen',
      'terminal.closeTab': 'Tab schließen',
      'terminal.newTab': 'Neuer Tab',
      'terminal.backConfirmTitle': 'Tab schließen',
      'terminal.backConfirmMsg': 'Verbindung zu {name} trennen?',
      'terminal.cancel': 'Abbrechen',
      'terminal.disconnect': 'Trennen',
      'terminal.menuSmaller': 'Kleinere Schrift',
      'terminal.menuLarger': 'Größere Schrift',
      'terminal.menuSnippets': 'Snippets',
      'terminal.menuSettings': 'Einstellungen',
      'terminal.fontSize': 'Schriftgröße: {size}',
      'terminal.tauriUnavailable': 'Tauri-Laufzeit nicht verfügbar',
      'terminal.connecting': 'Verbinde mit {host} …',
      'terminal.connectFailed': 'Verbindung fehlgeschlagen',
      'terminal.errTimeout': 'Zeitüberschreitung – Host nicht erreichbar',
      'terminal.errAuth': 'Anmeldung fehlgeschlagen',
      'terminal.errRefused': 'Verbindung abgelehnt',
      'terminal.errHost': 'Host nicht gefunden',


      'copy.title': 'Text kopieren',
      'copy.hint': 'Lange drücken, um Text auszuwählen. Dann „Kopieren“ tippen – oder die Auswahl über das System-Menü kopieren.',
      'copy.close': 'Schließen',
      'copy.all': 'Alles kopieren',
      'copy.copy': 'Kopieren',
      'copy.copied': 'Kopiert',
      'copy.empty': 'Kein Terminaltext',

      'hostkey.title': 'Unbekannter Host-Schlüssel',
      'hostkey.msg': 'Der Host {host}:{port} hat einen unbekannten Host-Schlüssel vorgelegt.\nAlgorithmus: {algorithm}\nFingerabdruck: {fingerprint}\n\nVertrauen?',
      'hostkey.trust': 'Vertrauen & verbinden',
      'hostkey.cancel': 'Abbrechen',
      'hostkey.connecting': 'Verbinde…',

      'settings.title': 'Einstellungen',
      'settings.back': 'Zurück',
      'settings.language': 'Sprache',
      'settings.langAuto': 'Automatisch (Gerät)',
      'settings.termFontSize': 'Terminal-Schriftgröße',
      'settings.editorFontSize': 'Editor-Schriftgröße',
      'settings.scrollback': 'Scrollback-Zeilen',
      'settings.tabSize': 'Tab-Größe',
      'settings.theme': 'Design',
      'settings.themeDark': 'Dunkel',
      'settings.themeLight': 'Hell',
      'settings.term': 'TERM',
      'settings.knownHosts': 'Bekannte Hosts',
      'settings.snippets': 'Snippets',
      'settings.snippetsSoon': 'Snippets sind noch nicht implementiert',
      'settings.version': 'Better Terminal 0.7.0',
      'settings.gear': 'Einstellungen',

      'knownHosts.title': 'Bekannte Hosts',
      'knownHosts.empty': 'Keine bekannten Hosts.',
      'knownHosts.host': 'Host',
      'knownHosts.port': 'Port',
      'knownHosts.algorithm': 'Algorithmus',
      'knownHosts.fingerprint': 'Fingerabdruck',
      'knownHosts.added': 'Hinzugefügt',
      'knownHosts.delete': 'Löschen',
      'knownHosts.back': 'Zurück',

      'snippets.title': 'Snippets',
      'snippets.back': 'Zurück',
      'snippets.add': 'Neu',
      'snippets.empty': 'Noch keine Snippets. Tippe auf Neu, um einen Befehl zu speichern.',
      'snippets.history': 'Verlauf',
      'snippets.historyEmpty': 'Noch kein Verlauf in dieser Sitzung.',
      'snippets.nameTitle': 'Snippet-Name',
      'snippets.nameHint': 'z. B. Logs ansehen',
      'snippets.cmdTitle': 'Befehl',
      'snippets.cmdHint': 'z. B. journalctl -u nginx -n 100',
      'snippets.save': 'Speichern',
      'snippets.delete': 'Löschen',
      'snippets.deleteTitle': 'Snippet löschen',
      'snippets.deleteMsg': 'Snippet "{name}" löschen?',
      'snippets.send': 'Senden',
      'snippets.sent': 'Gesendet',
      'snippets.saved': 'Snippet gespeichert',
      'snippets.deleted': 'Snippet gelöscht',
      'snippets.noTerminal': 'Keine aktive Verbindung',
      'snippets.remove': 'Aus Verlauf entfernen',
      'knownHosts.deleteTitle': 'Host-Schlüssel vergessen',
      'knownHosts.deleteMsg': '{host}:{port} vergessen?',
      'knownHosts.forgotten': 'Host-Schlüssel vergessen',

      'sftp.title': 'SFTP',
      'sftp.back': 'Zurück',
      'sftp.refresh': 'Aktualisieren',
      'sftp.up': 'Hoch',
      'sftp.newFile': 'Neue Datei',
      'sftp.newFolder': 'Neuer Ordner',
      'sftp.upload': 'Hochladen',
      'sftp.empty': 'Dieser Ordner ist leer.',
      'sftp.rename': 'Umbenennen',
      'sftp.delete': 'Löschen',
      'sftp.details': 'Details',
      'sftp.newFileTitle': 'Neuer Dateiname',
      'sftp.newFolderTitle': 'Neuer Ordnername',
      'sftp.create': 'Erstellen',
      'sftp.renameTitle': 'Umbenennen',
      'sftp.fileCreated': 'Datei erstellt',
      'sftp.folderCreated': 'Ordner erstellt',
      'sftp.renamed': 'Umbenannt',
      'sftp.deleteTitle': 'Löschen',
      'sftp.deleteMsg': '„{name}“ löschen? Dies kann nicht rückgängig gemacht werden.',
      'sftp.deleted': 'Gelöscht',
      'sftp.download': 'Herunterladen',
      'sftp.downloaded': 'Heruntergeladen',
      'sftp.uploaded': 'Hochgeladen',
      'sftp.dialogUnavailable': 'Dateiauswahl nicht verfügbar',
      'sftp.detailsTitle': 'Details',
      'sftp.detailsName': 'Name',
      'sftp.detailsSize': 'Größe',
      'sftp.detailsMtime': 'Geändert',
      'sftp.detailsMode': 'Modus',
      'sftp.detailsOwner': 'Eigentümer',
      'sftp.close': 'Schließen',
      'sftp.notConnected': 'Nicht verbunden',

      'editor.back': 'Zurück',
      'editor.undo': 'Rückgängig',
      'editor.redo': 'Wiederholen',
      'editor.search': 'Suchen',
      'editor.save': 'Speichern',
      'editor.more': 'Mehr',
      'editor.searchPlaceholder': 'Suchen',
      'editor.prev': 'Zurück',
      'editor.next': 'Weiter',
      'editor.close': 'Schließen',
      'editor.saveAs': 'Speichern unter',
      'editor.gotoLine': 'Gehe zu Zeile',
      'editor.syntax': 'Syntaxhervorhebung',
      'editor.syntaxOn': 'Syntaxhervorhebung: Ein',
      'editor.syntaxOff': 'Syntaxhervorhebung: Aus',
      'editor.stats': '{lines} Zeilen · {chars} Zeichen',
      'editor.saved': 'Gespeichert',
      'editor.notFound': 'Nicht gefunden',
      'editor.unsavedTitle': 'Ungespeicherte Änderungen',
      'editor.unsavedMsg': 'Ungespeicherte Änderungen verwerfen?',
      'editor.discard': 'Verwerfen',
      'editor.saveAsTitle': 'Speichern unter',
      'editor.saveAsName': 'Neuer Dateiname',
      'editor.gotoTitle': 'Gehe zu Zeile',
      'editor.gotoPrompt': 'Zeilennummer (1–{max})',
      'editor.mtimeChangedTitle': 'Datei geändert',
      'editor.mtimeChangedMsg': 'Datei wurde auf dem Server geändert. Trotzdem überschreiben?',
      'editor.overwrite': 'Überschreiben',
      'editor.notConnected': 'Nicht verbunden',
    },
    en: {
      'common.ok': 'OK',
      'common.cancel': 'Cancel',
      'common.close': 'Close',

      'profiles.title': 'Profiles',
      'profiles.add': 'Add',
      'profiles.empty': 'No profiles yet. Tap Add to create your first SSH connection.',
      'profiles.connect': 'Connect',
      'profiles.edit': 'Edit',
      'profiles.delete': 'Delete',
      'profiles.newTitle': 'New profile',
      'profiles.editTitle': 'Edit profile',
      'profiles.cancel': 'Cancel',
      'profiles.save': 'Save',
      'profiles.name': 'Name',
      'profiles.host': 'Host',
      'profiles.port': 'Port',
      'profiles.username': 'Username',
      'profiles.auth': 'Auth',
      'profiles.authPassword': 'Password',
      'profiles.authKey': 'Private key',
      'profiles.password': 'Password',
      'profiles.keyLabel': 'Private key (PEM / OpenSSH)',
      'profiles.keyHint': 'Leave empty to keep the stored key.',
      'profiles.passphrase': 'Passphrase (optional)',
      'profiles.generateKey': 'Generate ed25519 key',
      'profiles.forgetHost': 'Forget host key',
      'profiles.deleteProfile': 'Delete profile',
      'profiles.hostPlaceholder': 'example.com',
      'profiles.saved': 'Profile saved',
      'profiles.deleted': 'Profile deleted',
      'profiles.hostRequired': 'Host is required',
      'profiles.deleteTitle': 'Delete profile',
      'profiles.deleteMsg': 'Delete "{name}"?',
      'profiles.hostForgotten': 'Host key forgotten',
      'profiles.hostForgetTitle': 'Forget host key',
      'profiles.hostForgetMsg': 'Forget the stored host key for {host}:{port}?',
      'profiles.keyGeneratedTitle': 'Key generated',
      'profiles.keyGeneratedMsg': 'Public key ({algorithm}):',
      'profiles.copy': 'Copy',
      'profiles.close': 'Close',
      'profiles.settings': 'Settings',

      'terminal.title': 'Terminal',
      'terminal.back': 'Back',
      'terminal.statusConnecting': 'connecting',
      'terminal.statusConnected': 'connected',
      'terminal.statusDisconnected': 'disconnected',
      'terminal.kb': 'Toggle keyboard',
      'terminal.extraKeys': 'Extra keys',
      'terminal.copy': 'Copy',
      'terminal.paste': 'Paste',
      'terminal.sftp': 'SFTP',
      'terminal.more': 'More',
      'terminal.copied': 'Copied',
      'terminal.nothingSelected': 'Nothing selected',
      'terminal.pasteFailed': 'Paste failed',
      'terminal.clipboardUnavailable': 'Clipboard unavailable',
      'terminal.disconnected': 'Disconnected',
      'terminal.disconnectedReason': 'Disconnected: {reason}',
      'terminal.connectionError': 'Connection error',
      'terminal.notConnected': 'Not connected',
      'terminal.hostKeyPinned': 'New host key pinned: {fp}',
      'terminal.connectionLost': 'Connection lost',
      'terminal.reconnect': 'Reconnect',
      'terminal.close': 'Close',
      'terminal.closeTab': 'Close tab',
      'terminal.newTab': 'New tab',
      'terminal.backConfirmTitle': 'Close tab',
      'terminal.backConfirmMsg': 'Disconnect from {name}?',
      'terminal.cancel': 'Cancel',
      'terminal.disconnect': 'Disconnect',
      'terminal.menuSmaller': 'Smaller font',
      'terminal.menuLarger': 'Larger font',
      'terminal.menuSnippets': 'Snippets',
      'terminal.menuSettings': 'Settings',
      'terminal.fontSize': 'Font size: {size}',
      'terminal.tauriUnavailable': 'Tauri runtime unavailable',
      'terminal.connecting': 'Connecting to {host} …',
      'terminal.connectFailed': 'Connection failed',
      'terminal.errTimeout': 'Timed out – host not reachable',
      'terminal.errAuth': 'Authentication failed',
      'terminal.errRefused': 'Connection refused',
      'terminal.errHost': 'Host not found',


      'copy.title': 'Copy text',
      'copy.hint': 'Long-press to select text, then tap Copy — or use the system menu.',
      'copy.close': 'Close',
      'copy.all': 'Copy all',
      'copy.copy': 'Copy',
      'copy.copied': 'Copied',
      'copy.empty': 'No terminal text',

      'hostkey.title': 'Unknown host key',
      'hostkey.msg': 'The host {host}:{port} presented an unknown host key.\nAlgorithm: {algorithm}\nFingerprint: {fingerprint}\n\nTrust it?',
      'hostkey.trust': 'Trust & connect',
      'hostkey.cancel': 'Cancel',
      'hostkey.connecting': 'Connecting…',

      'settings.title': 'Settings',
      'settings.back': 'Back',
      'settings.language': 'Language',
      'settings.langAuto': 'Automatic (device)',
      'settings.termFontSize': 'Terminal font size',
      'settings.editorFontSize': 'Editor font size',
      'settings.scrollback': 'Scrollback lines',
      'settings.tabSize': 'Tab size',
      'settings.theme': 'Theme',
      'settings.themeDark': 'Dark',
      'settings.themeLight': 'Light',
      'settings.term': 'TERM',
      'settings.knownHosts': 'Known hosts',
      'settings.snippets': 'Snippets',
      'settings.snippetsSoon': 'Snippets are not implemented yet',
      'settings.version': 'Better Terminal 0.7.0',
      'settings.gear': 'Settings',

      'knownHosts.title': 'Known hosts',
      'knownHosts.empty': 'No known hosts.',
      'knownHosts.host': 'Host',
      'knownHosts.port': 'Port',
      'knownHosts.algorithm': 'Algorithm',
      'knownHosts.fingerprint': 'Fingerprint',
      'knownHosts.added': 'Added',
      'knownHosts.delete': 'Delete',
      'knownHosts.back': 'Back',

      'snippets.title': 'Snippets',
      'snippets.back': 'Back',
      'snippets.add': 'New',
      'snippets.empty': 'No snippets yet. Tap New to save a command.',
      'snippets.history': 'History',
      'snippets.historyEmpty': 'No history in this session yet.',
      'snippets.nameTitle': 'Snippet name',
      'snippets.nameHint': 'e.g. Show logs',
      'snippets.cmdTitle': 'Command',
      'snippets.cmdHint': 'e.g. journalctl -u nginx -n 100',
      'snippets.save': 'Save',
      'snippets.delete': 'Delete',
      'snippets.deleteTitle': 'Delete snippet',
      'snippets.deleteMsg': 'Delete snippet "{name}"?',
      'snippets.send': 'Send',
      'snippets.sent': 'Sent',
      'snippets.saved': 'Snippet saved',
      'snippets.deleted': 'Snippet deleted',
      'snippets.noTerminal': 'No active connection',
      'snippets.remove': 'Remove from history',
      'knownHosts.deleteTitle': 'Forget host key',
      'knownHosts.deleteMsg': 'Forget {host}:{port}?',
      'knownHosts.forgotten': 'Host key forgotten',

      'sftp.title': 'SFTP',
      'sftp.back': 'Back',
      'sftp.refresh': 'Refresh',
      'sftp.up': 'Up',
      'sftp.newFile': 'New file',
      'sftp.newFolder': 'New folder',
      'sftp.upload': 'Upload',
      'sftp.empty': 'This folder is empty.',
      'sftp.rename': 'Rename',
      'sftp.delete': 'Delete',
      'sftp.details': 'Details',
      'sftp.newFileTitle': 'New file name',
      'sftp.newFolderTitle': 'New folder name',
      'sftp.create': 'Create',
      'sftp.renameTitle': 'Rename',
      'sftp.fileCreated': 'File created',
      'sftp.folderCreated': 'Folder created',
      'sftp.renamed': 'Renamed',
      'sftp.deleteTitle': 'Delete',
      'sftp.deleteMsg': 'Delete "{name}"? This cannot be undone.',
      'sftp.deleted': 'Deleted',
      'sftp.download': 'Download',
      'sftp.downloaded': 'Downloaded',
      'sftp.uploaded': 'Uploaded',
      'sftp.dialogUnavailable': 'File picker unavailable',
      'sftp.detailsTitle': 'Details',
      'sftp.detailsName': 'Name',
      'sftp.detailsSize': 'Size',
      'sftp.detailsMtime': 'Modified',
      'sftp.detailsMode': 'Mode',
      'sftp.detailsOwner': 'Owner',
      'sftp.close': 'Close',
      'sftp.notConnected': 'Not connected',

      'editor.back': 'Back',
      'editor.undo': 'Undo',
      'editor.redo': 'Redo',
      'editor.search': 'Search',
      'editor.save': 'Save',
      'editor.more': 'More',
      'editor.searchPlaceholder': 'Search',
      'editor.prev': 'Prev',
      'editor.next': 'Next',
      'editor.close': 'Close',
      'editor.saveAs': 'Save as',
      'editor.gotoLine': 'Go to line',
      'editor.syntax': 'Syntax highlighting',
      'editor.syntaxOn': 'Syntax highlighting: On',
      'editor.syntaxOff': 'Syntax highlighting: Off',
      'editor.stats': '{lines} lines · {chars} chars',
      'editor.saved': 'Saved',
      'editor.notFound': 'Not found',
      'editor.unsavedTitle': 'Unsaved changes',
      'editor.unsavedMsg': 'Discard unsaved changes?',
      'editor.discard': 'Discard',
      'editor.saveAsTitle': 'Save as',
      'editor.saveAsName': 'New file name',
      'editor.gotoTitle': 'Go to line',
      'editor.gotoPrompt': 'Line number (1–{max})',
      'editor.mtimeChangedTitle': 'File changed',
      'editor.mtimeChangedMsg': 'File changed on the server. Overwrite anyway?',
      'editor.overwrite': 'Overwrite',
      'editor.notConnected': 'Not connected',
    },
  };

  function interpolate(template, vars) {
    if (!vars) return template;
    return String(template).replace(/\{(\w+)\}/g, (match, key) => {
      return Object.prototype.hasOwnProperty.call(vars, key) && vars[key] != null
        ? String(vars[key])
        : match;
    });
  }

  function resolveLang(navLang) {
    if (typeof navLang !== 'string') return 'en';
    return navLang.trim().toLowerCase().startsWith('de') ? 'de' : 'en';
  }

  function t(lang, key, vars) {
    const table = STRINGS[lang] || STRINGS.en;
    if (!Object.prototype.hasOwnProperty.call(table, key)) return key;
    return interpolate(table[key], vars);
  }

  function friendlyError(message, lang) {
    const raw = String(message == null ? '' : message);
    if (/timed out|timeout/i.test(raw)) return t(lang, 'terminal.errTimeout');
    if (/authentication failed/i.test(raw)) return t(lang, 'terminal.errAuth');
    if (/refused/i.test(raw)) return t(lang, 'terminal.errRefused');
    if (/lookup|resolve|dns/i.test(raw)) return t(lang, 'terminal.errHost');
    return raw;
  }

  // ---------- Syntax highlighting ----------

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function langFromPath(path) {
    const raw = String(path == null ? '' : path);
    const base = raw.split('/').pop() || '';
    const lower = base.toLowerCase();
    if (
      lower === '.bashrc' || lower === '.bash_profile' || lower === '.profile' ||
      lower === '.zshrc' || lower === '.bash_logout' || lower === '.zshenv'
    ) {
      return 'sh';
    }
    const dot = lower.lastIndexOf('.');
    const ext = dot > 0 ? lower.slice(dot + 1) : '';
    switch (ext) {
      case 'sh':
      case 'bash':
      case 'zsh':
      case 'ksh':
      case 'ash':
      case 'bashrc':
      case 'profile':
        return 'sh';
      case 'py':
      case 'pyw':
        return 'py';
      case 'json':
        return 'json';
      case 'yaml':
      case 'yml':
        return 'yaml';
      case 'ini':
      case 'cfg':
      case 'conf':
      case 'toml':
      case 'properties':
      case 'service':
        return 'ini';
      case 'md':
      case 'markdown':
      case 'mdx':
        return 'md';
      default:
        return 'text';
    }
  }

  const SH_KEYWORDS = new Set([
    'if', 'then', 'else', 'elif', 'fi', 'for', 'while', 'until', 'do', 'done',
    'case', 'esac', 'in', 'function', 'select', 'time', 'export', 'local',
    'readonly', 'declare', 'typeset', 'return', 'exit', 'break', 'continue',
    'shift', 'set', 'unset', 'source', 'alias', 'unalias', 'echo', 'printf',
    'test', 'read', 'cd', 'eval', 'exec', 'trap', 'true', 'false', 'sudo',
  ]);

  const PY_KEYWORDS = new Set([
    'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue',
    'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global',
    'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass',
    'raise', 'return', 'try', 'while', 'with', 'yield', 'True', 'False',
    'None', 'self', 'match', 'case',
  ]);

  const JSON_KEYWORDS = new Set(['true', 'false', 'null']);
  const YAML_KEYWORDS = new Set(['true', 'false', 'null', 'yes', 'no', 'on', 'off', '~']);
  const INI_KEYWORDS = new Set(['true', 'false', 'null', 'yes', 'no']);

  const OP_CHARS = '+-*/%=<>!&|^~?:.,;()[]{}';
  const NUM_RE = /^(?:0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/;

  function pushToken(out, type, value) {
    if (!value) return;
    const last = out[out.length - 1];
    if (last && last.t === type) last.v += value;
    else out.push({ t: type, v: value });
  }

  function readString(s, i) {
    const q = s[i];
    let j = i + 1;
    while (j < s.length) {
      if (s[j] === '\\' && q !== "'") {
        j += 2;
        continue;
      }
      if (s[j] === q) {
        j++;
        break;
      }
      j++;
    }
    return j;
  }

  function scanCfg(s, cfg, out) {
    const n = s.length;
    let i = 0;
    while (i < n) {
      const c = s[i];
      if (cfg.comment && cfg.comment(s, i)) {
        pushToken(out, 'com', s.slice(i));
        break;
      }
      if (c === '"' || c === "'" || (cfg.backtick && c === '`')) {
        const j = readString(s, i);
        pushToken(out, 'str', s.slice(i, j));
        i = j;
        continue;
      }
      if (cfg.dollar && c === '$') {
        const m = /^\$(?:\{[^}]*\}|\([^)]*\)|[A-Za-z_][A-Za-z0-9_]*|[0-9@*#?$!-])/.exec(s.slice(i));
        if (m) {
          pushToken(out, 'str', m[0]);
          i += m[0].length;
          continue;
        }
      }
      if (/[0-9]/.test(c)) {
        const m = NUM_RE.exec(s.slice(i));
        if (m) {
          pushToken(out, 'num', m[0]);
          i += m[0].length;
          continue;
        }
      }
      if (/[A-Za-z_$]/.test(c)) {
        const m = cfg.wordRe.exec(s.slice(i));
        const word = m[0];
        pushToken(out, cfg.keywords.has(word) ? 'kw' : 'plain', word);
        i += word.length;
        continue;
      }
      if (cfg.opChars && cfg.opChars.indexOf(c) !== -1) {
        let j = i;
        while (j < n && cfg.opChars.indexOf(s[j]) !== -1) j++;
        pushToken(out, 'op', s.slice(i, j));
        i = j;
        continue;
      }
      pushToken(out, 'plain', c);
      i++;
    }
  }

  const CFG_SH = {
    keywords: SH_KEYWORDS,
    wordRe: /^[A-Za-z_][A-Za-z0-9_]*/,
    opChars: OP_CHARS,
    backtick: true,
    dollar: true,
    comment: (s, i) => s[i] === '#' && (i === 0 || /\s/.test(s[i - 1])),
  };

  const CFG_PY = {
    keywords: PY_KEYWORDS,
    wordRe: /^[A-Za-z_][A-Za-z0-9_]*/,
    opChars: OP_CHARS,
    comment: (s, i) => s[i] === '#',
  };

  const CFG_JSON = {
    keywords: JSON_KEYWORDS,
    wordRe: /^[A-Za-z_][A-Za-z0-9_]*/,
    opChars: OP_CHARS,
    comment: null,
  };

  function tokenizeYaml(s, out) {
    let i = 0;
    const n = s.length;
    while (i < n && (s[i] === ' ' || s[i] === '\t')) {
      pushToken(out, 'plain', s[i]);
      i++;
    }
    if (s[i] === '#') {
      pushToken(out, 'com', s.slice(i));
      return;
    }
    if (s[i] === '-' && (i + 1 === n || /\s/.test(s[i + 1]))) {
      pushToken(out, 'op', '-');
      i++;
      while (i < n && (s[i] === ' ' || s[i] === '\t')) {
        pushToken(out, 'plain', s[i]);
        i++;
      }
    }
    const keyMatch = /^([A-Za-z0-9_.-]+)(\s*:)(?=[ \t]|$)/.exec(s.slice(i));
    if (keyMatch) {
      pushToken(out, 'kw', keyMatch[1]);
      pushToken(out, 'op', keyMatch[2]);
      i += keyMatch[0].length;
    }
    scanCfg(
      s.slice(i),
      {
        keywords: YAML_KEYWORDS,
        wordRe: /^[A-Za-z_][A-Za-z0-9_]*/,
        opChars: OP_CHARS,
        comment: (str, idx) => str[idx] === '#' && (idx === 0 || /\s/.test(str[idx - 1])),
      },
      out
    );
  }

  const INI_SCAN_CFG = {
    keywords: INI_KEYWORDS,
    wordRe: /^[A-Za-z_][A-Za-z0-9_]*/,
    opChars: OP_CHARS,
    comment: (str, idx) =>
      (str[idx] === ';' || str[idx] === '#') && (idx === 0 || /\s/.test(str[idx - 1])),
  };

  function tokenizeIni(s, out) {
    let i = 0;
    const n = s.length;
    while (i < n && (s[i] === ' ' || s[i] === '\t')) {
      pushToken(out, 'plain', s[i]);
      i++;
    }
    if (s[i] === ';' || s[i] === '#') {
      pushToken(out, 'com', s.slice(i));
      return;
    }
    const rest = s.slice(i);
    const sec = /^(\[[^\]]*\])(.*)$/.exec(rest);
    if (sec) {
      pushToken(out, 'kw', sec[1]);
      scanCfg(sec[2], INI_SCAN_CFG, out);
      return;
    }
    const kv = /^([A-Za-z0-9_.-]+)(\s*=\s*)(.*)$/.exec(rest);
    if (kv) {
      pushToken(out, 'kw', kv[1]);
      pushToken(out, 'op', kv[2]);
      scanCfg(kv[3], INI_SCAN_CFG, out);
      return;
    }
    scanCfg(rest, INI_SCAN_CFG, out);
  }

  function tokenizeMd(s, out) {
    const n = s.length;
    if (/^#{1,6}\s/.test(s)) {
      pushToken(out, 'kw', s);
      return;
    }
    let i = 0;
    const list = /^(\s*)([-*+]|\d+\.)(\s+)/.exec(s);
    if (list) {
      pushToken(out, 'plain', list[1]);
      pushToken(out, 'op', list[2]);
      pushToken(out, 'plain', list[3]);
      i = list[0].length;
    }
    while (i < n) {
      if (s[i] === '`') {
        let j = i;
        while (j < n && s[j] === '`') j++;
        const fence = s.slice(i, j);
        const close = s.indexOf(fence, j);
        if (close !== -1) {
          pushToken(out, 'str', s.slice(i, close + fence.length));
          i = close + fence.length;
          continue;
        }
        pushToken(out, 'str', s.slice(i));
        break;
      }
      if (s[i] === '*' && s[i + 1] === '*') {
        const close = s.indexOf('**', i + 2);
        if (close !== -1) {
          pushToken(out, 'kw', s.slice(i, close + 2));
          i = close + 2;
          continue;
        }
      }
      if (s[i] === '[') {
        const m = /^\[([^\]]*)\]\(([^)]*)\)/.exec(s.slice(i));
        if (m) {
          pushToken(out, 'str', m[0]);
          i += m[0].length;
          continue;
        }
      }
      pushToken(out, 'plain', s[i]);
      i++;
    }
  }

  function highlightTokens(line, lang) {
    const s = String(line == null ? '' : line);
    const l = String(lang || 'text').toLowerCase();
    const out = [];
    if (!s) return out;
    if (l === 'sh') scanCfg(s, CFG_SH, out);
    else if (l === 'py') scanCfg(s, CFG_PY, out);
    else if (l === 'json') scanCfg(s, CFG_JSON, out);
    else if (l === 'yaml') tokenizeYaml(s, out);
    else if (l === 'ini') tokenizeIni(s, out);
    else if (l === 'md') tokenizeMd(s, out);
    else pushToken(out, 'plain', s);
    return out;
  }

  const BTLib = {
    keybarToggle,
    applyCtrl,
    applyAlt,
    resolveSoftKey,
    arrowKey,
    normalizeRemotePath,
    parentPath,
    joinRemote,
    sortEntries,
    formatSize,
    formatMtime,
    formatMode,
    b64ToBytes,
    bytesToText,
    editorAutoIndent,
    editorIndentTab,
    findNext,
    editorStats,
    bufferLinesToText,
    resolveLang,
    t,
    friendlyError,
    STRINGS,
    escapeHtml,
    langFromPath,
    highlightTokens,
  };

  root.BTLib = BTLib;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { BTLib };
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
