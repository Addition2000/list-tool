// 命令面板（Ctrl/⌘+K）：跳转视图与清单、搜索任务、执行命令
import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Hash, CornerDownLeft, Command, CheckSquare, Square } from './icons.jsx';
import * as S from './store.js';
import * as L from './logic.js';
import { SMART_ICONS } from './ui.jsx';

export default function Palette({ onClose, go, openTask, commands }) {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const inputRef = useRef();
  const listRef = useRef();
  useEffect(() => { inputRef.current?.focus(); }, []);

  const items = useMemo(() => {
    const k = q.trim().toLowerCase();
    const match = s => !k || (s || '').toLowerCase().includes(k);
    const out = [];
    for (const v of Object.values(L.SMART)) if (match(v.title)) out.push({ kind: '视图', label: v.title, icon: SMART_ICONS[v.icon], run: () => go(v.id) });
    for (const l of S.lists()) if (match(l.title)) out.push({ kind: '清单', label: (l.emoji ? l.emoji + ' ' : '') + l.title, icon: Hash, run: () => go(l.id) });
    for (const c of commands) if (match(c.label) || (c.keywords || '').includes(k)) out.push({ kind: '命令', label: c.label, icon: c.icon || Command, hint: c.hint, run: c.run });
    if (k) {
      const ts = S.tasks().filter(t => [t.title, t.note, ...(t.steps || []).map(s => s.title)].some(x => (x || '').toLowerCase().includes(k)))
        .sort((a, b) => a.completed - b.completed).slice(0, 30);
      for (const t of ts) out.push({ kind: '任务', label: t.title, sub: S.get(t.listId)?.title, icon: t.completed ? CheckSquare : Square, run: () => openTask(t) });
    }
    return out;
  }, [q, commands]);

  useEffect(() => { setIdx(0); }, [q]);
  useEffect(() => { listRef.current?.querySelector('.pal-item.on')?.scrollIntoView({ block: 'nearest' }); }, [idx]);

  const run = it => { onClose(); it?.run(); };
  const key = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIdx(i => Math.min(items.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx(i => Math.max(0, i - 1)); }
    else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); run(items[idx]); }
    else if (e.key === 'Escape') onClose();
  };

  let lastKind = null;
  return (
    <div className="pal-back" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="pal">
        <div className="pal-input">
          <Search size={16} />
          <input ref={inputRef} value={q} onChange={e => setQ(e.target.value)} onKeyDown={key} placeholder="搜索任务、跳转清单或执行命令…" />
          <kbd>Esc</kbd>
        </div>
        <div className="pal-list" ref={listRef}>
          {!items.length && <div className="pal-empty">没有匹配的结果</div>}
          {items.map((it, i) => {
            const head = it.kind !== lastKind ? (lastKind = it.kind) : null;
            return (
              <div key={i}>
                {head && <div className="pal-group">{head}</div>}
                <button className={'pal-item' + (i === idx ? ' on' : '')} onMouseMove={() => setIdx(i)} onClick={() => run(it)}>
                  <it.icon size={15} />
                  <span className="pal-label">{it.label}</span>
                  {it.sub && <span className="pal-sub">{it.sub}</span>}
                  {it.hint && <kbd>{it.hint}</kbd>}
                  {i === idx && <CornerDownLeft size={13} className="pal-enter" />}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
