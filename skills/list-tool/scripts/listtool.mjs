#!/usr/bin/env node
// List tool 命令行：读写 List tool 的本地数据文件（清单数据.json），给 AI 和脚本用。
// 只依赖 Node 18+。改动按记录写入 updatedAt，List tool 打开时会按“谁新用谁”合并，并照常同步到云端。
// 用法：node listtool.mjs help
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const FILE_NAME = '清单数据.json';
const COLORS = ['pink', 'red', 'orange', 'yellow', 'lime', 'green', 'teal', 'cyan', 'blue', 'indigo', 'purple', 'gray'];
const REPEATS = {
  daily: { freq: 'daily', interval: 1 },
  weekdays: { freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5] },
  monthly: { freq: 'monthly', interval: 1 },
  yearly: { freq: 'yearly', interval: 1 },
};

// ---------- 参数 ----------
function parseArgs(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split(/=(.*)/s);
      if (v !== undefined) opt[k] = v;
      else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) opt[k] = argv[++i];
      else opt[k] = true;
    } else pos.push(a);
  }
  return { pos, opt };
}
const fail = msg => { const e = new Error(msg); e.user = true; throw e; };

// ---------- 日期 ----------
const pad = n => String(n).padStart(2, '0');
const dateStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => dateStr(new Date());
const parseDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseDate(s); d.setDate(d.getDate() + n); return dateStr(d); };
function addMonths(s, n) {
  const d = parseDate(s), day = d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
  t.setDate(Math.min(day, new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate()));
  return dateStr(t);
}
function nextOccurrence(base, r) {
  const n = Math.max(1, r.interval || 1);
  switch (r.freq) {
    case 'daily': return addDays(base, n);
    case 'weekly': {
      const mon = x => (x + 6) % 7;
      const days = (r.weekdays?.length ? r.weekdays : [parseDate(base).getDay()]).map(mon).sort((a, b) => a - b);
      const bw = mon(parseDate(base).getDay());
      const later = days.find(d => d > bw);
      if (later !== undefined) return addDays(base, later - bw);
      return addDays(addDays(base, -bw), 7 * n + days[0]);
    }
    case 'monthly': return addMonths(base, n);
    case 'yearly': return addMonths(base, 12 * n);
    default: return addDays(base, 1);
  }
}
// 接受 YYYY-MM-DD / today / tomorrow / +3（3 天后）/ 今天 / 明天 / 后天
function toDate(v) {
  if (v == null || v === true) fail('缺少日期');
  const s = String(v).trim();
  if (/^(today|今天)$/i.test(s)) return todayStr();
  if (/^(tomorrow|明天)$/i.test(s)) return addDays(todayStr(), 1);
  if (/^后天$/.test(s)) return addDays(todayStr(), 2);
  if (/^[+-]\d+$/.test(s)) return addDays(todayStr(), +s);
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  fail(`看不懂的日期：${s}（用 YYYY-MM-DD、today、tomorrow 或 +N）`);
}
// 提醒：“YYYY-MM-DD HH:MM”，或只给 HH:MM（今天），返回毫秒时间戳
function toReminder(v) {
  const s = String(v).trim().replace('T', ' ');
  let m = s.match(/^(\S+)\s+(\d{1,2}):(\d{2})$/);
  let day, h, mi;
  if (m) { day = toDate(m[1]); h = +m[2]; mi = +m[3]; }
  else if ((m = s.match(/^(\d{1,2}):(\d{2})$/))) { day = todayStr(); h = +m[1]; mi = +m[2]; }
  else fail(`看不懂的提醒时间：${s}（用 "YYYY-MM-DD HH:MM"）`);
  const d = parseDate(day); d.setHours(h, mi, 0, 0);
  return d.getTime();
}
const fmtTime = ms => { const d = new Date(ms); return `${dateStr(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
function toRepeat(v) {
  if (v === 'none' || v === 'off') return null;
  if (REPEATS[v]) return REPEATS[v];
  const m = String(v).match(/^weekly(?::([0-7,]+))?$/);
  if (m) return { freq: 'weekly', interval: 1, weekdays: m[1] ? m[1].split(',').map(x => +x % 7) : [parseDate(todayStr()).getDay()] };
  fail(`看不懂的重复：${v}（daily / weekdays / weekly / weekly:1,3,5 / monthly / yearly / none）`);
}
const bool = v => v === true || /^(1|true|yes|on|是)$/i.test(String(v));

// ---------- 数据文件 ----------
function candidates() {
  const home = os.homedir(), out = [];
  if (process.env.LISTTOOL_FILE) out.push(process.env.LISTTOOL_FILE);
  if (process.env.LISTTOOL_DIR) out.push(path.join(process.env.LISTTOOL_DIR, FILE_NAME));
  // List tool 电脑版会把本技能放在 <数据文件夹>/AI技能/list-tool/，从脚本位置往上三层就是数据文件夹
  try { out.push(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', FILE_NAME)); } catch { /* ignore */ }
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  try {
    const s = JSON.parse(fs.readFileSync(path.join(appData, 'QingdanTool', 'desktop-settings.json'), 'utf8'));
    if (s.vaultDir) out.push(path.join(s.vaultDir, FILE_NAME));
  } catch { /* 没改过数据文件夹 */ }
  for (const docs of ['Documents', '文档', path.join('OneDrive', 'Documents'), path.join('OneDrive', '文档')])
    out.push(path.join(home, docs, 'List tool', FILE_NAME));
  return out;
}
function locate(opt) {
  if (opt.file) {
    const f = fs.existsSync(opt.file) && fs.statSync(opt.file).isDirectory() ? path.join(opt.file, FILE_NAME) : opt.file;
    if (!fs.existsSync(f)) fail(`找不到数据文件：${f}`);
    return path.resolve(f);
  }
  const f = candidates().find(p => fs.existsSync(p));
  if (!f) fail('找不到 List tool 的数据文件。请先打开一次 List tool（设置 → 数据 里能看到文件位置），或用 --file 指定路径。\n找过：\n  ' + candidates().join('\n  '));
  return f;
}
function load(file) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  if (data.app !== 'qingdan') fail('这不是 List tool 的数据文件');
  if (!(data.format >= 2)) fail('数据文件是旧格式，请先用新版 List tool 打开一次，让它自动升级');
  for (const k of ['groups', 'lists', 'tasks', 'deleted']) data[k] ||= [];
  return data;
}
function save(file, data) {
  data.exportedAt = new Date().toISOString();
  data.editedBy = 'listtool-cli';
  const tmp = file + '.cli.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1), 'utf8');
  fs.renameSync(tmp, file);
}
const uid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 20);
const stamp = prev => Math.max(Date.now(), (prev?.updatedAt || 0) + 1);
const touch = r => { r.updatedAt = stamp(r); return r; };

// ---------- 查找 ----------
function findList(data, key, { create = false } = {}) {
  if (key == null || key === true) return data.lists.find(l => l.id === 'inbox') || data.lists[0];
  const k = String(key).trim().replace(/^#/, ''), low = k.toLowerCase();
  const hit = data.lists.find(l => l.id === k) || data.lists.find(l => l.title.toLowerCase() === low)
    || (() => { const m = data.lists.filter(l => l.title.toLowerCase().includes(low)); return m.length === 1 ? m[0] : null; })();
  if (hit) return hit;
  if (create) return addListRec(data, k);
  fail(`没有叫“${k}”的清单。现有：${data.lists.map(l => l.title).join('、')}（加 --create-list 自动新建）`);
}
function findTask(data, id) {
  const s = String(id);
  const exact = data.tasks.find(t => t.id === s);
  if (exact) return exact;
  const m = s.length >= 4 ? data.tasks.filter(t => t.id.startsWith(s)) : [];
  if (m.length === 1) return m[0];
  fail(m.length ? `id 前缀 ${s} 对应多个任务，请写全` : `找不到任务 ${s}`);
}
const listName = (data, id) => data.lists.find(l => l.id === id)?.title || '?';
function inToday(t, today = todayStr()) {
  if (t.myDay === today) return true;
  if (!t.dueDate || t.dueDate > today || t.myDayHidden === today) return false;
  if (!t.completed) return true;
  return !!t.completedAt && dateStr(new Date(t.completedAt)) === today;
}
function nextOrder(data, listId) {
  const os_ = data.tasks.filter(t => t.listId === listId).map(t => t.order ?? 0);
  return os_.length ? Math.max(...os_) + 1 : 0;
}
function addListRec(data, title, color = null) {
  if (color && !COLORS.includes(color) && !/^#[0-9a-f]{6}$/i.test(color)) fail(`颜色要么是 ${COLORS.join('/')}，要么是 #rrggbb`);
  const order = data.lists.length ? Math.max(...data.lists.map(l => l.order ?? 0)) + 1 : 1;
  const l = touch({ id: uid(), title, color: color || null, emoji: '', order, sortBy: 'manual', groupId: null, createdAt: Date.now() });
  data.lists.push(l);
  return l;
}

