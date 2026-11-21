// 设置 → 同步：选择远程服务、授权/撤回、同步选项（参考 Obsidian 的 remotely-save 插件）
import { useEffect, useRef, useState } from 'react';
import { ArrowsClockwise, SpinnerGap, ArrowSquareOut, Copy, CaretDown, CaretRight } from '@phosphor-icons/react';
import * as S from './store.js';
import * as Cloud from './cloud.js';
import { isApp, openExternal, copyText, oauthRedirect } from './platform.js';
import { confirmDialog, toast, useStore } from './ui.jsx';

const JIANGUO = 'https://dav.jianguoyun.com/dav/我的坚果云/';
const SERVICES = [
  ['none', '不同步（仅本机）'],
  ['onedrive', 'OneDrive（个人版）'],
  ['webdav', '坚果云 / WebDAV'],
];
const INTERVALS = [[0, '不定时（仅启动和修改后）'], [60, '每 1 分钟'], [300, '每 5 分钟'], [900, '每 15 分钟'], [1800, '每 30 分钟']];

function Row({ title, desc, children }) {
  return (
    <div className="set-row">
      <div className="set-text"><b>{title}</b>{desc && <small>{desc}</small>}</div>
      <div className="set-ctrl">{children}</div>
    </div>
  );
}

export function SyncSettings() {
  useStore();
  const type = S.syncType();
  const [choice, setChoice] = useState(type);
  useEffect(() => { setChoice(S.syncType()); }, [type]);
  const st = S.syncState;
  const sl = S.syncLabel();
  const available = S.providerAvailable();

  const changeService = async v => {
    if (type !== 'none' && v !== type) {
      if (!(await confirmDialog('更换远程服务', `将断开当前的 ${sl.title} 同步（本机数据保留），然后设置新的服务。`, { ok: '继续' }))) return;
      await S.disconnect();
    }
    setChoice(v);
  };

  return (
    <div className="sync-settings">
      <Row title="选择远程服务" desc="任务始终先保存在本机。开启同步后，会在你自己的网盘里保存一份同步文件，供其他设备读取。">
        <select className="input select" value={choice} onChange={e => changeService(e.target.value)} disabled={!available}>
          {SERVICES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
        </select>
      </Row>
      {!available && <p className="note-box">浏览器里受安全限制无法连接网盘，请在电脑或手机 App 里设置同步。</p>}

      {choice === 'onedrive' && <OneDrivePanel connected={type === 'onedrive'} />}
      {choice === 'webdav' && <WebdavPanel connected={type === 'webdav'} />}

      {type !== 'none' && (
        <>
          <Row title="同步状态" desc={st.status === 'syncing' ? '同步中…' : st.status === 'ok' ? `上次同步：${new Date(st.lastSync).toLocaleString()}` : st.error ? '出错：' + st.error : '等待同步'}>
            <button className="btn" onClick={() => S.sync()} disabled={st.status === 'syncing'}>
              <ArrowsClockwise size={14} className={st.status === 'syncing' ? 'spin' : ''} /> 立即同步
            </button>
          </Row>
          <Row title="自动同步" desc="每隔多久检查一次其他设备的修改。本机有修改时总会在几秒后自动上传。">
            <select className="input select" value={S.syncInterval()} onChange={e => S.setSyncInterval(+e.target.value)}>
              {INTERVALS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
            </select>
          </Row>
        </>
      )}
    </div>
  );
}

function OneDrivePanel({ connected }) {
  const cfg = S.syncConfig().onedrive;
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [adv, setAdv] = useState(false);
  const [clientId, setClientId] = useState(S.onedriveClientId());
  const [device, setDevice] = useState(null);
  const devRef = useRef(null);
  useEffect(() => () => devRef.current?.cancel(), []);

  const saveClientId = () => { if (!S.ONEDRIVE_CLIENT_ID) localStorage.setItem('qd.onedriveClientId', clientId.trim()); };

  const authorize = async () => {
    setErr(''); setBusy('auth'); saveClientId();
    try {
      const id = clientId.trim();
      const { verifier, challenge, state } = await Cloud.pkcePair();
      const r = await oauthRedirect(redirectUri => Cloud.onedriveAuthorizeUrl({ clientId: id, redirectUri, challenge, state }));
      if (r.error) throw new Error(r.error_description || r.error);
      if (r.state !== state) throw new Error('授权校验失败，请重试');
      setBusy('connect');
      const tokens = await Cloud.onedriveExchangeCode({ clientId: id, code: r.code, redirectUri: r.redirectUri, verifier });
      await S.connectOnedrive(id, tokens);
      toast('已连接 OneDrive');
    } catch (e) { setErr(e.message || '授权失败'); }
    finally { setBusy(''); }
  };

  const deviceLogin = async () => {
    setErr(''); setBusy('device'); saveClientId();
    try {
      const f = await S.startOnedriveLogin(clientId.trim());
      devRef.current = f; setDevice(f);
      const tokens = await f.poll();
      setBusy('connect'); setDevice(null);
      await S.connectOnedrive(clientId.trim(), tokens);
      toast('已连接 OneDrive');
    } catch (e) { if (e.message !== '已取消') setErr(e.message); setDevice(null); }
    finally { setBusy(''); }
  };

  const revoke = async () => {
    if (!(await confirmDialog('撤回鉴权', '断开后不再同步，本机任务保留。如需彻底撤销授权，还可以在微软的“应用和服务”页面里删除 List tool 的权限。', { ok: '撤回' }))) return;
    await S.disconnect();
    toast('已撤回 OneDrive 鉴权');
  };

  return (
    <div className="svc-panel">
      <h5>OneDrive（个人版）设置</h5>
      <p className="disclaimer">声明：List tool 不是微软或 OneDrive 的官方产品。</p>
      <p className="disclaimer">声明：授权信息只保存在这台设备上。如果发现 OneDrive 有不符合预期的访问，请立刻到 <a href="#" onClick={e => { e.preventDefault(); openExternal('https://microsoft.com/consent'); }}>microsoft.com/consent</a> 删除 List tool 的授权。</p>
      <p className="hint">List tool 只能访问 OneDrive 里属于它的文件夹：<code>/应用/{S.ONEDRIVE_APP_FOLDER}/</code>，看不到你的其他文件。目前只支持个人版 OneDrive。</p>

      {connected ? (
        <Row title="撤回鉴权" desc={`你现在使用账号「${cfg?.account || 'OneDrive'}」连接。如需断开，请点击此按钮。`}>
          <button className="btn" onClick={revoke}>撤回鉴权</button>
        </Row>
      ) : device ? (
        <div className="device-code">
          <p>在微软登录页输入这个代码：</p>
          <div className="code">{device.userCode}</div>
          <button className="btn btn-primary block" onClick={async () => { await copyText(device.userCode); openExternal(device.verificationUri); }}><Copy size={14} /> 复制代码并打开登录页 <ArrowSquareOut size={13} /></button>
          <button className="link small" onClick={() => { devRef.current?.cancel(); setDevice(null); }}>取消</button>
        </div>
      ) : (
        <>
          <Row title="授权" desc="点击后会打开浏览器，登录微软账号并同意授权，完成后自动回到 List tool。">
            <button className="btn btn-primary" onClick={authorize} disabled={!!busy || !clientId.trim() || !isApp}>
              {busy === 'auth' ? <><SpinnerGap size={14} className="spin" /> 等待浏览器授权…</> : busy === 'connect' ? <><SpinnerGap size={14} className="spin" /> 正在连接…</> : '授权'}
            </button>
          </Row>
          {busy === 'auth' && <p className="hint">如果浏览器没有自动打开，或授权后没有回到这里，可以用下面的“设备代码登录”。</p>}
          <button className="link small adv" onClick={() => setAdv(!adv)}>{adv ? <CaretDown size={12} /> : <CaretRight size={12} />} 其他登录方式与高级设置</button>
          {adv && (
            <div className="adv-box">
              <Row title="设备代码登录" desc="在任意浏览器输入一串代码完成登录，适合无法自动跳转的情况。">
                <button className="btn" onClick={deviceLogin} disabled={!!busy || !clientId.trim()}>使用设备代码</button>
              </Row>
              <Row title="客户端 ID" desc={S.ONEDRIVE_CLIENT_ID ? '已内置，一般不需要修改。' : '此版本没有内置客户端 ID，请填写你在微软注册的应用 ID（见开发者说明）。'}>
                <input className="input" value={clientId} onChange={e => setClientId(e.target.value)} placeholder="xxxxxxxx-xxxx-…" disabled={!!S.ONEDRIVE_CLIENT_ID} />
              </Row>
            </div>
          )}
        </>
      )}
      {err && <div className="error">{err}</div>}
    </div>
  );
}

function WebdavPanel({ connected }) {
  const cur = S.syncConfig().webdav;
  const [kind, setKind] = useState(cur && !/jianguoyun/.test(cur.url) ? 'other' : 'jianguo');
  const [url, setUrl] = useState(cur?.url || JIANGUO);
  const [username, setUsername] = useState(cur?.username || '');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async e => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await S.connectWebdav({ url, username, password }); toast('已连接，开始同步'); }
    catch (e2) { setErr(e2.message || '连接失败'); }
    finally { setBusy(false); }
  };
  const disconnect = async () => {
    if (!(await confirmDialog('断开 WebDAV', '断开后不再同步，本机任务和网盘里的同步文件都会保留。', { ok: '断开' }))) return;
    await S.disconnect(); toast('已断开');
  };

  return (
    <div className="svc-panel">
      <h5>坚果云 / WebDAV 设置</h5>
      <p className="disclaimer">声明：List tool 不是坚果云或其他网盘的官方产品。账号和密码只保存在这台设备上。</p>
      {connected ? (
        <>
          <p className="hint">同步文件：<code>{Cloud.webdavFileUrl(cur)}</code></p>
          <Row title="断开连接" desc={`你现在使用账号「${cur?.username}」连接。`}>
            <button className="btn" onClick={disconnect}>断开</button>
          </Row>
        </>
      ) : (
        <form className="form" onSubmit={submit}>
          <div className="seg">
            <button type="button" className={kind === 'jianguo' ? 'on' : ''} onClick={() => { setKind('jianguo'); setUrl(JIANGUO); }}>坚果云</button>
            <button type="button" className={kind === 'other' ? 'on' : ''} onClick={() => { setKind('other'); setUrl(''); }}>其他 WebDAV</button>
          </div>
          {kind === 'jianguo' ? (
            <div className="note-box">
              先获取“应用密码”：电脑浏览器登录 jianguoyun.com → 右上角头像 → 账户信息 → 安全选项 → 第三方应用管理 → 添加应用 → 生成密码。<br />
              账号填坚果云登录邮箱，密码填应用密码（不是登录密码）。
            </div>
          ) : (
            <input className="input" placeholder="文件夹地址，例如 https://nas.example.com/dav/List tool/（文件夹需已存在）" value={url} onChange={e => setUrl(e.target.value)} required />
          )}
          <input className="input" placeholder={kind === 'jianguo' ? '账号（坚果云登录邮箱）' : '用户名'} autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} required />
          <input className="input" type="password" placeholder={kind === 'jianguo' ? '应用密码' : '密码'} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required />
          {err && <div className="error">{err}</div>}
          <div><button className="btn btn-primary" disabled={busy}>{busy ? <><SpinnerGap size={14} className="spin" /> 正在连接…</> : '检查并连接'}</button></div>
          <p className="hint">会在{kind === 'jianguo' ? '“我的坚果云”' : '该文件夹'}里保存同步文件 qingdan-sync.json，请不要手动修改它。</p>
        </form>
      )}
    </div>
  );
}
