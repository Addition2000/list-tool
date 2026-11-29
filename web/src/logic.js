// 业务逻辑：智能列表、排序、完成重复任务等
import * as S from './store.js';
import { todayStr, addDays, diffDays, nextOccurrence, dateStr, parseDate } from './dates.js';

export const SMART = {
  myday: { id: 'myday', title: '今天', icon: 'sunrise', color: 'myday' },
  important: { id: 'important', title: '标记', icon: 'star', color: 'star' },
  planned: { id: 'planned', title: '时间', icon: 'calendar', color: 'red' },
  all: { id: 'all', title: '全部', icon: 'layers', color: 'gray' },
  completed: { id: 'completed', title: '已完成', icon: 'check', color: 'teal' },
};

export const COLORS = {
  // 暖色手账调色板（键名沿用旧版本，保证数据兼容）
  green: '#2f5d50', blue: '#4f6d8a', purple: '#7e6a93', pink: '#b56a7c', red: '#b5473a',
  orange: '#b5651d', teal: '#3e7c7a', gray: '#6b675e', myday: '#2f5d50', star: '#b8862b',
};

// 当前主题下的强调色：深色模式自动提亮，保证对比度
export function accent(key) {
  const c = COLORS[key] || COLORS.green;
  return document.documentElement.dataset.theme === 'dark' ? `color-mix(in srgb, ${c} 58%, #fff)` : c;
}

export const SORTS = {
  manual: '手动排序',
  importance: '标记优先',
  dueDate: '截止日期',
  myDay: '“今天”优先',
  title: '按字母顺序',
  created: '创建日期',
};

export function viewInfo(view) {
  if (SMART[view]) return { ...SMART[view], smart: true };
  if (view === 'search') return { id: 'search', title: '搜索', smart: true, color: 'blue' };
  const l = S.get(view);
  return l ? { ...l, smart: false } : null;
}

export function sortTasks(ts, sortBy = 'manual', dir = 'asc') {
  const by = {
    manual: (a, b) => (a.order ?? 0) - (b.order ?? 0),
    importance: (a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0),
    dueDate: (a, b) => (a.dueDate || '9999') .localeCompare(b.dueDate || '9999'),
    myDay: (a, b) => (S.inMyDay(b) ? 1 : 0) - (S.inMyDay(a) ? 1 : 0),
    title: (a, b) => (a.title || '').localeCompare(b.title || '', 'zh-Hans-CN'),
    created: (a, b) => (b.createdAt || 0) - (a.createdAt || 0),
  }[sortBy] || ((a, b) => 0);
  const tie = (a, b) => (a.order ?? 0) - (b.order ?? 0) || (b.createdAt || 0) - (a.createdAt || 0);
  const out = [...ts].sort((a, b) => by(a, b) || tie(a, b));
  return dir === 'desc' ? out.reverse() : out;
}

export function sortFor(view) {
  const info = viewInfo(view);
  if (!info) return { sortBy: 'manual', sortDir: 'asc' };
  if (info.smart) return S.settings().sorts[view] || { sortBy: view === 'myday' ? 'manual' : view === 'planned' ? 'dueDate' : 'manual', sortDir: 'asc' };
  return { sortBy: info.sortBy || 'manual', sortDir: info.sortDir || 'asc' };
}

export function setSort(view, sortBy, sortDir = 'asc') {
  const info = viewInfo(view);
  if (info?.smart) S.updateSettings({ sorts: { ...S.settings().sorts, [view]: { sortBy, sortDir } } });
  else S.update(view, { sortBy, sortDir });
}

// 返回某视图下 {active, completed} 两组任务
export function tasksFor(view, query = '') {
  return S.memo(`tasksFor:${view}:${query}:${todayStr()}`, () => computeTasksFor(view, query));
}
function computeTasksFor(view, query) {
  const all = S.tasks();
  const today = todayStr();
  let active = [], done = [];
  const split = arr => { arr.forEach(t => (t.completed ? done : active).push(t)); };
  switch (view) {
    case 'myday': split(all.filter(S.inMyDay)); break;
    case 'important': split(all.filter(t => t.important)); break;
    case 'planned': active = all.filter(t => !t.completed && (t.dueDate || t.reminder)); break;
    case 'all': active = all.filter(t => !t.completed); break;
    case 'completed': done = all.filter(t => t.completed); break;
    case 'search': {
      const q = query.trim().toLowerCase();
      if (q) split(all.filter(t => [t.title, t.note, ...(t.steps || []).map(s => s.title)].some(x => (x || '').toLowerCase().includes(q))));
      break;
    }
    default: split(all.filter(t => t.listId === view));
  }
  const { sortBy, sortDir } = sortFor(view);
  active = sortTasks(active, sortBy, sortDir);
  done = done.sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0));
  return { active, done };
}

