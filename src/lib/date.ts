import type { DayKey } from './types.ts';

const pad = (n: number) => String(n).padStart(2, '0');

/** Study-day key for a timestamp. Times before the rollover hour count as the previous day (like Anki). */
export function dayKeyOf(ts: number, rolloverHour = 4): DayKey {
  const d = new Date(ts - rolloverHour * 3600_000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(key: DayKey, n: number): DayKey {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n, 12);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

export function diffDays(a: DayKey, b: DayKey): number {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y1, m1 - 1, d1) - Date.UTC(y2, m2 - 1, d2)) / 86400_000);
}

export function formatDue(due: DayKey | null, today: DayKey): string {
  if (!due) return 'Not scheduled';
  const d = diffDays(due, today);
  if (d < -1) return `${-d} days overdue`;
  if (d === -1) return 'Overdue';
  if (d === 0) return 'Today';
  if (d === 1) return 'Tomorrow';
  return `In ${d} days`;
}

export function formatMinutes(min: number): string {
  const sign = min < 0 ? '−' : '';
  const abs = Math.abs(min);
  if (abs > 0 && abs < 9.95 && Math.abs(abs - Math.round(abs)) > 0.05) return `${sign}${abs.toFixed(1)} min`;
  const m = Math.round(abs);
  if (m < 60) return `${sign}${m} min`;
  return `${sign}${Math.floor(m / 60)} h ${m % 60} min`;
}
