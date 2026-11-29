// List tool Windows 桌面版
const { app, BrowserWindow, Tray, Menu, ipcMain, dialog, shell, nativeImage, net } = require('electron');
const path = require('path');
const http = require('http');
const fs = require('fs');
const { spawn } = require('child_process');

// 中文产品名会让 Electron 把用户数据放到 AppData 根目录，这里固定到独立文件夹
app.setPath('userData', path.join(app.getPath('appData'), 'QingdanTool'));
const APP_ID = 'com.qingdan.app';
app.setAppUserModelId(APP_ID); // Windows 通知需要；配合开始菜单快捷方式，通知里显示“List tool”而不是这串 ID
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const settingsFile = () => path.join(app.getPath('userData'), 'desktop-settings.json');
function loadSettings() {
  const def = { closeToTray: true, vaultDir: path.join(app.getPath('documents'), 'List tool') };
  try { return { ...def, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; }
  catch { return def; }
}
let settings;
let win, tray, quitting = false;

function createWindow() {
  win = new BrowserWindow({
    width: 1180, height: 780, minWidth: 380, minHeight: 500,
    title: 'List tool',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    backgroundColor: '#f7f3ea',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, spellcheck: false },
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i'))) win.webContents.toggleDevTools();
    if (input.type === 'keyDown' && input.key === 'F5') win.reload();
  });
  win.on('close', e => {
    if (!quitting && settings.closeToTray) { e.preventDefault(); win.hide(); }
  });
}

function show() { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }

function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'build', 'tray.png')));
  tray.setToolTip('List tool');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开 List tool', click: show },
    { type: 'separator' },
    { label: '退出', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', show);
}

ipcMain.handle('get-settings', () => ({ ...settings }));
ipcMain.handle('set-settings', (e, patch) => {
  settings = { ...settings, ...patch };
  fs.writeFileSync(settingsFile(), JSON.stringify(settings));
  return { ...settings };
});
ipcMain.handle('save-file', async (e, name, content) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), name) });
  if (r.canceled || !r.filePath) return '已取消';
  fs.writeFileSync(r.filePath, content, 'utf8');
  return '已保存到 ' + r.filePath;
});
ipcMain.on('show', show);
ipcMain.handle('open-external', async (e, url) => {
  if (!/^https?:\/\//i.test(url)) return;
  if (process.env.QD_TEST_FOLLOW) { try { await net.fetch(url); } catch { /* 测试用：模拟浏览器访问 */ } return; }
  shell.openExternal(url);
});

// —— 本地数据文件夹（类似 Obsidian 的库）——
function vaultPath(name = '') {
  const dir = settings.vaultDir;
  const p = path.resolve(dir, name);
  if (!p.startsWith(path.resolve(dir))) throw new Error('非法路径');
  return p;
}
// 数据文件被外部（AI、命令行工具、同步盘）修改时通知界面合并
let vaultWatcher = null, vaultTimer = null;
function watchVault() {
  try { vaultWatcher?.close(); } catch { /* ignore */ }
  vaultWatcher = null;
  try {
    fs.mkdirSync(settings.vaultDir, { recursive: true });
    vaultWatcher = fs.watch(settings.vaultDir, (ev, name) => {
      if (name && name !== '清单数据.json') return;
      clearTimeout(vaultTimer);
      vaultTimer = setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.send('vault-changed'); }, 400);
    });
    vaultWatcher.on('error', () => {});
  } catch { /* 文件夹不可用时不监听 */ }
}

ipcMain.handle('vault', async (e, op, a, b) => {
  switch (op) {
    case 'info': return { dir: settings.vaultDir };
    case 'write': {
      const p = vaultPath(a);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p + '.tmp', b, 'utf8');
      fs.renameSync(p + '.tmp', p);
      return true;
    }
    case 'read': { try { return fs.readFileSync(vaultPath(a), 'utf8'); } catch { return null; } }
    case 'list': { try { return fs.readdirSync(vaultPath(a || '')); } catch { return []; } }
    case 'remove': { try { fs.unlinkSync(vaultPath(a)); } catch { /* ignore */ } return true; }
    case 'open': { const d = vaultPath(a || ''); fs.mkdirSync(d, { recursive: true }); return shell.openPath(d); }
    case 'choose': {
      const r = await dialog.showOpenDialog(win, { title: '选择数据文件夹', defaultPath: settings.vaultDir, properties: ['openDirectory', 'createDirectory'] });
      if (r.canceled || !r.filePaths[0]) return null;
      settings.vaultDir = r.filePaths[0];
      fs.writeFileSync(settingsFile(), JSON.stringify(settings));
      watchVault();
      return settings.vaultDir;
    }
  }
});

// 开始菜单快捷方式：Windows 靠它把通知显示成“List tool”+ 图标（便携版也适用）
function ensureShortcut() {
  if (process.platform !== 'win32') return;
  try {
    const target = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
    const lnk = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'List tool.lnk');
    // 旧版本（中文名）留下的快捷方式，删掉避免重复
    try { fs.unlinkSync(path.join(path.dirname(lnk), '清单工具.lnk')); } catch { /* 不存在 */ }
    let cur = null;
    try { cur = shell.readShortcutLink(lnk); } catch { /* 不存在 */ }
    if (cur && cur.target === target && cur.appUserModelId === APP_ID) return;
    shell.writeShortcutLink(lnk, cur ? 'replace' : 'create', { target, appUserModelId: APP_ID, icon: target, iconIndex: 0, description: 'List tool' });
  } catch (err) { console.warn('shortcut', err); }
}

