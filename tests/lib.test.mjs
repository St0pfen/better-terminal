import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { BTLib } = require('../web/lib.js');

test('applyCtrl maps letters case-insensitively', () => {
  assert.equal(BTLib.applyCtrl('C'), '\x03');
  assert.equal(BTLib.applyCtrl('c'), '\x03');
  assert.equal(BTLib.applyCtrl('A'), '\x01');
  assert.equal(BTLib.applyCtrl('z'), '\x1a');
});

test('applyCtrl maps punctuation and spaces', () => {
  assert.equal(BTLib.applyCtrl('['), '\x1b');
  assert.equal(BTLib.applyCtrl('\\'), '\x1c');
  assert.equal(BTLib.applyCtrl(']'), '\x1d');
  assert.equal(BTLib.applyCtrl('^'), '\x1e');
  assert.equal(BTLib.applyCtrl('_'), '\x1f');
  assert.equal(BTLib.applyCtrl('-'), '\x1f');
  assert.equal(BTLib.applyCtrl('@'), '\x00');
  assert.equal(BTLib.applyCtrl(' '), '\x00');
});

test('applyCtrl leaves other characters unchanged', () => {
  assert.equal(BTLib.applyCtrl('5'), '5');
  assert.equal(BTLib.applyCtrl('/'), '/');
  assert.equal(BTLib.applyCtrl('~'), '~');
});

test('applyAlt prefixes ESC', () => {
  assert.equal(BTLib.applyAlt('a'), '\x1ba');
  assert.equal(BTLib.applyAlt('.'), '\x1b.');
});

test('resolveSoftKey applies modifiers', () => {
  assert.equal(BTLib.resolveSoftKey({}, 'c'), 'c');
  assert.equal(BTLib.resolveSoftKey({ ctrl: true }, 'c'), '\x03');
  assert.equal(BTLib.resolveSoftKey({ alt: true }, 'c'), '\x1bc');
  assert.equal(BTLib.resolveSoftKey({ ctrl: true, alt: true }, 'c'), '\x1b\x03');
  assert.equal(BTLib.resolveSoftKey({ ctrl: true, alt: true }, 'x'), '\x1b\x18');
  assert.equal(BTLib.resolveSoftKey({ ctrl: true }, '['), '\x1b');
  assert.equal(BTLib.resolveSoftKey({ ctrl: true, alt: true }, '@'), '\x1b\x00');
});

test('arrowKey normal and application cursor modes', () => {
  for (const [dir, normal, app] of [
    ['up', '\x1b[A', '\x1bOA'],
    ['down', '\x1b[B', '\x1bOB'],
    ['right', '\x1b[C', '\x1bOC'],
    ['left', '\x1b[D', '\x1bOD'],
  ]) {
    assert.equal(BTLib.arrowKey(dir, false), normal);
    assert.equal(BTLib.arrowKey(dir, true), app);
  }
  assert.equal(BTLib.arrowKey('UP', true), '\x1bOA');
  assert.equal(BTLib.arrowKey('bogus', false), '');
});

test('normalizeRemotePath resolves dot segments and slashes', () => {
  assert.equal(BTLib.normalizeRemotePath('/a/../b//c'), '/b/c');
  assert.equal(BTLib.normalizeRemotePath('/'), '/');
  assert.equal(BTLib.normalizeRemotePath(''), '/');
  assert.equal(BTLib.normalizeRemotePath('///'), '/');
  assert.equal(BTLib.normalizeRemotePath('/a/./b/'), '/a/b');
  assert.equal(BTLib.normalizeRemotePath('/../../a'), '/a');
  assert.equal(BTLib.normalizeRemotePath('a/b'), '/a/b');
  assert.equal(BTLib.normalizeRemotePath('/a/b/..'), '/a');
});

test('parentPath', () => {
  assert.equal(BTLib.parentPath('/'), '/');
  assert.equal(BTLib.parentPath('/a'), '/');
  assert.equal(BTLib.parentPath('/a/b'), '/a');
  assert.equal(BTLib.parentPath('/a/b/'), '/a');
  assert.equal(BTLib.parentPath(''), '/');
});

