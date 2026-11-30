import { addDays, diffDays } from './date.ts';
import type { DayKey, Item } from './types.ts';

export type Reason = 'failed' | 'learned' | 'queued' | 'due';

export interface Candidate {
  item: Item;
  reason: Reason;
}

const RANK: Record<Reason, number> = { failed: 0, learned: 1, queued: 2, due: 3 };

/** Why an item wants practice today, or null if it doesn't. */
export function reasonFor(item: Item, today: DayKey): Reason | null {
  if (item.suspended || item.ankiSuspended || item.lastReviewed === today) return null;
  if (item.anki?.lastFailDay === today) return 'failed';
  if (item.anki?.firstReviewDay === today) return 'learned';
  if (item.source === 'manual' && item.reps === 0) return 'queued';
  if (item.due && item.due <= today) return 'due';
  return null;
}

/** Everything that wants practice today, most important first. */
export function pool(items: Iterable<Item>, today: DayKey): Candidate[] {
  const out: Candidate[] = [];
  for (const item of items) {
    const reason = reasonFor(item, today);
    if (reason) out.push({ item, reason });
  }
  return out.sort(
    (a, b) =>
      RANK[a.reason] - RANK[b.reason] ||
      (a.item.due ?? today).localeCompare(b.item.due ?? today) ||
      (b.item.anki?.lapses ?? 0) - (a.item.anki?.lapses ?? 0) ||
      a.item.addedDay.localeCompare(b.item.addedDay),
  );
}

export interface DayPlan {
  /** Items for today's set (respects the daily count). */
  core: Candidate[];
  /** Further items that are due/queued but beyond the daily count. */
  more: Candidate[];
  doneToday: number;
}

export function planDay(items: Iterable<Item>, today: DayKey, dailyCount: number): DayPlan {
  const all = [...items];
  const doneToday = all.filter((i) => i.lastReviewed === today).length;
  const p = pool(all, today);
  const n = Math.max(0, dailyCount - doneToday);
  return { core: p.slice(0, n), more: p.slice(n), doneToday };
}

/** Already-practiced items not due today, soonest due first — for extra review. */
export function reviewAhead(items: Iterable<Item>, today: DayKey, limit: number): Item[] {
  return [...items]
    .filter((i) => !i.suspended && !i.ankiSuspended && i.lastReviewed !== today && i.reps > 0 && !reasonFor(i, today))
    .sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'))
    .slice(0, limit);
}

/** Items already written today, in random order — for drilling them again. */
export function writtenToday(items: Iterable<Item>, today: DayKey): Item[] {
  const out = [...items].filter((i) => i.lastReviewed === today && !i.suspended);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Applies a writing result to the schedule. `hard` = passed with mistakes. */
export function applyReview(item: Item, pass: boolean, hard: boolean, today: DayKey): Item {
  let ivl: number;
  if (!pass) ivl = 1;
  else if (item.ivl <= 0) ivl = hard ? 1 : 2;
  else if (item.ivl < 3) ivl = hard ? 2 : 4;
  else ivl = Math.round(item.ivl * (hard ? 1.3 : 2.5));
  return {
    ...item,
    ivl: pass ? ivl : 0,
    due: addDays(today, ivl),
    reps: item.reps + 1,
    lapses: item.lapses + (pass ? 0 : 1),
    lastReviewed: today,
  };
}

/** Items that will want practice in the next `days` days (for offline prefetch). */
export function upcoming(items: Iterable<Item>, today: DayKey, days: number): Item[] {
  const horizon = addDays(today, days);
  return [...items].filter(
    (i) =>
      !i.suspended &&
      !i.ankiSuspended &&
      (reasonFor(i, today) !== null || (i.due !== null && i.due <= horizon) || (i.anki?.due && i.anki.due <= horizon)),
  );
}

export const overdueDays = (item: Item, today: DayKey) => (item.due ? Math.max(0, diffDays(today, item.due)) : 0);
