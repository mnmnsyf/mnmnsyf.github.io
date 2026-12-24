// 任务板桌面小组件（Windows）· 外壳 v1.11.0
// 这个文件是“外壳”：读任务数据、记住你的勾选和随手记、开窗口。
// 从 v1.11.0 起外壳也会自己更新：启动器（../main.js）只用带正确签名的新外壳，不行就退回。
// 从 v1.10.0 起，任务数据从你的私有仓库 mnmnsyf/task-board-data 里的 tasks.json 读
// （Claude 和 Gemini 都改这一份）。需要在右键菜单「设置 GitHub 钥匙」里放一个只读钥匙；
// 没放钥匙时，还像以前一样从 Claude 任务板页面读。
// 界面（ui/ 里的文件）每次打开会去 GitHub 看有没有新版，有就自动换上，不用再下载。
const { app, BrowserWindow, ipcMain, shell, Menu, Tray, nativeImage, screen, powerMonitor, net, nativeTheme, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');

const SHELL_VERSION = 10;
const SHELL_NAME = 'v1.12.0';
const TB = global.TB || null;            // the loader (../main.js); missing only when run on its own
const APP = TB ? TB.appDir : path.join(__dirname, '..');
// New shells come from your own repo, same branch as the UI. The loader checks their signature.
const SHELL_API = process.env.TB_SHELL_URL || 'https://api.github.com/repos/mnmnsyf/mnmnsyf.github.io/contents/task-board-widget/shell/';
const vname = n => 'v1.' + n + '.0';
// Read the UI through GitHub's API first: raw.githubusercontent.com can serve an old copy for a few minutes after a push.
const UI_API = 'https://api.github.com/repos/mnmnsyf/mnmnsyf.github.io/contents/task-board-widget/ui/';
const UI_REF = 'claude/project-thread-w46vcq';
const BOARD_URL = process.env.TB_BOARD_URL || 'https://claude.ai/artifact/DiGa6DZQGD9TnVzfibGCyj';
const UI_REMOTE = process.env.TB_UI_URL || 'https://raw.githubusercontent.com/mnmnsyf/mnmnsyf.github.io/refs/heads/claude/project-thread-w46vcq/task-board-widget/ui/';
// A newer UI may move itself; only these places are trusted.
const UI_HOSTS = [/^https:\/\/raw\.githubusercontent\.com\/mnmnsyf\//, /^https:\/\/cdn\.jsdelivr\.net\/gh\/mnmnsyf\//];
const PARTITION = 'persist:taskboard';
const SIGNIN_HOSTS = ['claude.ai', 'anthropic.com', 'accounts.google.com', 'appleid.apple.com'];
const REFRESH_MS = 30 * 60 * 1000;
// The shared task data: tasks.json on the default branch of your private repo.
const DATA_URL = process.env.TB_DATA_URL || 'https://api.github.com/repos/mnmnsyf/task-board-data/contents/tasks.json';
const DATA_REFRESH_MS = +process.env.TB_DATA_REFRESH_MS || 5 * 60 * 1000;
const TOKEN_PAGE = 'https://github.com/settings/personal-access-tokens/new';
const UI_CHECK_MS = 60 * 60 * 1000;
const BASE_W = 404;

if (!app.requestSingleInstanceLock()) { app.quit(); }

// Look like a normal Chrome browser to sign-in pages.
app.userAgentFallback = app.userAgentFallback
  .replace(/\s?Electron\/\S+/, '')
  .replace(/\s?task-board-widget\/\S+/, '');

const file = name => path.join(app.getPath('userData'), name);
function readJSON(p, dflt) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return dflt; } }
function writeJSON(p, v) { try { fs.writeFileSync(p + '.tmp', JSON.stringify(v)); fs.renameSync(p + '.tmp', p); } catch (e) { try { fs.writeFileSync(p, JSON.stringify(v)); } catch (e2) {} } }

