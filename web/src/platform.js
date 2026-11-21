// 平台差异：网页 / Windows(Electron) / 安卓(Capacitor)
import { Capacitor, CapacitorHttp } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();
export const isAndroid = Capacitor.getPlatform() === 'android';
export const isElectron = !!window.qdDesktop;
export const isApp = isNative || isElectron;
export const platformName = isAndroid ? 'Android' : isElectron ? 'Windows' : '网页';

// 跨域 HTTP：App 里走原生网络（不受浏览器 CORS 限制），网页里走 fetch。
// 返回 { status, headers(小写键), text }
export async function http({ method = 'GET', url, headers = {}, body }) {
  if (isElectron && window.qdDesktop.http) {
    return window.qdDesktop.http({ method, url, headers, body });
  }
  if (isNative) {
    const res = await CapacitorHttp.request({
      method, url, headers,
      data: body,
      responseType: 'text',
      connectTimeout: 20000, readTimeout: 30000,
    });
    const h = {};
    for (const [k, v] of Object.entries(res.headers || {})) h[k.toLowerCase()] = String(v);
    const text = typeof res.data === 'string' ? res.data : res.data == null ? '' : JSON.stringify(res.data);
    return { status: res.status, headers: h, text };
  }
  const res = await fetch(url, { method, headers, body, cache: 'no-store' });
  const h = {};
  res.headers.forEach((v, k) => { h[k.toLowerCase()] = v; });
  return { status: res.status, headers: h, text: await res.text() };
}

// 打开浏览器做 OAuth 授权，等待跳转回来。buildUrl(redirectUri) 生成授权地址。
// 电脑端：本机临时监听 http://localhost:端口；安卓：qingdan://auth 深链接
export async function oauthRedirect(buildUrl, timeoutMs = 5 * 60 * 1000) {
  if (isElectron) {
    const { port } = await window.qdDesktop.oauthStart();
    const redirectUri = `http://localhost:${port}`;
    window.qdDesktop.openExternal(buildUrl(redirectUri));
    const q = await window.qdDesktop.oauthWait(port, timeoutMs);
    return { ...q, redirectUri };
  }
  if (isAndroid) {
    const redirectUri = 'qingdan://auth';
    const { App } = await import('@capacitor/app');
    const { Browser } = await import('@capacitor/browser');
    let handle;
    const result = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('授权超时，请重试')), timeoutMs);
      handle = App.addListener('appUrlOpen', ({ url }) => {
        if (!url.startsWith(redirectUri)) return;
        clearTimeout(t);
        const q = Object.fromEntries(new URL(url.replace('qingdan://', 'https://x/')).searchParams);
        resolve(q);
      });
    });
    await Browser.open({ url: buildUrl(redirectUri) });
    try { return { ...(await result), redirectUri }; }
    finally { (await handle)?.remove?.(); try { await Browser.close(); } catch { /* 已关闭 */ } }
  }
  throw new Error('浏览器版不支持跳转授权');
}

export async function openExternal(url) {
  if (isElectron && window.qdDesktop.openExternal) return window.qdDesktop.openExternal(url);
  if (isNative) {
    const { Browser } = await import('@capacitor/browser');
    return Browser.open({ url });
  }
  window.open(url, '_blank', 'noopener');
}

export async function copyText(text) {
  try {
    if (isNative) {
      const { Clipboard } = await import('@capacitor/clipboard');
      await Clipboard.write({ string: text });
    } else await navigator.clipboard.writeText(text);
    return true;
  } catch { return false; }
}

// 保存文件（导出）
export async function saveFile(name, content, mime = 'application/json') {
  if (isNative) {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    const res = await Filesystem.writeFile({ path: name, data: content, directory: Directory.Cache, encoding: Encoding.UTF8 });
    try {
      await Share.share({ title: name, url: res.uri, dialogTitle: '保存或发送导出文件' });
    } catch { /* 用户取消 */ }
    try {
      await Filesystem.writeFile({ path: 'List tool/' + name, data: content, directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true });
      return '已保存到 文档/List tool/' + name;
    } catch { return null; }
  }
  if (isElectron && window.qdDesktop.saveFile) {
    return window.qdDesktop.saveFile(name, content);
  }
  const blob = new Blob([content], { type: mime + ';charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return null;
}

// 选择文件（导入）
export function pickFile(accept = '.json,.csv,.txt,.md') {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = accept;
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      resolve({ name: f.name, text: await f.text() });
    };
    input.click();
  });
}