// ---------- 输出 ----------
function line(data, t) {
  const bits = [];
  if (t.important) bits.push('!');
  if (t.dueDate) bits.push('截止 ' + t.dueDate);
  if (t.reminder) bits.push('提醒 ' + fmtTime(t.reminder));
  if (t.repeat) bits.push('重复 ' + t.repeat.freq);
  if (t.steps?.length) bits.push(`步骤 ${t.steps.filter(s => s.completed).length}/${t.steps.length}`);
  if (t.note) bits.push('有备注');
  return `${t.completed ? '[x]' : '[ ]'} ${t.title}  (${t.id}) #${listName(data, t.listId)}${bits.length ? '  ' + bits.join(' · ') : ''}`;
}
const pub = (data, t) => ({ ...t, list: listName(data, t.listId), inToday: inToday(t) });

// ---------- 任务字段 ----------
function applyFields(data, t, o) {
  if (o.title !== undefined) t.title = String(o.title);
  if (o.list !== undefined) t.listId = findList(data, o.list, { create: !!o['create-list'] || !!o.createList }).id;
  if (o.due !== undefined) t.dueDate = o.due === null || o.due === 'none' ? null : toDate(o.due);
  if (o['no-due']) t.dueDate = null;
  if (o.remind !== undefined) t.reminder = o.remind === null || o.remind === 'none' ? null : (typeof o.remind === 'number' ? o.remind : toReminder(o.remind));
  if (o['no-remind']) t.reminder = null;
  if (o.repeat !== undefined) t.repeat = o.repeat === null ? null : (typeof o.repeat === 'object' ? o.repeat : toRepeat(o.repeat));
  if (o.important !== undefined) t.important = bool(o.important);
  if (o.note !== undefined) t.note = String(o.note);
  if (o.today !== undefined) { const on = bool(o.today); t.myDay = on ? todayStr() : null; t.myDayHidden = on ? null : (t.dueDate && t.dueDate <= todayStr() ? todayStr() : null); }
  if (o.steps !== undefined) {
    const arr = Array.isArray(o.steps) ? o.steps : String(o.steps).split(/[;；]/).map(s => s.trim()).filter(Boolean);
    t.steps = arr.map(s => typeof s === 'object' ? { id: s.id || uid(), title: s.title, completed: !!s.completed } : { id: uid(), title: s, completed: false });
  }
  if (o['add-step'] !== undefined) t.steps = [...(t.steps || []), { id: uid(), title: String(o['add-step']), completed: false }];
  return t;
}
function addTask(data, o) {
  if (!o.title || o.title === true) fail('缺少任务标题');
  const listId = findList(data, o.list, { create: !!o['create-list'] || !!o.createList }).id;
  const t = { id: uid(), listId, title: '', completed: false, important: false, myDay: null, dueDate: null, reminder: null, repeat: null, steps: [], note: '', order: nextOrder(data, listId), createdAt: Date.now() };
  applyFields(data, t, { ...o, list: undefined });
  touch(t); data.tasks.push(t);
  return t;
}
function complete(data, t, done = true) {
  if (!done) { t.completed = false; t.completedAt = null; touch(t); return null; }
  if (t.completed) return null;
  t.completed = true; t.completedAt = Date.now(); touch(t);
  if (!t.repeat) return null;
  // 重复任务：和 App 一样自动生成下一次
  const base = t.dueDate || todayStr(), next = nextOccurrence(base, t.repeat);
  const delta = parseDate(next) - parseDate(base);
  const n = touch({ id: uid(), listId: t.listId, title: t.title, completed: false, important: t.important, myDay: null, dueDate: next,
    reminder: t.reminder ? t.reminder + delta : null, repeat: t.repeat, note: t.note,
    steps: (t.steps || []).map(s => ({ ...s, id: uid(), completed: false })), order: t.order, createdAt: Date.now() });
  data.tasks.push(n);
  return n;
}
function removeRec(data, kind, rec) {
  data[kind] = data[kind].filter(x => x.id !== rec.id);
  data.deleted = data.deleted.filter(x => x.id !== rec.id);
  data.deleted.push({ id: rec.id, type: kind === 'tasks' ? 'task' : kind === 'lists' ? 'list' : 'group', updatedAt: stamp(rec) });
}

