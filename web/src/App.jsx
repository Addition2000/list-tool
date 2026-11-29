import { useEffect, useMemo, useRef, useState, useCallback, memo } from 'react';
import {
  Menu as MenuIcon, Search, Settings as SettingsIcon, Plus, FolderPlus, Star, Sun, CalendarDays, Bell, Repeat, StickyNote,
  MoreHorizontal, ArrowUpDown, Lightbulb, ChevronDown, ChevronRight, X, Trash2, Pencil, Palette as PaletteIcon, FolderInput, ArrowUp, ArrowDown,
  RefreshCw, CloudOff, Cloud, AlertCircle, ListTodo, Eye, EyeOff, CalendarCheck, CalendarX, CircleCheck, Folder, Paperclip,
  CalendarRange, LayoutList, ChevronLeft, Inbox, Moon, Download, Hash, CornerDownLeft, Zap, SidebarSimple,
} from './icons.jsx';
import * as S from './store.js';
import * as L from './logic.js';
import { todayStr, dateStr, addDays, nextMonday, friendlyDate, friendlyDateTime, todayTitle, repeatLabel, atTime, laterToday, REPEAT_PRESETS, parseDate } from './dates.js';
import { useSortable, moveId } from './sortable.js';
import { useStore, ListIcon, Menu, DialogHost, ToastHost, confirmDialog, promptDialog, toast, SMART_ICONS } from './ui.jsx';
import Detail, { CustomRepeatHost } from './Detail.jsx';
import * as Vault from './vault.js';
import { DatePickerHost, pickDate } from './DatePicker.jsx';
import { TASK_COLORS, colorOf, pickColor, recentColors, ColorPickerHost } from './ColorPicker.jsx';
import Palette from './Palette.jsx';
import * as IE from './importExport.js';
import { saveFile } from './platform.js';
import { parseQuickAdd, describe, hasParsed } from './quickadd.js';
import Settings from './Settings.jsx';
import * as Reminders from './reminders.js';
import * as Updater from './updater.js';
import { isAndroid } from './platform.js';

const EMOJIS = ['', '📋', '🏠', '💼', '🎓', '🔬', '🧬', '💻', '📚', '🛒', '💰', '🏃', '✈️', '🎮', '🎬', '🎵', '🍳', '🐱', '💡', '❤️', '⭐', '🌱', '📝', '🎯', '🔧', '📦', '🧠', '🤖'];

export { TASK_COLORS } from './ColorPicker.jsx';

