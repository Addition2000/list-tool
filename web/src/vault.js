// 本地数据文件（类似 Obsidian 的“库”）：把全部任务自动保存成一份普通的 JSON 文件，
// 放在用户看得见、能备份的文件夹里。就算这个软件停止维护，数据也一直在你手里。
import * as S from './store.js';
import * as IE from './importExport.js';
import { todayStr } from './dates.js';
import { isElectron, isAndroid } from './platform.js';

export const FILE = '清单数据.json';
const BACKUP_DIR = '每日备份';
const KEEP_DAYS = 14;
const ANDROID_ROOT = 'List tool';

export const state = { lastSaved: null, error: null, dir: '' };
const listeners = new Set();
export const onChange = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach(f => f());

export function supported() { return isElectron || isAndroid; }
export function enabled() { return localStorage.getItem('qd.vault') !== '0'; }
export function setEnabled(v) { localStorage.setItem('qd.vault', v ? '1' : '0'); if (v) save(true); emit(); }

async function fs() { return import('@capacitor/filesystem'); }

async function write(name, content) {
  if (isElectron) return window.qdDesktop.vault('write', name, content);
  const { Filesystem, Directory, Encoding } = await fs();
  await Filesystem.writeFile({ path: `${ANDROID_ROOT}/${name}`, data: content, directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true });
}
export async function read(name = FILE) {
  try {
    if (isElectron) return await window.qdDesktop.vault('read', name);
    const { Filesystem, Directory, Encoding } = await fs();
    return (await Filesystem.readFile({ path: `${ANDROID_ROOT}/${name}`, directory: Directory.Documents, encoding: Encoding.UTF8 })).data;
  } catch { return null; }
}
async function list(dir) {
  try {
    if (isElectron) return await window.qdDesktop.vault('list', dir);
    const { Filesystem, Directory } = await fs();
    return (await Filesystem.readdir({ path: `${ANDROID_ROOT}/${dir}`, directory: Directory.Documents })).files.map(f => f.name || f);
  } catch { return []; }
}
async function remove(name) {
  try {
    if (isElectron) return await window.qdDesktop.vault('remove', name);
    const { Filesystem, Directory } = await fs();
    await Filesystem.deleteFile({ path: `${ANDROID_ROOT}/${name}`, directory: Directory.Documents });
  } catch { /* ignore */ }
}

export async function dir() {
  if (isElectron) return (await window.qdDesktop.vault('info')).dir;
  if (isAndroid) return '手机存储 / Documents / ' + ANDROID_ROOT;
  return '';
}
export async function openDir() { if (isElectron) return window.qdDesktop.vault('open'); }
export async function chooseDir() {
  if (!isElectron) return null;
  const d = await window.qdDesktop.vault('choose');
  if (d) { state.dir = d; lastKey = ''; await save(true); }
  return d;
}

let lastKey = '', timer = null;
export async function save(force = false) {
  if (!supported() || (!enabled() && !force)) return;
  try {
    const data = IE.snapshot();
    const key = JSON.stringify(data);
    if (!force && key === lastKey) return;
    await write(FILE, JSON.stringify({ ...data, exportedAt: new Date().toISOString() }, null, 1));
    lastKey = key;
    // 每天额外留一份，保留最近 14 天
    const day = todayStr();
    if (localStorage.getItem('qd.vaultBackupDay') !== day) {
      await write(`${BACKUP_DIR}/清单数据-${day}.json`, JSON.stringify(data));
      localStorage.setItem('qd.vaultBackupDay', day);
      const files = (await list(BACKUP_DIR)).filter(f => /^清单数据-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
      for (const f of files.slice(0, Math.max(0, files.length - KEEP_DAYS))) await remove(`${BACKUP_DIR}/${f}`);
    }
    state.lastSaved = Date.now(); state.error = null;
  } catch (e) {
    state.error = e.message || String(e);
  }
  emit();
}

export function start() {
  if (!supported()) return;
  dir().then(d => { state.dir = d; emit(); });
  S.subscribe(() => { clearTimeout(timer); timer = setTimeout(() => save(), 3000); });
  setTimeout(() => save(), 1500);
}

// 本机没有任何任务、但数据文件夹里有数据时（例如重装后），返回可恢复的任务数
export async function restorable() {
  if (!supported() || S.tasks().length) return 0;
  const text = await read();
  if (!text) return 0;
  try { return (JSON.parse(text).tasks || []).length; } catch { return 0; }
}
export async function restore() {
  const text = await read();
  if (!text) throw new Error('没有找到数据文件');
  return IE.importText(FILE, text);
}
