// 通用小组件：菜单、弹窗、图标映射
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import * as S from './store.js';
import { Sun, Star, CalendarRange, Layers, SquareCheckBig, Inbox, Hash, ChevronLeft, ChevronRight, Check } from './icons.jsx';

export function useStore() { return useSyncExternalStore(S.subscribe, S.getVersion); }

export const SMART_ICONS = { sunrise: Sun, star: Star, calendar: CalendarRange, layers: Layers, check: SquareCheckBig };
export function ListIcon({ list, size = 18 }) {
  if (list.emoji) return <span className="emoji" style={{ fontSize: size - 2 }}>{list.emoji}</span>;
  if (list.icon && SMART_ICONS[list.icon]) { const I = SMART_ICONS[list.icon]; return <I size={size} />; }
  if (list.builtin) return <Inbox size={size} />;
  return <Hash size={size} />;
}

// 菜单：items = [{label, icon, onClick, danger, checked, items(子菜单), hint}] 或 '-' 分隔线
export function Menu({ x, y, items, onClose, title }) {
  const ref = useRef();
  const [stack, setStack] = useState([{ items, title }]);
  const [pos, setPos] = useState({ left: x, top: y, opacity: 0 });
  const cur = stack[stack.length - 1];

  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const r = el.getBoundingClientRect();
    const left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8));
    const top = Math.max(8, Math.min(y, window.innerHeight - r.height - 8));
    setPos({ left, top, opacity: 1 });
  }, [x, y, stack.length]);

  useEffect(() => {
    const down = e => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    const key = e => { if (e.key === 'Escape') onClose(); };
    setTimeout(() => { document.addEventListener('pointerdown', down); }, 0);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key); };
  }, [onClose]);

  return (
    <div className="menu" ref={ref} style={pos} onContextMenu={e => e.preventDefault()}>
      {stack.length > 1 && (
        <button className="menu-item menu-back" onClick={() => setStack(stack.slice(0, -1))}>
          <ChevronLeft size={16} /> <span>{cur.title}</span>
        </button>
      )}
      {cur.items.filter(Boolean).map((it, i) => it === '-' ? <div key={i} className="menu-sep" /> : (
        <button key={i} className={'menu-item' + (it.danger ? ' danger' : '')} disabled={it.disabled}
          onClick={() => {
            if (it.items) setStack([...stack, { items: it.items, title: it.label }]);
            else { onClose(); it.onClick?.(); }
          }}>
          <span className="menu-icon">{it.swatch ? <i className="menu-swatch" style={{ background: it.swatch }} /> : it.icon ? <it.icon size={16} /> : it.checked ? <Check size={16} /> : null}</span>
          <span className="menu-label">{it.label}</span>
          {it.hint && <span className="menu-hint">{it.hint}</span>}
          {it.swatch && it.checked && <Check size={14} className="menu-hint" />}
          {it.items && <ChevronRight size={14} className="menu-hint" />}
        </button>
      ))}
    </div>
  );
}

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const key = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="modal-back" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog">
        <div className="modal-head"><h3>{title}</h3><button className="icon-btn" onClick={onClose} aria-label="关闭">✕</button></div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

// 简单的确认/输入框（替代 window.confirm / prompt，安卓与 Electron 下更美观）
let dialogSetter = null;
export function DialogHost() {
  const [d, setD] = useState(null);
  dialogSetter = setD;
  const [val, setVal] = useState('');
  useEffect(() => { if (d) setVal(d.value || ''); }, [d]);
  if (!d) return null;
  const done = v => { setD(null); d.resolve(v); };
  return (
    <Modal title={d.title} onClose={() => done(d.input ? null : false)}>
      {d.message && <p className="dialog-msg">{d.message}</p>}
      {d.input && <input className="input" autoFocus value={val} placeholder={d.placeholder} onChange={e => setVal(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') done(val); }} />}
      <div className="dialog-actions">
        <button className="btn" onClick={() => done(d.input ? null : false)}>取消</button>
        <button className={'btn ' + (d.danger ? 'btn-danger' : 'btn-primary')} onClick={() => done(d.input ? val : true)}>{d.ok || '确定'}</button>
      </div>
    </Modal>
  );
}
export const confirmDialog = (title, message, opts = {}) => new Promise(resolve => dialogSetter({ title, message, resolve, ...opts }));
export const promptDialog = (title, value = '', opts = {}) => new Promise(resolve => dialogSetter({ title, value, input: true, resolve, ...opts }));

let toastSetter = null;
export function ToastHost() {
  const [t, setT] = useState(null);
  toastSetter = setT;
  useEffect(() => { if (t && !t.sticky) { const h = setTimeout(() => setT(null), t.ms || 3500); return () => clearTimeout(h); } }, [t]);
  if (!t) return null;
  return (
    <div className="toast">
      <span>{t.text}</span>
      {t.action && <button onClick={() => { t.action.onClick(); setT(null); }}>{t.action.label}</button>}
      <button className="toast-x" onClick={() => setT(null)}>✕</button>
    </div>
  );
}
export const toast = (text, opts = {}) => toastSetter?.({ text, ...opts, key: Date.now() });