let settings = readJSON(file('settings.json'), {});
const saveSettings = () => writeJSON(file('settings.json'), settings);
let cache = readJSON(file('board-cache.json'), null); // { data, fetchedAt }
let status = cache ? 'ok' : 'loading';               // ok | loading | login | error
// Your ticks, quick notes and view choices. Kept only on this computer.
let store = readJSON(file('store.json'), {});
const saveStore = () => writeJSON(file('store.json'), store);

let widget = null, board = null, loader = null, tray = null, loginShown = false;

// ---------- the UI files: bundled copy, or a newer one from GitHub ----------
const BUNDLED_UI = path.join(APP, 'ui');
const LOCAL_UI = () => file('ui');
function manifestOf(dir) { return readJSON(path.join(dir, 'manifest.json'), null); }
function usable(m) { return m && typeof m.version === 'number' && (m.minShell || 0) <= SHELL_VERSION && m.version !== settings.badUi; }
function uiDir() {
  const a = manifestOf(LOCAL_UI()), b = manifestOf(BUNDLED_UI);
  if (usable(a) && (!usable(b) || a.version >= b.version)) return LOCAL_UI();
  return BUNDLED_UI;
}
const uiVersion = () => (manifestOf(uiDir()) || {}).version || 0;
const uiFile = name => path.join(uiDir(), name);

async function getText(url, headers) {
  const r = await net.fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store', headers: headers || {} });
  if (!r.ok) throw new Error(url + ' ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > 3 * 1024 * 1024) throw new Error('too big');
  return buf;
}

// For the default home, ask GitHub's API (always fresh); fall back to the raw link.
async function getUi(base, name) {
  if (base === UI_REMOTE && !process.env.TB_UI_URL) {
    try { return await getText(UI_API + name + '?ref=' + encodeURIComponent(UI_REF), { Accept: 'application/vnd.github.raw' }); } catch (e) {}
  }
  return getText(base + name);
}

let checking = false;
async function checkUi(manual) {
  if (checking) return;
  checking = true;
  try {
    let base = settings.uiRemote && UI_HOSTS.some(rx => rx.test(settings.uiRemote)) ? settings.uiRemote : UI_REMOTE;
    let m = JSON.parse((await getUi(base, 'manifest.json')).toString('utf8'));
    // The UI can point to a new home, e.g. if the branch is renamed.
    if (m.moveTo && UI_HOSTS.some(rx => rx.test(m.moveTo)) && m.moveTo !== base) {
      base = m.moveTo; settings.uiRemote = base; saveSettings();
      m = JSON.parse((await getUi(base, 'manifest.json')).toString('utf8'));
    }
    if (!usable(m) || m.version <= uiVersion()) return;
    const files = (m.files || []).filter(n => /^[a-z0-9_-]+\.(html|css|js|json|png|svg)$/i.test(n));
    if (!files.includes('widget.html') || !files.includes('widget.js')) return;
    const tmp = file('ui-new');
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp, { recursive: true });
    for (const n of files) fs.writeFileSync(path.join(tmp, n), await getUi(base, n));
    fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify(m));
    const old = file('ui-old');
    fs.rmSync(old, { recursive: true, force: true });
    if (fs.existsSync(LOCAL_UI())) fs.renameSync(LOCAL_UI(), old);
    fs.renameSync(tmp, LOCAL_UI());
    fs.rmSync(old, { recursive: true, force: true });
    reloadUi();
    note('已更新到 ' + vname(m.version) + (m.note ? '：' + m.note : ''));
  } catch (e) {
    if (manual) note('暂时连不上 GitHub，稍后再试');
  } finally { checking = false; }
}

