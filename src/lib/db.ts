import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Item, KanjiStrokes, LedgerEntry, Review } from './types';

interface KLSchema extends DBSchema {
  items: { key: string; value: Item };
  strokes: { key: string; value: KanjiStrokes };
  kv: { key: string; value: unknown };
  ledger: { key: number; value: LedgerEntry; indexes: { ts: number } };
  reviews: { key: number; value: Review; indexes: { day: string } };
  notes: { key: string; value: { char: string; text: string } };
}

let dbp: Promise<IDBPDatabase<KLSchema>> | null = null;

export function db() {
  if (!dbp) {
    dbp = openDB<KLSchema>('kanjilock', 1, {
      upgrade(d) {
        d.createObjectStore('items', { keyPath: 'id' });
        d.createObjectStore('strokes', { keyPath: 'char' });
        d.createObjectStore('kv');
        d.createObjectStore('ledger', { keyPath: 'id', autoIncrement: true }).createIndex('ts', 'ts');
        d.createObjectStore('reviews', { keyPath: 'id', autoIncrement: true }).createIndex('day', 'day');
        d.createObjectStore('notes', { keyPath: 'char' });
      },
    });
  }
  return dbp;
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  return (await (await db()).get('kv', key)) as T | undefined;
}

export async function kvSet(key: string, value: unknown) {
  await (await db()).put('kv', value, key);
}
