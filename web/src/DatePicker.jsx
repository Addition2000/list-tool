// 统一风格的日期 / 日期时间选择器（替代各平台不一致的系统选择器）
import { useEffect, useState } from 'react';
import { CaretLeft, CaretRight, Minus, Plus } from '@phosphor-icons/react';
import { Modal } from './ui.jsx';
import { todayStr, dateStr, parseDate, addDays, friendlyDate } from './dates.js';

const WD = ['一', '二', '三', '四', '五', '六', '日'];
const pad = n => String(n).padStart(2, '0');

// pickDate({ mode: 'date' | 'datetime', value, set })：date 模式 set('YYYY-MM-DD')，datetime 模式 set(毫秒时间戳)
export function pickDate(opts) { window.dispatchEvent(new CustomEvent('qd-pick-date', { detail: opts })); }

export function DatePickerHost() {
  const [req, setReq] = useState(null);
  useEffect(() => {
    const h = e => setReq(e.detail);
    window.addEventListener('qd-pick-date', h);
    return () => window.removeEventListener('qd-pick-date', h);
  }, []);
  if (!req) return null;
  return <DatePicker {...req} onClose={() => setReq(null)} />;
}

function DatePicker({ mode, value, set, onClose }) {
  const withTime = mode === 'datetime';
  const init = value ? new Date(value) : (() => { const d = new Date(); d.setHours(d.getHours() + 1, 0, 0, 0); return d; })();
  const [date, setDate] = useState(typeof value === 'string' ? value : dateStr(init));
  const [hour, setHour] = useState(init.getHours());
  const [minute, setMinute] = useState(Math.floor(init.getMinutes() / 5) * 5);
  const [month, setMonth] = useState(() => { const d = parseDate(typeof value === 'string' ? value : dateStr(init)); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const today = todayStr();

  // 日历网格：周一开始，6 行
  const first = new Date(month);
  const offset = (first.getDay() + 6) % 7;
  const start = addDays(dateStr(first), -offset);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));

  const shiftMonth = n => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const done = () => {
    if (withTime) { const d = parseDate(date); d.setHours(hour, minute, 0, 0); set(d.getTime()); }
    else set(date);
    onClose();
  };
  const quick = withTime
    ? [['09:00', 9, 0], ['12:00', 12, 0], ['15:00', 15, 0], ['18:00', 18, 0], ['21:00', 21, 0]]
    : [['今天', 0], ['明天', 1], ['一周后', 7]];

  return (
    <Modal title={withTime ? '选择提醒时间' : '选择日期'} onClose={onClose}>
      <div className="dp">
        <div className="dp-head">
          <button className="icon-btn sm" onClick={() => shiftMonth(-1)}><CaretLeft size={14} /></button>
          <span>{month.getFullYear()} 年 {month.getMonth() + 1} 月</span>
          <button className="icon-btn sm" onClick={() => shiftMonth(1)}><CaretRight size={14} /></button>
        </div>
        <div className="dp-grid">
          {WD.map(w => <span key={w} className="dp-wd">{w}</span>)}
          {cells.map(c => {
            const d = parseDate(c);
            const other = d.getMonth() !== month.getMonth();
            return (
              <button key={c} className={'dp-day' + (other ? ' other' : '') + (c === today ? ' today' : '') + (c === date ? ' on' : '')}
                onClick={() => { setDate(c); if (other) setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); }}
                onDoubleClick={() => { setDate(c); if (!withTime) { set(c); onClose(); } }}>
                {d.getDate()}
              </button>
            );
          })}
        </div>
        {withTime ? (
          <>
            <div className="dp-time">
              <Stepper value={hour} max={23} step={1} onChange={setHour} />
              <span className="dp-colon">:</span>
              <Stepper value={minute} max={55} step={5} onChange={setMinute} />
            </div>
            <div className="dp-quick">{quick.map(([l, h, m]) => <button key={l} className={'chip' + (hour === h && minute === m ? ' on' : '')} onClick={() => { setHour(h); setMinute(m); }}>{l}</button>)}</div>
          </>
        ) : (
          <div className="dp-quick">{quick.map(([l, n]) => <button key={l} className="chip" onClick={() => { const d = addDays(today, n); setDate(d); setMonth(new Date(parseDate(d).getFullYear(), parseDate(d).getMonth(), 1)); }}>{l}</button>)}</div>
        )}
        <div className="dp-foot">
          <span className="muted">{friendlyDate(date)}{withTime ? ` ${pad(hour)}:${pad(minute)}` : ''}</span>
          <span className="spacer" />
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn btn-primary" onClick={done}>确定</button>
        </div>
      </div>
    </Modal>
  );
}

function Stepper({ value, max, step, onChange }) {
  const wrap = v => (v < 0 ? max + 1 - step : v > max ? 0 : v);
  return (
    <div className="dp-step">
      <button className="icon-btn sm" onClick={() => onChange(wrap(value - step))}><Minus size={13} /></button>
      <input value={pad(value)} inputMode="numeric" onChange={e => { const n = parseInt(e.target.value.replace(/\D/g, '').slice(-2) || '0', 10); if (n <= max) onChange(n); }} />
      <button className="icon-btn sm" onClick={() => onChange(wrap(value + step))}><Plus size={13} /></button>
    </div>
  );
}
