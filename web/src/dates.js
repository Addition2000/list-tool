// 日期工具：本地日期一律用 'YYYY-MM-DD' 字符串，提醒用毫秒时间戳
const pad = n => String(n).padStart(2, '0');
export const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
export const WEEK_FULL = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

export function dateStr(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export function todayStr() { return dateStr(new Date()); }
export function parseDate(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
export function addDays(s, n) { const d = parseDate(s); d.setDate(d.getDate() + n); return dateStr(d); }
export function diffDays(a, b) { return Math.round((parseDate(a) - parseDate(b)) / 86400000); }

function daysInMonth(y, m) { return new Date(y, m + 1, 0).getDate(); }
function addMonths(s, n, day) {
  const d = parseDate(s);
  const want = day ?? d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
  t.setDate(Math.min(want, daysInMonth(t.getFullYear(), t.getMonth())));
  return dateStr(t);
}

export function friendlyDate(s, withWeek = true) {
  if (!s) return '';
  const t = todayStr();
  const diff = diffDays(s, t);
  if (diff === 0) return '今天';
  if (diff === 1) return '明天';
  if (diff === -1) return '昨天';
  const d = parseDate(s);
  const md = `${d.getMonth() + 1}月${d.getDate()}日`;
  const base = d.getFullYear() === new Date().getFullYear() ? md : `${d.getFullYear()}年${md}`;
  return withWeek ? `${base} ${WEEK[d.getDay()]}` : base;
}

export function friendlyDateTime(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  return `${friendlyDate(dateStr(d))} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function todayTitle() {
  const d = new Date();
  return `${d.getMonth() + 1}月${d.getDate()}日 ${WEEK_FULL[d.getDay()]}`;
}

// 下周一
export function nextMonday() {
  const t = todayStr();
  const wd = parseDate(t).getDay();
  return addDays(t, ((8 - wd) % 7) || 7);
}

export function atTime(s, h, m = 0) { const d = parseDate(s); d.setHours(h, m, 0, 0); return d.getTime(); }

// 今天稍后：当前时间 + 3 小时，取整点
export function laterToday() {
  const d = new Date();
  d.setHours(d.getHours() + 3, 0, 0, 0);
  return d.getTime();
}

export function toLocalInput(ms) {
  const d = new Date(ms);
  return `${dateStr(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ---------- 重复 ----------
// repeat: { freq: 'daily'|'weekly'|'monthly'|'yearly', interval: 1, weekdays?: [0..6] }
export const REPEAT_PRESETS = {
  daily: { freq: 'daily', interval: 1 },
  weekdays: { freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5] },
  weekly: null, // 用当天星期
  monthly: { freq: 'monthly', interval: 1 },
  yearly: { freq: 'yearly', interval: 1 },
};

export function repeatLabel(r) {
  if (!r) return '';
  const n = r.interval || 1;
  const unit = { daily: '天', weekly: '周', monthly: '个月', yearly: '年' }[r.freq];
  if (r.freq === 'weekly' && r.weekdays?.length) {
    const wd = [...r.weekdays].sort();
    if (n === 1 && wd.join() === '1,2,3,4,5') return '工作日';
    const names = [1, 2, 3, 4, 5, 6, 0].filter(x => wd.includes(x)).map(x => WEEK[x].slice(1)).join('、');
    return (n === 1 ? '每周' : `每 ${n} 周`) + ' ' + names;
  }
  if (n === 1) return { daily: '每天', weekly: '每周', monthly: '每月', yearly: '每年' }[r.freq];
  return `每 ${n} ${unit}`;
}

export function nextOccurrence(base, r) {
  const n = Math.max(1, r.interval || 1);
  switch (r.freq) {
    case 'daily': return addDays(base, n);
    case 'weekly': {
      const days = r.weekdays?.length ? r.weekdays : [parseDate(base).getDay()];
      // 周一为一周开始
      const mon = x => (x + 6) % 7;
      const bw = mon(parseDate(base).getDay());
      const sorted = [...days].map(mon).sort((a, b) => a - b);
      const laterThisWeek = sorted.find(d => d > bw);
      if (laterThisWeek !== undefined) return addDays(base, laterThisWeek - bw);
      const weekStart = addDays(base, -bw);
      return addDays(weekStart, 7 * n + sorted[0]);
    }
    case 'monthly': return addMonths(base, n);
    case 'yearly': return addMonths(base, 12 * n);
    default: return addDays(base, 1);
  }
}
