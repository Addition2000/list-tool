// 提醒：安卓用系统本地通知（App 关闭也会响）；网页/Windows 用系统通知，需要程序在运行
import * as S from './store.js';
import { isNative } from './platform.js';

let onFire = null; // 应用内提示回调
const KEY = 'qd.notified';
const notified = new Set(JSON.parse(localStorage.getItem(KEY) || '[]'));
const saveNotified = () => localStorage.setItem(KEY, JSON.stringify([...notified].slice(-500)));

function hashId(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h) % 2147483000 + 1; }

export async function permission() {
  if (isNative) {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const p = await LocalNotifications.checkPermissions();
    return p.display;
  }
  return 'Notification' in window ? Notification.permission : 'unsupported';
}

export async function requestPermission() {
  if (isNative) {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const p = await LocalNotifications.requestPermissions();
    try { await LocalNotifications.changeExactNotificationSetting?.(); } catch { /* ignore */ }
    return p.display;
  }
  if ('Notification' in window) return Notification.requestPermission();
  return 'unsupported';
}

function listName(t) { return S.get(t.listId)?.title || '收集箱'; }

const hasFuture = () => S.tasks().some(t => !t.completed && t.reminder && t.reminder > Date.now());
let asked = localStorage.getItem('qd.askedNotify') === '1';
async function askOnce() {
  if (asked || !hasFuture()) return;
  asked = true; localStorage.setItem('qd.askedNotify', '1');
  try { await requestPermission(); } catch { /* ignore */ }
}

async function scheduleNative() {
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  if ((await LocalNotifications.checkPermissions()).display !== 'granted') { await askOnce(); if ((await LocalNotifications.checkPermissions()).display !== 'granted') return; }
  const pending = await LocalNotifications.getPending();
  if (pending.notifications.length) await LocalNotifications.cancel({ notifications: pending.notifications.map(n => ({ id: n.id })) });
  const now = Date.now();
  const upcoming = S.tasks().filter(t => !t.completed && t.reminder && t.reminder > now)
    .sort((a, b) => a.reminder - b.reminder).slice(0, 60);
  if (!upcoming.length) return;
  await LocalNotifications.schedule({
    notifications: upcoming.map(t => ({
      id: hashId(t.id + t.reminder), title: t.title || '提醒', body: listName(t),
      schedule: { at: new Date(t.reminder), allowWhileIdle: true }, extra: { taskId: t.id },
    })),
  });
}

function checkWeb() {
  const now = Date.now();
  for (const t of S.tasks()) {
    if (t.completed || !t.reminder || t.reminder > now || now - t.reminder > 6 * 3600 * 1000) continue;
    const key = t.id + ':' + t.reminder;
    if (notified.has(key)) continue;
    notified.add(key); saveNotified();
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        const n = new Notification(t.title || '提醒', { body: listName(t), tag: key });
        n.onclick = () => { window.qdDesktop?.show?.(); window.focus(); onFire?.(t, true); };
      } catch { /* 部分环境需要 service worker */ }
    }
    onFire?.(t, false);
  }
}

let nativeTimer;
export function start(cb) {
  onFire = cb;
  if (isNative) {
    const resched = () => { clearTimeout(nativeTimer); nativeTimer = setTimeout(() => scheduleNative().catch(console.warn), 1500); };
    S.subscribe(resched); resched();
    import('@capacitor/local-notifications').then(({ LocalNotifications }) => {
      LocalNotifications.addListener('localNotificationActionPerformed', e => {
        const t = S.get(e.notification?.extra?.taskId);
        if (t) onFire?.(t, true);
      });
    });
  } else {
    S.subscribe(() => { if (!asked && 'Notification' in window && Notification.permission === 'default') askOnce(); });
    checkWeb();
    setInterval(checkWeb, 15000);
  }
}
