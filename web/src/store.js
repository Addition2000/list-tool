// 离线优先的数据层：所有数据先存在本机 IndexedDB，再按所选方式同步（OneDrive / 坚果云 WebDAV）。
// 冲突策略：按记录的 updatedAt，最后修改者胜出。
import { openDB } from 'idb';
import { todayStr, dateStr } from './dates.js';
import * as Cloud from './cloud.js';
import { isApp } from './platform.js';

export const IS_APP_BUILD = !!import.meta.env.VITE_APP_BUILD;

let db;
const items = new Map();          // id -> 记录 {id, type, updatedAt, deleted, ...字段}
let dirty = new Set();            // 尚未上传的记录 id
let meta = { cursor: 0, setupDone: true, sync: null, fileEtag: null };
let version = 0;
const listeners = new Set();

export const syncState = { status: 'idle', lastSync: null, error: null };

export function uid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
}

// ---------- 订阅 ----------
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function getVersion() { return version; }
function emit() { version++; listeners.forEach(fn => fn()); }

// ---------- 初始化 ----------
export async function init() {
  db = await openDB('acetodo', 1, {
    upgrade(d) {
      d.createObjectStore('items', { keyPath: 'id' });
      d.createObjectStore('meta');
    },
  });
  const all = await db.getAll('items');
  all.forEach(r => items.set(r.id, r));
  const m = await db.get('meta', 'meta');
  if (m) meta = { ...meta, ...m };
  dirty = new Set((await db.get('meta', 'dirty')) || []);
  ensureDefaults();
  emit();
  if (meta.localMode) meta.setupDone = true; // 兼容旧版本
  if (syncType() !== 'none') { scheduleSync(300); startAutoSync(); }
  else syncState.status = 'local';
}

function ensureDefaults() {
  // 内置“收集箱”清单。updatedAt=1 保证服务器/云端已有的版本优先。
  if (!items.get('inbox')) {
    const r = { id: 'inbox', type: 'list', updatedAt: 1, deleted: false, title: '收集箱', builtin: true, color: null, order: 0, sortBy: 'manual', createdAt: Date.now() };
    items.set(r.id, r);
    persist([r]);
  }
}

async function persist(records) {
  if (!db) return;
  const tx = db.transaction('items', 'readwrite');
  for (const r of records) tx.store.put(r);
  await tx.done;
}
// 合并短时间内的多次写入（例如连续输入标题），避免每个字都把整份待同步列表写一遍
let metaTimer = null, metaWaiters = [];
async function writeMeta() {
  metaTimer = null;
  const waiters = metaWaiters; metaWaiters = [];
  try { if (db) { await db.put('meta', meta, 'meta'); await db.put('meta', [...dirty], 'dirty'); } }
  finally { waiters.forEach(r => r()); }
}
function saveMeta() {
  if (!db) return Promise.resolve();
  clearTimeout(metaTimer);
  metaTimer = setTimeout(writeMeta, 250);
  return new Promise(r => metaWaiters.push(r));
}
// 页面隐藏或关闭前立即写入
if (typeof document !== 'undefined') {
  const flush = () => { if (metaTimer) { clearTimeout(metaTimer); writeMeta(); } };
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  window.addEventListener('pagehide', flush);
}

// ---------- 读取 ----------
export function get(id) { const r = items.get(id); return r && !r.deleted ? r : null; }
// 按数据版本缓存：数据没变时，反复读取不再遍历全部记录（任务多时这是卡顿的主要来源之一）
const cache = new Map();
export function memo(key, fn) {
  const hit = cache.get(key);
  if (hit && hit.v === version) return hit.value;
  const value = fn();
  cache.set(key, { v: version, value });
  return value;
}
function allRaw(type) {
  const out = [];
  for (const r of items.values()) if (r.type === type && !r.deleted) out.push(r);
  return out;
}
// 返回副本，调用方可以放心排序
export const all = type => memo('all:' + type, () => allRaw(type)).slice();
export const lists = () => memo('lists', () => allRaw('list').sort((a, b) => (a.builtin ? -1 : b.builtin ? 1 : (a.order ?? 0) - (b.order ?? 0)))).slice();
export const groups = () => memo('groups', () => allRaw('group').sort((a, b) => (a.order ?? 0) - (b.order ?? 0))).slice();
export const tasks = () => all('task');

