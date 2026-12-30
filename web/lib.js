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

  const BTLib = {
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
    b64ToBytes,
    bytesToText,
    editorAutoIndent,
    editorIndentTab,
    findNext,
    editorStats,
  };

  root.BTLib = BTLib;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { BTLib };
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