// ---------- 命令 ----------
function filterTasks(data, o) {
  const today = todayStr();
  let ts = data.tasks;
  if (o.list) { const l = findList(data, o.list); ts = ts.filter(t => t.listId === l.id); }
  if (o.today) ts = ts.filter(t => inToday(t, today));
  if (o.overdue) ts = ts.filter(t => !t.completed && t.dueDate && t.dueDate < today);
  if (o.important) ts = ts.filter(t => t.important);
  if (o.due) { const d = toDate(o.due); ts = ts.filter(t => t.dueDate === d); }
  if (o.before) { const d = toDate(o.before); ts = ts.filter(t => t.dueDate && t.dueDate <= d); }
  if (o.search) { const q = String(o.search).toLowerCase(); ts = ts.filter(t => (t.title + '\n' + (t.note || '') + '\n' + (t.steps || []).map(s => s.title).join('\n')).toLowerCase().includes(q)); }
  if (o.done) ts = ts.filter(t => t.completed);
  else if (!o.all) ts = ts.filter(t => !t.completed);
  const lorder = new Map(data.lists.map(l => [l.id, l.builtin ? -1 : l.order ?? 0]));
  return [...ts].sort((a, b) => (lorder.get(a.listId) - lorder.get(b.listId)) || ((a.order ?? 0) - (b.order ?? 0)));
}