export default function App() {
  useStore();
  const [view, setView] = useState(() => {
    // 保险：上次启动没能正常显示出来（例如卡死后被关掉），这次就从“今天”打开，避免一直白屏
    const crashed = localStorage.getItem('qd.booting') === '1';
    localStorage.setItem('qd.booting', '1');
    if (crashed) return 'myday';
    const sv = localStorage.getItem('qd.startView') || 'last';
    return sv === 'last' ? (localStorage.getItem('qd.view') || 'myday') : sv;
  });
  useEffect(() => { requestAnimationFrame(() => requestAnimationFrame(() => localStorage.removeItem('qd.booting'))); }, []);
  const [sideCollapsed, setSideCollapsed] = useState(() => localStorage.getItem('qd.sideCollapsed') === '1');
  const toggleSide = () => setSideCollapsed(c => { localStorage.setItem('qd.sideCollapsed', c ? '0' : '1'); return !c; });
  // 手机上侧边栏是抽屉：和电脑端同一个侧边栏，从左边滑出
  const [drawer, setDrawer] = useState(false);
  const isNarrow = () => window.innerWidth <= 760;
  const sideButton = () => (isNarrow() ? setDrawer(d => !d) : toggleSide());
  const [selected, setSelected] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);  // false 或要打开的标签页
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [menu, setMenu] = useState(null);
  const [theme, setTheme] = useState(() => localStorage.getItem('qd.theme') || 'system');

  useEffect(() => {
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    localStorage.setItem('qd.theme', theme);
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
  // 本地数据文件：自动保存；重装后发现旧数据时提示恢复
  useEffect(() => {
    Vault.start();
    Vault.restorable().then(n => {
      if (n) toast(`在数据文件夹里找到 ${n} 个任务`, { sticky: true, action: { label: '恢复', onClick: () => Vault.restore().then(r => toast(`已恢复 ${r.tasks} 个任务`)) } });
    });
  }, []);

  useEffect(() => { localStorage.setItem('qd.view', view); }, [view]);
  // 视图不存在时（例如清单在其他设备被删除）回到“今天”
  const viewExists = !!L.viewInfo(view);
  useEffect(() => { if (!viewExists) setView('myday'); }, [viewExists]);
  // “清单”页只在手机布局存在；窗口变宽时回到“今天”
  useEffect(() => {
    const fix = () => { if (!isNarrow()) setDrawer(false); };
    fix(); window.addEventListener('resize', fix);
    return () => window.removeEventListener('resize', fix);
  }, [view]);

  // 启动 5 秒后检查一次更新（每天最多一次，可在设置里关闭）
  useEffect(() => {
    const h = setTimeout(() => Updater.autoCheck(v => toast(`发现新版本 ${v.version}`, { sticky: true, action: { label: '查看', onClick: () => setSettingsOpen('update') } })), 5000);
    return () => clearTimeout(h);
  }, []);

  useEffect(() => {
    Reminders.start((t, clicked) => {
      if (clicked) { setView(t.listId); setSelected(t.id); }
      else toast('⏰ ' + (t.title || '提醒'), { action: { label: '查看', onClick: () => { setView(t.listId); setSelected(t.id); } }, ms: 10000 });
    });
  }, []);

  // 安卓返回键
  const backRef = useRef();
  backRef.current = () => {
    if (paletteOpen) return setPaletteOpen(false), true;
    if (menu) return setMenu(null), true;
    if (settingsOpen) return setSettingsOpen(false), true;
    if (selected) return setSelected(null), true;
    if (drawer) return setDrawer(false), true;
    return false;
  };
  useEffect(() => {
    if (!isAndroid) return;
    let h;
    import('@capacitor/app').then(({ App: CapApp }) => {
      h = CapApp.addListener('backButton', () => { if (!backRef.current()) CapApp.minimizeApp(); });
    });
    return () => { h?.then?.(x => x.remove()); };
  }, []);

  useEffect(() => {
    const key = e => {
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === 'Escape' && !menu && !settingsOpen && !paletteOpen) setSelected(null);
      if (mod && ['k', 'p', 'f'].includes(e.key.toLowerCase())) { e.preventDefault(); setPaletteOpen(true); }
      if (mod && e.key.toLowerCase() === 'n') { e.preventDefault(); document.querySelector('.add-input')?.focus(); }
      if (mod && e.key === ',') { e.preventDefault(); setSettingsOpen(true); }
      if (mod && e.key === '\\') { e.preventDefault(); sideButton(); }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [menu, settingsOpen, paletteOpen]);

  const go = v => { setView(v); setSelected(null); setDrawer(false); };
  const openMenu = useCallback((e, items, title) => {
    e.preventDefault(); e.stopPropagation();
    const r = e.currentTarget?.getBoundingClientRect?.();
    const x = e.clientX || (r ? r.left : 100), y = e.clientY || (r ? r.bottom : 100);
    setMenu({ x, y, items, title });
  }, []);

  const commands = [
    { label: '新建任务', hint: 'Ctrl N', icon: Plus, run: () => setTimeout(() => document.querySelector('.add-input')?.focus(), 50) },
    { label: '新建清单', icon: Plus, run: () => newList(go) },
    { label: '新建分组', icon: FolderPlus, run: newGroup },
    { label: '立即同步', icon: RefreshCw, keywords: 'sync tongbu', run: () => S.sync() },
    { label: '切换深色 / 浅色', icon: Moon, keywords: 'theme dark light', run: () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark') },
    { label: '设置', hint: 'Ctrl ,', icon: SettingsIcon, run: () => setSettingsOpen(true) },
    { label: sideCollapsed ? '展开侧边栏' : '收起侧边栏', hint: 'Ctrl \\', icon: SidebarSimple, run: sideButton },
    { label: '导出完整备份', icon: Download, keywords: 'export backup', run: async () => { const f = IE.exportJSON(); toast((await saveFile(f.name, f.content, f.mime)) || '已导出 ' + f.name); } },
  ];

  const selTask = selected ? S.get(selected) : null;

  return (
    <div className={'app' + (selTask ? ' has-detail' : '') + (sideCollapsed ? ' side-collapsed' : '') + (drawer ? ' drawer-open' : '')}>
      <Sidebar view={view} go={go} openMenu={openMenu} openSettings={() => { setDrawer(false); setSettingsOpen(true); }} openPalette={() => { setDrawer(false); setPaletteOpen(true); }} toggleSide={sideButton} />
      {drawer && <div className="drawer-scrim" onClick={() => setDrawer(false)} />}
      {<TaskView view={view} selected={selected} setSelected={setSelected} openMenu={openMenu} go={go} openPalette={() => setPaletteOpen(true)} sideCollapsed={sideCollapsed} toggleSide={sideButton} />}
      {selTask && <div className="sheet-scrim" onClick={() => setSelected(null)} />}
      {selTask && <Detail task={selTask} onClose={() => setSelected(null)} openMenu={openMenu} taskMenu={taskMenu} />}
      {settingsOpen && <Settings onClose={() => setSettingsOpen(false)} theme={theme} setTheme={setTheme} initialTab={typeof settingsOpen === 'string' ? settingsOpen : undefined} />}
      {paletteOpen && <Palette onClose={() => setPaletteOpen(false)} go={go} commands={commands} openTask={t => { setView(t.listId); setSelected(t.id); }} />}
      {menu && <Menu {...menu} onClose={() => setMenu(null)} />}
      <CustomRepeatHost />
      <DatePickerHost />
      <ColorPickerHost />
      <DialogHost />
      <ToastHost />
    </div>
  );
}

async function newList(go) { const l = S.addList({ title: '无标题清单' }); go(l.id); setTimeout(() => document.querySelector('.view-title-input')?.select(), 60); }
async function newGroup() {
  const name = await promptDialog('新建分组', '', { placeholder: '分组名称' });
  if (name?.trim()) S.put({ id: S.uid(), type: 'group', title: name.trim(), order: Date.now() });
}

const TAB_ROOTS = ['myday', 'important', 'planned'];

// ================= 侧边栏 =================
function SyncBadge() {
  const st = S.syncState;
  if (S.syncType() === 'none') return <span className="sync-badge" title="仅本机，未开启同步"><CloudOff size={14} /></span>;
  const map = {
    syncing: [RefreshCw, '同步中…', 'spin'],
    ok: [Cloud, '已同步 ' + (st.lastSync ? new Date(st.lastSync).toLocaleTimeString() : ''), ''],
    error: [AlertCircle, '同步失败：' + st.error, 'warn'],
    offline: [CloudOff, '离线，联网后自动同步', 'warn'],
    auth: [AlertCircle, '同步账号失效：' + (st.error || '请到设置里重新连接'), 'warn'],
  };
  const [I, tip, cls] = map[st.status] || [Cloud, '等待同步', ''];
  return <button className={'sync-badge ' + cls} title={tip} onClick={() => S.sync()}><I size={14} /></button>;
}

function Sidebar({ view, go, openMenu, openSettings, openPalette, toggleSide }) {
  const counts = L.counts();
  const st = S.settings();
  const lists = S.lists();
  const groups = S.groups();
  const [dragOver, setDragOver] = useState(null);
  const [collapsed, setCollapsed] = useState(() => JSON.parse(localStorage.getItem('qd.collapsed') || '{}'));
  const toggleGroup = id => { const c = { ...collapsed, [id]: !collapsed[id] }; setCollapsed(c); localStorage.setItem('qd.collapsed', JSON.stringify(c)); };

  const dropProps = id => ({
    onDragOver: e => { if (e.dataTransfer.types.includes('text/task')) { e.preventDefault(); setDragOver(id); } },
    onDragLeave: () => setDragOver(null),
    onDrop: e => {
      e.preventDefault(); setDragOver(null);
      const tid = e.dataTransfer.getData('text/task'); const t = S.get(tid);
      if (!t) return;
      if (id === 'myday') S.update(tid, { myDay: todayStr(), myDayHidden: null });
      else if (id === 'important') S.update(tid, { important: true });
      else if (id === 'planned') S.update(tid, { dueDate: t.dueDate || todayStr() });
      else if (!L.SMART[id]) { S.update(tid, { listId: id, order: S.nextOrder(id, S.settings().addToTop) }); toast(`已移动到「${S.get(id)?.title}」`); }
    },
  });

  // 拖动排序：清单可以在分组之间移动，分组之间也能调整顺序
  const navRef = useRef();
  useSortable(navRef, {
    item: '[data-sort]',
    endZone: '.nav-end',
    zones: (drag, over) => {
      const dk = drag.dataset.sort, ok = over.dataset.sort;
      if (dk === 'list') return ok === 'list' ? ['before', 'after'] : ok === 'group' ? ['inside'] : null;
      if (dk === 'group') return ok === 'group' ? ['before', 'after'] : null;
      return null;
    },
    onDrop: (drag, over, zone) => {
      const id = drag.dataset.id;
      if (drag.dataset.sort === 'group') {
        const ids = moveId(S.groups().map(g => g.id), id, over ? over.dataset.id : null, zone === 'after');
        S.putMany(ids.map((gid, i) => ({ ...S.get(gid), order: i + 1 })).filter(g => g.order !== S.get(g.id).order));
        return;
      }
      const all = S.lists().filter(l => !l.builtin);
      const validGroup = gid => (gid && S.get(gid) ? gid : null);
      let gid, targetId = null, after = false;
      if (zone === 'end') gid = null;
      else if (zone === 'inside') gid = over.dataset.id;
      else { const t = S.get(over.dataset.id); gid = validGroup(t.groupId); targetId = t.id; after = zone === 'after'; }
      const ids = moveId(all.filter(l => validGroup(l.groupId) === gid && l.id !== id).map(l => l.id), id, targetId, after);
      const changed = ids.map((lid, i) => ({ ...S.get(lid), order: i + 1, groupId: gid })).filter(l => { const o = S.get(l.id); return o.order !== l.order || validGroup(o.groupId) !== gid; });
      if (changed.length) S.putMany(changed);
      if (zone === 'inside' && collapsed[gid]) toggleGroup(gid);
    },
    onLongPress: (el, x, y) => {
      const r = S.get(el.dataset.id);
      if (r) openMenu({ preventDefault() {}, stopPropagation() {}, clientX: x, clientY: y }, r.type === 'group' ? groupMenu(r) : listMenu(r, go), r.title);
    },
  }, []);

  const listRow = (l, depth = 0) => (
    <button key={l.id} data-sort={l.builtin ? undefined : 'list'} data-id={l.id} className={'nav-item' + (view === l.id ? ' active' : '') + (dragOver === l.id ? ' drop' : '')} style={{ paddingLeft: 12 + depth * 16 }}
      onClick={() => go(l.id)} onContextMenu={e => openMenu(e, listMenu(l, go), l.title)} {...dropProps(l.id)}>
      <span className="nav-icon">{l.emoji ? <span className="emoji">{l.emoji}</span> : l.builtin ? <Inbox size={16} /> : <i className="list-dot" style={{ background: colorOf(l.color) || 'var(--faint)' }} />}</span>
      <span className="nav-label">{l.title}</span>
      {counts.perList[l.id] ? <span className="nav-count">{counts.perList[l.id]}</span> : null}
    </button>
  );
  const ungrouped = lists.filter(l => !l.builtin && (!l.groupId || !S.get(l.groupId)));

  return (
    <aside className="sidebar">
      <div className="side-top">
        <button className="icon-btn side-toggle" onClick={toggleSide} title="收起侧边栏 (Ctrl+\\)"><SidebarSimple size={17} /></button>
        <span className="app-name">List tool</span>
        <SyncBadge />
        <button className="icon-btn" onClick={openSettings} title="设置 (Ctrl+,)"><SettingsIcon size={16} /></button>
      </div>
      <button className="search-btn" onClick={openPalette}><Search size={14} /><span>搜索或执行命令</span><kbd>Ctrl K</kbd></button>
      <nav className="nav" ref={navRef}>
        <div className="nav-title">Main</div>
        {Object.values(L.SMART).filter(s => st.smart[s.id] !== false).map(s => {
          const I = SMART_ICONS[s.icon];
          return (
            <button key={s.id} className={'nav-item' + (view === s.id ? ' active' : '') + (dragOver === s.id ? ' drop' : '')} onClick={() => go(s.id)} {...dropProps(s.id)}>
              <span className="nav-icon"><I size={16} /></span>
              <span className="nav-label">{s.title}</span>
              {s.id !== 'completed' && counts[s.id] ? <span className="nav-count">{counts[s.id]}</span> : null}
            </button>
          );
        })}
        <div className="nav-title">
          <span>List</span>
          <span className="nav-title-actions">
            <button className="icon-btn sm" title="新建分组" onClick={newGroup}><FolderPlus size={14} /></button>
            <button className="icon-btn sm" title="新建清单" onClick={() => newList(go)}><Plus size={15} /></button>
          </span>
        </div>
        {lists.filter(l => l.builtin).map(l => listRow(l))}
        {groups.map(g => {
          const gl = lists.filter(l => l.groupId === g.id);
          return (
            <div key={g.id}>
              <button className="nav-item group-head" data-sort="group" data-id={g.id} onClick={() => toggleGroup(g.id)} onContextMenu={e => openMenu(e, groupMenu(g), g.title)}>
                <span className="nav-icon">{collapsed[g.id] ? <ChevronRight size={14} /> : <ChevronDown size={14} />}</span>
                <span className="nav-label">{g.title}</span>
                <span className="nav-more" onClick={e => openMenu(e, groupMenu(g), g.title)}><MoreHorizontal size={14} /></span>
              </button>
              {!collapsed[g.id] && (gl.length ? gl.map(l => listRow(l, 1)) : <div className="group-empty">把清单拖到这里</div>)}
            </div>
          );
        })}
        {ungrouped.map(l => listRow(l))}
        <div className="nav-end" />
      </nav>
    </aside>
  );
}

function groupMenu(g) {
  return [
    { label: '重命名分组', icon: Pencil, onClick: async () => { const n = await promptDialog('重命名分组', g.title); if (n?.trim()) S.update(g.id, { title: n.trim() }); } },
    { label: '取消分组', icon: Trash2, danger: true, onClick: () => { S.putMany(S.lists().filter(l => l.groupId === g.id).map(l => ({ ...l, groupId: null }))); S.remove(g.id); } },
  ];
}

export function listMenu(l, go) {
  if (l.builtin) return [{ label: '重命名清单', icon: Pencil, onClick: async () => { const n = await promptDialog('重命名清单', l.title); if (n?.trim()) S.update(l.id, { title: n.trim() }); } }, colorMenu(l)];
  const groups = S.groups();
  const ls = S.lists().filter(x => !x.builtin);
  const idx = ls.findIndex(x => x.id === l.id);
  return [
    { label: '重命名清单', icon: Pencil, onClick: async () => { const n = await promptDialog('重命名清单', l.title); if (n?.trim()) S.update(l.id, { title: n.trim() }); } },
    { label: '图标', icon: ListTodo, items: EMOJIS.map(e => ({ label: e ? e : '默认图标', checked: (l.emoji || '') === e, onClick: () => S.update(l.id, { emoji: e }) })) },
    colorMenu(l),
    { label: '移动到分组', icon: FolderInput, items: [{ label: '不分组', checked: !l.groupId, onClick: () => S.update(l.id, { groupId: null }) }, ...groups.map(g => ({ label: g.title, checked: l.groupId === g.id, onClick: () => S.update(l.id, { groupId: g.id }) }))] },
    { label: '上移', icon: ArrowUp, disabled: idx <= 0, onClick: () => swapOrder(ls[idx], ls[idx - 1]) },
    { label: '下移', icon: ArrowDown, disabled: idx >= ls.length - 1, onClick: () => swapOrder(ls[idx], ls[idx + 1]) },
    { label: '复制清单', icon: FolderInput, onClick: () => {
      const nl = S.addList({ title: l.title + ' 副本', color: l.color, emoji: l.emoji, groupId: l.groupId });
      S.putMany(S.tasks().filter(t => t.listId === l.id && !t.completed).map(t => ({ ...t, id: S.uid(), listId: nl.id, steps: (t.steps || []).map(s => ({ ...s, id: S.uid() })) })));
      go?.(nl.id);
    } },
    '-',
    { label: '删除清单', icon: Trash2, danger: true, onClick: async () => {
      if (await confirmDialog('删除清单', `“${l.title}”及其中所有任务将被永久删除。`, { danger: true, ok: '删除' })) { S.deleteList(l.id); go?.('myday'); }
    } },
  ];
}
function swapOrder(a, b) {
  if (!a || !b) return;
  const ao = a.order ?? 0, bo = b.order ?? 0;
  S.putMany([{ ...a, order: bo === ao ? bo - 1 : bo }, { ...b, order: ao }]);
}
// 清单颜色：这个清单里所有任务的底色
function colorMenu(l) {
  const set = c => S.update(l.id, { color: c });
  return { label: '清单颜色', icon: PaletteIcon, items: [
    { label: '无', checked: !colorOf(l.color), onClick: () => set(null) },
    ...Object.entries(TASK_COLORS).map(([k, [n, c]]) => ({ label: n, swatch: c, checked: l.color === k, onClick: () => set(k) })),
    ...recentColors().filter(c => !Object.values(TASK_COLORS).some(([, p]) => p === c)).slice(0, 4).map(c => ({ label: c.toUpperCase(), swatch: c, checked: l.color === c, onClick: () => set(c) })),
    '-',
    { label: '自定义颜色…', icon: PaletteIcon, onClick: () => pickColor({ value: l.color, set }) },
  ] };
}

// ================= 任务右键菜单 =================
export function taskMenu(t, after) {
  const lists = S.lists();
  const today = todayStr();
  return [
    { label: S.inMyDay(t) ? '移出“今天”' : '放进“今天”', icon: Sun, onClick: () => L.toggleMyDay(t) },
    { label: t.important ? '取消标记' : '标记', icon: Star, onClick: () => L.toggleImportant(t) },
    { label: t.completed ? '标记为未完成' : '标记为已完成', icon: CircleCheck, onClick: () => L.toggleComplete(t) },
    '-',
    { label: '今天到期', icon: CalendarCheck, onClick: () => S.update(t.id, { dueDate: today, myDayHidden: null }) },
    { label: '明天到期', icon: CalendarDays, onClick: () => S.update(t.id, { dueDate: addDays(today, 1) }) },
    { label: '选择日期…', icon: CalendarDays, onClick: () => pickDate({ mode: 'date', value: t.dueDate, set: d => S.update(t.id, { dueDate: d, ...(d === today ? { myDayHidden: null } : {}) }) }) },
    t.dueDate && { label: '删除截止日期', icon: CalendarX, onClick: () => S.update(t.id, { dueDate: null }) },
    '-',
    { label: '移动任务到…', icon: FolderInput, items: lists.map(l => ({ label: (l.emoji ? l.emoji + ' ' : '') + l.title, checked: l.id === t.listId, onClick: () => S.update(t.id, { listId: l.id }) })) },
    { label: '创建副本', icon: Paperclip, onClick: () => S.addTask({ ...t, id: S.uid(), completed: false, completedAt: null, createdAt: Date.now(), steps: (t.steps || []).map(s => ({ ...s, id: S.uid() })) }) },
    '-',
    { label: '删除任务', icon: Trash2, danger: true, onClick: () => deleteTask(t, after) },
  ];
}

export async function deleteTask(t, after) {
  if (S.settings().confirmDelete && !(await confirmDialog('删除任务', `将永久删除“${t.title}”。`, { danger: true, ok: '删除任务' }))) return;
  S.remove(t.id);
  after?.();
  toast('已删除任务', { action: { label: '撤销', onClick: () => S.put({ ...t }) } });
}

// ================= 触屏拖动排序 =================
// 长按 ~0.4 秒抬起任务后拖动；不拖动直接松手则弹出任务菜单
let touchGuard = 0; // 屏蔽触屏长按产生的系统 contextmenu
function useTouchReorder(ref, view, onLongPress) {
  const cb = useRef(onLongPress);
  cb.current = onLongPress;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let st = null, raf = null, suppressClick = false;
    const rows = () => [...el.querySelectorAll('.task[data-drag="1"]')];
    const clearMarks = () => el.querySelectorAll('.drop-before,.drop-after').forEach(r => r.classList.remove('drop-before', 'drop-after'));
    const cleanup = () => {
      if (!st) return;
      clearTimeout(st.timer);
      cancelAnimationFrame(raf); raf = null;
      st.row.classList.remove('lifting');
      document.body.classList.remove('sorting');
      st.row.style.transform = ''; st.row.style.pointerEvents = '';
      clearMarks();
      st = null;
    };
    const update = () => {
      const { row } = st;
      row.style.transform = `translateY(${st.ly - st.y + (el.scrollTop - st.scroll0)}px)`;
      const under = document.elementFromPoint(st.lx, st.ly)?.closest('.task[data-drag="1"]');
      if (under && under !== row && el.contains(under)) {
        const r = under.getBoundingClientRect();
        st.target = under; st.after = st.ly > r.top + r.height / 2;
        clearMarks();
        under.classList.add(st.after ? 'drop-after' : 'drop-before');
      }
    };
    const tick = () => {
      if (!st?.dragging) { raf = null; return; }
      const r = el.getBoundingClientRect();
      let v = 0;
      if (st.ly < r.top + 70) v = -Math.min(18, (r.top + 70 - st.ly) / 4);
      else if (st.ly > r.bottom - 70) v = Math.min(18, (st.ly - (r.bottom - 70)) / 4);
      if (v) { el.scrollTop += v; update(); }
      raf = requestAnimationFrame(tick);
    };
    const onStart = e => {
      if (e.touches.length !== 1 || e.target.closest('.check,.star')) return;
      const row = e.target.closest('.task[data-drag="1"]');
      if (!row) return;
      touchGuard = Date.now();
      const t = e.touches[0];
      st = { id: row.dataset.id, row, x: t.clientX, y: t.clientY, lx: t.clientX, ly: t.clientY, scroll0: el.scrollTop, dragging: false, moved: false, target: null };
      st.timer = setTimeout(() => {
        if (!st) return;
        st.dragging = true; st.scroll0 = el.scrollTop;
        row.classList.add('lifting'); row.style.pointerEvents = 'none';
        document.body.classList.add('sorting');
        try { window.getSelection()?.removeAllRanges(); } catch { /* ignore */ }
        try { navigator.vibrate?.(15); } catch { /* ignore */ }
        raf = requestAnimationFrame(tick);
      }, 400);
    };
    const onMove = e => {
      if (!st) return;
      const t = e.touches[0];
      if (!st.dragging) {
        if (Math.hypot(t.clientX - st.x, t.clientY - st.y) > 10) { clearTimeout(st.timer); st = null; }
        return;
      }
      e.preventDefault();
      st.lx = t.clientX; st.ly = t.clientY;
      if (Math.abs(st.ly - st.y) > 6) st.moved = true;
      update();
    };
    const onEnd = () => {
      if (!st) return;
      touchGuard = Date.now();
      if (!st.dragging) { clearTimeout(st.timer); st = null; return; }
      suppressClick = true; setTimeout(() => { suppressClick = false; }, 450);
      const { id, target, after, moved, lx, ly } = st;
      let beforeId;
      if (moved && target) {
        if (!after) beforeId = target.dataset.id;
        else { const list = rows().filter(r => r !== st.row); beforeId = list[list.indexOf(target) + 1]?.dataset.id || null; }
      }
      cleanup();
      if (moved && target) L.reorder(view, id, beforeId);
      else if (!moved) cb.current?.(id, lx, ly);
    };
    const onClick = e => { if (suppressClick) { e.stopPropagation(); e.preventDefault(); } };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', cleanup);
    el.addEventListener('click', onClick, true);
    return () => {
      cleanup();
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', cleanup);
      el.removeEventListener('click', onClick, true);
    };
  }, [view]);
}

// ================= 任务视图 =================
function TaskView({ view, selected, setSelected, openMenu, go, openPalette, sideCollapsed, toggleSide }) {
  const query = '';
  const info = L.viewInfo(view) || L.SMART.myday;
  const { active, done } = L.tasksFor(view, query);
  const st = S.settings();
  const hideDone = st.hideCompleted?.[view] ?? false;
  const [showDone, setShowDone] = useState(true);
  const [suggest, setSuggest] = useState(false);
  const { sortBy, sortDir } = L.sortFor(view);
  const [editingTitle, setEditingTitle] = useState(false);
  const isList = !info.smart;

  useEffect(() => { setEditingTitle(isList && info.title === '无标题清单'); setSuggest(false); }, [view]);

  const sortItems = Object.entries(L.SORTS).map(([k, label]) => ({ label, checked: sortBy === k, onClick: () => L.setSort(view, k, 'asc') }));
  const moreItems = [
    view !== 'planned' && { label: '排序方式', icon: ArrowUpDown, items: sortItems },
    { label: hideDone ? '显示已完成' : '隐藏已完成', icon: hideDone ? Eye : EyeOff, onClick: () => S.updateSettings({ hideCompleted: { ...st.hideCompleted, [view]: !hideDone } }) },
    ...(isList ? ['-', ...listMenu(info, go)] : []),
  ];

  const canAdd = view !== 'completed' && view !== 'search';
  const groups = view === 'planned' ? L.plannedGroups(active) : null;
  const showList = !!info.smart;
  const scrollRef = useRef();
  useTouchReorder(scrollRef, view, (id, x, y) => {
    const t = S.get(id);
    if (t) openMenu({ preventDefault() {}, stopPropagation() {}, clientX: x, clientY: y }, taskMenu(t, () => setSelected(null)), t.title);
  });
  // 分批渲染：先画前 PAGE 条，滚动接近底部时再补，任务再多也能马上打开
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => { setLimit(PAGE); if (scrollRef.current) scrollRef.current.scrollTop = 0; }, [view]);
  let budget = limit;
  const take = arr => { if (budget <= 0) return []; const out = arr.length > budget ? arr.slice(0, budget) : arr; budget -= out.length; return out; };
  const sentinelRef = useRef();
  const today = todayStr();
  const row = (t, extra = {}) => <TaskRow key={t.id} t={t} list={S.get(t.listId)} today={today} view={view} isSelected={selected === t.id} setSelected={setSelected} openMenu={openMenu} showList={showList} {...extra} />;
  const sub = view === 'myday' ? todayTitle() : view === 'completed' ? `${done.length} 项` : `${active.length} 项未完成`;

  return (
    <main className="main">
      <header className="view-head">
        <button className={'icon-btn side-expand' + (sideCollapsed ? ' show' : '')} onClick={toggleSide} title="侧边栏 (Ctrl+\\)"><SidebarSimple size={18} /></button>
        <div className="view-title">
          {editingTitle ? (
            <input className="view-title-input" autoFocus defaultValue={info.title}
              onBlur={e => { const v = e.target.value.trim(); if (v) S.update(view, { title: v }); setEditingTitle(false); }}
              onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditingTitle(false); }} />
          ) : (
            <h1 onClick={() => isList && setEditingTitle(true)} title={isList ? '点击重命名' : undefined} style={isList && colorOf(info.color) ? { '--dot': colorOf(info.color) } : undefined}>
              {info.emoji ? <span className="emoji">{info.emoji}</span> : null}{info.title}
            </h1>
          )}
          <span className="view-sub">{sub}</span>
        </div>
        <div className="view-actions">
          <button className="icon-btn mobile-only" title="搜索 / 命令" onClick={openPalette}><Search size={18} /></button>
          {view === 'myday' && <button className={'icon-btn' + (suggest ? ' on' : '')} title="从其他清单挑选" onClick={() => setSuggest(!suggest)}><Lightbulb size={17} /></button>}
          {!['completed', 'planned'].includes(view) && <button className="icon-btn" title="排序" onClick={e => openMenu(e, sortItems, '排序方式')}><ArrowUpDown size={17} /></button>}
          <button className="icon-btn" title="更多" onClick={e => openMenu(e, moreItems, info.title)}><MoreHorizontal size={17} /></button>
        </div>
      </header>

      {canAdd && <AddTask view={view} />}

      {sortBy !== 'manual' && !['completed', 'planned'].includes(view) && (
        <div className="sort-chip">
          按{L.SORTS[sortBy]}
          <button className="icon-btn sm" title="反向" onClick={() => L.setSort(view, sortBy, sortDir === 'asc' ? 'desc' : 'asc')}>{sortDir === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />}</button>
          <button className="icon-btn sm" title="取消排序" onClick={() => L.setSort(view, 'manual')}><X size={13} /></button>
        </div>
      )}

      <div className="tasks-scroll" ref={scrollRef}>
        {groups ? groups.map(g => {
          const items = take(g.items);
          return items.length ? <Section key={g.key} title={g.title} count={g.items.length}>{items.map(t => row(t, { showList: true }))}</Section> : null;
        }) : take(active).map(t => row(t, { draggable: true }))}

        {!hideDone && done.length > 0 && (view === 'completed' ? take(done).map(t => row(t, { showList: true })) : budget > 0 && (
          <div className="done-section">
            <button className="done-toggle" onClick={() => setShowDone(!showDone)}>
              {showDone ? <ChevronDown size={14} /> : <ChevronRight size={14} />} 已完成 <span>{done.length}</span>
            </button>
            {showDone && take(done).map(t => row(t))}
          </div>
        ))}

        {budget <= 0 && <LoadMore scrollRef={scrollRef} onMore={() => setLimit(l => l + PAGE * 2)} />}

        {!active.length && !done.length && <Empty view={view} query={query} />}
      </div>

      <StatusBar active={active.length} />
      {suggest && view === 'myday' && <Suggestions onClose={() => setSuggest(false)} setSelected={setSelected} />}
    </main>
  );
}

