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