const HELP = `List tool 命令行（读写本地数据文件 ${FILE_NAME}）

查看
  info                              数据文件位置和数量
  lists                             所有清单
  tasks [筛选]                      未完成任务；筛选：--list 名称 --today --overdue --important
                                    --due 日期 --before 日期 --search 关键词 --done --all
  show <id>                         一个任务的全部字段

修改（每条命令都会立即写回文件）
  add <标题> [字段]                 新建任务
  edit <id> [字段]                  修改任务
  done <id>... / undone <id>...     完成 / 取消完成（重复任务会自动生成下一次）
  rm <id>...                        删除任务
  add-list <名称> [--color blue]    新建清单
  edit-list <名称|id> [--title 新名] [--color red|#rrggbb|none]
  rm-list <名称|id>                 删除清单和其中所有任务
  batch <文件.json | ->             批量执行，见下方

字段
  --list 名称   --create-list（清单不存在就新建）   --due 2026-12-01|today|tomorrow|+3|none
  --remind "2026-12-01 09:30"|none   --repeat daily|weekdays|weekly|weekly:1,3,5|monthly|yearly|none
  --important true|false   --today true|false（放进/移出“今天”）   --note 文本
  --steps "步骤1;步骤2"（整体替换）   --add-step 文本   --title 文本

通用
  --json        以 JSON 输出（推荐 AI 使用）
  --file 路径   指定数据文件或所在文件夹（默认自动查找；也可设环境变量 LISTTOOL_FILE）
  --dry-run     只显示结果，不写文件

batch 格式：JSON 数组，每项 {"op":"add|edit|done|undone|rm|add-list|edit-list|rm-list", ...字段}
  例：[{"op":"add","title":"交报告","list":"科研","due":"2026-12-01","remind":"2026-12-01 09:00","important":true},
       {"op":"done","id":"abc123"}, {"op":"edit","id":"def456","due":"tomorrow"}]
`;