// ---------- a newer shell (this file and its helpers) ----------
let checkingShell = false;
async function checkShell(manual) {
  if (!TB || checkingShell) return;
  checkingShell = true;
  try {
    const ref = '?ref=' + encodeURIComponent(UI_REF);
    const raw = await getText(SHELL_API + 'manifest.json' + ref, { Accept: 'application/vnd.github.raw' });
    const m = JSON.parse(raw.toString('utf8'));
    const p = JSON.parse(m.payload);
    if (typeof p.version !== 'number' || p.version <= TB.coreVersion || TB.bad().includes(p.version) || (p.minLoader || 0) > TB.loaderVersion) return;
    const names = Object.keys(p.files || {});
    if (!names.includes('core.js') || names.some(n => !/^[a-z0-9_-]+\.(js|html|json|css)$/i.test(n) || n === 'manifest.json')) return;
    const dir = file('core-new');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    for (const n of names) fs.writeFileSync(path.join(dir, n), await getText(SHELL_API + n + ref, { Accept: 'application/vnd.github.raw' }));
    fs.writeFileSync(path.join(dir, 'manifest.json'), raw);
    // The loader checks the signature and every file, then restarts the widget on the new shell.
    if (!TB.install(dir) && manual) note('新外壳没通过检查，先用现在这版');
  } catch (e) {
    if (manual) note('暂时连不上 GitHub，稍后再试');
  } finally { checkingShell = false; }
}

// If a new UI never says "ready", go back to the copy that came with the widget.
let readyTimer = null;
function watchReady() {
  clearTimeout(readyTimer);
  if (uiDir() === BUNDLED_UI) return;
  const v = uiVersion();
  readyTimer = setTimeout(() => { settings.badUi = v; saveSettings(); reloadUi(); }, 20000);
}
function reloadUi() {
  if (widget) { widget.loadFile(uiFile('widget.html')); watchReady(); }
  if (board) board.loadFile(uiFile('board.html'));
}

let toast = '';
function note(t) { toast = t; pushState(); setTimeout(() => { if (toast === t) { toast = ''; pushState(); } }, 8000); }

// ---------- GitHub read-only key, kept encrypted on this computer ----------
const TOKEN_FILE = () => file('github-key.bin');
function getToken() {
  try {
    const buf = fs.readFileSync(TOKEN_FILE());
    if (buf.slice(0, 6).toString() === 'plain:') return buf.slice(6).toString('utf8').trim();
    return safeStorage.decryptString(buf).trim();
  } catch (e) { return ''; }
}
function saveToken(t) {
  const p = TOKEN_FILE();
  if (!t) { try { fs.rmSync(p, { force: true }); } catch (e) {} return; }
  const data = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(t) : Buffer.from('plain:' + t, 'utf8');
  fs.writeFileSync(p, data);
}
const useGitHub = () => !!getToken();