const PAGE = 60;
// 列表底部的哨兵：滚到附近时加载下一批
function LoadMore({ scrollRef, onMore }) {
  const ref = useRef();
  const cb = useRef(onMore); cb.current = onMore;
  useEffect(() => {
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) cb.current(); }, { root: scrollRef.current, rootMargin: '800px 0px' });
    io.observe(ref.current);
    return () => io.disconnect();
  });
  return <div ref={ref} className="load-more" aria-hidden="true" />;
}

function StatusBar({ active }) {
  const st = S.syncState;
  const sl = S.syncLabel();
  const syncText = S.syncType() === 'none' ? '仅本机'
    : { syncing: '同步中…', ok: `${sl.title} · 已同步 ${st.lastSync ? new Date(st.lastSync).toTimeString().slice(0, 5) : ''}`, error: `${sl.title} · 同步失败`, offline: '离线', auth: `${sl.title} · 需要重新连接` }[st.status] || sl.title;
  return (
    <footer className="status-bar">
      <span className={st.status === 'error' || st.status === 'auth' ? 'warn' : ''} title={st.error || ''}>{syncText}</span>
      <span className="spacer" />
      <span>{active} 项</span>
      <span>Ctrl K 命令</span>
    </footer>
  );
}

function Section({ title, count, children }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="section">
      <button className="done-toggle" onClick={() => setOpen(!open)}>{open ? <ChevronDown size={16} /> : <ChevronRight size={16} />} {title} <span>{count}</span></button>
      {open && children}
    </div>
  );
}