function run(cmd, pos, o, data, out) {
  switch (cmd) {
    case 'info': return out.info = {
      lists: data.lists.length, tasks: data.tasks.length, open: data.tasks.filter(t => !t.completed).length,
      today: data.tasks.filter(t => !t.completed && inToday(t)).length, savedAt: data.exportedAt, editedBy: data.editedBy || 'List tool',
    };
    case 'lists': return out.lists = data.lists.map(l => ({ id: l.id, title: l.title, color: l.color || null, open: data.tasks.filter(t => t.listId === l.id && !t.completed).length, builtin: !!l.builtin }));
    case 'tasks': return out.tasks = filterTasks(data, o);
    case 'show': return out.task = findTask(data, pos[0]);
    case 'add': out.changed = true; return (out.added ||= []).push(addTask(data, { ...o, title: o.title ?? pos.join(' ') }));
    case 'edit': { const t = findTask(data, pos[0] ?? o.id); applyFields(data, t, o); touch(t); out.changed = true; return (out.edited ||= []).push(t); }
    case 'done': case 'undone': {
      const ids = pos.length ? pos : [].concat(o.id ?? o.ids ?? []);
      if (!ids.length) fail('缺少任务 id');
      for (const id of ids) {
        const t = findTask(data, id), n = complete(data, t, cmd === 'done');
        (out.edited ||= []).push(t); if (n) (out.added ||= []).push(n);
      }
      out.changed = true; return;
    }
    case 'rm': {
      const ids = pos.length ? pos : [].concat(o.id ?? o.ids ?? []);
      if (!ids.length) fail('缺少任务 id');
      for (const id of ids) { const t = findTask(data, id); removeRec(data, 'tasks', t); (out.removed ||= []).push(t); }
      out.changed = true; return;
    }
    case 'add-list': {
      const title = o.title ?? pos.join(' ');
      if (!title || title === true) fail('缺少清单名称');
      out.changed = true; return (out.addedLists ||= []).push(addListRec(data, String(title), o.color === true ? null : o.color));
    }
    case 'edit-list': {
      const l = findList(data, pos[0] ?? o.id);
      if (o.title !== undefined && o.title !== true) l.title = String(o.title);
      if (o.color !== undefined) {
        const c = o.color === 'none' || o.color === null ? null : o.color;
        if (c && !COLORS.includes(c) && !/^#[0-9a-f]{6}$/i.test(c)) fail(`颜色要么是 ${COLORS.join('/')}，要么是 #rrggbb`);
        l.color = c;
      }
      touch(l); out.changed = true; return (out.editedLists ||= []).push(l);
    }
    case 'rm-list': {
      const l = findList(data, pos[0] ?? o.id);
      if (l.builtin) fail('“收集箱”不能删除');
      for (const t of data.tasks.filter(t => t.listId === l.id)) removeRec(data, 'tasks', t);
      removeRec(data, 'lists', l);
      out.changed = true; return (out.removedLists ||= []).push(l);
    }
    case 'batch': {
      const src = pos[0] === '-' || !pos[0] ? fs.readFileSync(0, 'utf8') : fs.readFileSync(pos[0], 'utf8');
      const ops = JSON.parse(src.replace(/^﻿/, ''));
      if (!Array.isArray(ops)) fail('batch 需要一个 JSON 数组');
      for (const [i, op] of ops.entries()) {
        const { op: c, id, ...rest } = op;
        if (!['add', 'edit', 'done', 'undone', 'rm', 'add-list', 'edit-list', 'rm-list'].includes(c)) fail(`第 ${i + 1} 项：未知操作 ${c}`);
        try { run(c, id != null ? [].concat(id) : [], rest, data, out); }
        catch (e) { e.message = `第 ${i + 1} 项（${c}）：${e.message}`; throw e; }
      }
      return;
    }
    default: fail(`未知命令：${cmd}\n\n${HELP}`);
  }
}

function print(data, out, json, file) {
  if (json) {
    const o = { file };
    for (const [k, v] of Object.entries(out)) {
      if (k === 'changed') continue;
      o[k] = Array.isArray(v) && v[0]?.listId !== undefined ? v.map(t => pub(data, t)) : v?.listId !== undefined ? pub(data, v) : v;
    }
    console.log(JSON.stringify(o, null, 1));
    return;
  }
  if (out.info) console.log(`数据文件：${file}\n清单 ${out.info.lists} 个，任务 ${out.info.tasks} 条（未完成 ${out.info.open}，今天 ${out.info.today}）\n最后保存：${out.info.savedAt}（${out.info.editedBy}）`);
  if (out.lists) out.lists.forEach(l => console.log(`${l.title}  (${l.id})  未完成 ${l.open}${l.color ? '  颜色 ' + l.color : ''}`));
  if (out.tasks) { out.tasks.forEach(t => console.log(line(data, t))); if (!out.tasks.length) console.log('（没有符合条件的任务）'); }
  if (out.task) console.log(JSON.stringify(pub(data, out.task), null, 1));
  for (const [k, label] of [['added', '已添加'], ['edited', '已更新'], ['removed', '已删除']]) (out[k] || []).forEach(t => console.log(`${label}：${line(data, t)}`));
  for (const [k, label] of [['addedLists', '已新建清单'], ['editedLists', '已更新清单'], ['removedLists', '已删除清单']]) (out[k] || []).forEach(l => console.log(`${label}：${l.title}  (${l.id})`));
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') { console.log(HELP); return; }
  const { pos, opt } = parseArgs(rest);
  const file = locate(opt);
  const data = load(file);
  const out = {};
  run(cmd, pos, opt, data, out);
  if (out.changed && !opt['dry-run']) save(file, data);
  print(data, out, !!opt.json, file);
  if (out.changed && opt['dry-run']) console.error('（--dry-run：没有写入文件）');
}

try { main(); }
catch (e) {
  console.error(e.user ? '错误：' + e.message : e.stack || String(e));
  process.exit(1);
}