// Ask GitHub for tasks.json. Returns { data } or { notModified } or throws an Error with .code.
let etag = settings.dataEtag || '';
async function fetchFromGitHub(token, useEtag) {
  const headers = { Accept: 'application/vnd.github.raw', Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28' };
  if (useEtag && etag && cache) headers['If-None-Match'] = etag;
  let r;
  try { r = await net.fetch(DATA_URL, { cache: 'no-store', headers }); }
  catch (e) { const err = new Error('offline'); err.code = 'offline'; throw err; }
  if (r.status === 304) return { notModified: true };
  if (!r.ok) { const err = new Error('http ' + r.status); err.code = r.status; throw err; }
  const txt = Buffer.from(await r.arrayBuffer()).toString('utf8').replace(/^\uFEFF/, '');
  let data;
  try { data = JSON.parse(txt); } catch (e) { const err = new Error('bad json'); err.code = 'json'; throw err; }
  if (!data || !Array.isArray(data.items)) { const err = new Error('bad json'); err.code = 'json'; throw err; }
  return { data, etag: r.headers.get('etag') || '' };
}
function keyProblem(code) {
  if (code === 401) return 'GitHub 钥匙不对或过期了';
  if (code === 403 || code === 404) return 'GitHub 钥匙看不到 task-board-data 仓库';
  if (code === 'json') return 'tasks.json 格式坏了，先用上一份';
  if (code === 'offline') return '';
  return '暂时读不到 GitHub，稍后再试';
}

// ---------- windows ----------
function onScreen(b) {
  return screen.getAllDisplays().some(d => {
    const a = d.workArea;
    return b.x < a.x + a.width - 60 && b.x + b.width > a.x + 60 && b.y >= a.y - 10 && b.y < a.y + a.height - 60;
  });
}
const prefs = { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true };

function keepInside(win) {
  // Pages from the UI may only open https links, and only in your normal browser.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!/^file:/.test(url)) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); } });
}

function createWidget() {
  const wa = screen.getPrimaryDisplay().workArea;
  const W = Math.round(BASE_W * (settings.zoom || 1));
  let pos = settings.pos;
  if (!pos || !onScreen({ ...pos, width: W, height: 200 })) pos = { x: wa.x + wa.width - W - 24, y: wa.y + 24 };
  widget = new BrowserWindow({
    x: pos.x, y: pos.y, width: W, height: 560,
    frame: false, transparent: true, resizable: false, hasShadow: false,
    skipTaskbar: true, alwaysOnTop: !!settings.pinned, maximizable: false, fullscreenable: false,
    title: '任务板', icon: path.join(APP, 'icon-large.png'), backgroundColor: '#00000000',
    webPreferences: prefs
  });
  widget.setOpacity(typeof settings.opacity === 'number' ? settings.opacity : 1);
  keepInside(widget);
  widget.loadFile(uiFile('widget.html'));
  watchReady();
  widget.on('moved', () => { const b = widget.getBounds(); settings.pos = { x: b.x, y: b.y }; saveSettings(); });
  widget.on('closed', () => { widget = null; });
  widget.on('system-context-menu', e => { e.preventDefault(); buildMenu().popup({ window: widget }); });
}

function openBoard() {
  if (board) { board.show(); board.focus(); return; }
  const wa = screen.getPrimaryDisplay().workArea;
  let b = settings.boardBounds;
  if (!b || !onScreen(b)) { const w = Math.min(980, wa.width - 80), h = Math.min(820, wa.height - 80); b = { x: wa.x + Math.round((wa.width - w) / 2), y: wa.y + Math.round((wa.height - h) / 2), width: w, height: h }; }
  board = new BrowserWindow({
    ...b, minWidth: 420, minHeight: 360,
    frame: false, transparent: false, resizable: true, maximizable: true,
    title: '任务板', icon: path.join(APP, 'icon-large.png'),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#14161c' : '#f6f7f9', show: false,
    webPreferences: prefs
  });
  keepInside(board);
  board.loadFile(uiFile('board.html'));
  board.once('ready-to-show', () => board.show());
  const save = () => { if (board && !board.isMaximized()) { settings.boardBounds = board.getBounds(); saveSettings(); } };
  board.on('moved', save); board.on('resized', save);
  board.on('closed', () => { board = null; });
}

function pushState() {
  const s = {
    status, data: cache && cache.data, fetchedAt: cache && cache.fetchedAt,
    zoom: settings.zoom || 1, store, toast,
    shell: SHELL_VERSION, ui: uiVersion()
  };
  if (widget) widget.webContents.send('state', { ...s, win: 'widget' });
  if (board) board.webContents.send('state', { ...s, win: 'board', maximized: board.isMaximized() });
}

// ---------- reading the board data (needs your Claude sign-in) ----------
const READ_DATA = `(() => { const e = document.getElementById('data'); return e ? e.textContent : null; })()`;
const LOOKS_SIGNED_OUT = `(() => /sign in|log in|登录/i.test(document.body ? document.body.innerText.slice(0, 2000) : '') && !document.querySelector('iframe'))()`;

function createLoader() {
  loader = new BrowserWindow({
    show: false, width: 480, height: 720, title: '登录 Claude（登录好会自动关掉）',
    autoHideMenuBar: true, icon: path.join(APP, 'icon-large.png'),
    webPreferences: { partition: PARTITION, contextIsolation: true, nodeIntegration: false }
  });
  loader.webContents.setWindowOpenHandler(({ url }) => {
    let host = ''; try { host = new URL(url).hostname; } catch (e) {}
    if (/^https:\/\//.test(url) && SIGNIN_HOSTS.some(h => host === h || host.endsWith('.' + h))) {
      return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 680, autoHideMenuBar: true } };
    }
    return { action: 'deny' };
  });
  loader.webContents.on('did-navigate', (_e, url) => {
    if (loginShown && /^https:\/\/claude\.ai\/(new|recents|chats?|project)?(\?|$)/.test(url)) loader.loadURL(BOARD_URL);
  });
  loader.on('close', e => { if (!app.isQuitting) { e.preventDefault(); loader.hide(); loginShown = false; } });
}