test('joinRemote avoids double slashes', () => {
  assert.equal(BTLib.joinRemote('/', 'home'), '/home');
  assert.equal(BTLib.joinRemote('/a/', 'b'), '/a/b');
  assert.equal(BTLib.joinRemote('/a', 'b'), '/a/b');
  assert.equal(BTLib.joinRemote('/a//', '/b'), '/a/b');
});

test('sortEntries dirs first then case-insensitive name', () => {
  const entries = [
    { name: 'zeta.txt', kind: 'file' },
    { name: 'Alpha', kind: 'dir' },
    { name: 'beta.txt', kind: 'file' },
    { name: 'alpha.txt', kind: 'file' },
    { name: 'Beta', kind: 'dir' },
    { name: 'link', kind: 'symlink' },
  ];
  const sorted = BTLib.sortEntries(entries);
  assert.deepEqual(sorted.map((e) => e.name), [
    'Alpha', 'Beta', 'alpha.txt', 'beta.txt', 'link', 'zeta.txt',
  ]);
  assert.equal(entries[0].name, 'zeta.txt', 'input not mutated');
});

test('formatSize across units', () => {
  assert.equal(BTLib.formatSize(0), '0 B');
  assert.equal(BTLib.formatSize(512), '512 B');
  assert.equal(BTLib.formatSize(1023), '1023 B');
  assert.equal(BTLib.formatSize(1024), '1.0 KiB');
  assert.equal(BTLib.formatSize(1536), '1.5 KiB');
  assert.equal(BTLib.formatSize(1024 * 1024), '1.0 MiB');
  assert.equal(BTLib.formatSize(1024 * 1024 * 1024), '1.0 GiB');
  assert.equal(BTLib.formatSize(1024 * 1024 * 1024 * 1024), '1.0 TiB');
});

test('formatMtime formats local time and handles null', () => {
  const sec = Math.floor(new Date(2024, 0, 2, 3, 4, 5).getTime() / 1000);
  assert.equal(BTLib.formatMtime(sec), '2024-01-02 03:04');
  assert.equal(BTLib.formatMtime(null), '');
  assert.equal(BTLib.formatMtime(undefined), '');
});

test('b64ToBytes and bytesToText roundtrip UTF-8', () => {
  const text = 'héllo — 世界\n';
  const bytes = new TextEncoder().encode(text);
  const b64 = Buffer.from(bytes).toString('base64');
  const decoded = BTLib.b64ToBytes(b64);
  assert.ok(decoded instanceof Uint8Array);
  assert.deepEqual(Array.from(decoded), Array.from(bytes));
  assert.equal(BTLib.bytesToText(decoded), text);
  assert.equal(BTLib.bytesToText(BTLib.b64ToBytes('')), '');
  assert.deepEqual(Array.from(BTLib.b64ToBytes('AAEC')), [0, 1, 2]);
});

test('editorAutoIndent keeps indentation of current line', () => {
  const r = BTLib.editorAutoIndent('  foo', 5, 5);
  assert.deepEqual(r, { value: '  foo\n  ', start: 8, end: 8 });

  const mid = BTLib.editorAutoIndent('  foo bar', 5, 5);
  assert.deepEqual(mid, { value: '  foo\n   bar', start: 8, end: 8 });

  const replace = BTLib.editorAutoIndent('    abc', 4, 7);
  assert.deepEqual(replace, { value: '    \n    ', start: 9, end: 9 });

  const noIndent = BTLib.editorAutoIndent('x', 1, 1);
  assert.deepEqual(noIndent, { value: 'x\n', start: 2, end: 2 });
});

test('editorIndentTab inserts spaces and indents selection lines', () => {
  const collapsed = BTLib.editorIndentTab('abc', 1, 1);
  assert.deepEqual(collapsed, { value: 'a  bc', start: 3, end: 3 });

  const sel = BTLib.editorIndentTab('one\ntwo\nthree', 0, 7);
  assert.deepEqual(sel, { value: '  one\n  two\nthree', start: 2, end: 11 });

  const size4 = BTLib.editorIndentTab('ab', 2, 2, 4);
  assert.deepEqual(size4, { value: 'ab    ', start: 6, end: 6 });
});

