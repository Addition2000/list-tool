// 任务底色：预设颜色 + 自定义调色盘
import { useEffect, useState } from 'react';
import { Modal } from './ui.jsx';

// 键名沿用旧版本（pink/green/cyan/purple/orange/yellow），保证数据兼容
export const TASK_COLORS = {
  pink: ['粉', '#ec5f8e'], red: ['红', '#e5484d'], orange: ['橙', '#f0a04b'], yellow: ['黄', '#e6c84a'],
  lime: ['黄绿', '#a3c94a'], green: ['绿', '#5ccf7e'], teal: ['青绿', '#3cbfa8'], cyan: ['青', '#5cc6dc'],
  blue: ['蓝', '#4a8cf0'], indigo: ['靛', '#6f6fe8'], purple: ['紫', '#b36ee0'], gray: ['灰', '#9a9a9a'],
};
const HEX = /^#[0-9a-f]{6}$/i;

// 任务的 color 字段：预设键名，或自定义的 #rrggbb
export function colorOf(c) {
  if (!c) return null;
  if (TASK_COLORS[c]) return TASK_COLORS[c][1];
  return HEX.test(c) ? c : null;
}
export function colorName(c) {
  if (TASK_COLORS[c]) return TASK_COLORS[c][0];
  return HEX.test(c || '') ? c.toUpperCase() : '无';
}

export function recentColors() {
  try { return JSON.parse(localStorage.getItem('qd.recentColors') || '[]').filter(c => HEX.test(c)).slice(0, 8); } catch { return []; }
}
function remember(c) {
  const list = [c, ...recentColors().filter(x => x.toLowerCase() !== c.toLowerCase())].slice(0, 8);
  localStorage.setItem('qd.recentColors', JSON.stringify(list));
}

// ---- HSL <-> HEX ----
function hslToHex(h, s, l) {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return '#' + [f(0), f(8), f(4)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}
function hexToHsl(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const l = (max + min) / 2;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  return [Math.round((h * 60 + 360) % 360), Math.round(s * 100), Math.round(l * 100)];
}

function Slider({ label, val, max, bg, onChange }) {
  return (
    <label className="cp-slider">
      <span>{label}</span>
      <input type="range" min="0" max={max} value={val} onChange={e => onChange(+e.target.value)} style={{ background: bg }} />
      <em>{val}</em>
    </label>
  );
}

// pickColor({ value, set })：打开自定义调色盘
export function pickColor(opts) { window.dispatchEvent(new CustomEvent('qd-pick-color', { detail: opts })); }

export function ColorPickerHost() {
  const [req, setReq] = useState(null);
  useEffect(() => {
    const h = e => setReq(e.detail);
    window.addEventListener('qd-pick-color', h);
    return () => window.removeEventListener('qd-pick-color', h);
  }, []);
  if (!req) return null;
  return <ColorPicker {...req} onClose={() => setReq(null)} />;
}

function ColorPicker({ value, set, onClose }) {
  const start = colorOf(value) || '#5ccf7e';
  const [hsl, setHsl] = useState(hexToHsl(start));
  const [hexText, setHexText] = useState(start);
  const hex = hslToHex(...hsl);
  useEffect(() => { setHexText(hex); }, [hex]);
  const [h, s, l] = hsl;
  const apply = c => { remember(c); set(c); onClose(); };
  const fromHex = v => { setHexText(v); if (HEX.test(v)) setHsl(hexToHsl(v)); };
  const recent = recentColors();

  return (
    <Modal title="自定义颜色" onClose={onClose}>
      <div className="cp">
        <div className="cp-preview">
          <div className="cp-swatch" style={{ background: hex }} />
          <div className="cp-sample" style={{ background: `color-mix(in srgb, ${hex} 15%, var(--bg))` }}>
            <i className="check" /> 任务底色预览
          </div>
        </div>
        <Slider label="色相" val={h} max={360} onChange={v => setHsl([v, s, l])}
          bg="linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)" />
        <Slider label="饱和度" val={s} max={100} onChange={v => setHsl([h, v, l])}
          bg={`linear-gradient(90deg,${hslToHex(h, 0, l)},${hslToHex(h, 100, l)})`} />
        <Slider label="亮度" val={l} max={100} onChange={v => setHsl([h, s, v])}
          bg={`linear-gradient(90deg,#000,${hslToHex(h, s, 50)},#fff)`} />
        <div className="cp-row">
          <span className="muted small">色值</span>
          <input className="input cp-hex" value={hexText} maxLength={7} onChange={e => fromHex(e.target.value.trim())} />
        </div>
        <div className="cp-row">
          <span className="muted small">预设</span>
          <div className="swatches">
            {Object.entries(TASK_COLORS).map(([k, [n, c]]) => <button key={k} className="swatch" title={n} style={{ background: c }} onClick={() => fromHex(c)} />)}
          </div>
        </div>
        {recent.length > 0 && (
          <div className="cp-row">
            <span className="muted small">最近</span>
            <div className="swatches">{recent.map(c => <button key={c} className="swatch" title={c} style={{ background: c }} onClick={() => fromHex(c)} />)}</div>
          </div>
        )}
        <div className="dp-foot">
          <span className="spacer" />
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn btn-primary" onClick={() => apply(hex)}>使用这个颜色</button>
        </div>
      </div>
    </Modal>
  );
}
