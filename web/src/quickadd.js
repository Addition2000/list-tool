// 快速添加：从一句话里识别 截止日期 / 提醒时间 / 重复 / 清单 / 星标
// 例：“明天下午3点 交报告 #科研 !” → 标题“交报告”，明天到期，15:00 提醒，放入“科研”，加标记
import { todayStr, addDays, dateStr, parseDate, nextMonday, repeatLabel, friendlyDate } from './dates.js';

const CN_NUM = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 日: 0, 天: 0 };
const WD = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 };

function weekdayDate(base, wd, weeksAhead) {
  // 本周（周一开始）的星期 wd；weeksAhead=0 时若已过去则顺延到下周
  const mon = x => (x + 6) % 7;
  const b = parseDate(base);
  const start = addDays(base, -mon(b.getDay()));
  let d = addDays(start, mon(wd) + 7 * weeksAhead);
  if (weeksAhead === 0 && d < base) d = addDays(d, 7);
  return d;
}

export function parseQuickAdd(input, { lists = [], now = new Date() } = {}) {
  let text = ' ' + input + ' ';
  const today = dateStr(now);
  const out = {};
  const cut = m => { text = text.replace(m, ' '); };

  // 清单 #名称
  const lm = text.match(/[#＃]([^\s#＃!！]+)/);
  if (lm) {
    const name = lm[1];
    const l = lists.find(x => x.title === name) || lists.find(x => x.title.toLowerCase().startsWith(name.toLowerCase()));
    if (l) { out.listId = l.id; out.listTitle = l.title; cut(lm[0]); }
  }
  // 标记 ! / ！
  const im = text.match(/(^|\s)[!！]{1,3}(?=\s)/);
  if (im) { out.important = true; cut(im[0]); }

  // 重复
  const rm = text.match(/每个?工作日|工作日|每[天日]|每周([一二三四五六日天])?|每个?星期([一二三四五六日天])|每个?月|每年/);
  if (rm) {
    const s = rm[0];
    if (/工作日/.test(s)) out.repeat = { freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5] };
    else if (/每[天日]/.test(s)) out.repeat = { freq: 'daily', interval: 1 };
    else if (/周|星期/.test(s)) {
      const d = rm[1] || rm[2];
      out.repeat = { freq: 'weekly', interval: 1, weekdays: [d != null ? WD[d] : parseDate(today).getDay()] };
      if (d != null) out.dueDate = weekdayDate(today, WD[d], 0);
    } else if (/月/.test(s)) out.repeat = { freq: 'monthly', interval: 1 };
    else out.repeat = { freq: 'yearly', interval: 1 };
    cut(s);
  }

  // 日期
  let date = null, m;
  if ((m = text.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})[日号]?/))) {
    date = `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`; cut(m[0]);
  } else if ((m = text.match(/(\d{1,2})月(\d{1,2})[日号]?/))) {
    let y = now.getFullYear();
    date = `${y}-${String(m[1]).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`;
    if (date < today) date = `${y + 1}-${String(m[1]).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`;
    cut(m[0]);
  } else if ((m = text.match(/大后天|后天|明天|明日|今天|今日|今晚/))) {
    date = addDays(today, { 今天: 0, 今日: 0, 今晚: 0, 明天: 1, 明日: 1, 后天: 2, 大后天: 3 }[m[0]]);
    if (m[0] !== '今晚') cut(m[0]);
  } else if ((m = text.match(/(下下|下|这|本)?(?:周|星期|礼拜)([一二三四五六日天])/))) {
    const ahead = m[1] === '下下' ? 2 : m[1] === '下' ? 1 : 0;
    date = weekdayDate(today, WD[m[2]], ahead); cut(m[0]);
  } else if ((m = text.match(/下周(?![一二三四五六日天])/))) {
    date = nextMonday(); cut(m[0]);
  } else if ((m = text.match(/(\d{1,2}|[一二两三四五六七八九十])天(?:后|以后)/))) {
    const n = /\d/.test(m[1]) ? +m[1] : CN_NUM[m[1]];
    date = addDays(today, n); cut(m[0]);
  }

  // 时间（必须带 点/: /am/pm 或时段词，避免把普通数字当时间）
  let hour = null, minute = 0;
  if ((m = text.match(/(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|今晚)?\s*(\d{1,2})(?:[:：](\d{2})|点(?:(半)|(\d{1,2})分?)?)/))) {
    hour = +m[2]; minute = m[3] ? +m[3] : m[4] ? 30 : m[5] ? +m[5] : 0;
    const p = m[1];
    if ((p === '下午' || p === '傍晚' || p === '晚上' || p === '今晚') && hour < 12) hour += 12;
    if (p === '中午' && hour < 11) hour += 12;
    cut(m[0]);
  } else if ((m = text.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i))) {
    hour = +m[1] % 12 + (/pm/i.test(m[3]) ? 12 : 0); minute = m[2] ? +m[2] : 0; cut(m[0]);
  } else if ((m = text.match(/今晚/))) {
    hour = 20; cut(m[0]);
  }
  if (hour != null && hour <= 23 && minute <= 59) {
    if (!date) {
      date = today;
      const t = new Date(now); t.setHours(hour, minute, 0, 0);
      if (t <= now) date = addDays(today, 1);
    }
    const d = parseDate(date); d.setHours(hour, minute, 0, 0);
    out.reminder = d.getTime();
  }
  if (date) out.dueDate = date;
  if (out.repeat && !out.dueDate) out.dueDate = today;

  const title = text.replace(/\s+/g, ' ').trim();
  out.title = title || input.trim();
  return out;
}

// 识别结果的简短说明，显示在输入框下方
export function describe(p) {
  const chips = [];
  if (p.dueDate) chips.push('截止 ' + friendlyDate(p.dueDate));
  if (p.reminder) { const d = new Date(p.reminder); chips.push(`提醒 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`); }
  if (p.repeat) chips.push(repeatLabel(p.repeat));
  if (p.listTitle) chips.push('#' + p.listTitle);
  if (p.important) chips.push('⚑ 标记');
  return chips;
}

export function hasParsed(p) { return !!(p.dueDate || p.reminder || p.repeat || p.listId || p.important); }