async function findData() {
  if (!loader) return null;
  for (const f of loader.webContents.mainFrame.framesInSubtree) {
    try { const txt = await f.executeJavaScript(READ_DATA); if (txt) return JSON.parse(txt); } catch (e) {}
  }
  return null;
}
function storeData(data) {
  cache = { data, fetchedAt: Date.now() };
  writeJSON(file('board-cache.json'), cache);
  status = 'ok';
}

async function refreshFromGitHub(manual) {
  if (!cache) { status = 'loading'; pushState(); }
  try {
    const res = await fetchFromGitHub(getToken(), !manual);
    if (res.notModified) { cache.fetchedAt = Date.now(); writeJSON(file('board-cache.json'), cache); status = 'ok'; }
    else { storeData(res.data); etag = res.etag; settings.dataEtag = etag; settings.dataSource = 'github'; saveSettings(); }
  } catch (e) {
    const msg = keyProblem(e.code);
    status = cache ? 'ok' : 'error';
    if (msg) note(msg + (e.code === 401 || e.code === 403 || e.code === 404 ? '，右键选「设置 GitHub 钥匙」' : ''));
  }
}

let refreshing = false;
async function refresh(manual) {
  if (refreshing) return;
  if (useGitHub()) {
    refreshing = true;
    try { await refreshFromGitHub(manual); } finally { refreshing = false; pushState(); }
    return;
  }
  if (!loader || loginShown) return;
  refreshing = true;
  if (!cache) { status = 'loading'; pushState(); }
  try {
    await loader.loadURL(BOARD_URL).catch(() => {});
    let data = null;
    for (let i = 0; i < 40 && !data; i++) {
      await new Promise(r => setTimeout(r, 500));
      data = await findData();
      if (!data && i % 6 === 5) {
        let out = /\/login/.test(loader.webContents.getURL());
        if (!out) { try { out = await loader.webContents.executeJavaScript(LOOKS_SIGNED_OUT); } catch (e) {} }
        if (out) break;
      }
    }
    if (data) storeData(data);
    else {
      let signedOut = /\/login/.test(loader.webContents.getURL());
      if (!signedOut) { try { signedOut = await loader.webContents.executeJavaScript(LOOKS_SIGNED_OUT); } catch (e) {} }
      status = signedOut ? 'login' : 'error';
      if (signedOut && !cache) showLogin();
    }
  } finally { refreshing = false; pushState(); }
}

function showLogin() {
  if (!loader) return;
  loginShown = true;
  loader.loadURL(BOARD_URL);
  loader.show(); loader.focus();
  const poll = setInterval(async () => {
    if (!loginShown) return clearInterval(poll);
    if (/\/artifact\//.test(loader.webContents.getURL())) {
      const data = await findData();
      if (data) { storeData(data); loginShown = false; loader.hide(); clearInterval(poll); pushState(); }
    }
  }, 1500);
}

