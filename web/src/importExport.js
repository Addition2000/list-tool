// 导入与导出
import * as S from './store.js';
import { dateStr, repeatLabel, todayStr } from './dates.js';

const strip = r => { const { type, updatedAt, deleted, ...rest } = r; return rest; };
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');

// ================= 导出 =================
export function snapshot() {
  return {
    app: 'qingdan', format: 1,
    groups: S.groups().map(strip),
    lists: S.lists().map(strip),
    tasks: S.tasks().map(strip),
    settings: S.get('settings') ? strip(S.get('settings')) : null,
  };
}

// 本地数据文件用的完整快照：保留 updatedAt 和最近的删除记录，外部工具（AI）改完后能按“谁新用谁”合并回来
const keepStamp = r => { const { type, deleted, ...rest } = r; return rest; };
export function vaultSnapshot() {
  return {
    app: 'qingdan', format: 2,
    groups: S.groups().map(keepStamp),
    lists: S.lists().map(keepStamp),
    tasks: S.tasks().map(keepStamp),
    settings: S.get('settings') ? keepStamp(S.get('settings')) : null,
    deleted: S.tombstones(),
  };
}
// 把数据文件里的记录还原成带 type 的记录列表
export function vaultRecords(data) {
  const out = [];
  for (const g of data.groups || []) out.push({ ...g, type: 'group' });
  for (const l of data.lists || []) out.push({ ...l, type: 'list' });
  for (const t of data.tasks || []) out.push({ ...t, type: 'task', steps: t.steps || [] });
  if (data.settings) out.push({ ...data.settings, id: 'settings', type: 'setting' });
  for (const d of data.deleted || []) out.push({ ...d, deleted: true });
  return out;
}

export function exportJSON() {
  const data = {
    app: 'qingdan', format: 1, exportedAt: new Date().toISOString(),
    groups: S.groups().map(strip),
    lists: S.lists().map(strip),
    tasks: S.tasks().map(strip),
    settings: S.get('settings') ? strip(S.get('settings')) : null,
  };
  return { name: `ListTool-备份-${stamp()}.json`, content: JSON.stringify(data, null, 2), mime: 'application/json' };
}

