// 本地数据文件（类似 Obsidian 的“库”）：把全部任务自动保存成一份普通的 JSON 文件，
// 放在用户看得见、能备份的文件夹里。就算这个软件停止维护，数据也一直在你手里。
import * as S from './store.js';
import * as IE from './importExport.js';
import { todayStr } from './dates.js';
import { isElectron, isAndroid } from './platform.js';
import SKILL_MD from '../../skills/list-tool/SKILL.md?raw';
import SKILL_CLI from '../../skills/list-tool/scripts/listtool.mjs?raw';

export const FILE = '清单数据.json';
const BACKUP_DIR = '每日备份';
const KEEP_DAYS = 14;
const ANDROID_ROOT = 'List tool';
// 给 AI 用的技能：电脑端自动放在数据文件夹里，脚本能凭自己的位置找到数据文件
export const SKILL_DIR = 'AI技能/list-tool';
const SKILL_VER = '1';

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
export async function openDir(sub = '') { if (isElectron) return window.qdDesktop.vault('open', sub); }

// 把技能文件写进数据文件夹（内容变了才写），返回技能文件夹的完整路径
export async function installSkill(force = false) {
  if (!isElectron) return null;
  const key = SKILL_VER + ':' + SKILL_MD.length + ':' + SKILL_CLI.length + ':' + state.dir;
  if (force || localStorage.getItem('qd.skillInstalled') !== key) {
    await write(`${SKILL_DIR}/SKILL.md`, SKILL_MD);
    await write(`${SKILL_DIR}/scripts/listtool.mjs`, SKILL_CLI);
    localStorage.setItem('qd.skillInstalled', key);
  }
  return skillPath();
}
const sep = () => (state.dir.includes('\\') || !state.dir.includes('/') ? '\\' : '/');
export function skillPath() {
  return state.dir ? state.dir + sep() + SKILL_DIR.replace(/\//g, sep()) : '';
}
// 复制给 AI 的一段话，带上这台电脑上的真实路径
export function aiPrompt() {
  const sk = skillPath(), s = sep(), data = state.dir + s + FILE;
  return `我在用待办软件 List tool。请先完整阅读这份说明：
${sk}${s}SKILL.md
然后按说明，用 node 运行这个脚本来查看和修改我的任务：
node "${sk}${s}scripts${s}listtool.mjs" help
（我的数据文件在：${data}）

现在请先告诉我今天还有哪些任务没完成。`;
}
export async function chooseDir() {
  if (!isElectron) return null;
  const d = await window.qdDesktop.vault('choose');
  if (d) { state.dir = d; lastKey = ''; await save(true); installSkill().catch(() => {}); }
  return d;
}

let lastKey = '', lastText = null, timer = null;

// 数据文件被别人（AI、命令行工具、另一台电脑上的同步盘）改过：把比本机新的记录合并进来
export async function check(text) {
  if (!supported() || !enabled()) return 0;
  if (text === undefined) text = await read();
  if (!text || text === lastText) return 0;
  let data;
  try { data = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return 0; } // 正在写入或被改坏：等下一次
  if (data.app !== 'qingdan' || !(data.format >= 2)) return 0;          // 旧格式没有时间戳，不自动合并
  const n = S.mergeExternal(IE.vaultRecords(data));
  lastText = text;
  if (n) { state.external = { count: n, at: Date.now() }; emit(); }
  return n;
}

export async function save(force = false) {
  if (!supported() || (!enabled() && !force)) return;
  try {
    await check(); // 先收下外部的修改，避免被本机覆盖
    const data = IE.vaultSnapshot();
    const key = JSON.stringify(data);
    if (!force && key === lastKey) return;
    const text = JSON.stringify({ ...data, exportedAt: new Date().toISOString() }, null, 1);
    await write(FILE, text);
    lastKey = key; lastText = text;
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
  dir().then(d => { state.dir = d; emit(); if (enabled()) installSkill().catch(() => {}); });
  S.subscribe(() => { clearTimeout(timer); timer = setTimeout(() => save(), 3000); });
  setTimeout(async () => { await check(); save(); }, 1500);
  // 外部修改：电脑端监听文件变化，两端在回到前台时都再检查一次
  if (isElectron && window.qdDesktop.onVaultChanged) window.qdDesktop.onVaultChanged(() => check());
  window.addEventListener('focus', () => check());
  if (isAndroid) import('@capacitor/app').then(({ App }) => App.addListener('resume', () => check()));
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
