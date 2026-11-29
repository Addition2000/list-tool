// 任务详情面板
import { useEffect, useRef, useState } from 'react';
import { Star, Sun, Bell, CalendarDays, Repeat, Trash2, X, Plus, ChevronsRight, MoreHorizontal, FolderInput, Hash, ArrowUpRight, GripVertical, Palette as PaletteIcon } from './icons.jsx';
import { useSortable, moveId } from './sortable.js';
import * as S from './store.js';
import * as L from './logic.js';
import { todayStr, friendlyDate, friendlyDateTime, repeatLabel, WEEK } from './dates.js';
import { Menu, Modal } from './ui.jsx';
import { dueItems, reminderItems, repeatItems, deleteTask } from './App.jsx';
import { colorOf } from './ColorPicker.jsx';

function AutoText({ value, onCommit, className, placeholder, singleLine }) {
  const [v, setV] = useState(value);
  const ref = useRef();
  useEffect(() => { if (document.activeElement !== ref.current) setV(value); }, [value]);
  useEffect(() => { const el = ref.current; if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; } }, [v]);
  return (
    <textarea ref={ref} rows={1} spellCheck={false} className={className} value={v} placeholder={placeholder}
      onChange={e => setV(singleLine ? e.target.value.replace(/\n/g, '') : e.target.value)}
      onBlur={() => { if (v !== value) onCommit(v); }}
      onKeyDown={e => { if (singleLine && e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur(); } }} />
  );
}

export default function Detail({ task: t, onClose, openMenu, taskMenu }) {
  const [menu, setMenu] = useState(null);
  const [step, setStep] = useState('');
  const today = todayStr();
  const list = S.get(t.listId);
  const steps = t.steps || [];
  const setSteps = s => S.update(t.id, { steps: s });
  const narrow = window.innerWidth <= 760;

  const pick = (e, items, title) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 2, items, title }); };
  const addStep = () => { const v = step.trim(); if (!v) return; setSteps([...steps, { id: S.uid(), title: v, completed: false }]); setStep(''); };
  const moveItems = S.lists().map(l => ({ label: (l.emoji ? l.emoji + ' ' : '') + l.title, checked: l.id === t.listId, onClick: () => S.update(t.id, { listId: l.id }) }));
  const overdue = t.dueDate && t.dueDate < today && !t.completed;
  // 步骤：⋯ 菜单（设为单独任务 / 删除），左侧把手拖动排序
  const stepItems = s => [
    { label: '设为单独任务', icon: ArrowUpRight, onClick: () => { S.addTask({ title: s.title, listId: t.listId }); setSteps(steps.filter(x => x.id !== s.id)); } },
    '-',
    { label: '删除步骤', icon: Trash2, danger: true, onClick: () => setSteps(steps.filter(x => x.id !== s.id)) },
  ];
  const stepsRef = useRef();
  const stepsNow = useRef(steps); stepsNow.current = steps;
  useSortable(stepsRef, {
    item: '.step[data-id]',
    handle: '.step-grip',
    scroller: () => stepsRef.current?.closest('.detail-scroll') || stepsRef.current,
    zones: () => ['before', 'after'],
    onDrop: (drag, over, zone) => {
      const cur = stepsNow.current;
      const ids = moveId(cur.map(x => x.id), drag.dataset.id, over.dataset.id, zone === 'after');
      const byId = new Map(cur.map(x => [x.id, x]));
      S.update(t.id, { steps: ids.map(id => byId.get(id)) });
    },
  }, [t.id]);

  const Prop = ({ icon: I, label, value, empty, onClick, onClear, cls = '' }) => (
    <div className={'prop ' + cls}>
      <span className="prop-key"><I size={14} />{label}</span>
      <button className={'prop-val' + (value ? '' : ' empty')} onClick={onClick}>{value || empty}</button>
      {value && onClear && <button className="icon-btn sm prop-x" title="清除" onClick={onClear}><X size={13} /></button>}
    </div>
  );

  return (
    <aside className="detail">
      <div className="detail-top">
        <button className="icon-btn" onClick={onClose} title="关闭 (Esc)">{narrow ? <X size={18} /> : <ChevronsRight size={18} />}</button>
        <span className="crumb">{list?.title || '收集箱'}</span>
        <button className="icon-btn" onClick={e => openMenu(e, taskMenu(t, onClose), t.title)}><MoreHorizontal size={18} /></button>
      </div>
      <div className="detail-scroll">
        <div className="detail-title-row">
          <button className={'check big' + (t.completed ? ' on' : '')} onClick={() => L.toggleComplete(t)}>
            <svg viewBox="0 0 24 24" width="13" height="13"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <AutoText className={'detail-title' + (t.completed ? ' completed' : '')} value={t.title} singleLine onCommit={v => S.update(t.id, { title: v.trim() || t.title })} />
          <button className={'star' + (t.important ? ' on' : '')} onClick={() => L.toggleImportant(t)}><Star size={17} fill={t.important ? 'currentColor' : 'none'} /></button>
        </div>

        <div className="props">
          <Prop icon={Sun} label="今天" value={S.inMyDay(t) ? (S.autoMyDay(t) ? '是（已到期，自动加入）' : '是') : ''} empty="否" onClick={() => L.toggleMyDay(t)} onClear={() => L.toggleMyDay(t)} />
          <Prop icon={CalendarDays} label="截止" cls={overdue ? 'overdue' : ''} value={t.dueDate ? friendlyDate(t.dueDate) + (overdue ? '（已逾期）' : '') : ''} empty="添加日期"
            onClick={e => pick(e, dueItems(today, d => S.update(t.id, { dueDate: d, myDayHidden: null })), '截止日期')} onClear={() => S.update(t.id, { dueDate: null })} />
          <Prop icon={Bell} label="提醒" value={t.reminder ? friendlyDateTime(t.reminder) : ''} empty="添加提醒"
            onClick={e => pick(e, reminderItems(today, r => S.update(t.id, { reminder: r })), '提醒')} onClear={() => S.update(t.id, { reminder: null })} />
          <Prop icon={Repeat} label="重复" value={t.repeat ? repeatLabel(t.repeat) : ''} empty="不重复"
            onClick={e => pick(e, repeatItems(t.dueDate || today, r => S.update(t.id, { repeat: r, dueDate: r ? (t.dueDate || today) : t.dueDate })), '重复')} onClear={() => S.update(t.id, { repeat: null })} />
          <Prop icon={Hash} label="清单" value={<><i className="list-dot inline" style={{ background: colorOf(list?.color) || 'var(--faint)' }} />{(list?.emoji ? list.emoji + ' ' : '') + (list?.title || '收集箱')}</>} onClick={e => pick(e, moveItems, '移动到')} />
        </div>

        <div className="detail-section">
          <div className="section-title">步骤{steps.length ? <span>{steps.filter(s => s.completed).length}/{steps.length}</span> : null}</div>
          <div ref={stepsRef}>
          {steps.map(s => (
            <div className="step" key={s.id} data-id={s.id} onContextMenu={e => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, items: stepItems(s), title: s.title }); }}>
              <span className="step-grip" title="拖动调整顺序"><GripVertical size={14} /></span>
              <button className={'check sm' + (s.completed ? ' on' : '')} onClick={() => setSteps(steps.map(x => x.id === s.id ? { ...x, completed: !x.completed } : x))}>
                <svg viewBox="0 0 24 24" width="9" height="9"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
              <AutoText className={'step-title' + (s.completed ? ' completed' : '')} value={s.title} singleLine
                onCommit={v => v.trim() ? setSteps(steps.map(x => x.id === s.id ? { ...x, title: v.trim() } : x)) : setSteps(steps.filter(x => x.id !== s.id))} />
              <button className="icon-btn sm step-x" title="更多" onClick={e => pick(e, stepItems(s), s.title)}><MoreHorizontal size={15} /></button>
            </div>
          ))}
          </div>
          <div className="step add-step">
            <Plus size={14} className="muted" />
            <input placeholder="添加步骤" value={step} onChange={e => setStep(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) addStep(); }} onBlur={addStep} />
          </div>
        </div>

        <div className="detail-section">
          <div className="section-title">备注</div>
          <AutoText className="note" value={t.note || ''} placeholder="写点什么…" onCommit={v => S.update(t.id, { note: v })} />
        </div>
      </div>
      <div className="detail-foot">
        <span>{t.completed && t.completedAt ? `完成于 ${friendlyDateTime(t.completedAt)}` : `创建于 ${friendlyDateTime(t.createdAt)}`}</span>
        <button className="icon-btn" title="删除任务" onClick={() => deleteTask(t, onClose)}><Trash2 size={16} /></button>
      </div>
      {menu && <Menu {...menu} onClose={() => setMenu(null)} />}
    </aside>
  );
}

