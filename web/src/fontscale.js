// 字体大小：只放大文字，不放大图标和间距。电脑端 Ctrl + = / Ctrl + - / Ctrl + 0，或按住 Ctrl 滚动滚轮
import { toast } from './ui.jsx';

export const STEPS = [0.85, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6];
const KEY = 'qd.fontScale';
const listeners = new Set();

export function getScale() {
  const v = parseFloat(localStorage.getItem(KEY));
  return STEPS.includes(v) ? v : 1;
}
export function setScale(v, { notify = false } = {}) {
  v = STEPS.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a), 1);
  localStorage.setItem(KEY, String(v));
  document.documentElement.style.setProperty('--fs', String(v));
  listeners.forEach(fn => fn(v));
  if (notify) toast(`字体大小 ${Math.round(v * 100)}%`, { ms: 1200, id: 'fontscale' });
}
export function step(dir) {
  const i = STEPS.indexOf(getScale());
  setScale(dir === 0 ? 1 : STEPS[Math.max(0, Math.min(STEPS.length - 1, i + dir))], { notify: true });
}
export function onScale(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function startFontScale() {
  document.documentElement.style.setProperty('--fs', String(getScale()));
  document.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (e.key === '=' || e.key === '+' || e.code === 'NumpadAdd') { e.preventDefault(); step(1); }
    else if (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') { e.preventDefault(); step(-1); }
    else if (e.key === '0' || e.code === 'Numpad0') { e.preventDefault(); step(0); }
  });
  let acc = 0, last = 0;
  window.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault(); // 不让浏览器整体缩放页面
    const now = Date.now();
    if (now - last > 400) acc = 0;
    last = now; acc += e.deltaY;
    if (Math.abs(acc) >= 80) { step(acc < 0 ? 1 : -1); acc = 0; }
  }, { passive: false });
}
