// 应用内更新：从 GitHub Release 查找比当前版本新的安装包，下载（带进度）后安装
import { registerPlugin } from '@capacitor/core';
import { http, isElectron, isAndroid, openExternal } from './platform.js';
import { APP_VERSION } from './version.js';

export const REPO = 'Addition2000/list-tool';
export const REPO_URL = `https://github.com/${REPO}`;
export const RELEASES_URL = `${REPO_URL}/releases/latest`;
// 国内下载：连不上 GitHub 时用（飞书共享文档）
export const MIRROR_URL = 'https://my.feishu.cn/wiki/PgHjwbfGgiEEGNkkdQ7ci3GDnjc';
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
const Updater = isAndroid ? registerPlugin('Updater') : null;

// ---- 状态（关掉设置窗口也会继续下载） ----
export const state = { status: 'idle', latest: null, asset: null, loaded: 0, total: 0, file: null, error: null, kind: null };
const listeners = new Set();
const emit = () => listeners.forEach(fn => fn({ ...state }));
const set = patch => { Object.assign(state, patch); emit(); };
// 把底层报错整理成能看懂的话
function nice(e) {
  const m = String(e?.message || e).replace(/^Error invoking remote method '[^']+':\s*/, '').replace(/^Error:\s*/, '');
  if (/net::|ERR_|ECONN|ENOTFOUND|timed? ?out|Failed to fetch|Unable to resolve|UnknownHost|SocketTimeout/i.test(m)) return '连接 GitHub 失败';
  return m;
}
export const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };

export function compare(a, b) {
  const pa = String(a).replace(/^v/i, '').split(/[.-]/).map(n => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/i, '').split(/[.-]/).map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}

// 当前是哪种安装方式：setup（Windows 安装版）/ portable（便携版）/ android / web / none（开发环境）
export async function kind() {
  if (state.kind) return state.kind;
  let k = 'web';
  if (isElectron) k = window.qdDesktop.update ? await window.qdDesktop.update.kind() : 'none';
  else if (isAndroid) k = 'android';
  state.kind = k;
  return k;
}
const PATTERNS = { setup: /setup.*\.exe$/i, portable: /portable.*\.exe$/i, android: /\.apk$/i };

export async function check({ silent = false } = {}) {
  if (['checking', 'downloading'].includes(state.status)) return state;
  set({ status: 'checking', error: null });
  try {
    // qd.updateApi 仅用于测试时指向本地的模拟服务器
    const res = await http({ url: localStorage.getItem('qd.updateApi') || API, headers: { Accept: 'application/vnd.github+json' } });
    if (res.status === 403) throw new Error('GitHub 暂时限制了查询次数，请过一会儿再试');
    if (res.status === 404) throw new Error('还没有发布任何版本');
    if (res.status !== 200) throw new Error(`查询失败（HTTP ${res.status}）`);
    const r = JSON.parse(res.text);
    const latest = { version: String(r.tag_name || '').replace(/^v/i, ''), notes: (r.body || '').replace(/^#+\s*/gm, '').replace(/\*\*(.+?)\*\*/g, '$1').trim(), url: r.html_url || RELEASES_URL, date: r.published_at };
    localStorage.setItem('qd.updateChecked', String(Date.now()));
    if (!latest.version || compare(latest.version, APP_VERSION) <= 0) { set({ status: 'latest', latest, asset: null }); return state; }
    const k = await kind();
    const pat = PATTERNS[k];
    const a = pat && (r.assets || []).find(x => pat.test(x.name));
    set({ status: 'available', latest, asset: a ? { name: a.name, url: a.browser_download_url, size: a.size } : null });
  } catch (e) {
    set({ status: silent ? 'idle' : 'error', error: nice(e) + '。国内网络可能连不上 GitHub，可以点下面的“国内下载（飞书）”。' });
  }
  return state;
}

export async function download() {
  if (!state.asset) return openExternal(state.latest?.url || RELEASES_URL);
  set({ status: 'downloading', loaded: 0, total: state.asset.size || 0, error: null });
  let off;
  try {
    const onP = p => set({ loaded: p.loaded, total: p.total || state.total });
    let file;
    if (isElectron) {
      off = window.qdDesktop.update.onProgress(onP);
      file = (await window.qdDesktop.update.download(state.asset.url, state.asset.name)).path;
    } else if (isAndroid) {
      const h = await Updater.addListener('progress', onP);
      off = () => h.remove();
      file = (await Updater.download({ url: state.asset.url, name: state.asset.name })).path;
    } else return openExternal(state.latest.url);
    set({ status: 'ready', file, loaded: state.total || state.loaded });
  } catch (e) {
    const msg = nice(e);
    set({ status: /取消|abort/i.test(msg) ? 'available' : 'error', error: /取消|abort/i.test(msg) ? null : msg + '。可以点下面的“国内下载（飞书）”或“GitHub 下载页”手动下载。' });
  } finally { off?.(); }
}

export function cancel() {
  if (isElectron) window.qdDesktop.update.cancel();
  else if (isAndroid) Updater.cancel();
}

export async function install() {
  if (!state.file) return;
  try {
    if (isElectron) await window.qdDesktop.update.install(state.file);
    else if (isAndroid) {
      const r = await Updater.install({ path: state.file });
      if (r.needPermission) set({ error: '请在打开的页面里允许 List tool“安装未知应用”，返回后再点一次“立即更新”。' });
    }
  } catch (e) { set({ status: 'error', error: e.message || String(e) }); }
}

// 启动时自动检查（每天最多一次），有新版本时回调
export const autoEnabled = () => localStorage.getItem('qd.autoUpdate') !== '0';
export const setAuto = on => localStorage.setItem('qd.autoUpdate', on ? '1' : '0');
export async function autoCheck(onNew) {
  if (!autoEnabled() || (await kind()) === 'none') return;
  const last = +localStorage.getItem('qd.updateChecked') || 0;
  if (Date.now() - last < 20 * 3600 * 1000) return;
  await check({ silent: true });
  if (state.status === 'available' && localStorage.getItem('qd.updateSkip') !== state.latest.version) onNew(state.latest);
}
export const skip = v => localStorage.setItem('qd.updateSkip', v);