// ---------- 应用内更新 ----------
// 安装版：下载新的安装包，静默安装后自动重新打开；便携版：把新版下载到旧版旁边，然后打开新版
function installKind() {
  if (process.env.QD_TEST_UPDATE_KIND) return process.env.QD_TEST_UPDATE_KIND; // 仅用于测试
  if (process.platform !== 'win32') return 'none';
  if (process.env.PORTABLE_EXECUTABLE_FILE) return 'portable';
  if (!app.isPackaged) return 'none';
  return 'setup';
}
ipcMain.handle('update-kind', () => installKind());
let updateAbort = null;
ipcMain.handle('update-download', async (e, url, name) => {
  const kind = installKind();
  const safe = String(name).replace(/[^\w.\-]/g, '_');
  let dir = kind === 'portable' ? path.dirname(process.env.PORTABLE_EXECUTABLE_FILE) : path.join(app.getPath('temp'), 'ListTool-update');
  try { fs.mkdirSync(dir, { recursive: true }); fs.accessSync(dir, fs.constants.W_OK); } catch { dir = app.getPath('downloads'); }
  const file = path.join(dir, safe), part = file + '.part';
  updateAbort = new AbortController();
  const res = await net.fetch(url, { signal: updateAbort.signal, headers: { 'User-Agent': 'ListTool-Updater' } });
  if (!res.ok) throw new Error(`下载失败（HTTP ${res.status}）`);
  const total = Number(res.headers.get('content-length')) || 0;
  const out = fs.createWriteStream(part);
  let loaded = 0, last = 0;
  try {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!out.write(Buffer.from(value))) await new Promise(r => out.once('drain', r));
      loaded += value.length;
      const now = Date.now();
      if (now - last > 150) { last = now; e.sender.send('update-progress', { loaded, total }); }
    }
  } finally {
    await new Promise(r => out.end(r));
    updateAbort = null;
  }
  if (total && loaded !== total) { try { fs.unlinkSync(part); } catch { /* ignore */ } throw new Error('下载不完整，请重试'); }
  try { fs.unlinkSync(file); } catch { /* 不存在 */ }
  fs.renameSync(part, file);
  e.sender.send('update-progress', { loaded, total: total || loaded });
  return { path: file, kind };
});
ipcMain.handle('update-cancel', () => { updateAbort?.abort(); });
ipcMain.handle('update-install', (e, file) => {
  const kind = installKind();
  if (!fs.existsSync(file)) throw new Error('安装包不存在，请重新下载');
  const args = kind === 'setup' ? ['/S'] : [];
  spawn(file, args, { detached: true, stdio: 'ignore', cwd: path.dirname(file) }).unref();
  quitting = true;
  setTimeout(() => app.quit(), 300);
  return true;
});
ipcMain.handle('update-show', (e, file) => { shell.showItemInFolder(file); });

// OneDrive 授权回调：临时监听 127.0.0.1 上的随机端口，浏览器授权后跳回这里
const oauthServers = new Map();
ipcMain.handle('oauth-start', () => new Promise((resolve, reject) => {
  let done;
  const result = new Promise(r => { done = r; });
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://localhost');
    if (!u.searchParams.has('code') && !u.searchParams.has('error')) { res.writeHead(404); return res.end(); }
    const ok = u.searchParams.has('code');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><meta charset="utf-8"><title>List tool</title><body style="font-family:system-ui,'Microsoft YaHei';display:grid;place-items:center;height:90vh;color:#333"><div style="text-align:center"><h2>${ok ? '授权完成' : '授权未完成'}</h2><p>${ok ? '可以关闭这个页面，回到 List tool 了。' : '请回到 List tool 重试。'}</p></div></body>`);
    done(Object.fromEntries(u.searchParams));
    show();
    setTimeout(() => srv.close(), 1000);
  });
  srv.on('error', reject);
  srv.listen(0, '127.0.0.1', () => {
    const port = srv.address().port;
    oauthServers.set(port, { srv, result });
    resolve({ port });
  });
}));
ipcMain.handle('oauth-wait', async (e, port, timeoutMs) => {
  const s = oauthServers.get(port);
  if (!s) throw new Error('授权会话不存在');
  const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('授权超时，请重试')), timeoutMs || 300000));
  try { return await Promise.race([s.result, timeout]); }
  finally { oauthServers.delete(port); try { s.srv.close(); } catch { /* ignore */ } }
});

// 跨域请求（WebDAV / OneDrive）走主进程网络栈：不受 CORS 限制，并使用系统代理
ipcMain.handle('http', async (e, { method, url, headers, body }) => {
  if (!/^https?:\/\//i.test(url)) throw new Error('只支持 http/https 地址');
  const res = await net.fetch(url, { method, headers, body, redirect: 'follow', cache: 'no-store' });
  const h = {};
  res.headers.forEach((v, k) => { h[k.toLowerCase()] = v; });
  return { status: res.status, headers: h, text: await res.text() };
});

app.on('second-instance', show);
app.whenReady().then(() => {
  settings = loadSettings();
  ensureShortcut();
  createWindow();
  createTray();
  watchVault();
});
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
