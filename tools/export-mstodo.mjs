#!/usr/bin/env node
// 把 Microsoft To Do 的全部清单和任务导出成 JSON，再到 List tool「设置 → 导入」里导入。
// 需要 Node.js 18+。用法：
//   node export-mstodo.mjs                        # 使用 List tool 内置的客户端 ID
//   node export-mstodo.mjs --client-id <客户端ID>  # 使用你自己注册的应用
//   node export-mstodo.mjs --tenant consumers    # 只用个人微软账号登录
//
// 原理：通过微软官方 Graph API（设备码登录）读取 /me/todo/lists 及其中的任务，只读不写。
import { writeFileSync } from 'node:fs';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') ? [...a, [x.slice(2), arr[i + 1]]] : a), []));
const CLIENT_ID = args['client-id'] || '8edba438-3dc5-4160-8bdd-a74a3047d192'; // List tool（List tool）的公共客户端
const TENANT = args.tenant || 'common';
const SCOPE = 'Tasks.Read offline_access';
const OUT = args.out || `mstodo-export-${new Date().toISOString().slice(0, 10)}.json`;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const form = o => new URLSearchParams(o);

async function login() {
  const dc = await (await fetch(`https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/devicecode`, { method: 'POST', body: form({ client_id: CLIENT_ID, scope: SCOPE }) })).json();
  if (!dc.device_code) throw new Error('获取设备码失败：' + JSON.stringify(dc));
  console.log('\n请在浏览器打开 ' + dc.verification_uri + '\n输入代码：' + dc.user_code + '\n然后用你的微软账号登录并同意“读取任务”权限。\n');
  const until = Date.now() + dc.expires_in * 1000;
  while (Date.now() < until) {
    await sleep((dc.interval || 5) * 1000);
    const r = await (await fetch(`https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/token`, {
      method: 'POST',
      body: form({ grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: CLIENT_ID, device_code: dc.device_code }),
    })).json();
    if (r.access_token) return r.access_token;
    if (r.error !== 'authorization_pending' && r.error !== 'slow_down') throw new Error(r.error_description || r.error);
  }
  throw new Error('登录超时');
}

async function getAll(token, url) {
  const out = [];
  while (url) {
    const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    if (res.status === 429) { await sleep(5000); continue; }
    const j = await res.json();
    if (!res.ok) throw new Error(j.error?.message || res.status);
    out.push(...(j.value || []));
    url = j['@odata.nextLink'];
  }
  return out;
}

const token = await login();
console.log('登录成功，正在读取清单…');
const lists = await getAll(token, 'https://graph.microsoft.com/v1.0/me/todo/lists');
let total = 0;
for (const l of lists) {
  l.tasks = await getAll(token, `https://graph.microsoft.com/v1.0/me/todo/lists/${l.id}/tasks?$top=100&$expand=checklistItems`);
  total += l.tasks.length;
  console.log(`  ${l.displayName}: ${l.tasks.length} 个任务`);
}
writeFileSync(OUT, JSON.stringify({ source: 'microsoft-todo', exportedAt: new Date().toISOString(), lists }, null, 2));
console.log(`\n完成：${lists.length} 个清单，${total} 个任务 → ${OUT}`);
console.log('打开 List tool → 设置 → 导入，选这个文件即可。');