const CSV_HEAD = ['清单', '标题', '已完成', '标记', '今天', '截止日期', '提醒', '重复', '步骤', '备注', '创建时间', '完成时间'];
function csvCell(v) {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function fmtTime(ms) { if (!ms) return ''; const d = new Date(ms); return `${dateStr(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }

export function exportCSV() {
  const lists = Object.fromEntries(S.lists().map(l => [l.id, l.title]));
  const rows = [CSV_HEAD];
  for (const t of S.tasks().sort((a, b) => (a.listId || '').localeCompare(b.listId || '') || (a.order ?? 0) - (b.order ?? 0))) {
    rows.push([
      lists[t.listId] || '收集箱', t.title, t.completed ? '是' : '', t.important ? '是' : '', t.myDay || '',
      t.dueDate || '', fmtTime(t.reminder), repeatLabel(t.repeat),
      (t.steps || []).map(s => (s.completed ? '[x] ' : '[ ] ') + s.title).join(' | '),
      t.note || '', fmtTime(t.createdAt), fmtTime(t.completedAt),
    ]);
  }
  // 带 BOM，Excel 打开中文不乱码
  return { name: `ListTool-${stamp()}.csv`, content: '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n'), mime: 'text/csv' };
}

export function exportMarkdown() {
  let out = `# List tool 导出（${new Date().toLocaleString()}）\n`;
  for (const l of S.lists()) {
    const ts = S.tasks().filter(t => t.listId === l.id).sort((a, b) => (a.completed - b.completed) || (a.order ?? 0) - (b.order ?? 0));
    out += `\n## ${l.emoji ? l.emoji + ' ' : ''}${l.title}\n\n`;
    for (const t of ts) {
      const meta = [t.important && '⚑', t.dueDate && `📅 ${t.dueDate}`, t.reminder && `⏰ ${fmtTime(t.reminder)}`, t.repeat && `🔁 ${repeatLabel(t.repeat)}`].filter(Boolean).join(' ');
      out += `- [${t.completed ? 'x' : ' '}] ${t.title}${meta ? '  ' + meta : ''}\n`;
      for (const s of t.steps || []) out += `    - [${s.completed ? 'x' : ' '}] ${s.title}\n`;
      if (t.note) out += t.note.split('\n').map(x => `    > ${x}`).join('\n') + '\n';
    }
  }
  return { name: `ListTool-${stamp()}.md`, content: out, mime: 'text/markdown' };
}

// ================= 导入 =================
function listByTitle(title, cache) {
  title = (title || '').trim() || '收集箱';
  if (cache[title]) return cache[title];
  if (['收集箱', '任务', 'Tasks'].includes(title)) return (cache[title] = 'inbox');
  const found = S.lists().find(l => l.title === title);
  const id = found ? found.id : S.addList({ title }).id;
  return (cache[title] = id);
}

const taskBase = () => ({ id: S.uid(), type: 'task', completed: false, important: false, myDay: null, dueDate: null, reminder: null, repeat: null, steps: [], note: '', order: 0, createdAt: Date.now() });

export function importText(name, text) {
  text = text.replace(/^﻿/, '');
  const lower = name.toLowerCase();
  if (lower.endsWith('.json') || /^\s*[{[]/.test(text)) {
    const data = JSON.parse(text);
    if (data.app === 'qingdan' || data.app === 'ace-todo') return importAce(data);
    if (data.source === 'microsoft-todo' || (Array.isArray(data.lists) && data.lists[0]?.displayName !== undefined)) return importMicrosoft(data);
    if (Array.isArray(data.value)) return importMicrosoft({ lists: data.value });
    throw new Error('无法识别的 JSON 格式');
  }
  if (lower.endsWith('.csv')) return importCSV(text);
  return importPlain(text);
}

function importAce(data) {
  const recs = [];
  const newLists = (data.lists || []).filter(l => !S.get(l.id)).length;
  const newTasks = (data.tasks || []).filter(t => !S.get(t.id)).length;
  for (const g of data.groups || []) recs.push({ ...g, type: 'group' });
  for (const l of data.lists || []) recs.push({ ...l, type: 'list' });
  for (const t of data.tasks || []) recs.push({ ...t, type: 'task', steps: t.steps || [] });
  if (data.settings) recs.push({ ...data.settings, id: 'settings', type: 'setting' });
  S.putMany(recs);
  return { lists: newLists, tasks: (data.tasks || []).length, newTasks };
}

// ---- Microsoft To Do（Graph API 导出格式，见 tools/export-mstodo.mjs）----
function graphDate(dt) {
  if (!dt?.dateTime) return null;
  const s = dt.dateTime;
  const isUTC = !dt.timeZone || /^(UTC|Etc\/UTC|GMT)$/i.test(dt.timeZone);
  return isUTC ? new Date(s.replace(/(\.\d{3})\d*/, '$1') + (s.endsWith('Z') ? '' : 'Z')) : new Date(s.slice(0, 19));
}
function htmlToText(h) {
  const d = document.createElement('div');
  d.innerHTML = (h || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div)>/gi, '\n');
  return d.textContent.replace(/\n{3,}/g, '\n\n').trim();
}
const WD = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
function graphRepeat(r) {
  const p = r?.pattern; if (!p) return null;
  const interval = p.interval || 1;
  if (p.type === 'daily') return { freq: 'daily', interval };
  if (p.type === 'weekly') return { freq: 'weekly', interval, weekdays: (p.daysOfWeek || []).map(d => WD[d.toLowerCase()]).filter(x => x != null) };
  if (/monthly/i.test(p.type)) return { freq: 'monthly', interval };
  if (/yearly/i.test(p.type)) return { freq: 'yearly', interval };
  return null;
}

function importMicrosoft(data) {
  const recs = []; let nLists = 0;
  const cache = {};
  for (const l of data.lists || []) {
    let listId;
    if (l.wellknownListName === 'defaultList') listId = 'inbox';
    else { listId = listByTitle(l.displayName, cache); nLists++; }
    (l.tasks || []).forEach((t, i) => {
      const due = graphDate(t.dueDateTime);
      const rem = t.isReminderOn !== false ? graphDate(t.reminderDateTime) : null;
      recs.push({
        ...taskBase(), listId, title: t.title || '', order: i,
        completed: t.status === 'completed',
        completedAt: t.status === 'completed' ? (graphDate(t.completedDateTime)?.getTime() || Date.now()) : null,
        important: t.importance === 'high',
        dueDate: due ? dateStr(due) : null,
        reminder: rem ? rem.getTime() : null,
        repeat: graphRepeat(t.recurrence),
        note: t.body?.contentType === 'html' ? htmlToText(t.body.content) : (t.body?.content || '').trim(),
        steps: (t.checklistItems || []).map(c => ({ id: S.uid(), title: c.displayName, completed: !!c.isChecked })),
        createdAt: t.createdDateTime ? Date.parse(t.createdDateTime) : Date.now(),
      });
    });
  }
  S.putMany(recs);
  return { lists: nLists, tasks: recs.length };
}

// ---- CSV（本应用导出的 CSV，或 Outlook / 其他软件导出的任务 CSV）----
function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}

function parseLooseDate(s) {
  if (!s) return null;
  const m = s.trim().match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/) || s.trim().match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return null;
  const [y, mo, d] = m[1].length === 4 ? [m[1], m[2], m[3]] : [m[3], m[1], m[2]];
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
function parseLooseTime(s) {
  const d = parseLooseDate(s); if (!d) return null;
  const t = s.match(/(\d{1,2}):(\d{2})/);
  const [y, m, dd] = d.split('-').map(Number);
  return new Date(y, m - 1, dd, t ? +t[1] : 9, t ? +t[2] : 0).getTime();
}
const yes = v => /^(是|yes|true|1|y|x|high|高|completed|完成)$/i.test((v || '').trim());

function importCSV(text) {
  const rows = parseCSV(text);
  if (!rows.length) return { lists: 0, tasks: 0 };
  const head = rows[0].map(h => h.trim().toLowerCase());
  const col = (...names) => head.findIndex(h => names.includes(h));
  const c = {
    list: col('清单', 'list', '列表', 'category', 'categories', 'project'),
    title: col('标题', 'title', '任务', 'task', 'subject', 'name', 'content'),
    done: col('已完成', 'completed', 'done', 'status', 'complete'),
    imp: col('标记', '星标', '重要', 'important', 'priority', 'importance'),
    myday: col('今天', '我的一天', 'my day'),
    due: col('截止日期', 'due date', 'due', 'duedate', 'date'),
    rem: col('提醒', 'reminder', 'reminder date'),
    steps: col('步骤', 'steps', 'checklist'),
    note: col('备注', 'note', 'notes', 'body', 'description'),
  };
  const hasHead = c.title >= 0;
  if (!hasHead) c.title = 0;
  const cache = {}; const recs = [];
  rows.slice(hasHead ? 1 : 0).forEach((r, i) => {
    const g = k => (c[k] >= 0 ? r[c[k]] || '' : '');
    if (!g('title').trim()) return;
    const done = c.done >= 0 && (yes(g('done')) || /^100%?$/.test(g('done').trim()));
    recs.push({
      ...taskBase(), order: i,
      listId: listByTitle(g('list'), cache),
      title: g('title').trim(), completed: done, completedAt: done ? Date.now() : null,
      important: yes(g('imp')),
      myDay: parseLooseDate(g('myday')) || null,
      dueDate: parseLooseDate(g('due')),
      reminder: parseLooseTime(g('rem')),
      steps: g('steps') ? g('steps').split(' | ').filter(Boolean).map(s => ({ id: S.uid(), completed: /^\[x\]/i.test(s), title: s.replace(/^\[[ x]\]\s*/i, '') })) : [],
      note: g('note'),
    });
  });
  S.putMany(recs);
  return { lists: Object.values(cache).filter(id => id !== 'inbox').length, tasks: recs.length };
}

// ---- 纯文本 / Markdown：每行一个任务，“# 标题”开新清单，缩进的行作为步骤 ----
function importPlain(text) {
  const cache = {}; const recs = [];
  let listId = 'inbox', last = null;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const h = raw.match(/^#{1,6}\s+(.+)/);
    if (h) { if (!/^(List tool|Ace To Do) 导出/.test(h[1])) listId = listByTitle(h[1].replace(/^\p{Extended_Pictographic}\s*/u, ''), cache); last = null; continue; }
    const indent = /^(\s{2,}|\t)/.test(raw);
    const m = raw.trim().match(/^(?:[-*+]|\d+[.)])?\s*(?:\[([ xX])\])?\s*(.*)$/);
    let title = (m?.[2] || raw.trim()).trim();
    const done = /x/i.test(m?.[1] || '');
    if (indent && last && raw.trim().startsWith('>')) { last.note = (last.note ? last.note + '\n' : '') + raw.trim().replace(/^>\s?/, ''); continue; }
    if (indent && last) { last.steps.push({ id: S.uid(), title, completed: done }); continue; }
    const due = title.match(/📅\s*(\d{4}-\d{2}-\d{2})/);
    const important = /[⭐⚑]/.test(title);
    title = title.replace(/\s+(⭐|⚑|📅\s*\S+|⏰\s*\S+\s*\S*|🔁\s*\S+)/gu, '').trim();
    last = { ...taskBase(), listId, title, completed: done, completedAt: done ? Date.now() : null, important, dueDate: due ? due[1] : null, order: recs.length };
    recs.push(last);
  }
  S.putMany(recs);
  return { lists: Object.values(cache).filter(id => id !== 'inbox').length, tasks: recs.length };
}

export const _test = { parseCSV, parseLooseDate, todayStr };