// ---------- the small window where you paste the GitHub key ----------
let keyWin = null;
function openKeyWindow() {
  if (keyWin) { keyWin.show(); keyWin.focus(); return; }
  keyWin = new BrowserWindow({
    width: 520, height: 470, resizable: false, minimizable: false, maximizable: false,
    title: '设置 GitHub 钥匙', autoHideMenuBar: true, icon: path.join(APP, 'icon-large.png'),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#14161c' : '#f6f7f9',
    webPreferences: { preload: path.join(__dirname, 'key-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  keepInside(keyWin);
  keyWin.loadFile(path.join(__dirname, 'key.html'));
  keyWin.on('closed', () => { keyWin = null; });
}
const fromKeyWin = e => keyWin && e.sender === keyWin.webContents;
ipcMain.handle('key-state', e => fromKeyWin(e) ? { has: useGitHub() } : null);
ipcMain.on('key-open-page', e => { if (fromKeyWin(e)) shell.openExternal(TOKEN_PAGE); });
ipcMain.handle('key-save', async (e, t) => {
  if (!fromKeyWin(e)) return { ok: false };
  t = String(t || '').trim();
  if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(t)) return { ok: false, msg: '这串看起来不像 GitHub 钥匙。它应该以 github_pat_ 开头，整串复制过来。' };
  try {
    const res = await fetchFromGitHub(t, false);
    saveToken(t);
    storeData(res.data); etag = res.etag; settings.dataEtag = etag; settings.dataSource = 'github'; saveSettings();
    pushState();
    return { ok: true, msg: '好了！读到 ' + res.data.items.length + ' 件事。以后小组件就从 GitHub 读任务了。' };
  } catch (err) {
    const why = err.code === 401 ? '钥匙不对或已经过期。重新生成一个再试。'
      : (err.code === 403 || err.code === 404) ? '钥匙看不到 task-board-data 仓库。生成时要在 Repository access 里选这个仓库，Contents 设成 Read-only。'
      : err.code === 'json' ? '钥匙是好的，但仓库里的 tasks.json 格式坏了。先保存不了，等修好再试。'
      : '连不上 GitHub，检查一下网络再试。';
    return { ok: false, msg: why };
  }
});
ipcMain.handle('key-remove', e => {
  if (!fromKeyWin(e)) return { ok: false };
  saveToken(''); settings.dataSource = 'claude'; delete settings.dataEtag; etag = ''; saveSettings();
  refresh(true);
  return { ok: true, msg: '已删除。小组件改回从 Claude 任务板页面读。' };
});

// ---------- menu (right-click the widget, or the tray icon) ----------
function loginItemArgs() { return process.defaultApp ? { path: process.execPath, args: [path.resolve(app.getAppPath())] } : {}; }
function buildMenu() {
  const op = typeof settings.opacity === 'number' ? settings.opacity : 1;
  const zoom = settings.zoom || 1;
  const atLogin = app.getLoginItemSettings(loginItemArgs()).openAtLogin;
  return Menu.buildFromTemplate([
    { label: '立刻刷新', click: () => refresh(true) },
    { label: '打开完整任务板', click: () => openBoard() },
    { type: 'separator' },
    { label: '总在最前面', type: 'checkbox', checked: !!settings.pinned, click: m => { settings.pinned = m.checked; saveSettings(); if (widget) widget.setAlwaysOnTop(m.checked, 'floating'); } },
    { label: '透明度', submenu: [1, 0.9, 0.8, 0.7, 0.6].map(v => ({ label: Math.round(v * 100) + '%', type: 'radio', checked: Math.abs(op - v) < 0.01, click: () => { settings.opacity = v; saveSettings(); if (widget) widget.setOpacity(v); } })) },
    { label: '大小', submenu: [[0.85, '小'], [1, '中'], [1.15, '大']].map(([v, n]) => ({ label: n, type: 'radio', checked: Math.abs(zoom - v) < 0.01, click: () => { settings.zoom = v; saveSettings(); pushState(); } })) },
    { label: '惊喜特效', type: 'checkbox', checked: !store.fxOff, click: m => { if (m.checked) delete store.fxOff; else store.fxOff = true; saveStore(); pushState(); } },
    { label: '开机自动打开', type: 'checkbox', checked: atLogin, click: m => app.setLoginItemSettings({ ...loginItemArgs(), openAtLogin: m.checked }) },
    { type: 'separator' },
    { label: '检查更新', click: () => { delete settings.badUi; saveSettings(); checkUi(true); checkShell(true); } },
    { label: '界面 ' + vname(uiVersion()) + ' · 外壳 ' + SHELL_NAME, enabled: false },
    ...(TB && TB.canRollback() ? [{ label: '退回上一版外壳', click: () => TB.rollback() }] : []),
    { type: 'separator' },
    { label: '设置 GitHub 钥匙…', click: () => openKeyWindow() },
    { label: useGitHub() ? '数据来源：GitHub 仓库' : '数据来源：Claude 任务板页面', enabled: false },
    ...(useGitHub() ? [] : [{ label: '重新登录 Claude', click: () => showLogin() }]),
    { type: 'separator' },
    { label: '退出小组件', click: () => { app.isQuitting = true; app.quit(); } }
  ]);
}

// ---------- what the UI pages may ask for ----------
const fromUi = e => [widget, board].some(w => w && w.webContents === e.sender);
ipcMain.on('ready', e => { if (widget && e.sender === widget.webContents) { clearTimeout(readyTimer); if (TB) TB.healthy(); } pushState(); });
ipcMain.on('open', (e, url) => { if (fromUi(e) && typeof url === 'string' && /^https:\/\//.test(url)) shell.openExternal(url); });
ipcMain.on('login', () => { if (useGitHub()) openKeyWindow(); else showLogin(); });
ipcMain.on('refresh', () => refresh(true));
ipcMain.on('menu', e => { const w = BrowserWindow.fromWebContents(e.sender); if (w) buildMenu().popup({ window: w }); });
ipcMain.on('open-board', () => openBoard());
ipcMain.on('close', e => { const w = BrowserWindow.fromWebContents(e.sender); if (w && w === board) w.close(); });
ipcMain.on('minimize', e => { const w = BrowserWindow.fromWebContents(e.sender); if (w && w === board) w.minimize(); });
ipcMain.on('maximize', e => { const w = BrowserWindow.fromWebContents(e.sender); if (w && w === board) { w.isMaximized() ? w.unmaximize() : w.maximize(); pushState(); } });
ipcMain.on('set', (e, key, value) => {
  if (!fromUi(e) || typeof key !== 'string' || !/^[\w.-]{1,40}$/.test(key)) return;
  const s = JSON.stringify(value === undefined ? null : value);
  if (s.length > 500000) return;
  if (value === undefined || value === null) delete store[key]; else store[key] = JSON.parse(s);
  saveStore(); pushState();
});
ipcMain.on('fit', (e, h) => {
  if (!widget || e.sender !== widget.webContents) return;
  const b = widget.getBounds();
  const width = Math.round(BASE_W * (settings.zoom || 1));
  // Never taller than the screen: move up if needed, and the UI scrolls what is left.
  const wa = screen.getDisplayMatching(b).workArea;
  let height = Math.max(120, Math.min(Math.round(h), wa.height));
  let y = b.y;
  if (y + height > wa.y + wa.height) y = Math.max(wa.y, wa.y + wa.height - height);
  if (b.height !== height || b.width !== width || b.y !== y) widget.setBounds({ x: b.x, y, width, height });
});

app.on('second-instance', () => { if (widget) { widget.show(); widget.focus(); } });

app.whenReady().then(() => {
  createWidget();
  createLoader();
  tray = new Tray(nativeImage.createFromPath(path.join(APP, 'icon.png')));
  tray.setToolTip('任务板');
  tray.on('click', () => { if (widget) { widget.show(); widget.focus(); } });
  tray.on('right-click', () => tray.popUpContextMenu(buildMenu()));
  refresh(true);
  setTimeout(() => checkUi(false), 3000);
  setTimeout(() => checkShell(false), 15000);
  setInterval(() => checkShell(false), UI_CHECK_MS);
  // GitHub is cheap to ask (it answers "nothing changed" most of the time), so check it more often.
  let last = Date.now();
  setInterval(() => { const gap = useGitHub() ? DATA_REFRESH_MS : REFRESH_MS; if (Date.now() - last >= gap - 1000) { last = Date.now(); refresh(false); } }, DATA_REFRESH_MS);
  setInterval(() => checkUi(false), UI_CHECK_MS);
  powerMonitor.on('resume', () => setTimeout(() => { refresh(false); checkUi(false); checkShell(false); }, 5000));
  setInterval(pushState, 10 * 60 * 1000); // lets "today" roll over at midnight
});

app.on('before-quit', () => { app.isQuitting = true; });
app.on('window-all-closed', () => app.quit());