test('findNext respects case sensitivity and start index', () => {
  const text = 'Hello hello HELLO';
  assert.equal(BTLib.findNext(text, 'hello', 0, false), 0);
  assert.equal(BTLib.findNext(text, 'hello', 1, false), 6);
  assert.equal(BTLib.findNext(text, 'hello', 0, true), 6);
  assert.equal(BTLib.findNext(text, 'hello', 7, true), -1);
  assert.equal(BTLib.findNext(text, '', 0, false), -1);
  assert.equal(BTLib.findNext(text, 'zzz', 0, false), -1);
});

test('editorStats counts lines and chars', () => {
  assert.deepEqual(BTLib.editorStats(''), { lines: 1, chars: 0 });
  assert.deepEqual(BTLib.editorStats('a\nb'), { lines: 2, chars: 3 });
  assert.deepEqual(BTLib.editorStats('a\n'), { lines: 2, chars: 2 });
});


// ---------- v0.2 ----------

test('t looks up strings, interpolates placeholders and falls back to the key', () => {
  assert.equal(BTLib.t('de', 'profiles.title'), 'Profile');
  assert.equal(BTLib.t('en', 'profiles.title'), 'Profiles');
  assert.equal(BTLib.t('de', 'does.not.exist'), 'does.not.exist');
  assert.equal(BTLib.t('de', 'sftp.deleteMsg', { name: 'foo.txt' }), '„foo.txt“ löschen? Dies kann nicht rückgängig gemacht werden.');
  assert.equal(BTLib.t('en', 'sftp.deleteMsg', { name: 'foo.txt' }), 'Delete "foo.txt"? This cannot be undone.');
  assert.match(BTLib.t('en', 'hostkey.msg', { host: 'h', port: 2222, algorithm: 'ssh-ed25519', fingerprint: 'SHA256:abc' }), /h:2222/);
  assert.equal(BTLib.t('fr', 'profiles.title'), 'Profiles', 'unknown language falls back to English');
  assert.equal(BTLib.t('de', 'editor.stats', { lines: 3, chars: 42 }), '3 Zeilen · 42 Zeichen');
  assert.equal(BTLib.t('en', 'editor.stats', { lines: 1, chars: 5 }), '1 lines · 5 chars');
});

test('de and en string tables have the same keys with non-empty values', () => {
  const de = Object.keys(BTLib.STRINGS.de).sort();
  const en = Object.keys(BTLib.STRINGS.en).sort();
  assert.deepEqual(en, de);
  for (const key of de) {
    assert.equal(typeof BTLib.STRINGS.de[key], 'string', key);
    assert.equal(typeof BTLib.STRINGS.en[key], 'string', key);
    assert.ok(BTLib.STRINGS.de[key].length > 0, 'de empty: ' + key);
    assert.ok(BTLib.STRINGS.en[key].length > 0, 'en empty: ' + key);
  }
});

