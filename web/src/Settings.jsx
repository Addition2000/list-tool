import { useEffect, useState } from 'react';
import { DownloadSimple, UploadSimple, FolderOpen, ArrowsClockwise, Bell, ArrowSquareOut, Copy, GithubLogo } from '@phosphor-icons/react';
import * as S from './store.js';
import * as IE from './importExport.js';
import * as Reminders from './reminders.js';
import * as Vault from './vault.js';
import * as FS from './fontscale.js';
import { Modal, toast, useStore } from './ui.jsx';
import { saveFile, pickFile, platformName, isElectron, isAndroid, openExternal, copyText } from './platform.js';
import { SyncSettings } from './Sync.jsx';

import { APP_VERSION } from './version.js';
import * as Up from './updater.js';
export { APP_VERSION };

function Toggle({ on, onChange, label, desc }) {
  return (
    <label className="set-row toggle">
      <span className="set-text"><b>{label}</b>{desc && <small>{desc}</small>}</span>
      <input type="checkbox" checked={!!on} onChange={e => onChange(e.target.checked)} />
      <i className="switch" />
    </label>
  );
}
function Row({ title, desc, children }) {
  return (
    <div className="set-row">
      <div className="set-text"><b>{title}</b>{desc && <small>{desc}</small>}</div>
      <div className="set-ctrl">{children}</div>
    </div>
  );
}

const TABS = [['sync', '同步'], ['data', '数据'], ['general', '常规'], ['look', '外观'], ['notify', '提醒'], ['update', '更新'], ['about', '关于']];