// 自定义重复
export function CustomRepeatHost() {
  const [req, setReq] = useState(null);
  const [interval, setInterval_] = useState(1);
  const [freq, setFreq] = useState('weekly');
  const [days, setDays] = useState([]);
  useEffect(() => {
    const h = e => { setReq(e.detail); setInterval_(1); setFreq('weekly'); setDays([new Date().getDay()]); };
    window.addEventListener('ace-custom-repeat', h);
    return () => window.removeEventListener('ace-custom-repeat', h);
  }, []);
  if (!req) return null;
  const save = () => {
    const r = { freq, interval: Math.max(1, +interval || 1) };
    if (freq === 'weekly') r.weekdays = days.length ? days : [new Date().getDay()];
    req.set(r); setReq(null);
  };
  return (
    <Modal title="自定义重复" onClose={() => setReq(null)}>
      <div className="repeat-row">
        每
        <input className="input num" type="number" min="1" value={interval} onChange={e => setInterval_(e.target.value)} />
        <select className="input" value={freq} onChange={e => setFreq(e.target.value)}>
          <option value="daily">天</option><option value="weekly">周</option><option value="monthly">个月</option><option value="yearly">年</option>
        </select>
      </div>
      {freq === 'weekly' && (
        <div className="weekdays">
          {[1, 2, 3, 4, 5, 6, 0].map(d => (
            <button key={d} className={'wd' + (days.includes(d) ? ' on' : '')} onClick={() => setDays(days.includes(d) ? days.filter(x => x !== d) : [...days, d])}>{WEEK[d].slice(1)}</button>
          ))}
        </div>
      )}
      <div className="dialog-actions"><button className="btn" onClick={() => setReq(null)}>取消</button><button className="btn btn-primary" onClick={save}>保存</button></div>
    </Modal>
  );
}