export const DEFAULT_SETTINGS = {
  smart: { myday: true, important: true, planned: true, all: true, completed: true },
  addToTop: false,
  confirmDelete: true,
  sorts: {},           // 智能列表的排序方式
  hideCompleted: {},   // 每个列表是否隐藏已完成
};
export function settings() {
  const s = get('settings');
  return { ...DEFAULT_SETTINGS, ...(s || {}), smart: { ...DEFAULT_SETTINGS.smart, ...(s?.smart || {}) } };
}
export function updateSettings(patch) {
  const cur = settings();
  put({ ...cur, ...patch, id: 'settings', type: 'setting' });
}

// ---------- 写入 ----------
function stamp(prev) { return Math.max(Date.now(), (prev?.updatedAt || 0) + 1); }

export function put(record) {
  const prev = items.get(record.id);
  const r = { ...prev, ...record, deleted: false, updatedAt: stamp(prev) };
  items.set(r.id, r);
  dirty.add(r.id);
  persist([r]); saveMeta(); emit(); scheduleSync();
  return r;
}
export function putMany(records) {
  const out = records.map(record => {
    const prev = items.get(record.id);
    const r = { ...prev, ...record, deleted: false, updatedAt: stamp(prev) };
    items.set(r.id, r); dirty.add(r.id);
    return r;
  });
  persist(out); saveMeta(); emit(); scheduleSync();
  return out;
}
export function update(id, patch) {
  const prev = items.get(id);
  if (!prev) return null;
  return put({ ...prev, ...patch });
}
export function remove(ids) {
  const arr = (Array.isArray(ids) ? ids : [ids]).map(id => items.get(id)).filter(Boolean);
  // 删除只保留墓碑，便于同步到其他设备
  const out = arr.map(prev => ({ id: prev.id, type: prev.type, deleted: true, updatedAt: stamp(prev) }));
  out.forEach(r => { items.set(r.id, r); dirty.add(r.id); });
  persist(out); saveMeta(); emit(); scheduleSync();
}

// ---------- 外部修改（AI / 命令行工具改了本地数据文件） ----------
// records: [{ id, type, updatedAt, deleted?, ... }]，比本机新的才采用；采用后标记为待同步
export function mergeExternal(records) {
  const out = [];
  for (const c of records) {
    if (!c || !c.id || !c.type || typeof c.updatedAt !== 'number') continue;
    const local = items.get(c.id);
    if (local && local.updatedAt >= c.updatedAt) continue;
    const r = c.deleted ? { id: c.id, type: c.type, deleted: true, updatedAt: c.updatedAt } : { ...c, deleted: false };
    items.set(r.id, r); dirty.add(r.id); out.push(r);
  }
  if (out.length) { persist(out); saveMeta(); emit(); scheduleSync(); }
  return out.length;
}
// 最近删除的记录（墓碑），写进数据文件，让外部工具和本机都知道它被删了
export function tombstones(maxAgeDays = 30) {
  const since = Date.now() - maxAgeDays * 86400000;
  return [...items.values()].filter(r => r.deleted && r.updatedAt > since).map(r => ({ id: r.id, type: r.type, updatedAt: r.updatedAt }));
}

// ---------- 同步方式 ----------
// meta.sync.type: 'none' 仅本机 | 'webdav' 坚果云/WebDAV | 'onedrive' OneDrive

export const ONEDRIVE_CLIENT_ID = import.meta.env.VITE_ONEDRIVE_CLIENT_ID || '';
// OneDrive 里的应用文件夹名 = 微软应用注册里的“显示名称”
export const ONEDRIVE_APP_FOLDER = import.meta.env.VITE_ONEDRIVE_APP_NAME || 'List tool';
export function syncType() { const t = meta.sync?.type; return t === 'webdav' || t === 'onedrive' ? t : 'none'; }
export function syncConfig() { return meta.sync || { type: syncType() }; }
export function isSetUp() { return true; }
export function dirtyCount() { return dirty.size; }
// 浏览器里受跨域限制，只有电脑和手机 App 能同步（测试时可用 qd.dev.forceCloud 打开）
export function providerAvailable() { return isApp || localStorage.getItem('qd.dev.forceCloud') === '1'; }
export function onedriveClientId() { return meta.sync?.onedrive?.clientId || localStorage.getItem('qd.onedriveClientId') || ONEDRIVE_CLIENT_ID; }

