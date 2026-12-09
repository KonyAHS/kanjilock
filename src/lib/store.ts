import { mediaUrl } from './audio';
import { useSyncExternalStore } from 'react';
import { db, kvGet, kvSet } from './db';
import { dayKeyOf } from './date';
import { kanjiIn, prefetchChars } from './kanjivg';
import { applyReview, upcoming } from './scheduler';
import { applyLookAlikeReview, pairKey } from './similar';
import { DEFAULT_SETTINGS, type Item, type LedgerEntry, type MixupStat, type Review, type Settings, type UnlockState } from './types';

export interface State {
  ready: boolean;
  items: Map<string, Item>;
  settings: Settings;
  /** Minutes; negative = debt. */
  balance: number;
  unlock: UnlockState | null;
  earnedToday: number;
  lastImport: number | null;
  now: number;
  day: string;
  /** Memory notes, keyed by kanji. */
  notes: Map<string, string>;
  /** Look-alike pair stats, keyed by pairKey(a, b). */
  mixups: Record<string, MixupStat>;
}

let state: State = {
  ready: false,
  items: new Map(),
  settings: DEFAULT_SETTINGS,
  balance: 0,
  unlock: null,
  earnedToday: 0,
  lastImport: null,
  now: Date.now(),
  day: '',
  notes: new Map(),
  mixups: {},
};
const listeners = new Set<() => void>();

const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

export const getState = () => state;
export const useStore = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
  );

export const today = () => dayKeyOf(Date.now(), state.settings.rolloverHour);

export async function init() {
  const d = await db();
  const [items, settings, unlock, ledger, lastImport, notes, mixups] = await Promise.all([
    d.getAll('items'),
    kvGet<Partial<Settings>>('settings'),
    kvGet<UnlockState | null>('unlock'),
    d.getAll('ledger'),
    kvGet<number>('lastImport'),
    d.getAll('notes'),
    kvGet<Record<string, MixupStat>>('mixups'),
  ]);
  const s = { ...DEFAULT_SETTINGS, ...settings };
  if (s.shortcutName === 'KanjiLock Unlock') s.shortcutName = DEFAULT_SETTINGS.shortcutName;
  const t = dayKeyOf(Date.now(), s.rolloverHour);
  set({
    ready: true,
    items: new Map(items.map((i) => [i.id, i])),
    settings: s,
    unlock: unlock && unlock.until > Date.now() ? unlock : null,
    balance: ledger.reduce((a, e) => a + e.minutes, 0),
    earnedToday: ledger
      .filter((e) => e.kind === 'earn' && dayKeyOf(e.ts, s.rolloverHour) === t)
      .reduce((a, e) => a + e.minutes, 0),
    lastImport: lastImport ?? null,
    day: t,
    notes: new Map(notes.map((n) => [n.char, n.text])),
    mixups: mixups ?? {},
  });
  navigator.storage?.persist?.().catch(() => {});
  setInterval(() => {
    const now = Date.now();
    const patch: Partial<State> = { now };
    const t = today();
    if (t !== state.day) {
      patch.day = t;
      patch.earnedToday = 0;
      prefetchUpcoming().catch(() => {});
    }
    if (state.unlock && state.unlock.until <= now) {
      patch.unlock = null;
      kvSet('unlock', null);
    }
    set(patch);
  }, 15_000);
  prefetchUpcoming().catch(() => {});
}

export async function updateSettings(patch: Partial<Settings>) {
  const settings = { ...state.settings, ...patch };
  await kvSet('settings', settings);
  set({ settings });
}

// ---------- Items ----------

export async function putItems(list: Item[]) {
  const d = await db();
  const tx = d.transaction('items', 'readwrite');
  await Promise.all([...list.map((i) => tx.store.put(i)), tx.done]);
  const items = new Map(state.items);
  for (const i of list) items.set(i.id, i);
  set({ items });
}

export async function deleteItem(id: string) {
  await (await db()).delete('items', id);
  const items = new Map(state.items);
  items.delete(id);
  set({ items });
}

