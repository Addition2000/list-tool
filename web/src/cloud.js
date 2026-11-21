// 文件型同步后端：坚果云/WebDAV 与 OneDrive。
// 两者都只存一个 JSON 文件，用 ETag 防止并发覆盖，合并逻辑在 store.js。
import { http } from './platform.js';

export const SYNC_FILE = 'qingdan-sync.json';

export class ConflictError extends Error { constructor() { super('远端文件已被其他设备修改'); this.conflict = true; } }
export class AuthError extends Error { constructor(m) { super(m || '账号或密码错误'); this.auth = true; } }

function httpError(res, what) {
  if (res.status === 401 || res.status === 403) return new AuthError(what + '：账号或密码错误（' + res.status + '）');
  const e = new Error(`${what}失败（HTTP ${res.status}）`);
  e.status = res.status;
  return e;
}

// ===================== WebDAV（坚果云等） =====================
// cfg: { url: 文件夹地址, username, password }
function b64(s) { return btoa(unescape(encodeURIComponent(s))); }

export function webdavFileUrl(cfg) {
  let base = (cfg.url || '').trim();
  if (!base.endsWith('/')) base += '/';
  return new URL(SYNC_FILE, base).href;
}

export const webdav = {
  async read(cfg, lastEtag) {
    const headers = { Authorization: 'Basic ' + b64(`${cfg.username}:${cfg.password}`) };
    if (lastEtag) headers['If-None-Match'] = lastEtag;
    const res = await http({ method: 'GET', url: webdavFileUrl(cfg), headers });
    if (res.status === 404) return { status: 'notfound' };
    if (res.status === 304) return { status: 'unchanged' };
    if (res.status >= 300) throw httpError(res, '读取同步文件');
    const etag = res.headers.etag || null;
    if (etag && etag === lastEtag) return { status: 'unchanged' };
    return { status: 'ok', text: res.text, etag };
  },
  async write(cfg, text, etag) {
    const headers = { Authorization: 'Basic ' + b64(`${cfg.username}:${cfg.password}`), 'Content-Type': 'application/json' };
    if (etag) headers['If-Match'] = etag;
    const res = await http({ method: 'PUT', url: webdavFileUrl(cfg), headers, body: text });
    if (res.status === 412) throw new ConflictError();
    if (res.status === 409) {
      const e = new Error('文件夹不存在：请检查 WebDAV 地址，或先在网盘里建好这个文件夹');
      e.status = 409; throw e;
    }
    if (res.status >= 300) throw httpError(res, '上传同步文件');
    // 有些服务器 PUT 不返回 ETag，下次读取时会重新下载，不影响正确性
    return { etag: res.headers.etag || null };
  },
};

// ===================== OneDrive（Microsoft Graph，应用专属文件夹） =====================
// 文件存放在 OneDrive 的「应用/List tool」文件夹里，应用看不到你网盘里的其他文件。
const LOGIN = () => localStorage.getItem('qd.dev.msLogin') || 'https://login.microsoftonline.com/common/oauth2/v2.0';
const GRAPH = () => localStorage.getItem('qd.dev.graph') || 'https://graph.microsoft.com/v1.0';
// 只申请应用专属文件夹权限；openid/profile 只用来在界面上显示是哪个账号
const SCOPE = 'Files.ReadWrite.AppFolder offline_access openid profile';
const form = o => Object.entries(o).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');

async function postForm(url, data) {
  const res = await http({ method: 'POST', url, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form(data) });
  let j = {};
  try { j = JSON.parse(res.text); } catch { /* 非 JSON */ }
  return { res, j };
}

// 设备码登录：返回 { userCode, verificationUri, expiresIn, poll() }
export async function onedriveDeviceLogin(clientId) {
  const { res, j } = await postForm(LOGIN() + '/devicecode', { client_id: clientId, scope: SCOPE });
  if (!j.device_code) throw new Error('无法发起微软登录：' + (j.error_description || j.error || res.status));
  let cancelled = false;
  return {
    userCode: j.user_code,
    verificationUri: j.verification_uri,
    expiresIn: j.expires_in,
    cancel() { cancelled = true; },
    async poll() {
      const until = Date.now() + j.expires_in * 1000;
      let interval = (j.interval || 5) * 1000;
      while (!cancelled && Date.now() < until) {
        await new Promise(r => setTimeout(r, interval));
        if (cancelled) break;
        const t = await postForm(LOGIN() + '/token', { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: clientId, device_code: j.device_code });
        if (t.j.access_token) return tokenInfo(t.j);
        if (t.j.error === 'slow_down') interval += 5000;
        else if (t.j.error !== 'authorization_pending') throw new Error(t.j.error_description?.split('\r\n')[0] || t.j.error || '登录失败');
      }
      throw new Error(cancelled ? '已取消' : '登录超时，请重试');
    },
  };
}