export default function Settings({ onClose, theme, setTheme, initialTab }) {
  useStore();
  const [tab, setTab] = useState(initialTab || 'sync');
  return (
    <Modal title="设置" onClose={onClose} wide>
      <div className="settings">
        <nav className="set-tabs">
          {TABS.map(([k, n]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{n}</button>)}
        </nav>
        <div className="set-body">
          {tab === 'sync' && <SyncSettings />}
          {tab === 'data' && <DataSettings />}
          {tab === 'general' && <GeneralSettings />}
          {tab === 'look' && <LookSettings theme={theme} setTheme={setTheme} />}
          {tab === 'notify' && <NotifySettings />}
          {tab === 'update' && <UpdateSettings />}
          {tab === 'about' && <About />}
        </div>
      </div>
    </Modal>
  );
}

function DataSettings() {
  const [, force] = useState(0);
  useEffect(() => Vault.onChange(() => force(x => x + 1)), []);
  const v = Vault.state;
  const doExport = async kind => {
    const f = kind === 'json' ? IE.exportJSON() : kind === 'csv' ? IE.exportCSV() : IE.exportMarkdown();
    const msg = await saveFile(f.name, f.content, f.mime);
    toast(msg || '已导出 ' + f.name);
  };
  const doImport = async () => {
    const f = await pickFile();
    if (!f) return;
    try {
      const r = IE.importText(f.name, f.text);
      toast(`导入完成：${r.tasks} 个任务${r.newTasks !== undefined && r.newTasks !== r.tasks ? `（其中 ${r.newTasks} 个是新的）` : ''}${r.lists ? `，${r.lists} 个新清单` : ''}`);
    } catch (e) { toast('导入失败：' + e.message); }
  };
  return (
    <>
      <h4>本地数据文件</h4>
      <p className="note-box">所有任务都保存在这台设备上，并且会自动写一份普通的 JSON 文件到下面的文件夹（另外每天留一份备份，保留 14 天）。它就像 Obsidian 的库：你可以用任何网盘客户端同步、备份它；即使这个软件以后不再更新，你的数据也一直在。</p>
      {Vault.supported() ? (
        <>
          <Toggle label="自动保存数据文件" desc={v.error ? '⚠️ 写入失败：' + v.error : v.lastSaved ? `已保存 ${new Date(v.lastSaved).toLocaleTimeString()}` : '修改后几秒内自动保存'} on={Vault.enabled()} onChange={Vault.setEnabled} />
          <Row title="数据文件位置" desc={v.dir ? <>{v.dir}{isElectron ? '\\' : ' / '}{Vault.FILE}<br />每日备份：同一文件夹下的“每日备份”子文件夹</> : '…'}>
            {isElectron && <><button className="btn" onClick={() => Vault.openDir()}><FolderOpen size={14} /> 打开</button><button className="btn" onClick={async () => { const d = await Vault.chooseDir(); if (d) toast('已更改到 ' + d); }}>更改…</button></>}
            {!isElectron && <button className="btn" onClick={() => Vault.save(true).then(() => toast('已保存'))}>立即保存</button>}
          </Row>
          {isElectron && <p className="hint">小技巧：把数据文件夹放进坚果云、OneDrive 等网盘的同步目录里，也能实现多台电脑之间的备份。</p>}
          {isAndroid && <p className="hint">重装 App 后，系统可能不允许直接读取以前的文件，请用下面的“导入”选择 {Vault.FILE} 恢复。</p>}
        </>
      ) : <p className="hint">浏览器版的数据保存在浏览器里。请定期用下面的“完整备份”导出。</p>}

      {isElectron && Vault.enabled() && (
        <>
          <h4>让 AI 管理任务</h4>
          <Row title="AI 技能" desc={v.dir ? <>{Vault.skillPath()}<br />Claude、Cursor、Trae、Codex 等能在电脑上运行命令的 AI 都能用，电脑上需要装 Node.js</> : '…'}>
            <button className="btn btn-primary" onClick={async () => { await Vault.installSkill(true); await copyText(Vault.aiPrompt()); toast('已复制，粘贴给你的 AI 即可'); }}><Copy size={14} /> 复制给 AI 的说明</button>
            <button className="btn" onClick={async () => { await Vault.installSkill(true); Vault.openDir(Vault.SKILL_DIR); }}><FolderOpen size={14} /> 打开</button>
          </Row>
          <p className="hint">点“复制给 AI 的说明”，粘贴到 AI 的对话框里发送，它读完说明就会用了。用 Claude 的话，也可以把这个文件夹压缩成 zip，在 Claude 的技能设置里上传，以后不用再发说明。AI 改动的任务会在一秒内出现在这里，并照常同步。</p>
        </>
      )}

      <h4>导入与导出</h4>
      <div className="btn-row">
        <button className="btn" onClick={() => doExport('json')}><DownloadSimple size={14} /> 完整备份 (JSON)</button>
        <button className="btn" onClick={() => doExport('csv')}><DownloadSimple size={14} /> 表格 (CSV)</button>
        <button className="btn" onClick={() => doExport('md')}><DownloadSimple size={14} /> Markdown</button>
        <button className="btn btn-primary" onClick={doImport}><UploadSimple size={14} /> 导入…</button>
      </div>
      <p className="hint">可导入：本应用的 JSON 备份或数据文件（重复导入不会产生重复任务）、CSV（需有“标题”或 title / Subject 列，Outlook 导出的任务可直接导入）、纯文本或 Markdown（每行一个任务，# 开头的行作为清单名，缩进的行作为步骤），以及用迁移脚本导出的 Microsoft To Do 数据。</p>
    </>
  );
}

function GeneralSettings() {
  const st = S.settings();
  const [desktop, setDesktop] = useState(null);
  const [startView, setStartView] = useState(localStorage.getItem('qd.startView') || 'last');
  const [parse, setParse] = useState(localStorage.getItem('qd.quickParse') !== '0');
  useEffect(() => { window.qdDesktop?.getSettings?.().then(setDesktop); }, []);
  return (
    <>
      <h4>使用</h4>
      <Row title="启动时打开" desc="每次打开软件时显示的页面">
        <select className="input select" value={startView} onChange={e => { setStartView(e.target.value); localStorage.setItem('qd.startView', e.target.value); }}>
          <option value="last">上次停留的页面</option>
          <option value="myday">今天</option>
          <option value="inbox">收集箱</option>
        </select>
      </Row>
      <Toggle label="识别输入中的日期、时间和清单" desc="例如“明天下午3点 交报告 #科研 !”。关闭后按原文添加" on={parse} onChange={v => { setParse(v); localStorage.setItem('qd.quickParse', v ? '1' : '0'); }} />
      <Toggle label="新任务添加到列表顶部" on={st.addToTop} onChange={v => S.updateSettings({ addToTop: v })} />
      <Toggle label="删除任务前确认" on={st.confirmDelete} onChange={v => S.updateSettings({ confirmDelete: v })} />

      <h4>侧边栏显示的视图</h4>
      {[['myday', '今天'], ['important', '标记'], ['planned', '时间'], ['all', '全部'], ['completed', '已完成']].map(([k, n]) => (
        <Toggle key={k} label={n} on={st.smart[k] !== false} onChange={v => S.updateSettings({ smart: { ...st.smart, [k]: v } })} />
      ))}

      {isElectron && desktop && <>
        <h4>Windows</h4>
        <Toggle label="关闭窗口时最小化到托盘" desc="保持后台运行，提醒才能准时弹出" on={desktop.closeToTray} onChange={v => window.qdDesktop.setSettings({ closeToTray: v }).then(setDesktop)} />
      </>}
    </>
  );
}

function LookSettings({ theme, setTheme }) {
  return (
    <>
      <h4>主题</h4>
      <div className="seg">
        {[['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']].map(([k, n]) => <button key={k} className={theme === k ? 'on' : ''} onClick={() => setTheme(k)}>{n}</button>)}
      </div>
      <h4>字体大小</h4>
      <FontSize />
      <p className="hint" style={{ marginTop: 14 }}>给清单设置颜色后，这个清单里的任务都会显示对应的底色：在侧边栏的清单上右键（手机上长按）→「清单颜色」。</p>
    </>
  );
}

function FontSize() {
  const [v, setV] = useState(FS.getScale());
  useEffect(() => FS.onScale(setV), []);
  const i = FS.STEPS.indexOf(v);
  return (
    <>
      <div className="font-size">
        <button className="btn" disabled={i <= 0} onClick={() => FS.step(-1)} aria-label="缩小">A−</button>
        <input type="range" min={0} max={FS.STEPS.length - 1} step={1} value={i} onChange={e => FS.setScale(FS.STEPS[+e.target.value])} />
        <button className="btn" disabled={i >= FS.STEPS.length - 1} onClick={() => FS.step(1)} aria-label="放大">A+</button>
        <span className="font-size-val">{Math.round(v * 100)}%</span>
        {v !== 1 && <button className="btn sm" onClick={() => FS.setScale(1)}>恢复默认</button>}
      </div>
      {!isAndroid && <p className="hint">也可以用快捷键：Ctrl + = 放大，Ctrl + - 缩小，Ctrl + 0 恢复；或按住 Ctrl 滚动鼠标滚轮。</p>}
    </>
  );
}

function NotifySettings() {
  const [perm, setPerm] = useState('');
  useEffect(() => { Reminders.permission().then(setPerm); }, []);
  const label = { granted: '已允许', denied: '已拒绝（请到系统设置里开启）', default: '未设置', prompt: '未设置', 'prompt-with-rationale': '未设置', unsupported: '此环境不支持' }[perm] || perm;
  return (
    <>
      <h4>提醒通知</h4>
      <Row title="通知权限" desc={label}>
        {perm !== 'granted' && <button className="btn" onClick={async () => setPerm(await Reminders.requestPermission())}><Bell size={14} /> 允许通知</button>}
      </Row>
      <p className="hint">{isAndroid
        ? '安卓的提醒由系统定时发出，App 关闭后也会响。若提醒不准时，请在系统设置里允许本应用“自启动”“闹钟和提醒”，并关闭电池优化。'
        : '电脑上需要 List tool 在运行（可以最小化到托盘）才会弹出提醒。'}</p>
    </>
  );
}

function Licenses() {
  const [text, setText] = useState(null);
  const toggle = async () => {
    if (text !== null) return setText(null);
    try { setText(await (await fetch('./licenses.txt')).text()); } catch { setText('无法读取许可文件'); }
  };
  return (
    <div className="licenses">
      <button className="link small" onClick={toggle}>{text === null ? '查看第三方开源组件许可' : '收起开源组件许可'}</button>
      {text !== null && <pre className="license-text">{text}</pre>}
    </div>
  );
}

const AUTHOR = { name: '想要逆转的辰辰', bilibili: 'https://space.bilibili.com/122638079' };

// 致谢：提出建议、帮忙测试的朋友
const THANKS = [
  { name: '幸福兔倒下了', from: 'B 友', what: '建议了任务右键菜单里的“选择日期”，以及手机状态栏颜色和界面保持一致' },
];

// 版本更新记录（最新的在上面）
const CHANGELOG = [
  { version: '1.1.1', date: '2026-11', items: [
    '任务很多时不再卡顿：长列表分批显示，几千条已完成任务也能马上打开；修复手机上打开“已完成”后卡死、之后一直白屏的问题',
    '侧边栏的清单和分组可以拖动调整顺序，清单能拖进、拖出分组（手机上长按后拖动）',
    '修复手机上长按拖动时会选中旁边文字、导致拖不动的问题',
    '步骤右侧改为“⋯”菜单（设为单独任务 / 删除），不再容易误触；步骤可以拖动调整顺序',
    '字体整体调大，侧边栏未选中的文字颜色加深；新增“字体大小”设置，电脑端支持 Ctrl + = / - / 0 和 Ctrl + 滚轮',
    '新增检查更新：设置 → 更新 里可以查找新版本、带进度下载并一键更新，启动时也会自动检查（每天最多一次）',
    '关于页加入 GitHub 仓库地址',
  ] },
  { version: '1.1.0', date: '2026-11', items: [
    '任务右键菜单新增“选择日期…”（B 友 幸福兔倒下了 的建议）',
    '手机端状态栏、导航栏的颜色和界面保持一致，深色模式下图标自动变白（B 友 幸福兔倒下了 的建议）',
    '新增“让 AI 管理任务”：在 设置 → 数据 里一键复制说明给 Claude、Cursor 等 AI，它就能帮你查看、添加、整理任务',
    '修复：电脑端打开“关于”时，设置窗口会往下移',
    '新增 Windows 安装版：开始菜单和桌面快捷方式，启动更快（原来的便携版继续提供）',
  ] },
  { version: '1.0.0', date: '2026-11', items: ['首次发布'] },
];

const mb = n => (n / 1048576).toFixed(1) + ' MB';
const KIND_NAME = { setup: 'Windows 安装版', portable: 'Windows 便携版', android: '安卓版', web: '网页版', none: '开发版' };

function UpdateSettings() {
  const [u, setU] = useState({ ...Up.state });
  const [kind, setKind] = useState(Up.state.kind);
  const [auto, setAuto] = useState(Up.autoEnabled());
  useEffect(() => { Up.kind().then(setKind); return Up.subscribe(setU); }, []);
  const pct = u.total ? Math.min(100, Math.round((u.loaded / u.total) * 100)) : 0;
  const v = u.latest?.version;
  return (
    <>
      <h4>版本</h4>
      <Row title={`当前版本 ${APP_VERSION}`} desc={kind ? KIND_NAME[kind] : ''}>
        <button className="btn" disabled={u.status === 'checking' || u.status === 'downloading'} onClick={() => Up.check()}>
          <ArrowsClockwise size={14} className={u.status === 'checking' ? 'spin' : ''} /> {u.status === 'checking' ? '正在检查…' : '检查更新'}
        </button>
      </Row>

      {u.status === 'latest' && <p className="update-msg ok">已经是最新版本（{APP_VERSION}）。</p>}

      {['available', 'downloading', 'ready'].includes(u.status) && (
        <div className="update-card">
          <div className="update-head">
            <b>发现新版本 {v}</b>
            {u.asset && <span className="muted">{u.asset.name} · {mb(u.asset.size)}</span>}
          </div>
          {u.latest?.notes && <div className="update-notes selectable">{u.latest.notes.slice(0, 1500)}</div>}

          {u.status === 'downloading' && (
            <div className="update-progress">
              <div className="bar"><i style={{ width: pct + '%' }} /></div>
              <span className="muted">{u.total ? `${pct}%  ${mb(u.loaded)} / ${mb(u.total)}` : mb(u.loaded)}</span>
            </div>
          )}

          <div className="btn-row">
            {u.status === 'available' && (u.asset
              ? <button className="btn btn-primary" onClick={() => Up.download()}><DownloadSimple size={14} /> 下载更新</button>
              : <>
                <button className="btn btn-primary" onClick={() => openExternal(u.latest.url)}><ArrowSquareOut size={14} /> GitHub 下载页</button>
                <button className="btn" onClick={() => openExternal(Up.MIRROR_URL)}><ArrowSquareOut size={14} /> 国内下载（飞书）</button>
              </>)}
            {u.status === 'downloading' && <button className="btn" onClick={() => Up.cancel()}>取消</button>}
            {u.status === 'ready' && <>
              <button className="btn btn-primary" onClick={() => Up.install()}>立即更新</button>
              <span className="muted">{kind === 'setup' ? '会自动关闭、安装并重新打开 List tool' : kind === 'portable' ? '新版已下载到旧版所在的文件夹，点“立即更新”打开新版，旧版文件可以删掉' : kind === 'android' ? '会打开系统的安装确认，数据会保留' : ''}</span>
            </>}
            {u.status === 'available' && <button className="btn" onClick={() => { Up.skip(v); toast(`不再自动提醒 ${v}`); }}>跳过这个版本</button>}
          </div>
        </div>
      )}

      {u.error && <p className="update-msg err">{u.error}</p>}
      {u.status === 'error' && (
        <div className="btn-row">
          <button className="btn btn-primary" onClick={() => openExternal(Up.MIRROR_URL)}><ArrowSquareOut size={14} /> 国内下载（飞书）</button>
          <button className="btn" onClick={() => openExternal(u.latest?.url || Up.RELEASES_URL)}><ArrowSquareOut size={14} /> GitHub 下载页</button>
        </div>
      )}

      <h4>自动检查</h4>
      <Toggle label="启动时检查更新" desc="每天最多检查一次，发现新版本时提示你；不会自动下载或安装" on={auto} onChange={on => { Up.setAuto(on); setAuto(on); }} />
      <p className="hint">新版本从 GitHub 的发布页（{Up.REPO_URL.replace('https://', '')}）下载。国内网络连不上 GitHub 时，可以从 <a href="#" onClick={e => { e.preventDefault(); openExternal(Up.MIRROR_URL); }}>飞书共享文档</a> 下载最新安装包，手动安装即可，数据会保留。</p>
    </>
  );
}

function About() {
  return (
    <div className="about">
      <img src="./icon.png" alt="" className="about-logo" />
      <h3>List tool {APP_VERSION}</h3>
      <p className="muted">{platformName} 版 · 开源免费（MIT 许可）</p>

      <div className="author-note">
        <h4>写在前面</h4>
        <p>你好，</p>
        <p>List tool 最开始只是我给自己做的工具：一直在用的待办软件突然要不能用了，于是在 AI 的帮助下写出了它。</p>
        <p>我希望它只是一个工具：打开就能用，断网也能用，数据永远在你自己手里，不会因为哪家公司停止服务就消失。它不打扰你，只在你需要的时候，帮你把要做的事记下来、把头绪排清楚。</p>
        <p>如果这个和 AI 一起做出来的小软件，能让你每天少一点手忙脚乱，多一点专注，把时间留给真正重要的人和事，那它就没有白做。</p>
        <p>它是免费、开源的，欢迎分享给需要的朋友。用得顺手、遇到问题或者有想法，都欢迎来 B 站找我。</p>
        <p className="sign">—— {AUTHOR.name}</p>
      </div>

      <div className="btn-row center-row">
        <button className="btn btn-primary" onClick={() => openExternal(AUTHOR.bilibili)}><ArrowSquareOut size={14} /> B 站主页：{AUTHOR.name}</button>
        <button className="btn" onClick={() => openExternal(Up.REPO_URL)}><GithubLogo size={14} /> GitHub 仓库</button>
      </div>

      <div className="about-block">
        <h4>致谢</h4>
        {THANKS.map(t => <p key={t.name}>{t.from} <b>{t.name}</b>：{t.what}</p>)}
      </div>

      <div className="about-block">
        <h4>更新记录</h4>
        {CHANGELOG.map(v => (
          <div key={v.version}>
            <p className="ver">{v.version}<span>{v.date}</span></p>
            <ul>{v.items.map(i => <li key={i}>{i}</li>)}</ul>
          </div>
        ))}
      </div>

      <Licenses />
      <p className="note-box">List tool 没有自己的服务器，不收集任何数据。你的任务只存在于这台设备、本地数据文件夹，以及你自己选择的网盘里。</p>
      <p className="hint">快捷键：Ctrl+K 命令面板 · Ctrl+N 新任务 · Ctrl+{'\\'} 收起侧边栏 · Ctrl+, 设置 · Esc 关闭详情</p>
    </div>
  );
}
