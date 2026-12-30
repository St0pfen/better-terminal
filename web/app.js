/* Better Terminal — DOM glue and Tauri IPC. */
(function () {
  'use strict';

  const L = globalThis.BTLib;
  const byId = (id) => document.getElementById(id);

  const core = () => (window.__TAURI__ && window.__TAURI__.core) || null;

  function invoke(cmd, args) {
    const c = core();
    if (!c) return Promise.reject(new Error('Tauri runtime unavailable'));
    return c.invoke(cmd, args);
  }

  // ---------- Toast & modal ----------

  let toastTimer = null;
  function toast(message, kind) {
    const el = byId('toast');
    el.textContent = message;
    el.className = 'toast' + (kind ? ' ' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
  }

  const modalEl = byId('modal');
  const modalTitle = byId('modal-title');
  const modalMsg = byId('modal-msg');
  const modalInput = byId('modal-input');
  let modalState = null;

  function openModal(opts) {
    return new Promise((resolve) => {
      modalTitle.textContent = opts.title;
      modalMsg.textContent = opts.message || '';
      modalMsg.classList.toggle('hidden', !opts.message);
      modalInput.classList.toggle('hidden', !opts.input);
      modalInput.value = opts.input ? (opts.value || '') : '';
      byId('modal-ok').textContent = opts.okLabel || 'OK';
      byId('modal-cancel').textContent = opts.cancelLabel || 'Cancel';
      modalState = { resolve, isInput: !!opts.input };
      modalEl.classList.remove('hidden');
      if (opts.input) {
        setTimeout(() => {
          modalInput.focus();
          modalInput.select();
        }, 30);
      }
    });
  }

  function closeModal(result) {
    const state = modalState;
    modalState = null;
    modalEl.classList.add('hidden');
    modalInput.blur();
    if (state) state.resolve(result);
  }

  function modalPrompt(title, value, okLabel) {
    return openModal({ title, input: true, value, okLabel });
  }

  function modalConfirm(title, message, okLabel) {
    return openModal({ title, message, okLabel });
  }

  byId('modal-ok').addEventListener('click', () => {
    if (!modalState) return;
    const value = modalState.isInput ? modalInput.value.trim() : true;
    closeModal(value === '' ? (modalState.isInput ? null : true) : value);
  });
  byId('modal-cancel').addEventListener('click', () => {
    if (!modalState) return;
    closeModal(modalState.isInput ? null : false);
  });
  modalInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      byId('modal-ok').click();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      byId('modal-cancel').click();
    }
  });
  modalEl.addEventListener('click', (e) => {
    if (e.target === modalEl) closeModal(modalState && modalState.isInput ? null : false);
  });

  // ---------- Views ----------

  const VIEW_NAMES = ['profiles', 'profile-form', 'terminal', 'sftp', 'editor'];
  let currentView = 'profiles';

  function showView(name) {
    currentView = name;
    for (const v of VIEW_NAMES) {
      byId('view-' + v).classList.toggle('hidden', v !== name);
    }
    if (name === 'terminal') fitTerminal();
  }

  // ---------- Profiles ----------

  let profiles = [];
  let editingProfile = null;

  function escapeIfNeeded(err) {
    return String(err && err.message ? err.message : err);
  }

  async function loadProfiles() {
    try {
      const list = await invoke('profiles_list');
      profiles = Array.isArray(list) ? list : [];
    } catch (err) {
      profiles = [];
      toast(escapeIfNeeded(err), 'error');
    }
    renderProfiles();
  }

  function renderProfiles() {
    const listEl = byId('profile-list');
    const emptyEl = byId('profile-empty');
    listEl.innerHTML = '';
    emptyEl.classList.toggle('hidden', profiles.length > 0);
    for (const p of profiles) {
      const card = document.createElement('div');
      card.className = 'card profile-card';

      const info = document.createElement('div');
      const name = document.createElement('div');
      name.className = 'profile-name';
      name.textContent = p.name || p.host;
      const target = document.createElement('div');
      target.className = 'profile-target';
      target.textContent = (p.username || '') + '@' + (p.host || '') + ':' + (p.port || 22);
      info.appendChild(name);
      info.appendChild(target);

      const buttons = document.createElement('div');
      buttons.className = 'profile-buttons';

      const connectBtn = document.createElement('button');
      connectBtn.className = 'btn primary';
      connectBtn.textContent = 'Connect';
      connectBtn.addEventListener('click', () => connectProfile(p));

      const editBtn = document.createElement('button');
      editBtn.className = 'btn ghost';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', () => openProfileForm(p));

      const delBtn = document.createElement('button');
      delBtn.className = 'btn danger ghost';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', () => deleteProfile(p));

      buttons.appendChild(connectBtn);
      buttons.appendChild(editBtn);
      buttons.appendChild(delBtn);

      card.appendChild(info);
      card.appendChild(buttons);
      listEl.appendChild(card);
    }
  }

  function updateAuthFields() {
    const isKey = byId('f-auth').value === 'key';
    byId('f-password-wrap').classList.toggle('hidden', isKey);
    byId('f-key-wrap').classList.toggle('hidden', !isKey);
  }

  function openProfileForm(profile) {
    editingProfile = profile || null;
    byId('profile-form-title').textContent = profile ? 'Edit profile' : 'New profile';
    byId('f-name').value = profile ? profile.name || '' : '';
    byId('f-host').value = profile ? profile.host || '' : '';
    byId('f-port').value = profile ? profile.port || 22 : 22;
    byId('f-username').value = profile ? profile.username || '' : '';
    byId('f-auth').value = profile && profile.auth === 'key' ? 'key' : 'password';
    byId('f-password').value = profile ? profile.password || '' : '';
    byId('f-key').value = '';
    byId('f-key-hint').classList.toggle('hidden', !(profile && profile.has_key));
    byId('btn-profile-delete').classList.toggle('hidden', !profile);
    byId('btn-forget-host').classList.toggle('hidden', !profile);
    updateAuthFields();
    showView('profile-form');
  }

  async function saveProfile() {
    const auth = byId('f-auth').value;
    const port = parseInt(byId('f-port').value, 10);
    const profile = {
      id: editingProfile ? editingProfile.id : '',
      name: byId('f-name').value.trim(),
      host: byId('f-host').value.trim(),
      port: Number.isFinite(port) ? port : 22,
      username: byId('f-username').value.trim(),
      auth,
      password: auth === 'password' ? byId('f-password').value : '',
      key_text: auth === 'key' ? byId('f-key').value : '',
      has_key: editingProfile ? !!editingProfile.has_key : false,
    };
    try {
      await invoke('profile_save', { profile });
      showView('profiles');
      await loadProfiles();
      toast('Profile saved', 'success');
    } catch (err) {
      toast(escapeIfNeeded(err), 'error');
    }
  }

  async function deleteProfile(profile) {
    const ok = await modalConfirm(
      'Delete profile',
      'Delete "' + (profile.name || profile.host) + '"?',
      'Delete'
    );
    if (!ok) return;
    try {
      await invoke('profile_delete', { id: profile.id });
      await loadProfiles();
      toast('Profile deleted');
    } catch (err) {
      toast(escapeIfNeeded(err), 'error');
    }
  }

  async function forgetHostKey() {
    const host = byId('f-host').value.trim();
    const port = parseInt(byId('f-port').value, 10) || 22;
    if (!host) {
      toast('Host is required', 'error');
      return;
    }
    try {
      await invoke('hostkey_forget', { host, port });
      toast('Host key forgotten', 'success');
    } catch (err) {
      toast(escapeIfNeeded(err), 'error');
    }
  }

  byId('btn-add-profile').addEventListener('click', () => openProfileForm(null));
  byId('btn-profile-cancel').addEventListener('click', () => showView('profiles'));
  byId('btn-profile-save').addEventListener('click', saveProfile);
  byId('f-auth').addEventListener('change', updateAuthFields);
  byId('btn-forget-host').addEventListener('click', forgetHostKey);
  byId('btn-profile-delete').addEventListener('click', () => {
    if (editingProfile) deleteProfile(editingProfile).then(() => showView('profiles'));
  });

  // ---------- Terminal ----------

  let term = null;
  let fitAddon = null;
  let sessionId = null;
  let currentProfile = null;
  let connectSeq = 0;
  const armed = { ctrl: false, alt: false };

  function setStatus(status, isError) {
    const el = byId('term-status');
    el.textContent = status;
    el.className = 'status' + (status === 'connected' ? ' connected' : '') + (isError ? ' error' : '');
  }

  function ensureTerminal() {
    if (term) return;
    term = new window.Terminal({
      cursorBlink: true,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      fontSize: 14,
      scrollback: 1000,
      theme: {
        background: '#0d1117',
        foreground: '#e6edf3',
        cursor: '#3fb950',
        selectionBackground: '#264f78',
      },
    });
    fitAddon = new window.FitAddon.FitAddon();
    term.loadAddon(fitAddon);
    term.open(byId('term-container'));
    // SwiftKey/Gboard on Android autocorrect and auto-capitalize inside the
    // xterm textarea unless the IME runs in a no-suggestions mode; inputmode=email
    // is the WebView-safe way to get that (verified on device).
    if (term.textarea) {
      term.textarea.setAttribute('inputmode', 'email');
      term.textarea.setAttribute('autocorrect', 'off');
      term.textarea.setAttribute('autocapitalize', 'off');
    }
    term.onData(handleTermData);
    term.onResize(({ cols, rows }) => {
      if (sessionId) {
        invoke('ssh_resize', { sessionId, cols, rows }).catch(() => {});
      }
    });
  }

  function fitTerminal() {
    ensureTerminal();
    requestAnimationFrame(() => {
      try {
        fitAddon.fit();
      } catch (_) {
        /* container not laid out yet */
      }
    });
  }

  window.addEventListener('resize', () => {
    if (currentView === 'terminal') fitTerminal();
  });

  // The Android soft keyboard overlays the WebView (edge-to-edge), so the visual
  // viewport shrinks while the layout viewport does not. Pin the active view to
  // the visual viewport so the key bar stays above the keyboard.
  function syncViewport() {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement.style;
    root.setProperty('--app-h', Math.round(vv.height) + 'px');
    root.setProperty('--app-top', Math.round(vv.offsetTop) + 'px');
    if (currentView === 'terminal') fitTerminal();
  }

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncViewport);
    window.visualViewport.addEventListener('scroll', syncViewport);
    syncViewport();
  }

  function sendInput(data) {
    if (!data) return;
    if (!sessionId) return;
    invoke('ssh_write', { sessionId, data }).catch((err) => toast(escapeIfNeeded(err), 'error'));
  }

  function clearArmed() {
    armed.ctrl = false;
    armed.alt = false;
    byId('key-ctrl').classList.remove('armed');
    byId('key-alt').classList.remove('armed');
  }

  function handleTermData(data) {
    let out = data;
    if (data.length === 1 && (armed.ctrl || armed.alt)) {
      out = L.resolveSoftKey(armed, data);
      clearArmed();
    }
    sendInput(out);
  }

  function onSshEvent(ev, seq) {
    // Events from a superseded channel (Back while connecting, reconnect) must
    // not touch the status/session of the current one.
    if (seq !== connectSeq) return;
    const e = ev && !ev.type && ev.payload ? ev.payload : ev;
    if (!e || !e.type) return;
    if (e.type === 'data') {
      if (term && e.b64) term.write(L.b64ToBytes(e.b64));
    } else if (e.type === 'exit') {
      setStatus('disconnected');
    } else if (e.type === 'closed') {
      setStatus('disconnected');
      sessionId = null;
      toast('Disconnected' + (e.reason ? ': ' + e.reason : ''));
    } else if (e.type === 'error') {
      setStatus('disconnected', true);
      sessionId = null;
      toast(e.message || 'Connection error', 'error');
    }
  }

  function connectProfile(profile) {
    ensureTerminal();
    clearArmed();
    sessionId = null;
    const seq = ++connectSeq;
    currentProfile = profile;
    byId('term-title').textContent = profile.name || profile.host || 'Terminal';
    setStatus('connecting');
    showView('terminal');
    fitTerminal();
    setTimeout(() => {
      if (term) term.focus();
    }, 60);

    const c = core();
    if (!c || typeof c.Channel !== 'function') {
      setStatus('disconnected', true);
      toast('Tauri runtime unavailable', 'error');
      return;
    }
    const channel = new c.Channel();
    channel.onmessage = (ev) => onSshEvent(ev, seq);
    invoke('ssh_connect', {
      id: profile.id,
      cols: term.cols,
      rows: term.rows,
      onEvent: channel,
    })
      .then((info) => {
        if (seq !== connectSeq) {
          invoke('ssh_disconnect', { sessionId: info.session_id }).catch(() => {});
          return;
        }
        sessionId = info.session_id;
        setStatus('connected');
        if (info.host_key_new) {
          toast('New host key pinned: ' + info.host_key_fingerprint);
        }
        fitTerminal();
      })
      .catch((err) => {
        if (seq !== connectSeq) return;
        setStatus('disconnected', true);
        toast(escapeIfNeeded(err), 'error');
      });
  }

  async function terminalBack() {
    const sid = sessionId;
    sessionId = null;
    connectSeq++;
    clearArmed();
    if (sid) {
      try {
        await invoke('ssh_disconnect', { sessionId: sid });
      } catch (err) {
        toast(escapeIfNeeded(err), 'error');
      }
    }
    if (term) term.reset();
    setStatus('disconnected');
    showView('profiles');
  }

  function keySequence(key) {
    switch (key) {
      case 'esc': return '\x1b';
      case 'tab': return '\t';
      case 'left':
      case 'right':
      case 'up':
      case 'down':
        return L.arrowKey(key, !!(term && term.modes && term.modes.applicationCursorKeysMode));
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

  const keybar = byId('keybar');
  bindFocusGuard(keybar);
  keybar.addEventListener('click', (e) => {
    const btn = e.target.closest('button.key');
    if (!btn) return;
    const toggle = btn.dataset.toggle;
    if (toggle) {
      armed[toggle] = !armed[toggle];
      btn.classList.toggle('armed', armed[toggle]);
      if (term) term.focus();
      return;
    }
    let data = '';
    if (btn.dataset.soft != null) {
      data = L.resolveSoftKey(armed, btn.dataset.soft);
    } else if (btn.dataset.key) {
      data = keySequence(btn.dataset.key);
    }
    clearArmed();
    sendInput(data);
    if (term) term.focus();
  });

  byId('btn-term-back').addEventListener('click', terminalBack);
  byId('btn-open-sftp').addEventListener('click', openSftp);

  // ---------- SFTP ----------

  let sftpPath = '/';

  async function openSftp() {
    if (!sessionId) {
      toast('Not connected', 'error');
      return;
    }
    showView('sftp');
    try {
      const home = await invoke('sftp_home', { sessionId });
      sftpPath = L.normalizeRemotePath(home || '/');
      await loadSftp(sftpPath);
    } catch (err) {
      toast(escapeIfNeeded(err), 'error');
    }
  }

  async function loadSftp(path) {
    if (!sessionId) return;
    try {
      const entries = await invoke('sftp_list', { sessionId, path });
      sftpPath = L.normalizeRemotePath(path);
      renderSftp(L.sortEntries(entries || []));
    } catch (err) {
      toast(escapeIfNeeded(err), 'error');
    }
  }

  function renderSftp(entries) {
    byId('sftp-path').textContent = sftpPath;
    const listEl = byId('sftp-list');
    listEl.innerHTML = '';
    byId('sftp-empty').classList.toggle('hidden', entries.length > 0);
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
          loadSftp(entry.path || L.joinRemote(sftpPath, entry.name));
        } else {
          openInEditor(entry.path || L.joinRemote(sftpPath, entry.name));
        }
      });

      const actions = document.createElement('div');
      actions.className = 'sftp-row-actions';
      const renameBtn = document.createElement('button');
      renameBtn.className = 'btn ghost small';
      renameBtn.textContent = 'Rename';
      renameBtn.addEventListener('click', () => renameEntry(entry));
      const delBtn = document.createElement('button');
      delBtn.className = 'btn danger ghost small';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', () => deleteEntry(entry));
      actions.appendChild(renameBtn);
      actions.appendChild(delBtn);

      row.appendChild(main);
      row.appendChild(actions);
      listEl.appendChild(row);
    }
  }

  async function newRemoteFile() {
    const name = await modalPrompt('New file name', '', 'Create');
    if (!name) return;
    try {
      await invoke('sftp_write', { sessionId, path: L.joinRemote(sftpPath, name), content: '' });
      await loadSftp(sftpPath);
      toast('File created', 'success');
    } catch (err) {
      toast(escapeIfNeeded(err), 'error');
    }
  }

  async function newRemoteDir() {
    const name = await modalPrompt('New folder name', '', 'Create');
    if (!name) return;
    try {
      await invoke('sftp_mkdir', { sessionId, path: L.joinRemote(sftpPath, name) });
      await loadSftp(sftpPath);
      toast('Folder created', 'success');
    } catch (err) {
      toast(escapeIfNeeded(err), 'error');
    }
  }

  async function renameEntry(entry) {
    const name = await modalPrompt('Rename', entry.name, 'Rename');
    if (!name || name === entry.name) return;
    try {
      const from = entry.path || L.joinRemote(sftpPath, entry.name);
      const to = L.joinRemote(sftpPath, name);
      await invoke('sftp_rename', { sessionId, from, to });
      await loadSftp(sftpPath);
      toast('Renamed', 'success');
    } catch (err) {
      toast(escapeIfNeeded(err), 'error');
    }
  }

  async function deleteEntry(entry) {
    const ok = await modalConfirm('Delete', 'Delete "' + entry.name + '"? This cannot be undone.', 'Delete');
    if (!ok) return;
    try {
      await invoke('sftp_remove', { sessionId, path: entry.path || L.joinRemote(sftpPath, entry.name) });
      await loadSftp(sftpPath);
      toast('Deleted');
    } catch (err) {
      toast(escapeIfNeeded(err), 'error');
    }
  }

  byId('btn-sftp-back').addEventListener('click', () => {
    showView('terminal');
    fitTerminal();
    if (term) term.focus();
  });
  byId('btn-sftp-refresh').addEventListener('click', () => loadSftp(sftpPath));
  byId('btn-sftp-up').addEventListener('click', () => loadSftp(L.parentPath(sftpPath)));
  byId('btn-sftp-newfile').addEventListener('click', newRemoteFile);
  byId('btn-sftp-newdir').addEventListener('click', newRemoteDir);

  // ---------- Editor ----------

  const textarea = byId('editor-text');
  const gutter = byId('editor-gutter');
  const editorDirtyEl = byId('editor-dirty');
  const editorStatsEl = byId('editor-stats');
  let editorPath = '';
  let editorOriginal = '';
  let editorDirty = false;

  async function openInEditor(path) {
    if (!sessionId) return;
    try {
      const content = await invoke('sftp_read', { sessionId, path });
      editorPath = path;
      editorOriginal = content || '';
      editorDirty = false;
      textarea.value = editorOriginal;
      byId('editor-name').textContent = path.split('/').pop() || path;
      byId('editor-search').classList.add('hidden');
      byId('editor-query').value = '';
      showView('editor');
      updateEditorUI();
      textarea.scrollTop = 0;
      gutter.scrollTop = 0;
      textarea.setSelectionRange(0, 0);
    } catch (err) {
      toast(escapeIfNeeded(err), 'error');
    }
  }

  function updateEditorUI() {
    const stats = L.editorStats(textarea.value);
    let nums = '';
    for (let i = 1; i <= stats.lines; i++) nums += i + (i < stats.lines ? '\n' : '');
    gutter.textContent = nums;
    editorStatsEl.textContent =
      stats.lines + (stats.lines === 1 ? ' line' : ' lines') + ' · ' + stats.chars + ' chars';
    editorDirtyEl.classList.toggle('hidden', !editorDirty);
  }

  function markChanged() {
    editorDirty = textarea.value !== editorOriginal;
    updateEditorUI();
  }

  textarea.addEventListener('input', markChanged);
  textarea.addEventListener('scroll', () => {
    gutter.scrollTop = textarea.scrollTop;
  });

  function applyAutoIndent() {
    const value = textarea.value;
    const s = textarea.selectionStart;
    const e = textarea.selectionEnd;
    const r = L.editorAutoIndent(value, s, e);
    const inserted = r.value.slice(s, r.start);
    textarea.setRangeText(inserted, s, e, 'end');
    textarea.setSelectionRange(r.start, r.end);
    markChanged();
  }

  function applyIndentTab() {
    const value = textarea.value;
    const s = textarea.selectionStart;
    const e = textarea.selectionEnd;
    const r = L.editorIndentTab(value, s, e, 2);
    if (s === e) {
      const inserted = r.value.slice(s, r.start);
      textarea.setRangeText(inserted, s, e, 'end');
      textarea.setSelectionRange(r.start, r.end);
    } else {
      textarea.setRangeText(r.value, 0, value.length, 'select');
      textarea.setSelectionRange(r.start, r.end);
    }
    markChanged();
  }

  textarea.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      applyAutoIndent();
    } else if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      applyIndentTab();
    }
  });

  textarea.addEventListener('beforeinput', (e) => {
    if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') {
      e.preventDefault();
      applyAutoIndent();
    }
  });

  function insertAtSelection(text, caretOffset) {
    const s = textarea.selectionStart;
    const e = textarea.selectionEnd;
    textarea.setRangeText(text, s, e, 'end');
    const caret = s + (caretOffset == null ? text.length : caretOffset);
    textarea.setSelectionRange(caret, caret);
    markChanged();
    textarea.focus();
  }

  function editorKeyClick(btn) {
    textarea.focus();
    if (btn.dataset.edit === 'tab') {
      applyIndentTab();
      return;
    }
    if (btn.dataset.pair) {
      const open = btn.dataset.open;
      const close = btn.dataset.close;
      const s = textarea.selectionStart;
      const e = textarea.selectionEnd;
      const selected = textarea.value.slice(s, e);
      const ins = open + selected + close;
      textarea.setRangeText(ins, s, e, 'end');
      const caret = s + 1 + selected.length;
      textarea.setSelectionRange(caret, caret);
      markChanged();
      return;
    }
    if (btn.dataset.char != null) {
      insertAtSelection(btn.dataset.char);
    }
  }

  const editorKeybar = byId('editor-keybar');
  bindFocusGuard(editorKeybar);
  editorKeybar.addEventListener('click', (e) => {
    const btn = e.target.closest('button.key');
    if (!btn) return;
    editorKeyClick(btn);
  });

  function editorExec(command) {
    textarea.focus();
    try {
      document.execCommand(command);
    } catch (_) {
      /* ignore */
    }
    markChanged();
  }

  byId('btn-editor-undo').addEventListener('click', () => editorExec('undo'));
  byId('btn-editor-redo').addEventListener('click', () => editorExec('redo'));

  async function saveEditor() {
    if (!sessionId || !editorPath) {
      toast('Not connected', 'error');
      return;
    }
    try {
      await invoke('sftp_write', { sessionId, path: editorPath, content: textarea.value });
      editorOriginal = textarea.value;
      markChanged();
      toast('Saved', 'success');
    } catch (err) {
      toast(escapeIfNeeded(err), 'error');
    }
  }

  byId('btn-editor-save').addEventListener('click', saveEditor);

  byId('btn-editor-back').addEventListener('click', async () => {
    if (editorDirty) {
      const ok = await modalConfirm('Unsaved changes', 'Discard unsaved changes?', 'Discard');
      if (!ok) return;
    }
    byId('editor-search').classList.add('hidden');
    showView('sftp');
    await loadSftp(sftpPath);
  });

  // Search

  const queryInput = byId('editor-query');
  const searchBar = byId('editor-search');

  function findInEditor(backwards) {
    const q = queryInput.value;
    if (!q) return;
    const text = textarea.value;
    let idx = -1;
    if (!backwards) {
      idx = L.findNext(text, q, textarea.selectionEnd, false);
      if (idx === -1) idx = L.findNext(text, q, 0, false);
    } else {
      const lower = text.toLowerCase();
      const lq = q.toLowerCase();
      const before = textarea.selectionStart;
      idx = before > 0 ? lower.lastIndexOf(lq, before - 1) : -1;
      if (idx === -1) idx = lower.lastIndexOf(lq);
    }
    if (idx === -1) {
      toast('Not found', 'info');
      return;
    }
    textarea.focus();
    textarea.setSelectionRange(idx, idx + q.length);
    const line = text.slice(0, idx).split('\n').length - 1;
    textarea.scrollTop = Math.max(0, line * 22 - textarea.clientHeight / 3);
    gutter.scrollTop = textarea.scrollTop;
  }

  byId('btn-editor-search').addEventListener('click', () => {
    const open = searchBar.classList.contains('hidden');
    searchBar.classList.toggle('hidden', !open);
    if (open) {
      queryInput.focus();
    } else {
      textarea.focus();
    }
  });
  byId('btn-search-close').addEventListener('click', () => {
    searchBar.classList.add('hidden');
    textarea.focus();
  });
  byId('btn-find-next').addEventListener('click', () => findInEditor(false));
  byId('btn-find-prev').addEventListener('click', () => findInEditor(true));
  queryInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      findInEditor(false);
    } else if (e.key === 'Escape') {
      searchBar.classList.add('hidden');
      textarea.focus();
    }
  });

  // ---------- Init ----------

  showView('profiles');
  loadProfiles();
})();