// 时间：分组
export function plannedGroups(ts) {
  const today = todayStr();
  const groups = [
    { key: 'overdue', title: '较早', items: [] },
    { key: 'today', title: '今天', items: [] },
    { key: 'tomorrow', title: '明天', items: [] },
    { key: 'week', title: '本周晚些时候', items: [] },
    { key: 'later', title: '以后', items: [] },
  ];
  const endOfWeek = addDays(today, 7 - ((parseDate(today).getDay() + 6) % 7) - 1); // 本周日
  for (const t of ts) {
    const d = t.dueDate || dateStr(new Date(t.reminder));
    const diff = diffDays(d, today);
    if (diff < 0) groups[0].items.push(t);
    else if (diff === 0) groups[1].items.push(t);
    else if (diff === 1) groups[2].items.push(t);
    else if (d <= endOfWeek) groups[3].items.push(t);
    else groups[4].items.push(t);
  }
  groups.forEach(g => g.items.sort((a, b) => (a.dueDate || dateStr(new Date(a.reminder))).localeCompare(b.dueDate || dateStr(new Date(b.reminder)))));
  return groups.filter(g => g.items.length);
}

// “今天”的建议
export function suggestions() {
  const today = todayStr();
  const ts = S.tasks().filter(t => !t.completed && !S.inMyDay(t));
  const due = ts.filter(t => t.dueDate && t.dueDate <= today);
  const earlier = ts.filter(t => t.myDay && t.myDay < today && !due.includes(t));
  const upcoming = ts.filter(t => t.dueDate && t.dueDate > today && diffDays(t.dueDate, today) <= 7);
  const recent = ts.filter(t => !due.includes(t) && !earlier.includes(t) && !upcoming.includes(t))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 8);
  return [
    { title: '今天到期或已过期', items: due },
    { title: '之前放进“今天”但没做完', items: earlier },
    { title: '即将到期', items: upcoming },
    { title: '最近添加', items: recent },
  ].filter(g => g.items.length);
}

export function defaultsForView(view) {
  const today = todayStr();
  switch (view) {
    case 'myday': return { listId: 'inbox', myDay: today };
    case 'important': return { listId: 'inbox', important: true };
    case 'planned': return { listId: 'inbox', dueDate: today };
    case 'all': case 'completed': case 'search': return { listId: 'inbox' };
    default: return { listId: view };
  }
}

export function toggleComplete(t) {
  if (t.completed) {
    S.update(t.id, { completed: false, completedAt: null });
    return;
  }
  S.update(t.id, { completed: true, completedAt: Date.now() });
  if (t.repeat) {
    // 完成重复任务时自动生成下一次
    const base = t.dueDate || todayStr();
    const next = nextOccurrence(base, t.repeat);
    const delta = (parseDate(next) - parseDate(base));
    S.addTask({
      listId: t.listId, title: t.title, important: t.important, note: t.note,
      repeat: t.repeat, dueDate: next,
      reminder: t.reminder ? t.reminder + delta : null,
      steps: (t.steps || []).map(s => ({ ...s, id: S.uid(), completed: false })),
      order: t.order,
    });
  }
}

export function toggleImportant(t) { S.update(t.id, { important: !t.important }); }
export function toggleMyDay(t) {
  if (S.inMyDay(t)) S.update(t.id, { myDay: null, myDayHidden: S.autoMyDay(t) ? todayStr() : null });
  else S.update(t.id, { myDay: todayStr(), myDayHidden: null });
}

export function counts() {
  return S.memo('counts:' + todayStr(), computeCounts);
}
function computeCounts() {
  const today = todayStr();
  const c = { myday: 0, important: 0, planned: 0, all: 0, completed: 0 };
  const perList = {};
  for (const t of S.tasks()) {
    if (t.completed) { c.completed++; continue; }
    c.all++;
    if (S.inMyDay(t)) c.myday++;
    if (t.important) c.important++;
    if (t.dueDate || t.reminder) c.planned++;
    perList[t.listId] = (perList[t.listId] || 0) + 1;
  }
  return { ...c, perList };
}

// 手动拖动排序：把 dragged 放到 target 之前
export function reorder(view, draggedId, targetId) {
  const { active } = tasksFor(view);
  const ids = active.map(t => t.id).filter(id => id !== draggedId);
  const idx = targetId ? ids.indexOf(targetId) : ids.length;
  ids.splice(idx < 0 ? ids.length : idx, 0, draggedId);
  const info = viewInfo(view);
  const orig = new Map(active.map(t => [t.id, t.order]));
  S.putMany(ids.map((id, i) => ({ ...S.get(id), order: i })).filter(t => orig.get(t.id) !== t.order));
  if (!info.smart && info.sortBy !== 'manual') S.update(view, { sortBy: 'manual' });
  if (info.smart) setSort(view, 'manual');
}