// —— 跳转浏览器授权（授权码 + PKCE）——
function b64url(bytes) { return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
export async function pkcePair() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  return { verifier, challenge, state: b64url(crypto.getRandomValues(new Uint8Array(12))) };
}
export function onedriveAuthorizeUrl({ clientId, redirectUri, challenge, state }) {
  return LOGIN() + '/authorize?' + form({
    client_id: clientId, response_type: 'code', redirect_uri: redirectUri, response_mode: 'query',
    scope: SCOPE, code_challenge: challenge, code_challenge_method: 'S256', state, prompt: 'select_account',
  });
}
export async function onedriveExchangeCode({ clientId, code, redirectUri, verifier }) {
  const { res, j } = await postForm(LOGIN() + '/token', { client_id: clientId, grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier, scope: SCOPE });
  if (!j.access_token) throw new Error('授权失败：' + (j.error_description?.split('\r\n')[0] || j.error || res.status));
  return tokenInfo(j);
}

function jwtClaims(t) {
  try {
    const p = t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(decodeURIComponent(escape(atob(p + '==='.slice((p.length + 3) % 4)))));
  } catch { return {}; }
}
function tokenInfo(j) {
  const c = j.id_token ? jwtClaims(j.id_token) : {};
  const info = { accessToken: j.access_token, refreshToken: j.refresh_token || undefined, expiresAt: Date.now() + (j.expires_in - 120) * 1000 };
  const name = c.name || c.preferred_username || c.email;
  if (name) info.accountName = name;
  if (!info.refreshToken) delete info.refreshToken;
  return info;
}

// cfg: { clientId, accessToken, refreshToken, expiresAt }；token 刷新后通过 onToken 回写
async function accessToken(cfg, onToken) {
  if (cfg.accessToken && cfg.expiresAt > Date.now()) return cfg.accessToken;
  const { j } = await postForm(LOGIN() + '/token', { grant_type: 'refresh_token', client_id: cfg.clientId, refresh_token: cfg.refreshToken, scope: SCOPE });
  if (!j.access_token) throw new AuthError('OneDrive 登录已过期，请重新登录');
  const t = tokenInfo(j);
  Object.assign(cfg, t);
  await onToken?.(t);
  return t.accessToken;
}

async function graph(cfg, onToken, method, path, opts = {}) {
  const token = await accessToken(cfg, onToken);
  const url = path.startsWith('http') ? path : GRAPH() + path;
  return http({ method, url, headers: { Authorization: 'Bearer ' + token, ...(opts.headers || {}) }, body: opts.body });
}

const ITEM = '/me/drive/special/approot:/' + SYNC_FILE;

export const onedrive = {
  // 验证能访问应用文件夹（第一次访问时 OneDrive 会自动创建它），返回账号名
  async account(cfg, onToken) {
    const res = await graph(cfg, onToken, 'GET', '/me/drive/special/approot');
    if (res.status >= 300) throw httpError(res, '访问 OneDrive 应用文件夹');
    let name = cfg.accountName;
    if (!name) { try { const j = JSON.parse(res.text); name = j.createdBy?.user?.displayName; } catch { /* ignore */ } }
    return name || 'OneDrive';
  },
  async read(cfg, lastEtag, onToken) {
    const meta = await graph(cfg, onToken, 'GET', ITEM);
    if (meta.status === 404) return { status: 'notfound' };
    if (meta.status >= 300) throw httpError(meta, '读取 OneDrive 文件信息');
    const m = JSON.parse(meta.text);
    if (lastEtag && m.eTag === lastEtag) return { status: 'unchanged' };
    const dl = m['@microsoft.graph.downloadUrl'];
    const res = dl ? await http({ method: 'GET', url: dl }) : await graph(cfg, onToken, 'GET', ITEM + ':/content');
    if (res.status >= 300) throw httpError(res, '下载 OneDrive 文件');
    return { status: 'ok', text: res.text, etag: m.eTag };
  },
  async write(cfg, text, etag, onToken) {
    const headers = { 'Content-Type': 'application/json' };
    let path = ITEM + ':/content';
    if (etag) headers['If-Match'] = etag;
    else path += '?@microsoft.graph.conflictBehavior=fail';
    const res = await graph(cfg, onToken, 'PUT', path, { headers, body: text });
    if (res.status === 412 || res.status === 409) throw new ConflictError();
    if (res.status >= 300) throw httpError(res, '上传到 OneDrive');
    return { etag: JSON.parse(res.text).eTag || null };
  },
};