export async function finishSetupLocal() { meta.setupDone = true; meta.sync = { type: 'none' }; await saveMeta(); syncState.status = 'local'; emit(); }

function markAllDirty() { for (const r of items.values()) if (!(r.id === 'inbox' && r.updatedAt === 1)) dirty.add(r.id); }

async function activate(sync) {
  markAllDirty();                  // 本机已有数据合并到新的同步位置
  meta = { ...meta, sync, setupDone: true, cursor: 0, fileEtag: null };
  await saveMeta();
  syncState.status = 'idle'; syncState.error = null;
  emit();
  await sync_();
  if (syncState.status !== 'ok') throw new Error(syncState.error || '同步失败');
  startAutoSync();
}

// 断开同步：本机数据保留（wipe=true 时清空本机）
export async function disconnect({ wipe = false } = {}) {
  clearInterval(autoTimer);
  meta = { cursor: 0, auth: null, setupDone: true, sync: { type: 'none' }, fileEtag: null };
  if (wipe) { items.clear(); dirty.clear(); if (db) await db.clear('items'); }
  await saveMeta();
  ensureDefaults();
  syncState.status = 'local'; syncState.lastSync = null; syncState.error = null;
  emit();
}
export const logout = () => disconnect({ wipe: true });

// —— 坚果云 / WebDAV ——
export async function connectWebdav({ url, username, password }) {
  const cfg = { url: url.trim(), username: username.trim(), password };
  await Cloud.webdav.read(cfg, null);   // 先验证账号和地址
  await activate({ type: 'webdav', webdav: cfg });
}

// —— OneDrive ——
export function startOnedriveLogin(clientId) { return Cloud.onedriveDeviceLogin(clientId); }
export async function connectOnedrive(clientId, tokens) {
  const cfg = { clientId, ...tokens };
  const name = await Cloud.onedrive.account(cfg, null);
  await activate({ type: 'onedrive', onedrive: { ...cfg, account: name } });
}

export function syncLabel() {
  const s = syncConfig();
  switch (s.type) {
    case 'webdav': return { title: /jianguoyun/.test(s.webdav?.url) ? '坚果云' : 'WebDAV', detail: s.webdav?.username || '' };
    case 'onedrive': return { title: 'OneDrive', detail: s.onedrive?.account || '' };
    default: return { title: '仅本机', detail: '数据只保存在这台设备上' };
  }
}

// ---------- 同步引擎 ----------
let syncing = false, again = false, timer = null, autoTimer = null;

export function scheduleSync(delay) {
  const t = syncType();
  if (t === 'none') return;
  clearTimeout(timer);
  timer = setTimeout(sync, delay ?? 2500);
}

// 自动同步间隔（秒，每台设备单独设置）；0 表示只在启动、切回前台和本机修改后同步
export function syncInterval() { const v = localStorage.getItem('qd.syncInterval'); return v == null ? 60 : +v; }
export function setSyncInterval(sec) { localStorage.setItem('qd.syncInterval', String(sec)); if (syncType() !== 'none') startAutoSync(); emit(); }

function startAutoSync() {
  clearInterval(autoTimer);
  const sec = syncInterval();
  if (sec > 0) autoTimer = setInterval(() => sync(), sec * 1000);
  if (!startAutoSync.bound) {
    startAutoSync.bound = true;
    window.addEventListener('online', () => scheduleSync(300));
    window.addEventListener('focus', () => scheduleSync(300));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleSync(300); });
  }
}

export async function sync() { if (syncType() !== 'none') await sync_(); }

async function sync_() {
  if (syncing) { again = true; return; }
  syncing = true; again = false;
  syncState.status = 'syncing'; emit();
  try {
    const t = syncType();
    if (t === 'webdav' || t === 'onedrive') await syncFile(t);
    ensureDefaults();
    await saveMeta();
    syncState.status = 'ok'; syncState.lastSync = Date.now(); syncState.error = null;
  } catch (e) {
    console.warn('sync failed', e);
    syncState.error = e.message;
    if (e.status === 401 || e.auth) syncState.status = 'auth';
    else syncState.status = navigator.onLine ? 'error' : 'offline';
  } finally {
    syncing = false;
    emit();
    if (again) scheduleSync(300);
  }
}

