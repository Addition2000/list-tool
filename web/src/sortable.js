// 通用拖动排序：鼠标按住移动即可拖；手机长按 0.35 秒“抬起”后拖动，长按不动则当作右键菜单。
// 用于侧边栏（清单、分组）和任务步骤。
import { useEffect, useRef } from 'react';

let guard = 0; // 触摸拖动/长按刚结束时，屏蔽随后触发的系统右键菜单
export const touchRecently = () => Date.now() - guard < 1500;

/**
 * @param ref      容器（也是自动滚动的元素，除非提供 scroller）
 * @param opts.item      可拖项的选择器，元素上需有 data-id
 * @param opts.zones     (dragEl, overEl) => 允许的放置位置数组：'before' | 'after' | 'inside'，或 null 表示不能放
 * @param opts.onDrop    (dragEl, overEl, zone) => void；overEl 为 null 时表示放在末尾的空白处（需提供 endZone）
 * @param opts.onLongPress (el, x, y) => void  手机长按未移动
 * @param opts.endZone   末尾空白区域的选择器（可选）
 * @param opts.scroller  () => 需要自动滚动的元素（可选）
 * @param opts.handle    只能从这个选择器开始拖（可选）；用把手时手机上按住即可拖，不用长按
 * @param deps     依赖变化时重新绑定
 */
