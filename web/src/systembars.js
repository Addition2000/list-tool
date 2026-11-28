// 安卓：让状态栏、导航栏的底色和网页最上方/最下方的颜色保持一致（抽屉、设置页、深色模式都会跟着变）
import { registerPlugin } from '@capacitor/core';
import { isAndroid } from './platform.js';

const Bars = isAndroid ? registerPlugin('SystemBars') : null;

function rgb(str) {
  const m = str && str.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const [r, g, b, a = 1] = m[1].split(',').map(Number);
  return { r, g, b, a };
}
const hex = c => '#' + [c.r, c.g, c.b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');

// 取某一点上第一个不透明的背景色（跳过半透明遮罩）
function colorAt(x, y) {
  for (const el of document.elementsFromPoint(x, y)) {
    const c = rgb(getComputedStyle(el).backgroundColor);
    if (c && c.a >= 0.99) return c;
  }
  return rgb(getComputedStyle(document.body).backgroundColor) || { r: 255, g: 255, b: 255 };
}

let last = '', raf = 0;
function update() {
  raf = 0;
  const x = 8, top = colorAt(x, 1), bottom = colorAt(x, window.innerHeight - 1);
  const lum = (0.299 * top.r + 0.587 * top.g + 0.114 * top.b) / 255;
  const args = { top: hex(top), bottom: hex(bottom), dark: lum < 0.5 };
  const key = JSON.stringify(args);
  if (key === last) return;
  last = key;
  Bars.set(args).catch(() => {});
}
const schedule = () => { if (!raf) raf = requestAnimationFrame(update); };

export function startSystemBars() {
  if (!Bars) return;
  // 界面结构、主题、抽屉开合都会触发；动画结束后再取一次
  new MutationObserver(() => { schedule(); setTimeout(schedule, 320); })
    .observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
  window.addEventListener('resize', schedule);
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', schedule);
  schedule();
}
