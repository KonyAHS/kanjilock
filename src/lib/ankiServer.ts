// Talks to the KanjiLock server, which keeps a read-only copy of the collection synced from AnkiWeb.
import { mergeNotes, type MergeResult, type ParsedCollection } from './ankiCore';
import { getState, markImported, prefetchUpcoming, putItems, today, updateSettings } from './store';
import type { FieldMapping } from './types';

export interface ServerStatus {
  ok: boolean;
  /** ms timestamp of the last successful AnkiWeb sync. */
  lastSync: number | null;
  error: string | null;
  loggedIn: boolean;
}

export interface ServerCollection extends ParsedCollection {
  syncedAt: number | null;
}

const api = (path: string) => new URL(`api/${path}`, document.baseURI).toString();

/** null when the app isn't served by the KanjiLock server (or it's unreachable). */
export async function serverStatus(): Promise<ServerStatus | null> {
  try {
    const res = await fetch(api('status'), { cache: 'no-store' });
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) return null;
    return (await res.json()) as ServerStatus;
  } catch {
    return null;
  }
}

/** Asks the server to sync with AnkiWeb (if `sync`), then returns the collection. */
export async function fetchServerCollection(sync: boolean): Promise<ServerCollection> {
  const rollover = getState().settings.rolloverHour;
  const res = await fetch(api(`anki?rollover=${rollover}${sync ? '&sync=1' : ''}`), { cache: 'no-store' });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? `Server error ${res.status}`);
  return body as ServerCollection;
}

/** Merges a parsed collection into the local items and remembers the mapping. */
export async function applyCollection(
  p: ParsedCollection,
  maps: Record<string, FieldMapping>,
  decks: Set<string>,
  onProgress?: (msg: string) => void,
): Promise<MergeResult> {
  const notes = p.notes.filter((n) => decks.has(n.deck));
  const existing = getState().items;
  const res = mergeNotes(notes, maps, existing, today());
  // Notes from these decks that are no longer active in Anki (suspended or deleted) drop out.
  const present = new Set(res.items.map((i) => i.id));
  const gone = [...existing.values()].filter(
    (i) => i.source === 'anki' && !present.has(i.id) && !i.ankiSuspended && decks.has(i.anki?.deck ?? ''),
  );
  await putItems([...res.items, ...gone.map((i) => ({ ...i, ankiSuspended: true }))]);
  const s = getState().settings;
  await updateSettings({ ankiMappings: { ...s.ankiMappings, ...maps }, ankiDecks: [...decks] });
  await markImported();
  onProgress?.('Saving strokes for offline use…');
  await prefetchUpcoming((d, t) => onProgress?.(`Saving strokes for offline use… ${d}/${t}`)).catch(() => {});
  return res;
}

let syncing: Promise<MergeResult | null> | null = null;

/**
 * Background sync: only runs once decks and field mappings have been chosen in Settings,
 * and at most every `minGapMs`.
 */
export function autoSync(minGapMs = 15 * 60_000): Promise<MergeResult | null> {
  if (syncing) return syncing;
  const { settings, lastImport } = getState();
  if (!settings.ankiDecks || !navigator.onLine) return Promise.resolve(null);
  if (lastImport && Date.now() - lastImport < minGapMs) return Promise.resolve(null);
  syncing = (async () => {
    try {
      const status = await serverStatus();
      if (!status?.loggedIn) return null;
      const p = await fetchServerCollection(true);
      const decks = new Set(settings.ankiDecks!.filter((d) => p.decks.some((x) => x.name === d)));
      const used = new Set(p.notes.filter((n) => decks.has(n.deck)).map((n) => n.notetype));
      // A note type we haven't mapped yet needs a decision in Settings.
      if ([...used].some((nt) => !settings.ankiMappings[nt])) return null;
      return await applyCollection(p, settings.ankiMappings, decks);
    } catch {
      return null;
    } finally {
      syncing = null;
    }
  })();
  return syncing;
}
