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

  function errMsg(err) {
    return String(err && err.message ? err.message : err);
  }

  // ---------- Settings (localStorage bt_settings) ----------

  const DEFAULT_SETTINGS = {
    lang: '',
    termFontSize: 14,
    editorFontSize: 15,
    scrollback: 2000,
    tabSize: 2,
    theme: 'dark',
    term: 'xterm-256color',
  };

  function clampInt(value, min, max, fallback) {
    const n = parseInt(value, 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function sanitizeSettings(raw) {
    const out = Object.assign({}, DEFAULT_SETTINGS, raw || {});
    out.lang = out.lang === 'de' || out.lang === 'en' ? out.lang : '';
    out.theme = out.theme === 'light' ? 'light' : 'dark';
    out.termFontSize = clampInt(out.termFontSize, 12, 24, DEFAULT_SETTINGS.termFontSize);
    out.editorFontSize = clampInt(out.editorFontSize, 13, 22, DEFAULT_SETTINGS.editorFontSize);
    out.scrollback = clampInt(out.scrollback, 500, 10000, DEFAULT_SETTINGS.scrollback);
    const ts = parseInt(out.tabSize, 10);
    out.tabSize = ts === 2 || ts === 4 || ts === 8 ? ts : 2;
    out.term = typeof out.term === 'string' && out.term.trim() ? out.term.trim() : DEFAULT_SETTINGS.term;
    return out;
  }

  function loadSettings() {
    try {
      const raw = localStorage.getItem('bt_settings');
      const obj = raw ? JSON.parse(raw) : {};
      return sanitizeSettings(obj);
    } catch (_) {
      return Object.assign({}, DEFAULT_SETTINGS);
    }
  }

  let settings = loadSettings();

  function saveSettings() {
    try {
      localStorage.setItem('bt_settings', JSON.stringify(settings));
    } catch (_) {
      /* storage may be unavailable */
    }
  }

  function deviceLang() {
    const nav = typeof navigator === 'undefined' ? null : navigator;
    const tag = nav ? ((nav.languages && nav.languages[0]) || nav.language) : '';
    return L.resolveLang(tag);
  }

  function effectiveLang() {
    return settings.lang || deviceLang();
  }

  function t(key, vars) {
    return L.t(effectiveLang(), key, vars);
  }

  function termTheme() {
    if (settings.theme === 'light') {
      return {
        background: 'rgba(0, 0, 0, 0)',
        foreground: '#1f2328',
        cursor: '#1a7f37',
        selectionBackground: '#b6d4f2',
      };
    }
    return {
      background: 'rgba(0, 0, 0, 0)',
      foreground: '#e6edf3',
      cursor: '#3fb950',
      selectionBackground: '#264f78',
    };
  }

  // ---------- Toast & modal ----------

  let toastTimer = null;
  function toast(message, kind) {
    const el = byId('toast');
    if (!el) return;
    el.textContent = message;
    el.className = 'toast' + (kind ? ' ' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
  }

  const modalEl = byId('modal');
  const modalTitle = byId('modal-title');
  const modalMsg = byId('modal-msg');
  const modalExtra = byId('modal-extra');
  const modalInput = byId('modal-input');
  let modalState = null;

  function openModal(opts) {
    return new Promise((resolve) => {
      modalTitle.textContent = opts.title || '';
      modalMsg.textContent = opts.message || '';
      modalMsg.classList.toggle('hidden', !opts.message);
      modalExtra.textContent = opts.extra || '';
      modalExtra.classList.toggle('hidden', !opts.extra);
      modalInput.classList.toggle('hidden', !opts.input);
      modalInput.value = opts.input ? (opts.value || '') : '';
      byId('modal-ok').textContent = opts.okLabel || t('common.ok');
      byId('modal-cancel').textContent = opts.cancelLabel || t('common.cancel');
      modalState = { resolve, isInput: !!opts.input };
      // A confirm dialog has no input of its own: drop focus so the soft
      // keyboard (open from the terminal) cannot squeeze the dialog off screen.
      if (!opts.input && document.activeElement && document.activeElement.blur) {
        document.activeElement.blur();
      }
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

  function modalConfirm(title, message, okLabel, cancelLabel) {
    return openModal({ title, message, okLabel, cancelLabel });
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

  // ---------- Clipboard / dialog plugins ----------

  async function clipWrite(text) {
    const T = window.__TAURI__;
    const cm = T && T.clipboardManager;
    if (cm && typeof cm.writeText === 'function') {
      await cm.writeText(text);
      return;
    }
    if (core()) {
      await invoke('plugin:clipboard-manager|write_text', { text });
      return;
    }
    throw new Error(t('terminal.clipboardUnavailable'));
  }

  async function clipRead() {
    const T = window.__TAURI__;
    const cm = T && T.clipboardManager;
    if (cm && typeof cm.readText === 'function') {
      return await cm.readText();
    }
    if (core()) {
      return await invoke('plugin:clipboard-manager|read_text');
    }
    throw new Error(t('terminal.clipboardUnavailable'));
  }

  async function dialogOpen() {
    const T = window.__TAURI__;
    const d = T && T.dialog;
    if (!d || typeof d.open !== 'function') {
      toast(t('sftp.dialogUnavailable'), 'error');
      return null;
    }
    const res = await d.open({ multiple: false });
    if (Array.isArray(res)) return res[0] || null;
    return res || null;
  }

  async function dialogSave(defaultPath) {
    const T = window.__TAURI__;
    const d = T && T.dialog;
    if (!d || typeof d.save !== 'function') {
      toast(t('sftp.dialogUnavailable'), 'error');
      return null;
    }
    const res = await d.save({ defaultPath });
    if (Array.isArray(res)) return res[0] || null;
    return res || null;
  }

  // ---------- Views ----------

  const VIEW_NAMES = ['profiles', 'profile-form', 'settings', 'known-hosts', 'snippets', 'terminal', 'sftp', 'editor'];
  let currentView = 'profiles';
  let settingsReturn = 'profiles';

  function showView(name) {
    currentView = name;
    for (const v of VIEW_NAMES) {
      byId('view-' + v).classList.toggle('hidden', v !== name);
    }
    if (name === 'terminal') {
      updateTerminalChrome();
      if (activeSession) fitSession(activeSession);
    } else if (name === 'settings') {
      renderSettings();
    } else if (name === 'known-hosts') {
      loadKnownHosts();
    } else if (name === 'snippets') {
      renderSnippets();
      renderHistory();
    } else if (name === 'editor') {
      syncEditorLayout();
    }
  }

  function applySettings() {
    const root = document.documentElement;
    root.lang = effectiveLang();
    root.dataset.theme = settings.theme;
    root.style.setProperty('--editor-font', settings.editorFontSize + 'px');
    root.style.setProperty('--editor-line', Math.round(settings.editorFontSize * 1.5) + 'px');
    root.style.setProperty('--term-font', settings.termFontSize + 'px');
    root.style.setProperty('--tab-size', String(settings.tabSize));
    for (const s of sessions) {
      if (!s.term) continue;
      s.term.options.fontSize = settings.termFontSize;
      s.term.options.scrollback = settings.scrollback;
      s.term.options.theme = termTheme();
    }
    if (activeSession && currentView === 'terminal') fitSession(activeSession);
    if (editorOpen) {
      syncEditorLayout();
      scheduleHighlight();
    }
  }

  function applyTranslations() {
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      el.setAttribute('placeholder', t(el.dataset.i18nPlaceholder));
    });
    document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
      el.setAttribute('aria-label', t(el.dataset.i18nAria));
    });
    const pft = byId('profile-form-title');
    if (pft) pft.textContent = editingProfile ? t('profiles.editTitle') : t('profiles.newTitle');
    renderProfiles();
    renderTabs();
    renderSettings();
    renderKnownHosts();
    renderSnippets();
    renderHistory();
    updateTerminalChrome();
    updateSyntaxLabel();
    if (editorOpen) updateEditorUI();
    syncAppVersion();
  }

  // The footer version must follow the APK, not a hard-coded string.
  let appVersionSynced = false;
  function syncAppVersion() {
    if (appVersionSynced) return;
    const c = core();
    if (!c) return;
    appVersionSynced = true;
    invoke('plugin:app|version')
      .then((v) => {
        if (!v) return;
        document.querySelectorAll('.version').forEach((el) => {
          el.textContent = 'Better Terminal ' + v;
        });
      })
      .catch(() => {});
  }

  // ---------- Profiles ----------

  let profiles = [];
  let editingProfile = null;

  async function loadProfiles() {
    try {
      const list = await invoke('profiles_list');
      profiles = Array.isArray(list) ? list : [];
    } catch (err) {
      profiles = [];
      toast(errMsg(err), 'error');
    }
    renderProfiles();
  }

  function renderProfiles() {
    const listEl = byId('profile-list');
    if (!listEl) return;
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
      connectBtn.textContent = t('profiles.connect');
      connectBtn.addEventListener('click', () => newSession(p));

      const editBtn = document.createElement('button');
      editBtn.className = 'btn ghost';
      editBtn.textContent = t('profiles.edit');
      editBtn.addEventListener('click', () => openProfileForm(p));

      const delBtn = document.createElement('button');
      delBtn.className = 'btn danger ghost';
      delBtn.textContent = t('profiles.delete');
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
    byId('f-passphrase-wrap').classList.toggle('hidden', !isKey);
    byId('btn-generate-key').classList.toggle('hidden', !(isKey && editingProfile));
  }

  function openProfileForm(profile) {
    editingProfile = profile || null;
    byId('profile-form-title').textContent = profile ? t('profiles.editTitle') : t('profiles.newTitle');
    byId('f-name').value = profile ? profile.name || '' : '';
    byId('f-host').value = profile ? profile.host || '' : '';
    byId('f-port').value = profile ? profile.port || 22 : 22;
    byId('f-username').value = profile ? profile.username || '' : '';
    byId('f-auth').value = profile && profile.auth === 'key' ? 'key' : 'password';
    byId('f-password').value = profile ? profile.password || '' : '';
    byId('f-key').value = '';
    byId('f-passphrase').value = profile ? profile.key_passphrase || '' : '';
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
      key_passphrase: auth === 'key' ? byId('f-passphrase').value : '',
      has_key: editingProfile ? !!editingProfile.has_key : false,
    };
    try {
      await invoke('profile_save', { profile });
      showView('profiles');
      await loadProfiles();
      toast(t('profiles.saved'), 'success');
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  async function deleteProfile(profile) {
    const ok = await modalConfirm(
      t('profiles.deleteTitle'),
      t('profiles.deleteMsg', { name: profile.name || profile.host }),
      t('profiles.delete'),
      t('common.cancel')
    );
    if (!ok) return;
    try {
      await invoke('profile_delete', { id: profile.id });
      await loadProfiles();
      toast(t('profiles.deleted'));
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  async function forgetHostKey() {
    const host = byId('f-host').value.trim();
    const port = parseInt(byId('f-port').value, 10) || 22;
    if (!host) {
      toast(t('profiles.hostRequired'), 'error');
      return;
    }
    const ok = await modalConfirm(
      t('profiles.hostForgetTitle'),
      t('profiles.hostForgetMsg', { host, port }),
      t('profiles.forgetHost'),
      t('common.cancel')
    );
    if (!ok) return;
    try {
      await invoke('hostkey_forget', { host, port });
      toast(t('profiles.hostForgotten'), 'success');
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  async function generateKey() {
    if (!editingProfile) return;
    try {
      const res = await invoke('ssh_keygen', { id: editingProfile.id });
      editingProfile.has_key = true;
      editingProfile.auth = 'key';
      byId('f-auth').value = 'key';
      byId('f-key-hint').classList.remove('hidden');
      updateAuthFields();
      const ok = await openModal({
        title: t('profiles.keyGeneratedTitle'),
        message: t('profiles.keyGeneratedMsg', { algorithm: (res && res.algorithm) || '' }),
        extra: (res && res.public_key_line) || '',
        okLabel: t('profiles.copy'),
        cancelLabel: t('profiles.close'),
      });
      if (ok && res && res.public_key_line) {
        try {
          await clipWrite(res.public_key_line);
          toast(t('terminal.copied'), 'success');
        } catch (err) {
          toast(errMsg(err), 'error');
        }
      }
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  byId('btn-add-profile').addEventListener('click', () => openProfileForm(null));
  byId('btn-settings').addEventListener('click', openSettings);
  byId('btn-profile-cancel').addEventListener('click', () => showView('profiles'));
  byId('btn-profile-save').addEventListener('click', saveProfile);
  byId('f-auth').addEventListener('change', updateAuthFields);
  byId('btn-forget-host').addEventListener('click', forgetHostKey);
  byId('btn-generate-key').addEventListener('click', generateKey);
  byId('btn-profile-delete').addEventListener('click', () => {
    if (editingProfile) {
      deleteProfile(editingProfile).then(() => showView('profiles'));
    }
  });

  // ---------- Settings view ----------

  function openSettings() {
    if (currentView !== 'settings' && currentView !== 'known-hosts') {
      settingsReturn = currentView;
    }
    renderSettings();
    showView('settings');
  }

  function renderSettings() {
    if (!byId('set-lang')) return;
    byId('set-lang').value = settings.lang;
    byId('set-term-font').value = settings.termFontSize;
    byId('set-editor-font').value = settings.editorFontSize;
    byId('set-scrollback').value = settings.scrollback;
    byId('set-tab-size').value = String(settings.tabSize);
    byId('set-theme').value = settings.theme;
    byId('set-term').value = settings.term;
  }

  function readSettingsForm() {
    const prevLang = settings.lang;
    settings.lang = byId('set-lang').value;
    if (settings.lang !== 'de' && settings.lang !== 'en') settings.lang = '';
    settings.termFontSize = clampInt(byId('set-term-font').value, 12, 24, settings.termFontSize);
    settings.editorFontSize = clampInt(byId('set-editor-font').value, 13, 22, settings.editorFontSize);
    settings.scrollback = clampInt(byId('set-scrollback').value, 500, 10000, settings.scrollback);
    const ts = parseInt(byId('set-tab-size').value, 10);
    settings.tabSize = ts === 2 || ts === 4 || ts === 8 ? ts : 2;
    settings.theme = byId('set-theme').value === 'light' ? 'light' : 'dark';
    settings.term = byId('set-term').value.trim() || 'xterm-256color';
    saveSettings();
    applySettings();
    if (prevLang !== settings.lang) applyTranslations();
    renderSettings();
    if (editorOpen) updateEditorUI();
  }

  ['set-lang', 'set-term-font', 'set-editor-font', 'set-scrollback', 'set-tab-size', 'set-theme', 'set-term'].forEach((id) => {
    byId(id).addEventListener('change', readSettingsForm);
  });
  window.addEventListener('languagechange', () => {
    if (!settings.lang) applyTranslations();
  });
  byId('btn-settings-back').addEventListener('click', () => {
    const prev = settingsReturn;
    showView(prev === 'terminal' || prev === 'profile-form' || prev === 'sftp' || prev === 'editor' ? prev : 'profiles');
  });
  byId('btn-known-hosts').addEventListener('click', () => showView('known-hosts'));
  byId('btn-snippets').addEventListener('click', () => openSnippets('settings'));

  // ---------- Known hosts ----------

  let knownHosts = [];

  async function loadKnownHosts() {
    try {
      const list = await invoke('known_hosts_list');
      knownHosts = Array.isArray(list) ? list : [];
    } catch (err) {
      knownHosts = [];
      toast(errMsg(err), 'error');
    }
    renderKnownHosts();
  }

  function renderKnownHosts() {
    const listEl = byId('known-list');
    if (!listEl) return;
    listEl.innerHTML = '';
    byId('known-empty').classList.toggle('hidden', knownHosts.length > 0);
    for (const kh of knownHosts) {
      const row = document.createElement('div');
      row.className = 'known-row';

      const head = document.createElement('div');
      head.className = 'known-head';
      const host = document.createElement('div');
      host.className = 'known-host';
      host.textContent = kh.host + ':' + kh.port;
      const del = document.createElement('button');
      del.className = 'btn danger ghost small';
      del.textContent = t('knownHosts.delete');
      del.addEventListener('click', () => forgetKnownHost(kh));
      head.appendChild(host);
      head.appendChild(del);

      const meta = document.createElement('div');
      meta.className = 'known-meta';
      const lines = [
        t('knownHosts.algorithm') + ': ' + (kh.algorithm || ''),
        t('knownHosts.fingerprint') + ': ' + (kh.fingerprint || ''),
      ];
      if (kh.added_at != null) {
        lines.push(t('knownHosts.added') + ': ' + L.formatMtime(kh.added_at));
      }
      meta.textContent = lines.join('\n');

      row.appendChild(head);
      row.appendChild(meta);
      listEl.appendChild(row);
    }
  }

  async function forgetKnownHost(kh) {
    const ok = await modalConfirm(
      t('knownHosts.deleteTitle'),
      t('knownHosts.deleteMsg', { host: kh.host, port: kh.port }),
      t('knownHosts.delete'),
      t('common.cancel')
    );
    if (!ok) return;
    try {
      await invoke('hostkey_forget', { host: kh.host, port: kh.port });
      toast(t('knownHosts.forgotten'), 'success');
      await loadKnownHosts();
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  byId('btn-known-back').addEventListener('click', () => showView('settings'));

  // ---------- Snippets & command history ----------

  const SNIPPETS_KEY = 'bt_snippets';
  const HISTORY_KEY = 'bt_history';
  const HISTORY_MAX = 50;
  let snippetsReturn = 'settings';

  function loadStore(key) {
    try {
      const raw = localStorage.getItem(key);
      const v = raw ? JSON.parse(raw) : [];
      return Array.isArray(v) ? v : [];
    } catch (_) {
      return [];
    }
  }

  function saveStore(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {
      /* storage may be unavailable */
    }
  }

  let snippets = loadStore(SNIPPETS_KEY);
  let cmdHistory = loadStore(HISTORY_KEY);

  function openSnippets(returnTo) {
    if (returnTo) snippetsReturn = returnTo;
    showView('snippets');
  }

  function renderSnippets() {
    const listEl = byId('snippet-list');
    if (!listEl) return;
    listEl.innerHTML = '';
    byId('snippet-empty').classList.toggle('hidden', snippets.length > 0);
    snippets.forEach((sn, idx) => {
      const row = document.createElement('div');
      row.className = 'snippet-row';
      const main = document.createElement('button');
      main.className = 'snippet-main';
      const name = document.createElement('span');
      name.className = 'snippet-name';
      name.textContent = sn.name;
      const cmd = document.createElement('span');
      cmd.className = 'snippet-cmd';
      cmd.textContent = sn.command;
      main.appendChild(name);
      main.appendChild(cmd);
      main.addEventListener('click', () => sendCommand(sn.command));
      const del = document.createElement('button');
      del.className = 'btn danger ghost small';
      del.textContent = t('snippets.delete');
      del.addEventListener('click', async () => {
        const ok = await modalConfirm(
          t('snippets.deleteTitle'),
          t('snippets.deleteMsg', { name: sn.name }),
          t('snippets.delete'),
          t('common.cancel')
        );
        if (!ok) return;
        snippets.splice(idx, 1);
        saveStore(SNIPPETS_KEY, snippets);
        renderSnippets();
        toast(t('snippets.deleted'));
      });
      row.appendChild(main);
      row.appendChild(del);
      listEl.appendChild(row);
    });
  }

  function renderHistory() {
    const listEl = byId('history-list');
    if (!listEl) return;
    listEl.innerHTML = '';
    byId('history-empty').classList.toggle('hidden', cmdHistory.length > 0);
    cmdHistory.slice(0, 20).forEach((line, idx) => {
      const row = document.createElement('div');
      row.className = 'snippet-row';
      const main = document.createElement('button');
      main.className = 'snippet-main';
      const cmd = document.createElement('span');
      cmd.className = 'snippet-cmd';
      cmd.textContent = line;
      main.appendChild(cmd);
      main.addEventListener('click', () => sendCommand(line));
      const del = document.createElement('button');
      del.className = 'btn ghost small';
      del.setAttribute('aria-label', t('snippets.remove'));
      del.textContent = '✕';
      del.addEventListener('click', () => {
        cmdHistory.splice(idx, 1);
        saveStore(HISTORY_KEY, cmdHistory);
        renderHistory();
      });
      row.appendChild(main);
      row.appendChild(del);
      listEl.appendChild(row);
    });
  }

  function pushHistory(line) {
    const value = String(line || '').trim();
    if (!value) return;
    cmdHistory = cmdHistory.filter((h) => h !== value);
    cmdHistory.unshift(value);
    if (cmdHistory.length > HISTORY_MAX) cmdHistory.length = HISTORY_MAX;
    saveStore(HISTORY_KEY, cmdHistory);
    renderHistory();
  }

  // Collect the user's keyboard/paste input per session into a line buffer.
  function trackHistory(session, data) {
    if (!session) return;
    if (!session.inputBuf) session.inputBuf = '';
    for (const ch of String(data)) {
      if (ch === '\r' || ch === '\n') {
        pushHistory(session.inputBuf);
        session.inputBuf = '';
      } else if (ch === '\x7f' || ch === '\b') {
        session.inputBuf = session.inputBuf.slice(0, -1);
      } else if (ch === '\x03' || ch === '\x15') {
        session.inputBuf = '';
      } else if (ch.charCodeAt(0) >= 32) {
        session.inputBuf += ch;
      }
    }
  }

  function sessionForInput() {
    if (activeSession && activeSession.id) return activeSession;
    return sessions.find((s) => s.id) || null;
  }

  function sendCommand(command) {
    const s = sessionForInput();
    if (!s) {
      toast(t('snippets.noTerminal'), 'error');
      return;
    }
    sendInput(s, command + '\n');
    pushHistory(command);
    toast(t('snippets.sent'));
    if (s !== activeSession) setActiveSession(s);
    showView('terminal');
    if (s.term) {
      setTimeout(() => {
        if (s.term) s.term.focus();
      }, 60);
    }
  }

  byId('btn-snippets-back').addEventListener('click', () => {
    showView(snippetsReturn === 'terminal' ? 'terminal' : 'settings');
  });

  byId('btn-snippet-add').addEventListener('click', async () => {
    const name = await modalPrompt(t('snippets.nameTitle'), '', t('snippets.save'));
    if (name == null) return;
    const command = await modalPrompt(t('snippets.cmdTitle'), '', t('snippets.save'));
    if (command == null) return;
    const cleanName = String(name).trim();
    const cleanCmd = String(command).trim();
    if (!cleanName || !cleanCmd) return;
    snippets.push({ name: cleanName, command: cleanCmd });
    saveStore(SNIPPETS_KEY, snippets);
    renderSnippets();
    toast(t('snippets.saved'), 'success');
  });

  // ---------- Terminal sessions ----------

  const sessions = [];
  let activeSession = null;
  let keepAliveOn = false;

  function keepAlive(enabled) {
    if (enabled) keepAliveOn = true;
    else keepAliveOn = false;
    invoke('keep_alive', { enabled }).catch(() => {});
  }

  function createSession(profile) {
    const host = byId('term-host');
    const container = document.createElement('div');
    container.className = 'term-container';
    host.appendChild(container);
    applyKeybarState();
    const term = new window.Terminal({
      cursorBlink: true,
      allowTransparency: true,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      fontSize: settings.termFontSize,
      // Line height above 1: with 1 the DOM renderer clips the glyph box at the
      // row height, which hides the underscore in filenames like ssh_config.
      lineHeight: 1.2,
      scrollback: settings.scrollback,
      theme: termTheme(),
    });
    const fit = new window.FitAddon.FitAddon();
    term.loadAddon(fit);
    term.open(container);
    // SwiftKey/Gboard on Android autocorrect and auto-capitalize inside the
    // xterm textarea unless the IME runs in a no-suggestions mode; inputmode=email
    // is the WebView-safe way to get that (verified on device).
    if (term.textarea) {
      term.textarea.setAttribute('inputmode', 'email');
      term.textarea.setAttribute('autocorrect', 'off');
      term.textarea.setAttribute('autocapitalize', 'off');
    }
    const session = {
      id: null,
      profile,
      term,
      fit,
      container,
      channel: null,
      seq: 0,
      status: 'connecting',
      connecting: false,
      banner: false,
      bannerKey: 'terminal.connectionLost',
      connectLineShown: false,
      reconnectPending: false,
      armed: { ctrl: false, alt: false },
      stats: null,
    };
    term.onData((data) => handleTermData(session, data));
    term.onResize(({ cols, rows }) => {
      if (session.id) {
        invoke('ssh_resize', { sessionId: session.id, cols, rows }).catch(() => {});
      }
    });
    return session;
  }

  function fitSession(session) {
    if (!session || !session.fit) return;
    requestAnimationFrame(() => {
      if (sessions.indexOf(session) === -1) return;
      if (session.container.classList.contains('hidden')) return;
      if (currentView !== 'terminal') return;
      try {
        session.fit.fit();
      } catch (_) {
        /* container not laid out yet */
      }
    });
  }

  function updateTerminalChrome() {
    const s = activeSession;
    const statusEl = byId('term-status');
    const titleEl = byId('term-title');
    const banner = byId('reconnect-banner');
    if (!titleEl || !statusEl || !banner) return;
    if (!s) {
      titleEl.textContent = t('terminal.title');
      statusEl.textContent = '';
      statusEl.className = 'status';
      banner.classList.add('hidden');
      return;
    }
    titleEl.textContent = (s.profile && (s.profile.name || s.profile.host)) || t('terminal.title');
    const key = s.status === 'connected'
      ? 'terminal.statusConnected'
      : s.status === 'disconnected'
        ? 'terminal.statusDisconnected'
        : 'terminal.statusConnecting';
    statusEl.textContent = t(key);
    statusEl.className = 'status' +
      (s.status === 'connected' ? ' connected' : '') +
      (s.status === 'disconnected' ? ' error' : '');
    banner.classList.toggle('hidden', !(s.banner && s.status === 'disconnected'));
    const bannerText = banner.querySelector('.banner-text');
    if (bannerText) {
      const bannerKey = s.bannerKey || 'terminal.connectionLost';
      bannerText.textContent = t(bannerKey);
      bannerText.setAttribute('data-i18n', bannerKey);
    }
  }

  function updateArmedButtons(session) {
    const s = session || activeSession;
    byId('key-ctrl').classList.toggle('armed', !!(s && s.armed.ctrl));
    byId('key-alt').classList.toggle('armed', !!(s && s.armed.alt));
  }

  function clearArmed(session) {
    if (!session) return;
    session.armed.ctrl = false;
    session.armed.alt = false;
    updateArmedButtons(session);
  }

  function setActiveSession(session) {
    activeSession = session;
    for (const s of sessions) {
      s.container.classList.toggle('hidden', s !== session);
    }
    renderTabs();
    updateTerminalChrome();
    updateArmedButtons();
    if (session) {
      fitSession(session);
      setTimeout(() => {
        if (session === activeSession && session.term) session.term.focus();
      }, 60);
    }
  }

  function renderTabs() {
    const strip = byId('tabstrip');
    if (!strip) return;
    strip.innerHTML = '';
    for (const s of sessions) {
      const tab = document.createElement('div');
      tab.className = 'tab' + (s === activeSession ? ' active' : '');
      tab.setAttribute('role', 'tab');

      const label = document.createElement('span');
      label.className = 'tab-label';
      label.textContent = (s.profile && (s.profile.name || s.profile.host)) || t('terminal.title');

      const close = document.createElement('span');
      close.className = 'tab-close';
      close.setAttribute('role', 'button');
      close.setAttribute('aria-label', t('terminal.closeTab'));
      close.textContent = '×';
      close.addEventListener('click', (e) => {
        e.stopPropagation();
        closeSession(s);
      });

      tab.appendChild(label);
      tab.appendChild(close);
      tab.addEventListener('click', () => {
        if (activeSession !== s) setActiveSession(s);
        showView('terminal');
      });
      strip.appendChild(tab);
    }
    const plus = document.createElement('button');
    plus.className = 'tab-add';
    plus.textContent = '+';
    plus.setAttribute('aria-label', t('terminal.newTab'));
    plus.addEventListener('click', () => showView('profiles'));
    strip.appendChild(plus);
  }

  function sendInput(session, data) {
    const s = session || activeSession;
    if (!s || !data) return;
    if (!s.id) return;
    trackHistory(s, data);
    invoke('ssh_write', { sessionId: s.id, data }).catch((err) => toast(errMsg(err), 'error'));
  }

  function handleTermData(session, data) {
    let out = data;
    if (data.length === 1 && (session.armed.ctrl || session.armed.alt)) {
      out = L.resolveSoftKey(session.armed, data);
      clearArmed(session);
    }
    sendInput(session, out);
  }

  function onSshEvent(session, ev, seq) {
    if (sessions.indexOf(session) === -1 || seq !== session.seq) return;
    const e = ev && !ev.type && ev.payload ? ev.payload : ev;
    if (!e || !e.type) return;
    if (e.type === 'data') {
      if (session.term && e.b64) session.term.write(L.b64ToBytes(e.b64));
    } else if (e.type === 'exit') {
      session.status = 'disconnected';
      updateTerminalChrome();
    } else if (e.type === 'closed') {
      session.status = 'disconnected';
      session.id = null;
      session.banner = true;
      updateTerminalChrome();
      toast(e.reason ? t('terminal.disconnectedReason', { reason: e.reason }) : t('terminal.disconnected'));
    } else if (e.type === 'error') {
      session.status = 'disconnected';
      session.id = null;
      session.banner = true;
      updateTerminalChrome();
      toast(e.message || t('terminal.connectionError'), 'error');
    }
  }

  async function connectSession(session, acceptNewHostKey) {
    const seq = ++session.seq;
    session.status = 'connecting';
    session.connecting = true;
    session.id = null;
    session.banner = false;
    session.channel = null;
    updateTerminalChrome();

    if (!session.connectLineShown) {
      session.connectLineShown = true;
      const target = session.profile.host + ':' + session.profile.port;
      session.term.write(
        '\r\n\x1b[2m' + t('terminal.connecting', { host: target }) + '\x1b[0m\r\n'
      );
    }

    const c = core();
    if (!c || typeof c.Channel !== 'function') {
      session.connecting = false;
      session.status = 'disconnected';
      session.banner = true;
      updateTerminalChrome();
      toast(t('terminal.tauriUnavailable'), 'error');
      return;
    }

    const channel = new c.Channel();
    channel.onmessage = (ev) => onSshEvent(session, ev, seq);
    session.channel = channel;

    fitSession(session);
    const cols = session.term.cols;
    const rows = session.term.rows;

    let outcome;
    try {
      outcome = await invoke('ssh_connect', {
        id: session.profile.id,
        cols,
        rows,
        acceptNewHostKey: !!acceptNewHostKey,
        term: settings.term || 'xterm-256color',
        onEvent: channel,
      });
    } catch (err) {
      if (seq !== session.seq || sessions.indexOf(session) === -1) return;
      session.connecting = false;
      session.status = 'disconnected';
      session.banner = true;
      session.bannerKey = 'terminal.connectFailed';
      updateTerminalChrome();
      const msg = L.friendlyError(errMsg(err), effectiveLang());
      session.term.write('\r\n\x1b[31m' + msg + '\x1b[0m\r\n');
      toast(msg, 'error');
      return;
    }

    if (seq !== session.seq || sessions.indexOf(session) === -1) {
      if (outcome && outcome.status === 'connected' && outcome.session_id) {
        invoke('ssh_disconnect', { sessionId: outcome.session_id }).catch(() => {});
      }
      return;
    }
    session.connecting = false;

    if (outcome && outcome.status === 'host_key_unknown') {
      session.status = 'connecting';
      updateTerminalChrome();
      const ok = await modalConfirm(
        t('hostkey.title'),
        t('hostkey.msg', {
          host: outcome.host,
          port: outcome.port,
          algorithm: outcome.algorithm,
          fingerprint: outcome.fingerprint,
        }),
        t('hostkey.trust'),
        t('hostkey.cancel')
      );
      if (seq !== session.seq || sessions.indexOf(session) === -1) return;
      if (!ok) {
        await closeSession(session);
        return;
      }
      await connectSession(session, true);
      return;
    }

    if (outcome && (outcome.status === 'connected' || outcome.session_id)) {
      session.id = outcome.session_id;
      session.status = 'connected';
      session.banner = false;
      session.bannerKey = 'terminal.connectionLost';
      session.connectLineShown = false;
      updateTerminalChrome();
      if (outcome.host_key_new) {
        toast(t('terminal.hostKeyPinned', { fp: outcome.host_key_fingerprint }));
      }
      keepAlive(true);
      if (session.reconnectPending) {
        session.reconnectPending = false;
        session.term.write('\r\n[reconnected]\r\n');
      }
      fitSession(session);
      if (session === activeSession) {
        setTimeout(() => {
          if (session === activeSession && session.term) session.term.focus();
        }, 60);
      }
      return;
    }

    session.status = 'disconnected';
    session.banner = true;
    updateTerminalChrome();
  }

  function newSession(profile) {
    closeMenus();
    const session = createSession(profile);
    sessions.push(session);
    setActiveSession(session);
    showView('terminal');
    updateTerminalChrome();
    fitSession(session);
    connectSession(session, false);
  }

  async function closeSession(session) {
    const idx = sessions.indexOf(session);
    if (idx === -1) return;
    session.seq++;
    const sid = session.id;
    const connecting = session.connecting;
    session.connecting = false;
    session.id = null;
    sessions.splice(idx, 1);
    try {
      session.term.dispose();
    } catch (_) {
      /* already disposed */
    }
    if (session.container && session.container.parentNode) {
      session.container.parentNode.removeChild(session.container);
    }
    if (sid) {
      try {
        await invoke('ssh_disconnect', { sessionId: sid });
      } catch (_) {
        /* session may already be gone */
      }
    }
    if (connecting) {
      try {
        await invoke('ssh_cancel', { id: session.profile.id });
      } catch (_) {
        /* unknown id is a no-op */
      }
    }
    if (activeSession === session) {
      activeSession = null;
      const next = sessions[idx] || sessions[idx - 1] || null;
      if (next) {
        setActiveSession(next);
        showView('terminal');
      } else {
        renderTabs();
        updateTerminalChrome();
        showView('profiles');
      }
    } else {
      renderTabs();
    }
    if (sessions.length === 0 && keepAliveOn) {
      keepAliveOn = false;
      invoke('keep_alive', { enabled: false }).catch(() => {});
    }
  }

  async function terminalBack() {
    const s = activeSession;
    if (!s) {
      showView('profiles');
      return;
    }
    if (s.status === 'connected') {
      const ok = await modalConfirm(
        t('terminal.backConfirmTitle'),
        t('terminal.backConfirmMsg', { name: s.profile.name || s.profile.host }),
        t('terminal.disconnect'),
        t('terminal.cancel')
      );
      if (!ok) return;
    }
    await closeSession(s);
  }

  function reconnectSession(session) {
    if (!session || sessions.indexOf(session) === -1) return;
    session.banner = false;
    session.reconnectPending = true;
    updateTerminalChrome();
    connectSession(session, false);
  }

  // Toolbar handlers

  byId('btn-term-back').addEventListener('click', terminalBack);
  byId('btn-open-sftp').addEventListener('click', openSftp);
  {
    const kbBtn = byId('btn-term-kb');
    // Keep the button from taking focus, otherwise activeElement is the button
    // and the toggle can never see that the terminal textarea was focused.
    const keepFocus = (e) => e.preventDefault();
    kbBtn.addEventListener('pointerdown', keepFocus);
    kbBtn.addEventListener('mousedown', keepFocus);
    kbBtn.addEventListener('click', () => {
      const s = activeSession;
      if (!s || !s.term || !s.term.textarea) return;
      const ta = s.term.textarea;
      if (document.activeElement === ta) {
        s.term.blur();
        ta.blur();
      } else {
        s.term.focus();
      }
    });
  }
  byId('btn-term-copy').addEventListener('click', copySelection);
  byId('btn-term-paste').addEventListener('click', pasteClipboard);
  byId('btn-reconnect').addEventListener('click', () => {
    if (activeSession) reconnectSession(activeSession);
  });
  byId('btn-banner-close').addEventListener('click', () => {
    if (activeSession) closeSession(activeSession);
  });

  async function copySelection() {
    const s = activeSession;
    if (!s) return;
    const sel = s.term.getSelection();
    if (!sel) {
      openCopySheet();
      return;
    }
    try {
      await clipWrite(sel);
      toast(t('terminal.copied'), 'success');
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  // ---------- Copy sheet (native touch selection) ----------

  const copySheet = byId('copy-sheet');
  const copyText = byId('copy-text');
  let sheetSel = { start: 0, end: 0 };
  let sheetSelTimer = null;

  function captureSheetSel() {
    if (copySheet.classList.contains('hidden')) return;
    const start = copyText.selectionStart;
    const end = copyText.selectionEnd;
    if (typeof start === 'number' && typeof end === 'number' && start !== end) {
      sheetSel = { start, end };
    }
  }

  function terminalBufferText(session) {
    const buf = session && session.term && session.term.buffer && session.term.buffer.active;
    if (!buf) return '';
    const lines = [];
    for (let i = 0; i < buf.length; i++) {
      const line = buf.getLine(i);
      lines.push(line ? line.translateToString(true) : '');
    }
    return L.bufferLinesToText(lines);
  }

  function openCopySheet() {
    const text = terminalBufferText(activeSession);
    if (!text) {
      toast(t('copy.empty'));
      return;
    }
    // Close the soft keyboard without focusing the textarea so long-press
    // selection works without the keyboard popping up.
    if (document.activeElement && document.activeElement.blur) {
      document.activeElement.blur();
    }
    copyText.value = text;
    sheetSel = { start: 0, end: 0 };
    copySheet.classList.remove('hidden');
    copyText.scrollTop = copyText.scrollHeight;
    if (sheetSelTimer) clearInterval(sheetSelTimer);
    sheetSelTimer = setInterval(captureSheetSel, 200);
  }

  function closeCopySheet() {
    copySheet.classList.add('hidden');
    if (sheetSelTimer) {
      clearInterval(sheetSelTimer);
      sheetSelTimer = null;
    }
    sheetSel = { start: 0, end: 0 };
  }

  async function copyFromSheet(text) {
    try {
      await clipWrite(text);
      toast(t('copy.copied'), 'success');
      closeCopySheet();
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  copyText.addEventListener('select', captureSheetSel);
  copyText.addEventListener('touchend', captureSheetSel);
  copyText.addEventListener('mouseup', captureSheetSel);
  byId('copy-selected').addEventListener('click', () => {
    const value = copyText.value;
    const start = copyText.selectionStart;
    const end = copyText.selectionEnd;
    let text = '';
    if (typeof start === 'number' && typeof end === 'number' && start !== end) {
      text = value.slice(start, end);
    } else if (sheetSel.start !== sheetSel.end) {
      text = value.slice(sheetSel.start, sheetSel.end);
    }
    if (!text) {
      toast(t('terminal.nothingSelected'));
      return;
    }
    copyFromSheet(text);
  });
  byId('copy-all').addEventListener('click', () => {
    if (!copyText.value) return;
    copyFromSheet(copyText.value);
  });
  byId('copy-close').addEventListener('click', closeCopySheet);
  copySheet.addEventListener('click', (e) => {
    if (e.target === copySheet) closeCopySheet();
  });

  async function pasteClipboard() {
    const s = activeSession;
    if (!s) return;
    let text;
    try {
      text = await clipRead();
    } catch (err) {
      toast(errMsg(err), 'error');
      return;
    }
    if (!text) return;
    sendInput(s, text);
    if (s.term) s.term.focus();
  }

  function adjustTermFont(delta) {
    settings.termFontSize = Math.min(24, Math.max(12, settings.termFontSize + delta));
    saveSettings();
    applySettings();
    toast(t('terminal.fontSize', { size: settings.termFontSize }));
  }

  // Menus

  function closeMenus() {
    document.querySelectorAll('.menu').forEach((m) => m.classList.add('hidden'));
  }

  function bindMenu(btnId, menuId) {
    const btn = byId(btnId);
    const menu = byId(menuId);
    if (!btn || !menu) return;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasOpen = !menu.classList.contains('hidden');
      closeMenus();
      menu.classList.toggle('hidden', wasOpen);
    });
    menu.addEventListener('click', (e) => e.stopPropagation());
  }

  bindMenu('btn-term-menu', 'term-menu');
  bindMenu('btn-editor-more', 'editor-menu');
  document.addEventListener('click', closeMenus);

  byId('btn-term-smaller').addEventListener('click', () => {
    closeMenus();
    adjustTermFont(-1);
  });
  byId('btn-term-larger').addEventListener('click', () => {
    closeMenus();
    adjustTermFont(1);
  });
  byId('btn-term-snippets').addEventListener('click', () => {
    closeMenus();
    openSnippets('terminal');
  });
  byId('btn-term-settings').addEventListener('click', () => {
    closeMenus();
    openSettings();
  });

  // Viewport + resize

  window.addEventListener('resize', () => {
    if (currentView === 'terminal') fitSession(activeSession);
    if (editorOpen) syncEditorLayout();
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
    if (currentView === 'terminal') fitSession(activeSession);
  }

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncViewport);
    window.visualViewport.addEventListener('scroll', syncViewport);
    syncViewport();
  }

  // ---------- Virtual key bar ----------

  function keySequence(key, session) {
    switch (key) {
      case 'esc': return '\x1b';
      case 'tab': return '\t';
      case 'left':
      case 'right':
      case 'up':
      case 'down':
        return L.arrowKey(
          key,
          !!(session && session.term && session.term.modes && session.term.modes.applicationCursorKeysMode)
        );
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

  function keybarActivate(btn) {
    const session = activeSession;
    if (!session) return;
    const toggle = btn.dataset.toggle;
    if (toggle) {
      session.armed[toggle] = !session.armed[toggle];
      updateArmedButtons(session);
      if (session.term) session.term.focus();
      return;
    }
    let data = '';
    if (btn.dataset.soft != null) {
      data = L.resolveSoftKey(session.armed, btn.dataset.soft);
    } else if (btn.dataset.key) {
      data = keySequence(btn.dataset.key, session);
    }
    clearArmed(session);
    sendInput(session, data);
    if (session.term) session.term.focus();
  }

  const keybar = byId('keybar');
  bindFocusGuard(keybar);

  let pointerBtn = null;
  let repeatTimer = null;
  let repeatInterval = null;

  function stopRepeat() {
    if (repeatTimer) {
      clearTimeout(repeatTimer);
      repeatTimer = null;
    }
    if (repeatInterval) {
      clearInterval(repeatInterval);
      repeatInterval = null;
    }
  }

  keybar.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('button.key');
    if (!btn) return;
    pointerBtn = btn;
    keybarActivate(btn);
    if (btn.dataset.toggle) return;
    stopRepeat();
    repeatTimer = setTimeout(() => {
      repeatTimer = null;
      repeatInterval = setInterval(() => {
        if (!activeSession || sessions.indexOf(activeSession) === -1) {
          stopRepeat();
          return;
        }
        keybarActivate(btn);
      }, 80);
    }, 400);
  });

  keybar.addEventListener('click', (e) => {
    const btn = e.target.closest('button.key');
    if (!btn) return;
    const fromPointer = pointerBtn === btn;
    pointerBtn = null;
    if (fromPointer) return;
    keybarActivate(btn);
  });

  window.addEventListener('pointerup', stopRepeat);
  window.addEventListener('pointercancel', stopRepeat);

  const KEYBAR_STORAGE_KEY = 'bt_keybar_open';

  function keybarStoredOpen() {
    try {
      return localStorage.getItem(KEYBAR_STORAGE_KEY) === '1';
    } catch (_) {
      return false;
    }
  }

  function applyKeybarState(open) {
    const bar = byId('keybar');
    const toggle = byId('keybar-toggle');
    if (!bar || !toggle) return;
    const isOpen = open === undefined ? keybarStoredOpen() : !!open;
    bar.classList.toggle('collapsed', !isOpen);
    toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  }

  const keybarToggleBtn = byId('keybar-toggle');
  if (keybarToggleBtn) {
    keybarToggleBtn.addEventListener('click', (e) => {
      e.preventDefault();
      const bar = byId('keybar');
      if (!bar) return;
      const isOpen = !bar.classList.contains('collapsed');
      const next = L.keybarToggle(isOpen ? '1' : '0');
      try {
        localStorage.setItem(KEYBAR_STORAGE_KEY, next);
      } catch (_) {
        /* storage may be unavailable */
      }
      applyKeybarState(next === '1');
      const session = activeSession;
      requestAnimationFrame(() => {
        if (!session) return;
        fitSession(session);
        if (session.term) session.term.focus();
      });
    });
  }

  applyKeybarState();

  // Pinch zoom on the terminal adjusts the persisted terminal font size.

  let pinch = null;
  function touchDistance(a, b) {
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  }
  const termHost = byId('term-host');
  termHost.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) {
      pinch = {
        dist: touchDistance(e.touches[0], e.touches[1]) || 1,
        base: settings.termFontSize,
      };
    }
  }, { passive: true });
  termHost.addEventListener('touchmove', (e) => {
    if (e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    if (!pinch) return;
    const d = touchDistance(e.touches[0], e.touches[1]) || 1;
    const size = Math.min(24, Math.max(12, Math.round(pinch.base * (d / pinch.dist))));
    if (size !== settings.termFontSize) {
      settings.termFontSize = size;
      saveSettings();
      applySettings();
    }
  }, { passive: false });
  termHost.addEventListener('touchend', (e) => {
    if (e.touches.length < 2) pinch = null;
  }, { passive: true });
  termHost.addEventListener('touchcancel', () => {
    pinch = null;
  }, { passive: true });

  // Long-press on the terminal opens the copy sheet for touch selection.
  let longPressTimer = null;
  let longPressStart = null;
  function cancelLongPress() {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
    longPressStart = null;
  }
  termHost.addEventListener('touchstart', (e) => {
    cancelLongPress();
    if (e.touches.length !== 1) return;
    const t0 = e.touches[0];
    longPressStart = { x: t0.clientX, y: t0.clientY };
    longPressTimer = setTimeout(() => {
      longPressTimer = null;
      longPressStart = null;
      openCopySheet();
    }, 500);
  }, { passive: true });
  termHost.addEventListener('touchmove', (e) => {
    if (!longPressStart || !e.touches.length) return;
    const t0 = e.touches[0];
    if (Math.hypot(t0.clientX - longPressStart.x, t0.clientY - longPressStart.y) > 10) {
      cancelLongPress();
    }
  }, { passive: true });
  termHost.addEventListener('touchend', cancelLongPress, { passive: true });
  termHost.addEventListener('touchcancel', cancelLongPress, { passive: true });

  // ---------- SFTP ----------

  let sftpPath = '/';

  function activeSessionId() {
    return activeSession && activeSession.id ? activeSession.id : null;
  }

  async function openSftp() {
    const sid = activeSessionId();
    if (!sid) {
      toast(t('sftp.notConnected'), 'error');
      return;
    }
    showView('sftp');
    try {
      const home = await invoke('sftp_home', { sessionId: sid });
      sftpPath = L.normalizeRemotePath(home || '/');
      await loadSftp(sftpPath);
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  async function loadSftp(path) {
    const sid = activeSessionId();
    if (!sid) return;
    try {
      const entries = await invoke('sftp_list', { sessionId: sid, path });
      sftpPath = L.normalizeRemotePath(path);
      renderSftpEntries(L.sortEntries(entries || []));
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  function renderSftpEntries(entries) {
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

      const detailsBtn = document.createElement('button');
      detailsBtn.className = 'btn ghost small';
      detailsBtn.textContent = '⋯';
      detailsBtn.setAttribute('aria-label', t('sftp.details'));
      detailsBtn.addEventListener('click', () => showEntryDetails(entry));

      const renameBtn = document.createElement('button');
      renameBtn.className = 'btn ghost small';
      renameBtn.textContent = t('sftp.rename');
      renameBtn.addEventListener('click', () => renameEntry(entry));

      const delBtn = document.createElement('button');
      delBtn.className = 'btn danger ghost small';
      delBtn.textContent = t('sftp.delete');
      delBtn.addEventListener('click', () => deleteEntry(entry));

      actions.appendChild(detailsBtn);
      actions.appendChild(renameBtn);
      actions.appendChild(delBtn);

      row.appendChild(main);
      row.appendChild(actions);
      listEl.appendChild(row);
    }
  }

  function uriBasename(uri) {
    let s = String(uri || '');
    try {
      s = decodeURIComponent(s);
    } catch (_) {
      /* keep raw */
    }
    s = s.split('?')[0].split('#')[0];
    const parts = s.split('/');
    return parts[parts.length - 1] || '';
  }

  async function uploadFile() {
    const sid = activeSessionId();
    if (!sid) {
      toast(t('sftp.notConnected'), 'error');
      return;
    }
    let uri;
    try {
      uri = await dialogOpen();
    } catch (err) {
      toast(errMsg(err), 'error');
      return;
    }
    if (!uri) return;
    const name = uriBasename(uri);
    if (!name) return;
    try {
      await invoke('sftp_upload', {
        sessionId: sid,
        remotePath: L.joinRemote(sftpPath, name),
        uri,
      });
      await loadSftp(sftpPath);
      toast(t('sftp.uploaded'), 'success');
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  async function showEntryDetails(entry) {
    const sid = activeSessionId();
    if (!sid) return;
    try {
      const stat = await invoke('sftp_stat', { sessionId: sid, path: entry.path });
      const msg = [
        t('sftp.detailsName') + ': ' + entry.name,
        t('sftp.detailsSize') + ': ' + L.formatSize(stat.size),
        t('sftp.detailsMtime') + ': ' + (L.formatMtime(stat.mtime) || '—'),
        t('sftp.detailsMode') + ': ' + L.formatMode(stat.mode),
        t('sftp.detailsOwner') + ': ' + stat.uid + ':' + stat.gid,
      ].join('\n');
      const ok = await modalConfirm(
        t('sftp.detailsTitle'),
        msg,
        t('sftp.download'),
        t('sftp.close')
      );
      if (!ok) return;
      let target;
      try {
        target = await dialogSave(entry.name);
      } catch (err) {
        toast(errMsg(err), 'error');
        return;
      }
      if (!target) return;
      await invoke('sftp_download', {
        sessionId: sid,
        remotePath: stat.path || entry.path,
        uri: target,
      });
      toast(t('sftp.downloaded'), 'success');
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  async function newRemoteFile() {
    if (!activeSessionId()) return;
    const name = await modalPrompt(t('sftp.newFileTitle'), '', t('sftp.create'));
    if (!name) return;
    try {
      await invoke('sftp_write', {
        sessionId: activeSessionId(),
        path: L.joinRemote(sftpPath, name),
        content: '',
      });
      await loadSftp(sftpPath);
      toast(t('sftp.fileCreated'), 'success');
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  async function newRemoteDir() {
    if (!activeSessionId()) return;
    const name = await modalPrompt(t('sftp.newFolderTitle'), '', t('sftp.create'));
    if (!name) return;
    try {
      await invoke('sftp_mkdir', {
        sessionId: activeSessionId(),
        path: L.joinRemote(sftpPath, name),
      });
      await loadSftp(sftpPath);
      toast(t('sftp.folderCreated'), 'success');
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  async function renameEntry(entry) {
    if (!activeSessionId()) return;
    const name = await modalPrompt(t('sftp.renameTitle'), entry.name, t('sftp.rename'));
    if (!name || name === entry.name) return;
    try {
      const from = entry.path || L.joinRemote(sftpPath, entry.name);
      const to = L.joinRemote(sftpPath, name);
      await invoke('sftp_rename', { sessionId: activeSessionId(), from, to });
      await loadSftp(sftpPath);
      toast(t('sftp.renamed'), 'success');
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  async function deleteEntry(entry) {
    if (!activeSessionId()) return;
    const ok = await modalConfirm(
      t('sftp.deleteTitle'),
      t('sftp.deleteMsg', { name: entry.name }),
      t('sftp.delete'),
      t('common.cancel')
    );
    if (!ok) return;
    try {
      await invoke('sftp_remove', {
        sessionId: activeSessionId(),
        path: entry.path || L.joinRemote(sftpPath, entry.name),
      });
      await loadSftp(sftpPath);
      toast(t('sftp.deleted'));
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  byId('btn-sftp-back').addEventListener('click', () => {
    showView('terminal');
    if (activeSession && activeSession.term) activeSession.term.focus();
  });
  byId('btn-sftp-refresh').addEventListener('click', () => loadSftp(sftpPath));
  byId('btn-sftp-up').addEventListener('click', () => loadSftp(L.parentPath(sftpPath)));
  byId('btn-sftp-newfile').addEventListener('click', newRemoteFile);
  byId('btn-sftp-newdir').addEventListener('click', newRemoteDir);
  byId('btn-sftp-upload').addEventListener('click', uploadFile);

  // ---------- Editor ----------

  const textarea = byId('editor-text');
  const gutter = byId('editor-gutter');
  const highlight = byId('editor-highlight');
  const editorArea = byId('editor-area');
  const editorDirtyEl = byId('editor-dirty');
  const editorStatsEl = byId('editor-stats');
  const queryInput = byId('editor-query');
  const searchBar = byId('editor-search');

  let editorPath = '';
  let editorOriginal = '';
  let editorDirty = false;
  let editorMtime = null;
  let editorOpen = false;
  let syntaxOn = true;
  let highlightRaf = 0;

  function editorSessionId() {
    return activeSession && activeSession.id ? activeSession.id : null;
  }

  async function openInEditor(path) {
    const sid = editorSessionId();
    if (!sid) return;
    try {
      const content = await invoke('sftp_read', { sessionId: sid, path });
      let mtime = null;
      try {
        const st = await invoke('sftp_stat', { sessionId: sid, path });
        if (st && st.mtime != null) mtime = st.mtime;
      } catch (_) {
        /* mtime check is best effort on open */
      }
      editorPath = path;
      editorOriginal = content || '';
      editorDirty = false;
      editorMtime = mtime;
      editorOpen = true;
      textarea.value = editorOriginal;
      byId('editor-name').textContent = path.split('/').pop() || path;
      searchBar.classList.add('hidden');
      queryInput.value = '';
      byId('editor-count').textContent = '';
      showView('editor');
      updateEditorUI();
      textarea.scrollTop = 0;
      gutter.scrollTop = 0;
      highlight.scrollTop = 0;
      textarea.setSelectionRange(0, 0);
      syncEditorLayout();
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  function syncEditorLayout() {
    if (!editorOpen) return;
    const w = textarea.clientWidth;
    const h = textarea.clientHeight;
    if (w > 0) highlight.style.width = w + 'px';
    if (h > 0) highlight.style.height = h + 'px';
    highlight.scrollTop = textarea.scrollTop;
    highlight.scrollLeft = textarea.scrollLeft;
    gutter.scrollTop = textarea.scrollTop;
  }

  function renderHighlight() {
    if (!editorOpen) return;
    if (!syntaxOn) {
      highlight.textContent = '';
      return;
    }
    const lang = L.langFromPath(editorPath);
    const lines = textarea.value.split('\n');
    let html = '';
    for (let i = 0; i < lines.length; i++) {
      const toks = L.highlightTokens(lines[i], lang);
      for (const tok of toks) {
        html += '<span class="tok-' + tok.t + '">' + L.escapeHtml(tok.v) + '</span>';
      }
      if (i < lines.length - 1) html += '\n';
    }
    highlight.innerHTML = html;
    syncEditorLayout();
  }

  function scheduleHighlight() {
    if (document.hidden) {
      renderHighlight();
      return;
    }
    if (highlightRaf) return;
    highlightRaf = requestAnimationFrame(() => {
      highlightRaf = 0;
      renderHighlight();
      syncEditorLayout();
    });
  }

  function updateEditorUI() {
    if (!editorOpen) return;
    const stats = L.editorStats(textarea.value);
    let nums = '';
    for (let i = 1; i <= stats.lines; i++) nums += i + (i < stats.lines ? '\n' : '');
    gutter.textContent = nums;
    editorStatsEl.textContent = t('editor.stats', { lines: stats.lines, chars: stats.chars });
    editorDirtyEl.classList.toggle('hidden', !editorDirty);
    scheduleHighlight();
    syncEditorLayout();
  }

  function markChanged() {
    editorDirty = textarea.value !== editorOriginal;
    updateEditorUI();
    updateSearchCounter();
  }

  function updateSyntaxLabel() {
    const btn = byId('btn-editor-syntax');
    if (!btn) return;
    btn.textContent = syntaxOn ? t('editor.syntaxOn') : t('editor.syntaxOff');
  }

  function setSyntax(on) {
    syntaxOn = !!on;
    editorArea.classList.toggle('no-highlight', !syntaxOn);
    updateSyntaxLabel();
    renderHighlight();
    syncEditorLayout();
  }

  textarea.addEventListener('input', markChanged);
  textarea.addEventListener('scroll', syncEditorScroll);
  function syncEditorScroll() {
    gutter.scrollTop = textarea.scrollTop;
    highlight.scrollTop = textarea.scrollTop;
    highlight.scrollLeft = textarea.scrollLeft;
  }
  textarea.addEventListener('click', updateSearchCounter);
  textarea.addEventListener('keyup', updateSearchCounter);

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
    const r = L.editorIndentTab(value, s, e, settings.tabSize);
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

  async function refreshEditorMtime() {
    const sid = editorSessionId();
    if (!sid || !editorPath) return;
    try {
      const st = await invoke('sftp_stat', { sessionId: sid, path: editorPath });
      editorMtime = st && st.mtime != null ? st.mtime : editorMtime;
    } catch (_) {
      /* best effort */
    }
  }

  async function saveEditor() {
    const sid = editorSessionId();
    if (!sid || !editorPath) {
      toast(t('editor.notConnected'), 'error');
      return;
    }
    if (editorMtime != null) {
      try {
        const st = await invoke('sftp_stat', { sessionId: sid, path: editorPath });
        if (st && st.mtime != null && st.mtime !== editorMtime) {
          const ok = await modalConfirm(
            t('editor.mtimeChangedTitle'),
            t('editor.mtimeChangedMsg'),
            t('editor.overwrite'),
            t('common.cancel')
          );
          if (!ok) return;
        }
      } catch (_) {
        /* if stat fails, attempt the save */
      }
    }
    try {
      await invoke('sftp_write', { sessionId: sid, path: editorPath, content: textarea.value });
      editorOriginal = textarea.value;
      markChanged();
      await refreshEditorMtime();
      toast(t('editor.saved'), 'success');
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  async function saveEditorAs() {
    const sid = editorSessionId();
    if (!sid || !editorPath) {
      toast(t('editor.notConnected'), 'error');
      return;
    }
    const current = editorPath.split('/').pop() || '';
    const name = await modalPrompt(t('editor.saveAsTitle'), current, t('editor.save'));
    if (!name) return;
    const newPath = L.joinRemote(L.parentPath(editorPath), name);
    try {
      await invoke('sftp_write', { sessionId: sid, path: newPath, content: textarea.value });
      editorPath = newPath;
      byId('editor-name').textContent = newPath.split('/').pop() || newPath;
      editorOriginal = textarea.value;
      editorDirty = false;
      await refreshEditorMtime();
      updateEditorUI();
      updateSearchCounter();
      toast(t('editor.saved'), 'success');
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  async function gotoLine() {
    const lines = textarea.value.split('\n').length;
    const value = await modalPrompt(t('editor.gotoTitle'), String(currentLine()), t('editor.gotoLine'));
    if (!value) return;
    const n = parseInt(value, 10);
    if (!Number.isFinite(n)) return;
    const lineNo = Math.min(Math.max(1, n), lines);
    const arr = textarea.value.split('\n');
    let idx = 0;
    for (let i = 0; i < lineNo - 1; i++) idx += arr[i].length + 1;
    textarea.focus();
    textarea.setSelectionRange(idx, idx);
    const lh = parseFloat(getComputedStyle(textarea).lineHeight) || 22;
    textarea.scrollTop = Math.max(0, (lineNo - 1) * lh - textarea.clientHeight / 3);
    syncEditorScroll();
    updateSearchCounter();
  }

  function currentLine() {
    const before = textarea.value.slice(0, textarea.selectionStart);
    return before.split('\n').length;
  }

  byId('btn-editor-save').addEventListener('click', saveEditor);
  byId('btn-editor-save-as').addEventListener('click', () => {
    closeMenus();
    saveEditorAs();
  });
  byId('btn-editor-goto').addEventListener('click', () => {
    closeMenus();
    gotoLine();
  });
  byId('btn-editor-syntax').addEventListener('click', () => {
    closeMenus();
    setSyntax(!syntaxOn);
  });

  byId('btn-editor-back').addEventListener('click', async () => {
    if (editorDirty) {
      const ok = await modalConfirm(
        t('editor.unsavedTitle'),
        t('editor.unsavedMsg'),
        t('editor.discard'),
        t('common.cancel')
      );
      if (!ok) return;
    }
    searchBar.classList.add('hidden');
    editorOpen = false;
    showView('sftp');
    await loadSftp(sftpPath);
  });

  // Search

  function editorMatches() {
    const q = queryInput.value;
    if (!q) return [];
    const text = textarea.value.toLowerCase();
    const lq = q.toLowerCase();
    const out = [];
    let idx = 0;
    while (idx <= text.length - lq.length) {
      const i = text.indexOf(lq, idx);
      if (i === -1) break;
      out.push(i);
      idx = i + lq.length;
    }
    return out;
  }

  function updateSearchCounter() {
    const countEl = byId('editor-count');
    const q = queryInput.value;
    if (!q) {
      countEl.textContent = '';
      return;
    }
    const matches = editorMatches();
    if (!matches.length) {
      countEl.textContent = '0/0';
      return;
    }
    const s = textarea.selectionStart;
    const e = textarea.selectionEnd;
    let cur = matches.findIndex((m) => m === s && m + q.length === e);
    if (cur === -1) cur = matches.findIndex((m) => m >= s);
    if (cur === -1) cur = 0;
    countEl.textContent = (cur + 1) + '/' + matches.length;
  }

  function findInEditor(backwards) {
    const q = queryInput.value;
    if (!q) return;
    const matches = editorMatches();
    if (!matches.length) {
      toast(t('editor.notFound'), 'info');
      updateSearchCounter();
      return;
    }
    let idx;
    if (!backwards) {
      idx = matches.find((m) => m >= textarea.selectionEnd);
      if (idx === undefined) idx = matches[0];
    } else {
      const before = matches.filter((m) => m < textarea.selectionStart);
      idx = before.length ? before[before.length - 1] : matches[matches.length - 1];
    }
    textarea.focus();
    textarea.setSelectionRange(idx, idx + q.length);
    const line = textarea.value.slice(0, idx).split('\n').length - 1;
    const lh = parseFloat(getComputedStyle(textarea).lineHeight) || 22;
    textarea.scrollTop = Math.max(0, line * lh - textarea.clientHeight / 3);
    syncEditorScroll();
    updateSearchCounter();
  }

  byId('btn-editor-search').addEventListener('click', () => {
    const open = searchBar.classList.contains('hidden');
    searchBar.classList.toggle('hidden', !open);
    if (open) {
      queryInput.focus();
      updateSearchCounter();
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
  queryInput.addEventListener('input', updateSearchCounter);
  queryInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      findInEditor(e.shiftKey);
    } else if (e.key === 'Escape') {
      searchBar.classList.add('hidden');
      textarea.focus();
    }
  });

  // ---------- Init ----------

  applySettings();
  applyTranslations();
  applyKeybarState();
  setSyntax(syntaxOn);
  showView('profiles');
  loadProfiles();
})();