export function useSortable(ref, opts, deps = []) {
  const o = useRef(opts);
  o.current = opts;
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let st = null, raf = 0, suppressClick = false;

    const scroller = () => o.current.scroller?.() || root;
    const clearMarks = () => root.querySelectorAll('.drop-before,.drop-after,.drop-inside').forEach(e => e.classList.remove('drop-before', 'drop-after', 'drop-inside'));
    const itemAt = (x, y) => {
      const el = document.elementFromPoint(x, y);
      if (!el || !root.contains(el)) return { el: null };
      const it = el.closest(o.current.item);
      if (it && root.contains(it)) return { el: it };
      if (o.current.endZone && el.closest(o.current.endZone)) return { el: null, end: true };
      return { el: null };
    };

    const lift = () => {
      st.dragging = true;
      st.scroll0 = scroller().scrollTop;
      st.el.classList.add('lifting');
      st.el.style.pointerEvents = 'none';
      document.body.classList.add('sorting');
      try { window.getSelection()?.removeAllRanges(); } catch { /* ignore */ }
      if (st.touch) try { navigator.vibrate?.(15); } catch { /* ignore */ }
      raf = requestAnimationFrame(tick);
    };
    const update = () => {
      st.el.style.transform = `translateY(${st.ly - st.y + (scroller().scrollTop - st.scroll0)}px)`;
      clearMarks();
      st.over = null; st.zone = null;
      const { el, end } = itemAt(st.lx, st.ly);
      if (end && o.current.endZone) { st.zone = 'end'; root.querySelector(o.current.endZone)?.classList.add('drop-inside'); return; }
      if (!el || el === st.el) return;
      const zones = o.current.zones(st.el, el);
      if (!zones?.length) return;
      const r = el.getBoundingClientRect(), f = (st.ly - r.top) / r.height;
      let zone;
      if (zones.includes('inside') && (zones.length === 1 || (f > 0.25 && f < 0.75))) zone = 'inside';
      else zone = f < 0.5 ? (zones.includes('before') ? 'before' : 'after') : (zones.includes('after') ? 'after' : 'before');
      if (!zones.includes(zone)) return;
      st.over = el; st.zone = zone;
      el.classList.add('drop-' + zone);
    };
    const tick = () => {
      if (!st?.dragging) { raf = 0; return; }
      const sc = scroller(), r = sc.getBoundingClientRect();
      let v = 0;
      if (st.ly < r.top + 50) v = -Math.min(16, (r.top + 50 - st.ly) / 3);
      else if (st.ly > r.bottom - 50) v = Math.min(16, (st.ly - (r.bottom - 50)) / 3);
      if (v) { sc.scrollTop += v; update(); }
      raf = requestAnimationFrame(tick);
    };
    const cleanup = () => {
      if (!st) return;
      clearTimeout(st.timer);
      cancelAnimationFrame(raf); raf = 0;
      st.el.classList.remove('lifting');
      st.el.style.transform = ''; st.el.style.pointerEvents = '';
      document.body.classList.remove('sorting');
      clearMarks();
      st = null;
    };
    const finish = () => {
      if (!st) return;
      if (!st.dragging) { clearTimeout(st.timer); st = null; return; }
      const { el, over, zone, moved, lx, ly, touch } = st;
      // 拖完后紧跟着的那次点击不算数（鼠标是立刻触发，触摸会晚一点）
      suppressClick = true; setTimeout(() => { suppressClick = false; }, touch ? 400 : 0);
      cleanup();
      if (zone === 'end') o.current.onDrop(el, null, 'end');
      else if (moved && over && zone) o.current.onDrop(el, over, zone);
      else if (!moved && touch) o.current.onLongPress?.(el, lx, ly);
    };
    const begin = (e, x, y, touch) => {
      if (o.current.handle ? !e.target.closest(o.current.handle) : e.target.closest('input,textarea,[contenteditable],.no-drag')) return false;
      const el = e.target.closest(o.current.item);
      if (!el || !root.contains(el) || el.dataset.nodrag) return false;
      st = { el, x, y, lx: x, ly: y, touch, dragging: false, moved: false, over: null, zone: null };
      return true;
    };

    // ---- 鼠标 ----
    const onMouseDown = e => {
      if (e.button !== 0 || st) return;
      if (!begin(e, e.clientX, e.clientY, false)) return;
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    };
    const onMouseMove = e => {
      if (!st) return;
      st.lx = e.clientX; st.ly = e.clientY;
      if (!st.dragging) {
        if (Math.hypot(st.lx - st.x, st.ly - st.y) < 6) return;
        lift();
      }
      e.preventDefault();
      if (Math.abs(st.ly - st.y) > 4) st.moved = true;
      update();
    };
    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      finish();
    };

    // ---- 触摸 ----
    const onTouchStart = e => {
      if (e.touches.length !== 1 || st) return;
      const t = e.touches[0];
      if (!begin(e, t.clientX, t.clientY, true)) return;
      guard = Date.now();
      if (o.current.handle) lift();
      else st.timer = setTimeout(() => { if (st && !st.dragging) lift(); }, 350);
    };
    const onTouchMove = e => {
      if (!st || !st.touch) return;
      const t = e.touches[0];
      st.lx = t.clientX; st.ly = t.clientY;
      if (!st.dragging) {
        if (Math.hypot(st.lx - st.x, st.ly - st.y) > 10) { clearTimeout(st.timer); st = null; }
        return;
      }
      e.preventDefault();
      if (Math.abs(st.ly - st.y) > 6) st.moved = true;
      update();
    };
    const onTouchEnd = () => { if (st?.touch) { guard = Date.now(); finish(); } };
    const onClick = e => { if (suppressClick) { e.stopPropagation(); e.preventDefault(); } };
    const onContext = e => { if ((st?.dragging || touchRecently()) && e.target.closest(o.current.item)) { e.preventDefault(); e.stopPropagation(); } };

    root.addEventListener('mousedown', onMouseDown);
    root.addEventListener('touchstart', onTouchStart, { passive: true });
    root.addEventListener('touchmove', onTouchMove, { passive: false });
    root.addEventListener('touchend', onTouchEnd);
    root.addEventListener('touchcancel', cleanup);
    root.addEventListener('click', onClick, true);
    root.addEventListener('contextmenu', onContext, true);
    return () => {
      cleanup();
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      root.removeEventListener('mousedown', onMouseDown);
      root.removeEventListener('touchstart', onTouchStart);
      root.removeEventListener('touchmove', onTouchMove);
      root.removeEventListener('touchend', onTouchEnd);
      root.removeEventListener('touchcancel', cleanup);
      root.removeEventListener('click', onClick, true);
      root.removeEventListener('contextmenu', onContext, true);
    };
  }, deps);
}

// 把 dragId 放到 ids 中 targetId 的前/后，返回新顺序
export function moveId(ids, dragId, targetId, after) {
  const out = ids.filter(x => x !== dragId);
  let i = targetId == null ? out.length : out.indexOf(targetId);
  if (i < 0) i = out.length;
  else if (after) i += 1;
  out.splice(i, 0, dragId);
  return out;
}