/** Adds a word or kanji typed/picked by the user to the queue (or re-queues it). */
export async function addManual(text: string, extra: Partial<Item> = {}): Promise<Item> {
  const t = today();
  const existing = [...state.items.values()].find((i) => i.text === text);
  if (existing) {
    const next = { ...existing, due: t, suspended: false };
    await putItems([next]);
    return next;
  }
  const item: Item = {
    id: `manual:${text}`,
    source: 'manual',
    text,
    due: t,
    ivl: 0,
    reps: 0,
    lapses: 0,
    lastReviewed: null,
    addedDay: t,
    ...extra,
  };
  await putItems([item]);
  prefetchChars(kanjiIn(text)).catch(() => {});
  return item;
}

export async function recordResult(item: Item, pass: boolean, mistakes: number, activeMs: number, schedule: boolean) {
  const t = today();
  const d = await db();
  await d.add('reviews', { ts: Date.now(), day: t, itemId: item.id, pass, mistakes, activeMs });
  if (schedule) {
    const current = state.items.get(item.id) ?? item;
    await putItems([applyReview(current, pass, pass && mistakes > 0, t)]);
  }
}

export async function recordLookAlikeResult(a: string, b: string, correct: boolean) {
  const key = pairKey(a, b);
  const next = { ...state.mixups, [key]: applyLookAlikeReview(state.mixups[key], correct, today()) };
  await kvSet('mixups', next);
  set({ mixups: next });
}

// ---------- Time wallet ----------

let lastEarn: LedgerEntry | null = null;

async function addLedger(e: Omit<LedgerEntry, 'id'>, foldLabel = 'Practice') {
  const d = await db();
  if (e.kind === 'earn' && lastEarn && lastEarn.note === foldLabel && e.ts - lastEarn.ts < 20 * 60_000) {
    // Fold consecutive practice of the same mode into one history entry.
    lastEarn = { ...lastEarn, ts: e.ts, minutes: lastEarn.minutes + e.minutes, note: foldLabel };
    await d.put('ledger', lastEarn);
  } else {
    const entry = e.kind === 'earn' ? { ...e, note: foldLabel } : e;
    const id = await d.add('ledger', entry);
    lastEarn = e.kind === 'earn' ? { ...entry, id } : null;
  }
  set({
    balance: state.balance + e.minutes,
    earnedToday: state.earnedToday + (e.kind === 'earn' ? e.minutes : 0),
  });
}

export async function earn(activeMs: number, note: string, rate = 1, label = 'Practice') {
  const minutes = (activeMs / 60_000) * state.settings.earnRatio * rate;
  if (minutes > 0) await addLedger({ ts: Date.now(), kind: 'earn', minutes, note }, label);
  return minutes;
}

export const spendable = () => state.balance + state.settings.maxDebt;

const pad = (n: number) => String(n).padStart(2, '0');

/** Shortcuts URL that tells the KanjiLock shortcut until when apps stay open (local time). */
export function shortcutUrl(until: number) {
  const d = new Date(until > Date.now() ? until : 0);
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const name = encodeURIComponent(state.settings.shortcutName);
  return `shortcuts://run-shortcut?name=${name}&input=text&text=${encodeURIComponent(stamp)}`;
}

/** Spends minutes and returns the Shortcuts URL that tells iOS until when apps stay open. */
export async function startUnlock(minutes: number): Promise<string> {
  if (minutes <= 0 || minutes > spendable() + 1e-9) throw new Error('Not enough time');
  const now = Date.now();
  const base = state.unlock && state.unlock.until > now ? state.unlock : null;
  const unlock: UnlockState = base
    ? { ...base, until: base.until + minutes * 60_000, minutes: base.minutes + minutes }
    : { start: now, until: now + minutes * 60_000, minutes };
  await addLedger({ ts: now, kind: 'spend', minutes: -minutes, note: `Unlocked ${minutes} min` });
  await kvSet('unlock', unlock);
  set({ unlock });
  return shortcutUrl(unlock.until);
}