function Empty({ view, query }) {
  const msg = {
    myday: ['今天想做点什么？', '在下面写下一件事，或点右上角 💡 从其他清单挑几件。'],
    important: ['还没有标记的任务', '给要紧的事插上旗子，它们会集中在这里。'],
    planned: ['还没有带时间的任务', '设了截止日期或提醒的任务会按时间排在这里。'],
    completed: ['还没有已完成的任务', ''],
    search: [query ? '找不到匹配的任务' : '输入关键词搜索', ''],
  }[view] || ['这里还没有任务', '在上方添加一个任务吧。'];
  return <div className="empty"><div className="empty-art">{view === 'myday' ? '☀️' : view === 'important' ? '⭐' : view === 'search' ? '🔍' : '📝'}</div><b>{msg[0]}</b><p>{msg[1]}</p></div>;
}

// ---------- 添加任务 ----------
function AddTask({ view }) {
  const [title, setTitle] = useState('');
  const [extra, setExtra] = useState({});
  const [raw, setRaw] = useState(false);
  const [menu, setMenu] = useState(null);
  const parsed = useMemo(() => (title.trim() && !raw && localStorage.getItem('qd.quickParse') !== '0' ? parseQuickAdd(title, { lists: S.lists() }) : null), [title, raw]);
  const submit = () => {
    const v = title.trim(); if (!v) return;
    const base = L.defaultsForView(view);
    const p = parsed ? { ...parsed } : { title: v };
    delete p.listTitle;
    const fields = { ...base, ...p, ...extra };
    if (!S.get(fields.listId)) fields.listId = 'inbox';
    S.addTask(fields);
    setTitle(''); setExtra({}); setRaw(false);
  };
  const pick = (e, items, t) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4, items, title: t }); };
  const today = todayStr();
  const chips = parsed && hasParsed(parsed) ? describe(parsed) : [];
  return (
    <div className="add-task">
      <div className="add-row">
        <Plus size={16} className="add-plus" />
        <input className="add-input" placeholder="添加事项" value={title} onChange={e => setTitle(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit(); if (e.key === 'Escape') { setTitle(''); e.currentTarget.blur(); } }} />
        {title && <>
          <button className={'icon-btn sm' + (extra.dueDate ? ' on' : '')} title="截止日期" onClick={e => pick(e, dueItems(today, d => setExtra({ ...extra, dueDate: d })), '截止日期')}><CalendarDays size={15} /></button>
          <button className={'icon-btn sm' + (extra.reminder ? ' on' : '')} title="提醒" onClick={e => pick(e, reminderItems(today, r => setExtra({ ...extra, reminder: r })), '提醒')}><Bell size={15} /></button>
          <button className={'icon-btn sm' + (extra.repeat ? ' on' : '')} title="重复" onClick={e => pick(e, repeatItems(extra.dueDate || today, r => setExtra({ ...extra, repeat: r, dueDate: extra.dueDate || today })), '重复')}><Repeat size={15} /></button>
        </>}
      </div>
      {(chips.length > 0 || raw || Object.keys(extra).length > 0) && title && (
        <div className="add-parse">
          {raw ? <span className="muted">不识别，按原文添加</span> : <>
            <Zap size={12} />
            {parsed && parsed.title !== title.trim() && <span className="parse-title">“{parsed.title}”</span>}
            {chips.map(c => <span key={c} className="token">{c}</span>)}
          </>}
          {extra.dueDate && <span className="token">截止 {friendlyDate(extra.dueDate)}</span>}
          {extra.reminder && <span className="token">提醒 {friendlyDateTime(extra.reminder)}</span>}
          {extra.repeat && <span className="token">{repeatLabel(extra.repeat)}</span>}
          <span className="spacer" />
          {(chips.length > 0 || raw) && <button className="link small" onClick={() => setRaw(!raw)}>{raw ? '恢复识别' : '按原文添加'}</button>}
        </div>
      )}
      {menu && <Menu {...menu} onClose={() => setMenu(null)} />}
    </div>
  );
}

