/* Better Terminal — static UI preview with sample data. No Tauri calls. */
(function () {
  'use strict';

  const L = globalThis.BTLib;
  const byId = (id) => document.getElementById(id);

  let toastTimer = null;
  function toast(message, kind) {
    const el = byId('toast');
    el.textContent = message;
    el.className = 'toast' + (kind ? ' ' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2500);
  }

  // ---------- Sample SFTP ----------

  const NOW = Math.floor(Date.now() / 1000);
  const SAMPLE_FS = {
    '/': [
      { name: 'etc', kind: 'dir' },
      { name: 'home', kind: 'dir' },
      { name: 'var', kind: 'dir' },
      { name: 'README.md', kind: 'file', size: 2048, mtime: NOW - 86400 },
    ],
    '/home': [{ name: 'steffen', kind: 'dir' }],
    '/home/steffen': [
      { name: 'projects', kind: 'dir' },
      { name: 'notes', kind: 'dir' },
      { name: 'deploy.sh', kind: 'file', size: 1536, mtime: NOW - 3600 },
      { name: 'config.yaml', kind: 'file', size: 512, mtime: NOW - 7200 },
      { name: 'main.rs', kind: 'file', size: 120 * 1024, mtime: NOW - 600 },
      { name: 'backup.tar.gz', kind: 'file', size: 3 * 1024 * 1024 * 1024, mtime: NOW - 90000 },
    ],
  };

  let sftpPath = '/home/steffen';

  function renderSftp(path) {
    sftpPath = L.normalizeRemotePath(path);
    byId('sftp-path').textContent = sftpPath;
    const listEl = byId('sftp-list');
    listEl.innerHTML = '';
    const raw = SAMPLE_FS[sftpPath] || [];
    const entries = L.sortEntries(
      raw.map((e) => ({ ...e, path: L.joinRemote(sftpPath, e.name) }))
    );
    for (const entry of entries) {
      const row = document.createElement('div');
      row.className = 'sftp-row';

      const main = document.createElement('button');
      main.className = 'sftp-main';
      const icon = document.createElement('span');
      icon.className = 'sftp-icon';
      icon.textContent = entry.kind === 'dir' ? '📁' : '📄';
      const textWrap = document.createElement('span');
      textWrap.className = 'sftp-text';
      const nameEl = document.createElement('span');
      nameEl.className = 'sftp-name';
      nameEl.textContent = entry.name;
      const meta = document.createElement('span');
      meta.className = 'sftp-meta';
      const parts = [];
      if (entry.kind !== 'dir') parts.push(L.formatSize(entry.size));
      if (entry.mtime != null) parts.push(L.formatMtime(entry.mtime));
      meta.textContent = parts.join('  ·  ');
      textWrap.appendChild(nameEl);
      textWrap.appendChild(meta);
      main.appendChild(icon);
      main.appendChild(textWrap);
      main.addEventListener('click', () => {
        if (entry.kind === 'dir') {
          renderSftp(entry.path);
        } else {
          toast('Open ' + entry.name + ' in editor (demo)');
        }
      });

      const actions = document.createElement('div');
      actions.className = 'sftp-row-actions';
      for (const [label, cls] of [['⋯', 'btn ghost small'], ['Rename', 'btn ghost small'], ['Delete', 'btn danger ghost small']]) {
        const b = document.createElement('button');
        b.className = cls;
        b.textContent = label;
        if (label === '⋯') b.setAttribute('aria-label', 'Details');
        b.addEventListener('click', () => toast(label + ' ' + entry.name + ' (demo)'));
        actions.appendChild(b);
      }

      row.appendChild(main);
      row.appendChild(actions);
      listEl.appendChild(row);
    }
  }

  // ---------- Sample terminal + key bar ----------

  let term = null;
  let armed = { ctrl: false, alt: false };

  function escapeForLog(s) {
    let out = '';
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c >= 32 && c < 127) out += s[i];
      else out += '\\x' + c.toString(16).padStart(2, '0');
    }
    return out;
  }

  function sendInput(data) {
    if (!data) return;
    byId('test-log').textContent = 'last input: ' + escapeForLog(data);
    for (const ch of data) {
      const code = ch.charCodeAt(0);
      if (code >= 32 && code < 127) term.write(ch);
    }
  }

  function initTerminal() {
    term = new window.Terminal({
      cursorBlink: true,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      fontSize: 14,
      scrollback: 2000,
      theme: {
        background: '#0d1117',
        foreground: '#e6edf3',
        cursor: '#3fb950',
        selectionBackground: '#264f78',
      },
    });
    const fitAddon = new window.FitAddon.FitAddon();
    term.loadAddon(fitAddon);
    term.open(byId('term-container'));
    term.write('Welcome to Better Terminal (preview)\r\n$ ');
    term.onData((data) => {
      let out = data;
      if (data.length === 1 && (armed.ctrl || armed.alt)) {
        out = L.resolveSoftKey(armed, data);
        clearArmed();
      }
      sendInput(out);
    });
    const fit = () => {
      try {
        fitAddon.fit();
      } catch (_) {}
    };
    requestAnimationFrame(fit);
    setTimeout(fit, 150);
    window.addEventListener('resize', fit);
  }

  function clearArmed() {
    armed.ctrl = false;
    armed.alt = false;
    byId('key-ctrl').classList.remove('armed');
    byId('key-alt').classList.remove('armed');
  }

  function keySequence(key) {
    switch (key) {
      case 'esc': return '\x1b';
      case 'tab': return '\t';
      case 'left':
      case 'right':
      case 'up':
      case 'down':
        return L.arrowKey(key, false);
      case 'home': return '\x1b[H';
      case 'end': return '\x1b[F';
      case 'pgup': return '\x1b[5~';
      case 'pgdn': return '\x1b[6~';
      default:
        if (key.length === 2 && key[0] === '^') return L.applyCtrl(key[1]);
        return '';
    }
  }

  function bindFocusGuard(el) {
    const prevent = (e) => e.preventDefault();
    el.addEventListener('pointerdown', prevent);
    el.addEventListener('mousedown', prevent);
  }

  function initKeybar() {
    const keybar = byId('keybar');
    bindFocusGuard(keybar);
    keybar.addEventListener('click', (e) => {
      const btn = e.target.closest('button.key');
      if (!btn) return;
      const toggle = btn.dataset.toggle;
      if (toggle) {
        armed[toggle] = !armed[toggle];
        btn.classList.toggle('armed', armed[toggle]);
        return;
      }
      let data = '';
      if (btn.dataset.soft != null) data = L.resolveSoftKey(armed, btn.dataset.soft);
      else if (btn.dataset.key) data = keySequence(btn.dataset.key);
      clearArmed();
      sendInput(data);
      if (term) term.focus();
    });
  }

  // ---------- Sample editor ----------

  const SAMPLE_TEXT =
    '#!/usr/bin/env bash\n' +
    'set -euo pipefail\n' +
    '\n' +
    '# Deploy the web build to the server\n' +
    'TARGET="${1:-production}"\n' +
    '\n' +
    'echo "Deploying to $TARGET"\n';

  function initEditor() {
    const textarea = byId('editor-text');
    const gutter = byId('editor-gutter');
    const highlight = byId('editor-highlight');
    const statsEl = byId('editor-stats');
    const dirtyEl = byId('editor-dirty');
    const reportEl = byId('align-report');
    let original = SAMPLE_TEXT;
    textarea.value = SAMPLE_TEXT;

    function renderHighlight() {
      const lang = L.langFromPath('deploy.sh');
      const lines = textarea.value.split('\n');
      let html = '';
      for (let i = 0; i < lines.length; i++) {
        for (const tok of L.highlightTokens(lines[i], lang)) {
          html += '<span class="tok-' + tok.t + '">' + L.escapeHtml(tok.v) + '</span>';
        }
        if (i < lines.length - 1) html += '\n';
      }
      highlight.innerHTML = html;
    }

    function syncLayout() {
      const w = textarea.clientWidth;
      const h = textarea.clientHeight;
      if (w > 0) highlight.style.width = w + 'px';
      if (h > 0) highlight.style.height = h + 'px';
      highlight.scrollTop = textarea.scrollTop;
      highlight.scrollLeft = textarea.scrollLeft;
      gutter.scrollTop = textarea.scrollTop;
    }

    function report() {
      if (!reportEl) return;
      const cs = getComputedStyle(textarea);
      const hs = getComputedStyle(highlight);
      const keys = ['fontFamily', 'fontSize', 'lineHeight', 'paddingTop', 'paddingLeft', 'paddingRight', 'paddingBottom', 'letterSpacing', 'whiteSpace', 'overflowWrap', 'wordBreak', 'tabSize'];
      const mismatches = keys.filter((k) => cs[k] !== hs[k]);
      reportEl.textContent =
        'align: fontMatch=' + (mismatches.length === 0) +
        ' width=' + highlight.clientWidth + '/' + textarea.clientWidth +
        ' height=' + highlight.clientHeight + '/' + textarea.clientHeight +
        ' scrollSync=' + (highlight.scrollTop === textarea.scrollTop) +
        (mismatches.length ? ' mismatch=' + mismatches.join(',') : '');
    }

    function update() {
      const stats = L.editorStats(textarea.value);
      let nums = '';
      for (let i = 1; i <= stats.lines; i++) nums += i + (i < stats.lines ? '\n' : '');
      gutter.textContent = nums;
      statsEl.textContent =
        stats.lines + (stats.lines === 1 ? ' line' : ' lines') + ' · ' + stats.chars + ' chars';
      dirtyEl.classList.toggle('hidden', textarea.value === original);
      renderHighlight();
      syncLayout();
      report();
    }

    function autoIndent() {
      const value = textarea.value;
      const s = textarea.selectionStart;
      const e = textarea.selectionEnd;
      const r = L.editorAutoIndent(value, s, e);
      textarea.setRangeText(r.value.slice(s, r.start), s, e, 'end');
      textarea.setSelectionRange(r.start, r.end);
      update();
    }

    function indentTab() {
      const value = textarea.value;
      const s = textarea.selectionStart;
      const e = textarea.selectionEnd;
      const r = L.editorIndentTab(value, s, e, 2);
      if (s === e) {
        textarea.setRangeText(r.value.slice(s, r.start), s, e, 'end');
        textarea.setSelectionRange(r.start, r.end);
      } else {
        textarea.setRangeText(r.value, 0, value.length, 'select');
        textarea.setSelectionRange(r.start, r.end);
      }
      update();
    }

    textarea.addEventListener('input', update);
    textarea.addEventListener('scroll', syncLayout);
    textarea.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        autoIndent();
      } else if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        indentTab();
      }
    });
    textarea.addEventListener('beforeinput', (e) => {
      if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') {
        e.preventDefault();
        autoIndent();
      }
    });

    const editorKeybar = byId('editor-keybar');
    bindFocusGuard(editorKeybar);
    editorKeybar.addEventListener('click', (e) => {
      const btn = e.target.closest('button.key');
      if (!btn) return;
      textarea.focus();
      if (btn.dataset.edit === 'tab') {
        indentTab();
        return;
      }
      if (btn.dataset.pair) {
        const s = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const selected = textarea.value.slice(s, end);
        const ins = btn.dataset.open + selected + btn.dataset.close;
        textarea.setRangeText(ins, s, end, 'end');
        const caret = s + 1 + selected.length;
        textarea.setSelectionRange(caret, caret);
        update();
        return;
      }
      if (btn.dataset.char != null) {
        const s = textarea.selectionStart;
        const end = textarea.selectionEnd;
        textarea.setRangeText(btn.dataset.char, s, end, 'end');
        const caret = s + btn.dataset.char.length;
        textarea.setSelectionRange(caret, caret);
        update();
      }
    });

    const save = byId('view-editor').querySelector('.btn.primary');
    if (save) {
      save.addEventListener('click', () => {
        original = textarea.value;
        update();
        toast('Saved (demo)', 'success');
      });
    }

    window.addEventListener('resize', () => {
      syncLayout();
      report();
    });

    update();
    requestAnimationFrame(() => {
      syncLayout();
      report();
    });
  }

  renderSftp(sftpPath);
  initTerminal();
  initKeybar();
  initEditor();
})();