// 把远端记录合并进本机：本机有未上传且更新的修改时保留本机
function mergeRemote(records) {
  const merged = [];
  for (const c of records) {
    const local = items.get(c.id);
    if (local && dirty.has(c.id) && local.updatedAt > c.updatedAt) continue;
    if (local && local.updatedAt >= c.updatedAt && !dirty.has(c.id)) continue;
    items.set(c.id, c); dirty.delete(c.id); merged.push(c);
  }
  return merged;
}

const TOMBSTONE_TTL = 90 * 86400000;

async function syncFile(type) {
  const p = Cloud[type];
  const cfg = meta.sync[type];
  const onToken = async t => { meta.sync[type] = { ...meta.sync[type], ...t }; await saveMeta(); };
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await p.read(cfg, meta.fileEtag, onToken);
    let etag = null, remote = null;
    if (r.status === 'ok') {
      etag = r.etag;
      let data;
      try { data = JSON.parse(r.text || '{}'); } catch { throw new Error('云端同步文件已损坏，无法解析'); }
      remote = new Map((data.items || []).map(x => [x.id, x]));
      const merged = mergeRemote([...remote.values()]);
      if (merged.length) await persist(merged);
    } else if (r.status === 'unchanged') {
      etag = meta.fileEtag;
    }
    // 是否需要上传：本机有未上传修改，或者远端缺少/落后于本机的记录
    let needUpload = dirty.size > 0;
    if (!needUpload && r.status !== 'unchanged') {
      for (const x of items.values()) {
        if (x.id === 'inbox' && x.updatedAt === 1) continue;
        const rx = remote?.get(x.id);
        if (!rx || rx.updatedAt < x.updatedAt) { needUpload = true; break; }
      }
    }
    if (!needUpload) { meta.fileEtag = etag; return; }

    const now = Date.now();
    const pushed = new Map();
    const out = [];
    for (const x of items.values()) {
      if (x.deleted && now - x.updatedAt > TOMBSTONE_TTL) continue;
      out.push(x); pushed.set(x.id, x.updatedAt);
    }
    const text = JSON.stringify({ app: 'qingdan', format: 1, savedAt: now, items: out });
    try {
      const w = await p.write(cfg, text, r.status === 'notfound' ? null : etag, onToken);
      meta.fileEtag = w.etag;
      for (const [id, ts] of pushed) if (items.get(id)?.updatedAt === ts) dirty.delete(id);
      return;
    } catch (e) {
      if (!e.conflict) throw e;
      meta.fileEtag = null; // 别的设备刚写过：重新下载合并再上传
    }
  }
  throw new Error('同步冲突重试次数过多，请稍后再试');
}

// ---------- 任务辅助 ----------
export function nextOrder(listId, top) {
  const ts = tasks().filter(t => t.listId === listId);
  if (!ts.length) return 0;
  const orders = ts.map(t => t.order ?? 0);
  return top ? Math.min(...orders) - 1 : Math.max(...orders) + 1;
}

export function addTask(fields) {
  const s = settings();
  const listId = fields.listId || 'inbox';
  return put({
    id: uid(), type: 'task', listId, title: '', completed: false, important: false,
    myDay: null, dueDate: null, reminder: null, repeat: null, steps: [], note: '',
    order: nextOrder(listId, s.addToTop), createdAt: Date.now(), ...fields,
  });
}

export function addList(fields = {}) {
  const ls = lists();
  return put({ id: uid(), type: 'list', title: '无标题清单', color: null, emoji: '', order: (ls.length ? Math.max(...ls.map(l => l.order ?? 0)) : 0) + 1, sortBy: 'manual', groupId: null, createdAt: Date.now(), ...fields });
}

export function deleteList(listId) {
  const ids = tasks().filter(t => t.listId === listId).map(t => t.id);
  remove([...ids, listId]);
}

// 在“今天”里：手动放进来的，或截止日期是今天/已过期的（除非今天手动移出过）
export function inMyDay(t) {
  const today = todayStr();
  if (t.myDay === today) return true;
  if (!t.dueDate || t.dueDate > today || t.myDayHidden === today) return false;
  if (!t.completed) return true;
  return !!t.completedAt && dateStr(new Date(t.completedAt)) === today;
}
export function autoMyDay(t) { return t.myDay !== todayStr() && inMyDay(t); }