test('escapeHtml escapes markup characters', () => {
  assert.equal(BTLib.escapeHtml('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  assert.equal(BTLib.escapeHtml('plain'), 'plain');
  assert.equal(BTLib.escapeHtml(null), '');
  assert.equal(BTLib.escapeHtml(42), '42');
});

test('langFromPath maps extensions and dotfiles', () => {
  assert.equal(BTLib.langFromPath('/home/u/deploy.sh'), 'sh');
  assert.equal(BTLib.langFromPath('script.BASH'), 'sh');
  assert.equal(BTLib.langFromPath('.zshrc'), 'sh');
  assert.equal(BTLib.langFromPath('.bashrc'), 'sh');
  assert.equal(BTLib.langFromPath('main.py'), 'py');
  assert.equal(BTLib.langFromPath('/etc/config.json'), 'json');
  assert.equal(BTLib.langFromPath('docker-compose.yml'), 'yaml');
  assert.equal(BTLib.langFromPath('config.yaml'), 'yaml');
  assert.equal(BTLib.langFromPath('app.ini'), 'ini');
  assert.equal(BTLib.langFromPath('settings.toml'), 'ini');
  assert.equal(BTLib.langFromPath('README.md'), 'md');
  assert.equal(BTLib.langFromPath('archive.tar.gz'), 'text');
  assert.equal(BTLib.langFromPath('Dockerfile'), 'text');
  assert.equal(BTLib.langFromPath(''), 'text');
  assert.equal(BTLib.langFromPath(null), 'text');
});

function joinTokens(tokens) {
  return tokens.map((tok) => tok.v).join('');
}

test('highlightTokens tokenizes shell and preserves the exact text', () => {
  const line = 'if [ -f "$X" ]; then echo 42 # hi';
  const tokens = BTLib.highlightTokens(line, 'sh');
  assert.equal(joinTokens(tokens), line);
  assert.ok(tokens.some((x) => x.t === 'kw' && x.v === 'if'));
  assert.ok(tokens.some((x) => x.t === 'str' && x.v === '"$X"'));
  assert.ok(tokens.some((x) => x.t === 'num' && x.v === '42'));
  assert.ok(tokens.some((x) => x.t === 'com' && x.v === '# hi'));
  for (const tok of tokens) {
    assert.ok(['plain', 'kw', 'str', 'com', 'num', 'op'].includes(tok.t));
    assert.ok(tok.v.length > 0);
  }
});

test('highlightTokens tokenizes python, json, yaml, ini, md and text', () => {
  const py = 'def f(x): return 1.5  # c';
  const pyTokens = BTLib.highlightTokens(py, 'py');
  assert.equal(joinTokens(pyTokens), py);
  assert.ok(pyTokens.some((x) => x.t === 'kw' && x.v === 'def'));
  assert.ok(pyTokens.some((x) => x.t === 'kw' && x.v === 'return'));
  assert.ok(pyTokens.some((x) => x.t === 'num' && x.v === '1.5'));
  assert.ok(pyTokens.some((x) => x.t === 'com' && x.v === '# c'));

  const js = '{"a": true, "b": [1, null]}';
  const jsTokens = BTLib.highlightTokens(js, 'json');
  assert.equal(joinTokens(jsTokens), js);
  assert.ok(jsTokens.some((x) => x.t === 'str' && x.v === '"a"'));
  assert.ok(jsTokens.some((x) => x.t === 'kw' && x.v === 'true'));
  assert.ok(jsTokens.some((x) => x.t === 'kw' && x.v === 'null'));
  assert.ok(jsTokens.some((x) => x.t === 'num' && x.v === '1'));

  const yml = 'name: "web"  # comment';
  const ymlTokens = BTLib.highlightTokens(yml, 'yaml');
  assert.equal(joinTokens(ymlTokens), yml);
  assert.ok(ymlTokens.some((x) => x.t === 'kw' && x.v === 'name'));
  assert.ok(ymlTokens.some((x) => x.t === 'str' && x.v === '"web"'));
  assert.ok(ymlTokens.some((x) => x.t === 'com' && x.v === '# comment'));

  const iniVal = BTLib.highlightTokens('port = 22', 'ini');
  assert.equal(joinTokens(iniVal), 'port = 22');
  assert.ok(iniVal.some((x) => x.t === 'kw' && x.v === 'port'));
  assert.ok(iniVal.some((x) => x.t === 'num' && x.v === '22'));
  const iniSection = BTLib.highlightTokens('[server]', 'ini');
  assert.equal(joinTokens(iniSection), '[server]');
  assert.ok(iniSection.some((x) => x.t === 'kw'));

  const md = '## Title `code` and **bold**';
  const mdTokens = BTLib.highlightTokens(md, 'md');
  assert.equal(joinTokens(mdTokens), md);

  assert.deepEqual(BTLib.highlightTokens('hello world', 'text'), [{ t: 'plain', v: 'hello world' }]);
  assert.deepEqual(BTLib.highlightTokens('', 'sh'), []);
  assert.deepEqual(BTLib.highlightTokens('x', 'unknown-lang'), [{ t: 'plain', v: 'x' }]);
});

test('friendlyError maps backend errors to localized messages', () => {
  assert.equal(BTLib.friendlyError('connect timed out after 12s: h:22', 'de'), 'Zeitüberschreitung – Host nicht erreichbar');
  assert.equal(BTLib.friendlyError('connect timed out after 12s: h:22', 'en'), 'Timed out – host not reachable');
  assert.equal(BTLib.friendlyError('timeout', 'de'), 'Zeitüberschreitung – Host nicht erreichbar');
  assert.equal(BTLib.friendlyError('authentication failed', 'de'), 'Anmeldung fehlgeschlagen');
  assert.equal(BTLib.friendlyError('authentication failed', 'en'), 'Authentication failed');
  assert.equal(BTLib.friendlyError('Connection refused (os error 111)', 'de'), 'Verbindung abgelehnt');
  assert.equal(BTLib.friendlyError('Connection refused (os error 111)', 'en'), 'Connection refused');
  assert.equal(BTLib.friendlyError('failed to lookup address information', 'de'), 'Host nicht gefunden');
  assert.equal(BTLib.friendlyError('failed to lookup address information', 'en'), 'Host not found');
  assert.equal(BTLib.friendlyError('could not resolve host', 'de'), 'Host nicht gefunden');
  assert.equal(BTLib.friendlyError('dns error', 'en'), 'Host not found');
  assert.equal(BTLib.friendlyError('something unexpected', 'de'), 'something unexpected');
  assert.equal(BTLib.friendlyError('something unexpected', 'en'), 'something unexpected');
});

test('formatMode renders rwx permission strings', () => {
  assert.equal(BTLib.formatMode(0o755), 'rwxr-xr-x');
  assert.equal(BTLib.formatMode(0o644), 'rw-r--r--');
  assert.equal(BTLib.formatMode(0o600), 'rw-------');
  assert.equal(BTLib.formatMode(0o40755), 'rwxr-xr-x');
  assert.equal(BTLib.formatMode(null), '');
});

test('terminal.extraKeys exists in both languages', () => {
  assert.equal(BTLib.t('de', 'terminal.extraKeys'), 'Sondertasten');
  assert.equal(BTLib.t('en', 'terminal.extraKeys'), 'Extra keys');
});

test('bufferLinesToText trims line ends and drops trailing empty lines', () => {
  assert.equal(BTLib.bufferLinesToText(['ls  ', 'foo ', '', '  ', 'bar\t']), 'ls\nfoo\n\n\nbar');
  assert.equal(BTLib.bufferLinesToText(['  prompt$ ', '']), '  prompt$');
  assert.equal(BTLib.bufferLinesToText(['', '   ', '']), '');
  assert.equal(BTLib.bufferLinesToText([]), '');
  assert.equal(BTLib.bufferLinesToText(null), '');
  assert.equal(BTLib.bufferLinesToText(['a', '', 'b', '', '']), 'a\n\nb');
  assert.equal(BTLib.bufferLinesToText(['  lead and trail  ']), '  lead and trail');
});

test('copy strings exist in both languages', () => {
  assert.equal(BTLib.t('de', 'copy.title'), 'Text kopieren');
  assert.equal(BTLib.t('en', 'copy.title'), 'Copy text');
  assert.equal(BTLib.t('de', 'copy.copied'), 'Kopiert');
  assert.equal(BTLib.t('en', 'copy.copy'), 'Copy');
  assert.equal(BTLib.t('de', 'copy.empty'), 'Kein Terminaltext');
  assert.equal(BTLib.t('en', 'copy.empty'), 'No terminal text');
});

test('keybarToggle flips persisted open state', () => {
  assert.equal(BTLib.keybarToggle('1'), '0');
  assert.equal(BTLib.keybarToggle('0'), '1');
  assert.equal(BTLib.keybarToggle(null), '1');
  assert.equal(BTLib.keybarToggle(undefined), '1');
  assert.equal(BTLib.keybarToggle(''), '1');
});

test('resolveLang follows German device tags and falls back to English', () => {
  assert.equal(BTLib.resolveLang('de'), 'de');
  assert.equal(BTLib.resolveLang('de-AT'), 'de');
  assert.equal(BTLib.resolveLang('DE'), 'de');
  assert.equal(BTLib.resolveLang('en-US'), 'en');
  assert.equal(BTLib.resolveLang('fr'), 'en');
  assert.equal(BTLib.resolveLang(''), 'en');
  assert.equal(BTLib.resolveLang(null), 'en');
  assert.equal(BTLib.resolveLang(undefined), 'en');
});

test('t falls back to English for unknown languages and langAuto exists', () => {
  assert.equal(BTLib.t('xx', 'copy.title'), 'Copy text');
  assert.equal(BTLib.t('de', 'settings.langAuto'), 'Automatisch (Gerät)');
  assert.equal(BTLib.t('en', 'settings.langAuto'), 'Automatic (device)');
});
