// Memory-note reminders: the KanjiLock server pushes one of your kanji notes every so often.
import { kanjiInfo, loadKanjiData, shortMeaning } from './kanjidata';
import { getState, updateSettings } from './store';

const api = (path: string) => new URL(`api/push/${path}`, document.baseURI).toString();

/** iOS only exposes Web Push to apps opened from the Home Screen. */
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function post(path: string, body: unknown) {
  const res = await fetch(api(path), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `Server error ${res.status}`);
  return data;
}

const fromB64u = (s: string) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function currentSubscription() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

/** The notes as the server needs them, with a short reading/meaning for the title. */
async function noteList() {
  await loadKanjiData().catch(() => null);
  return [...getState().notes].map(([key, text]) => {
    const info = key.length === 1 ? kanjiInfo(key) : undefined;
    const reading = info ? (info.on || info.kun).split('、')[0] : '';
    const hint = info ? [reading, shortMeaning(info.meaning)].filter(Boolean).join(' · ') : undefined;
    return { key, text, hint };
  });
}

async function upload(sub: PushSubscription) {
  const s = getState().settings;
  return post('subscribe', {
    subscription: sub.toJSON(),
    notes: await noteList(),
    everyMin: s.reminderEvery,
    quietFrom: s.quietFrom,
    quietTo: s.quietTo,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }) as Promise<{ notes: number; nextAt: number }>;
}

export async function enableReminders() {
  if (!pushSupported()) throw new Error('Notifications need the app opened from the Home Screen.');
  // Must run straight from a tap on iOS.
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications are turned off for KanjiLock in iOS Settings.');
  const keyRes = await fetch(api('key'));
  const key = await keyRes.json().catch(() => null);
  if (!keyRes.ok || !key?.publicKey) throw new Error(key?.error ?? 'The KanjiLock server is not reachable.');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64u(key.publicKey) });
  await updateSettings({ reminders: true });
  return upload(sub);
}

export async function disableReminders() {
  await updateSettings({ reminders: false });
  const sub = await currentSubscription().catch(() => null);
  if (!sub) return;
  await post('unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}

export async function sendTestReminder() {
  const sub = await currentSubscription();
  if (!sub) throw new Error('Reminders are not set up on this device.');
  await upload(sub);
  await post('test', { endpoint: sub.endpoint });
}

let timer: ReturnType<typeof setTimeout> | null = null;

/** Sends the current notes and settings to the server (debounced). Safe to call any time. */
export function syncReminders(delay = 1500) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(async () => {
    timer = null;
    if (!getState().settings.reminders || !navigator.onLine) return;
    try {
      const sub = await currentSubscription();
      if (sub) await upload(sub);
    } catch {
      /* retried on the next change or app start */
    }
  }, delay);
}
