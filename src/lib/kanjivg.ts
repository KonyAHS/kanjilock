import { db } from './db';
import type { KanjiStrokes } from './types';

// KanjiVG by Ulrich Apel, CC BY-SA 3.0 — https://kanjivg.tagaini.net
const KVG_SOURCES = [
  'https://cdn.jsdelivr.net/gh/KanjiVG/kanjivg@r20240807/kanji/',
  'https://raw.githubusercontent.com/KanjiVG/kanjivg/r20240807/kanji/',
];

async function fetchSvg(file: string): Promise<Response | null> {
  let last: Response | null = null;
  for (const base of KVG_SOURCES) {
    try {
      const res = await fetch(base + file);
      if (res.ok || res.status === 404) return res;
      last = res;
    } catch {
      /* try the next source */
    }
  }
  return last;
}

const KANJI_RE = /[㐀-䶿一-鿿豈-﫿々〆]/;
export const isKanji = (ch: string) => KANJI_RE.test(ch);
export const kanjiIn = (text: string) => [...new Set([...text].filter(isKanji))];

const hex = (ch: string) => ch.codePointAt(0)!.toString(16).padStart(5, '0');

const mem = new Map<string, KanjiStrokes | null>();

export function parseKanjiVG(char: string, svg: string): KanjiStrokes {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const strokes = [...doc.querySelectorAll('path')]
    .filter((p) => /-s\d+$/.test(p.getAttribute('id') ?? ''))
    .map((p) => p.getAttribute('d') ?? '');
  const root = doc.getElementById(`kvg:${hex(char)}`) ??
    [...doc.querySelectorAll('g')].find((g) => g.getAttribute('id') === `kvg:${hex(char)}`);
  const parts: KanjiStrokes['parts'] = [];
  const seen = new Set<string>();
  if (root) {
    for (const g of [...root.children]) {
      const el = g.getAttribute('kvg:element');
      if (!el || seen.has(el)) continue;
      seen.add(el);
      const original = g.getAttribute('kvg:original') ?? undefined;
      parts.push(original && original !== el ? { el, original } : { el });
    }
  }
  return { char, strokes, parts: parts.length > 1 ? parts : [] };
}

/** Loads strokes from memory, IndexedDB, or the network (in that order). null = not available. */
export async function getStrokes(char: string): Promise<KanjiStrokes | null> {
  if (mem.has(char)) return mem.get(char)!;
  const d = await db();
  const cached = await d.get('strokes', char);
  if (cached) {
    mem.set(char, cached);
    return cached;
  }
  try {
    const res = await fetchSvg(hex(char) + '.svg');
    if (!res) return null;
    if (res.status === 404) {
      mem.set(char, null);
      return null;
    }
    if (!res.ok) return null;
    const data = parseKanjiVG(char, await res.text());
    if (!data.strokes.length) return null;
    await d.put('strokes', data);
    mem.set(char, data);
    return data;
  } catch {
    return null; // offline and not cached
  }
}

export async function cachedChars(): Promise<Set<string>> {
  return new Set((await (await db()).getAllKeys('strokes')) as string[]);
}

/** Downloads strokes for every char not yet cached. */
export async function prefetchChars(
  chars: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ fetched: number; missing: number }> {
  const have = await cachedChars();
  const todo = [...new Set(chars)].filter((c) => isKanji(c) && !have.has(c));
  let done = 0, fetched = 0, missing = 0;
  let i = 0;
  const worker = async () => {
    while (i < todo.length) {
      const c = todo[i++];
      const r = await getStrokes(c);
      if (r) fetched++;
      else missing++;
      onProgress?.(++done, todo.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return { fetched, missing };
}