/** Ends the unlock now and refunds the unused whole minutes. */
export async function endUnlock(): Promise<string> {
  const u = state.unlock;
  if (u) {
    const left = Math.floor((u.until - Date.now()) / 60_000);
    if (left > 0) await addLedger({ ts: Date.now(), kind: 'refund', minutes: left, note: 'Ended early' });
  }
  await kvSet('unlock', null);
  set({ unlock: null });
  return shortcutUrl(0);
}

export async function adjustBalance(minutes: number, note: string) {
  await addLedger({ ts: Date.now(), kind: 'adjust', minutes, note });
}

export async function recentLedger(limit = 30): Promise<LedgerEntry[]> {
  const all = await (await db()).getAll('ledger');
  return all.sort((a, b) => b.ts - a.ts).slice(0, limit);
}

// ---------- Offline ----------

export async function prefetchUpcoming(onProgress?: (done: number, total: number) => void) {
  const list = upcoming(state.items.values(), today(), state.settings.prefetchDays);
  // The service worker keeps these for offline use.
  for (const i of list) for (const f of [i.audio, i.sentenceAudio]) if (f) fetch(mediaUrl(f)).catch(() => {});
  return prefetchChars(list.flatMap((i) => kanjiIn(i.text)), onProgress);
}

export async function markImported() {
  const ts = Date.now();
  await kvSet('lastImport', ts);
  set({ lastImport: ts });
}

// ---------- Backup ----------

export async function exportBackup(): Promise<Blob> {
  const d = await db();
  const data = {
    version: 1,
    exported: new Date().toISOString(),
    items: await d.getAll('items'),
    ledger: await d.getAll('ledger'),
    reviews: await d.getAll('reviews'),
    notes: await d.getAll('notes'),
    mixups: state.mixups,
    settings: state.settings,
    unlock: state.unlock,
  };
  return new Blob([JSON.stringify(data)], { type: 'application/json' });
}

export async function importBackup(file: File) {
  const data = JSON.parse(await file.text());
  if (data.version !== 1 || !Array.isArray(data.items)) throw new Error('Not a KanjiLock backup');
  const d = await db();
  const tx = d.transaction(['items', 'ledger', 'reviews', 'notes', 'kv'], 'readwrite');
  for (const s of ['items', 'ledger', 'reviews', 'notes'] as const) await tx.objectStore(s).clear();
  for (const i of data.items) await tx.objectStore('items').put(i);
  for (const e of data.ledger ?? []) await tx.objectStore('ledger').put(e);
  for (const r of data.reviews ?? []) await tx.objectStore('reviews').put(r);
  for (const n of data.notes ?? []) await tx.objectStore('notes').put(n);
  await tx.objectStore('kv').put({ ...DEFAULT_SETTINGS, ...data.settings }, 'settings');
  await tx.objectStore('kv').put(data.unlock ?? null, 'unlock');
  await tx.objectStore('kv').put(data.mixups ?? {}, 'mixups');
  await tx.done;
  location.reload();
}

/** Practice results for one study day, oldest first. */
export async function reviewsOn(day: string): Promise<Review[]> {
  const list = await (await db()).getAllFromIndex('reviews', 'day', day);
  return list.sort((a, b) => a.ts - b.ts);
}

// ---------- Mnemonic notes ----------

export const getNote = (char: string) => state.notes.get(char) ?? '';

export async function setNote(char: string, text: string) {
  const clean = text.trim();
  if (clean === getNote(char).trim()) return;
  const d = await db();
  const notes = new Map(state.notes);
  if (clean) {
    await d.put('notes', { char, text });
    notes.set(char, text);
  } else {
    await d.delete('notes', char);
    notes.delete(char);
  }
  set({ notes });
  // Keep the reminder server's copy of the notes current.
  import('./push').then((m) => m.syncReminders()).catch(() => {});
}
