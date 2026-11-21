// 生成第三方开源组件许可清单（打包进软件，关于页可查看）。用法：node scripts/gen-licenses.mjs
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const seen = new Map();
function collect(base, name) {
  if (seen.has(name)) return;
  const dir = join(base, 'node_modules', name);
  if (!existsSync(join(dir, 'package.json'))) return;
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const lic = readdirSync(dir).find(f => /^(licen[cs]e|copying)/i.test(f));
  seen.set(name, { version: pkg.version, license: pkg.license || '', text: lic ? readFileSync(join(dir, lic), 'utf8').trim() : '' });
  for (const d of Object.keys(pkg.dependencies || {})) collect(base, d);
}
const web = JSON.parse(readFileSync(join(root, 'web/package.json'), 'utf8'));
for (const d of Object.keys(web.dependencies)) collect(join(root, 'web'), d);
const desk = join(root, 'desktop');
collect(desk, 'electron');
let out = 'List tool 使用了以下开源组件，感谢它们的作者。\nList tool uses the following open-source components.\n\n';
out += 'Electron 自带的 Chromium 等组件的许可见安装目录中的 LICENSES.chromium.html。\n\n';
for (const [n, v] of [...seen].sort((a, b) => a[0].localeCompare(b[0]))) {
  out += `==============================\n${n} ${v.version} — ${v.license}\n==============================\n${v.text || '(license: ' + v.license + ')'}\n\n`;
}
writeFileSync(join(root, 'web/public/licenses.txt'), out);
console.log('写入', seen.size, '个组件 →', 'web/public/licenses.txt', [...seen].map(([n, v]) => `${n}:${v.license}`).join(' '));