// 截止日期 / 提醒 / 重复 选项，Detail 页面也复用
export function dueItems(today, set) {
  return [
    { label: '今天', icon: CalendarCheck, hint: friendlyDate(today).replace('今天', '').trim() || '', onClick: () => set(today) },
    { label: '明天', icon: CalendarDays, onClick: () => set(addDays(today, 1)) },
    { label: '下周', icon: CalendarDays, hint: friendlyDate(nextMonday()), onClick: () => set(nextMonday()) },
    '-',
    { label: '选择日期…', icon: CalendarDays, onClick: () => pickDate({ mode: 'date', set }) },
    { label: '删除截止日期', icon: CalendarX, onClick: () => set(null) },
  ];
}
export function reminderItems(today, set) {
  const later = laterToday();
  return [
    new Date(later).getDate() === new Date().getDate() && { label: '今天晚些时候', icon: Bell, hint: new Date(later).toTimeString().slice(0, 5), onClick: () => set(later) },
    { label: '明天', icon: Bell, hint: '09:00', onClick: () => set(atTime(addDays(today, 1), 9)) },
    { label: '下周', icon: Bell, hint: friendlyDate(nextMonday(), false) + ' 09:00', onClick: () => set(atTime(nextMonday(), 9)) },
    '-',
    { label: '选择日期和时间…', icon: CalendarDays, onClick: () => pickDate({ mode: 'datetime', set }) },
    { label: '删除提醒', icon: X, onClick: () => set(null) },
  ];
}
export function repeatItems(base, set) {
  const wd = parseDate(base).getDay();
  return [
    { label: '每天', onClick: () => set(REPEAT_PRESETS.daily) },
    { label: '工作日', onClick: () => set(REPEAT_PRESETS.weekdays) },
    { label: '每周', onClick: () => set({ freq: 'weekly', interval: 1, weekdays: [wd] }) },
    { label: '每月', onClick: () => set(REPEAT_PRESETS.monthly) },
    { label: '每年', onClick: () => set(REPEAT_PRESETS.yearly) },
    '-',
    { label: '自定义…', icon: Repeat, onClick: () => window.dispatchEvent(new CustomEvent('ace-custom-repeat', { detail: { base, set } })) },
    { label: '永不重复', icon: X, onClick: () => set(null) },
  ];
}

