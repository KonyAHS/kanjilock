// Reads notes, scheduling and review history from an opened Anki collection (schema 11 or 18).
import type { Database } from 'sql.js';
import { addDays, dayKeyOf } from './date.ts';
import type { DayKey } from './types.ts';
import type { ParsedCollection, ParsedNote } from './ankiCore.ts';

const rows = (db: Database, sql: string): unknown[][] => db.exec(sql)[0]?.values ?? [];

const hasTable = (db: Database, name: string) =>
  rows(db, `select 1 from sqlite_master where type='table' and name='${name}'`).length > 0;

export function readCollection(db: Database, rollover: number): ParsedCollection {
  const crt = Number(rows(db, 'select crt from col')[0]?.[0] ?? 0);
  const crtDay = dayKeyOf(crt * 1000 + 3600_000, rollover);

  // Note types and their fields
  const notetypes = new Map<number, { name: string; fields: string[] }>();
  if (hasTable(db, 'notetypes')) {
    for (const [id, name] of rows(db, 'select id, name from notetypes')) notetypes.set(Number(id), { name: String(name), fields: [] });
    for (const [ntid, , name] of rows(db, 'select ntid, ord, name from fields order by ntid, ord'))
      notetypes.get(Number(ntid))?.fields.push(String(name));
  } else {
    const models = JSON.parse(String(rows(db, 'select models from col')[0]?.[0] ?? '{}'));
    for (const m of Object.values<any>(models))
      notetypes.set(Number(m.id), {
        name: m.name,
        fields: [...m.flds].sort((a: any, b: any) => a.ord - b.ord).map((f: any) => f.name),
      });
  }

  // Decks
  const decks = new Map<number, string>();
  if (hasTable(db, 'decks')) {
    for (const [id, name] of rows(db, 'select id, name from decks')) decks.set(Number(id), String(name).replace(/\x1f/g, '::'));
  } else {
    const d = JSON.parse(String(rows(db, 'select decks from col')[0]?.[0] ?? '{}'));
    for (const x of Object.values<any>(d)) decks.set(Number(x.id), x.name);
  }

  // Review history per card
  const first = new Map<number, number>();
  const lastFail = new Map<number, number>();
  for (const [id, cid, ease, type] of rows(db, 'select id, cid, ease, type from revlog')) {
    const t = Number(id), c = Number(cid);
    if (Number(type) === 4 || Number(ease) === 0) continue; // manual reschedule
    if (!first.has(c) || t < first.get(c)!) first.set(c, t);
    if (Number(ease) === 1 && (!lastFail.has(c) || t > lastFail.get(c)!)) lastFail.set(c, t);
  }

  interface Agg { due: DayKey | null; ivl: number; lapses: number; first: number; fail: number; did: number }
  const byNote = new Map<number, Agg>();
  const minDay = (a: DayKey | null, b: DayKey | null) => (!a ? b : !b ? a : a < b ? a : b);

  for (const [cid, nid, did, type, queue, due, ivl, lapses, odid, odue] of rows(
    db,
    'select id, nid, did, type, queue, due, ivl, lapses, odid, odue from cards',
  )) {
    const c = Number(cid), t = Number(type);
    if (Number(queue) === -1) continue; // suspended: not being studied
    const rawDue = Number(odid) && Number(odue) ? Number(odue) : Number(due);
    let dueDay: DayKey | null = null;
    if (t !== 0) dueDay = rawDue > 1e9 ? dayKeyOf(rawDue * 1000, rollover) : addDays(crtDay, rawDue);
    const agg = byNote.get(Number(nid)) ?? { due: null, ivl: Infinity, lapses: 0, first: 0, fail: 0, did: Number(odid) || Number(did) };
    agg.due = minDay(agg.due, dueDay);
    if (t !== 0) agg.ivl = Math.min(agg.ivl, Math.max(0, Number(ivl)));
    agg.lapses = Math.max(agg.lapses, Number(lapses));
    const f = first.get(c);
    if (f && (!agg.first || f < agg.first)) agg.first = f;
    agg.fail = Math.max(agg.fail, lastFail.get(c) ?? 0);
    byNote.set(Number(nid), agg);
  }

  const notes: ParsedNote[] = [];
  const ntCount = new Map<number, number>();
  const deckCount = new Map<string, number>();
  for (const [id, mid, flds] of rows(db, 'select id, mid, flds from notes')) {
    const nt = notetypes.get(Number(mid));
    const agg = byNote.get(Number(id));
    // Only notes that are active and have been studied at least once.
    if (!nt || !agg || !agg.first) continue;
    const values = String(flds).split('\x1f');
    const fields: Record<string, string> = {};
    nt.fields.forEach((f, i) => (fields[f] = values[i] ?? ''));
    const deck = decks.get(agg.did) ?? 'Default';
    ntCount.set(Number(mid), (ntCount.get(Number(mid)) ?? 0) + 1);
    deckCount.set(deck, (deckCount.get(deck) ?? 0) + 1);
    notes.push({
      noteId: Number(id),
      notetype: nt.name,
      deck,
      fields,
      due: agg.due,
      ivl: Number.isFinite(agg.ivl) ? agg.ivl : 0,
      lapses: agg.lapses,
      firstReviewDay: agg.first ? dayKeyOf(agg.first, rollover) : null,
      lastFailDay: agg.fail ? dayKeyOf(agg.fail, rollover) : null,
    });
  }

  return {
    notetypes: [...notetypes.entries()]
      .filter(([id]) => ntCount.has(id))
      .map(([id, nt]) => ({ ...nt, count: ntCount.get(id)! })),
    decks: [...deckCount.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name)),
    notes,
  };
}