// ---------- 任务行 ----------
const TaskRow = memo(function TaskRow({ t, list, today, view, isSelected, setSelected, openMenu, showList, draggable }) {
  const steps = t.steps || [];
  const doneSteps = steps.filter(s => s.completed).length;
  const overdue = t.dueDate && t.dueDate < today && !t.completed;
  const [dragOver, setDragOver] = useState(false);
  const [pop, setPop] = useState(false);
  const canDrag = draggable && !t.completed && view !== 'planned';
  const tint = colorOf(list?.color);   // 底色 = 所属清单的颜色
  const meta = [];
  if (view !== 'myday' && S.inMyDay(t) && !t.completed) meta.push(<span key="md" className="tok" title="在“今天”里"><Sun size={11} /></span>);
  if (steps.length) meta.push(<span key="s" className="tok">{doneSteps}/{steps.length}</span>);
  if (t.note) meta.push(<span key="n" className="tok" title="有备注"><StickyNote size={11} /></span>);
  if (t.repeat) meta.push(<span key="rp" className="tok" title={repeatLabel(t.repeat)}><Repeat size={11} /></span>);
  if (t.reminder && !t.completed) {
    const rd = new Date(t.reminder), sameDay = dateStr(rd) === (t.dueDate || today);
    meta.push(<span key="r" className="tok"><Bell size={11} />{sameDay ? friendlyDateTime(t.reminder).split(' ').pop() : friendlyDateTime(t.reminder)}</span>);
  }
  if (t.dueDate) meta.push(<span key="d" className={'tok' + (overdue ? ' overdue' : t.dueDate === today && !t.completed ? ' today' : '')}>{overdue ? '逾期 ' : ''}{friendlyDate(t.dueDate, false)}</span>);
  if (showList && list) meta.push(<span key="l" className="tok tag">#{list.title}</span>);

  const complete = e => {
    e.stopPropagation();
    if (!t.completed) { setPop(true); setTimeout(() => setPop(false), 400); }
    L.toggleComplete(t);
  };

  return (
    <div className={'task' + (isSelected ? ' selected' : '') + (t.completed ? ' completed' : '') + (dragOver ? ' drag-over' : '') + (t.important ? ' starred' : '') + (tint ? ' tinted' : '')}
      style={tint ? { '--tint': tint } : undefined}
      data-id={t.id} data-drag={canDrag ? '1' : undefined}
      onClick={() => setSelected(t.id)}
      onContextMenu={e => { if (canDrag && Date.now() - touchGuard < 1500) { e.preventDefault(); return; } openMenu(e, taskMenu(t, () => setSelected(null)), t.title); }}
      draggable={canDrag}
      onDragStart={e => { e.dataTransfer.setData('text/task', t.id); e.dataTransfer.effectAllowed = 'move'; }}
      onDragOver={e => { if (canDrag && e.dataTransfer.types.includes('text/task')) { e.preventDefault(); setDragOver(true); } }}
      onDragLeave={() => setDragOver(false)}
      onDrop={e => { e.preventDefault(); setDragOver(false); const id = e.dataTransfer.getData('text/task'); if (id && id !== t.id) L.reorder(view, id, t.id); }}>
      <button className={'check' + (t.completed ? ' on' : '') + (pop ? ' pop' : '')} onClick={complete} aria-label="完成">
        <svg viewBox="0 0 24 24" width="12" height="12"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <div className="task-body">
        <span className="task-title">{t.title || <i className="muted">无标题</i>}</span>
        {meta.length > 0 && <span className="task-meta">{meta}</span>}
      </div>
      <button className={'star' + (t.important ? ' on' : '')} onClick={e => { e.stopPropagation(); L.toggleImportant(t); }} aria-label="标记">
        <Star size={15} fill={t.important ? 'currentColor' : 'none'} />
      </button>
    </div>
  );
}, (a, b) => a.t === b.t && a.isSelected === b.isSelected && a.view === b.view && a.showList === b.showList && a.draggable === b.draggable
  && a.openMenu === b.openMenu && a.list === b.list && a.today === b.today);

// ---------- “今天”的建议 ----------
function Suggestions({ onClose, setSelected }) {
  const groups = L.suggestions();
  return (
    <div className="suggest">
      <div className="suggest-head"><b>挑几件放进今天</b><button className="icon-btn" onClick={onClose}><X size={18} /></button></div>
      <div className="suggest-body">
        {!groups.length && <div className="empty small"><div className="empty-art">✨</div><b>暂时没有建议</b><p>以前放进“今天”没做完的、快到期的任务会出现在这里。</p></div>}
        {groups.map(g => (
          <div key={g.title}>
            <div className="suggest-title">{g.title}</div>
            {g.items.map(t => (
              <div key={t.id} className="suggest-item" onClick={() => setSelected(t.id)}>
                <div className="task-body"><div className="task-title">{t.title}</div>
                  <div className="task-meta">{S.get(t.listId)?.title}{t.dueDate ? ' · ' + friendlyDate(t.dueDate) : ''}</div></div>
                <button className="icon-btn" title="放进“今天”" onClick={e => { e.stopPropagation(); S.update(t.id, { myDay: todayStr() }); }}><Plus size={18} /></button>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
