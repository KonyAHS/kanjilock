// Pure helpers for Anki import: field cleanup, field-name guessing, and merging into items.
import type { AnkiInfo, DayKey, FieldMapping, Item } from './types.ts';

const KANJI_RE = /[㐀-䶿一-鿿豈-﫿々〆]/;

export interface ParsedNote {
  noteId: number;
  notetype: string;
  deck: string;
  fields: Record<string, string>;
  due: DayKey | null;
  ivl: number;
  lapses: number;
  firstReviewDay: DayKey | null;
  lastFailDay: DayKey | null;
}

export interface ParsedCollection {
  notetypes: { name: string; fields: string[]; count: number }[];
  decks: { name: string; count: number }[];
  notes: ParsedNote[];
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Reading from HTML ruby markup: <ruby>駆<rt>か</rt></ruby>け → かけ. null if there's no ruby. */
export function rubyReading(s: string): string | null {
  if (!/<rt>/i.test(s)) return null;
  return cleanField(s.replace(/<rp>[^]*?<\/rp>/gi, '').replace(/<ruby>[^]*?<rt>([^]*?)<\/rt>[^]*?<\/ruby>/gi, '$1')).replace(/ /g, '');
}

export function cleanField(s: string): string {
  return s
    .replace(/<rp>[^]*?<\/rp>|<rt>[^]*?<\/rt>/gi, '')
    .replace(/\[sound:[^\]]*\]/g, '')
    .replace(/<br\s*\/?>|<div>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
      if (e[0] === '#') return String.fromCodePoint(parseInt(e[1] === 'x' || e[1] === 'X' ? e.slice(2) : e.slice(1), e[1] === 'x' || e[1] === 'X' ? 16 : 10));
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** Anki furigana: "日本語[にほんご]を 勉強[べんきょう]する" → base and reading. */
export function splitFurigana(s: string): { base: string; reading: string | null } {
  if (!/\[[^\]]+\]/.test(s)) return { base: s, reading: null };
  const base = s.replace(/\[[^\]]*\]/g, '').replace(/ /g, '');
  const reading = s.replace(/ ?([^ [\]]+)\[([^\]]+)\]/g, '$2').replace(/ /g, '');
  return { base, reading };
}

const has = (n: string, ...keys: string[]) => keys.some((k) => n.includes(k));

/** First [sound:file] in a field. */
export const soundIn = (s: string | undefined) => s?.match(/\[sound:([^\]]+)\]/)?.[1]?.trim() || undefined;

/** Word and sentence audio: from fields named like audio/sound, else [sound:] in the word or reading field. */
export function findAudio(fields: Record<string, string>, m: FieldMapping) {
  const names = Object.keys(fields);
  const isAudio = (n: string) => has(n.toLowerCase(), 'audio', 'sound', '音声');
  const isSentence = (n: string) => has(n.toLowerCase(), 'sentence', '例文');
  const from = (pred: (n: string) => boolean) => names.filter(pred).map((n) => soundIn(fields[n])).find(Boolean);
  return {
    audio: from((n) => isAudio(n) && !isSentence(n)) ?? soundIn(fields[m.word]) ?? (m.reading ? soundIn(fields[m.reading]) : undefined),
    sentenceAudio: from((n) => isAudio(n) && isSentence(n)) ?? (m.sentence ? soundIn(fields[m.sentence]) : undefined),
  };
}

export function guessMapping(fields: string[]): FieldMapping {
  const low = fields.map((f) => f.toLowerCase());
  const pick = (pred: (n: string) => boolean) => fields[low.findIndex(pred)] ?? '';
  const isAux = (n: string) => has(n, 'audio', 'sound', 'image', 'pitch', 'furigana', 'reading', 'kana', 'meaning', 'english', 'sentence', 'translation', 'note');
  const word =
    pick((n) => !isAux(n) && has(n, 'expression', 'vocab', 'word', 'kanji', 'japanese', 'term', '単語', '表記')) ||
    pick((n) => n === 'front') ||
    fields[0] ||
    '';
  const reading = pick((n) => has(n, 'reading', 'kana', 'furigana', '読み') && !has(n, 'sentence', 'audio'));
  const meaning =
    pick((n) => has(n, 'meaning', 'definition', 'gloss', 'english', '意味') && !has(n, 'sentence')) ||
    pick((n) => n === 'back') ||
    (fields[1] !== word ? fields[1] ?? '' : '');
  const sentence = pick(
    (n) => has(n, 'sentence', '例文') && !has(n, 'audio', 'english', 'translation', 'meaning', 'furigana', 'reading', 'kana'),
  );
  return { word, reading, meaning, sentence };
}

export interface MergeResult {
  items: Item[];
  added: number;
  updated: number;
  skipped: number;
}

/** Turns parsed notes into items, keeping KanjiLock's own writing history. */
export function mergeNotes(
  notes: ParsedNote[],
  mappings: Record<string, FieldMapping>,
  existing: Map<string, Item>,
  today: DayKey,
): MergeResult {
  const items: Item[] = [];
  let added = 0, updated = 0, skipped = 0;
  for (const n of notes) {
    const m = mappings[n.notetype];
    if (!m?.word || !n.firstReviewDay) { skipped++; continue; }
    const wordHtml = n.fields[m.word] ?? '';
    const { base: text, reading: bracketFuri } = splitFurigana(cleanField(wordHtml));
    const furi = rubyReading(wordHtml) ?? bracketFuri;
    if (!text || !KANJI_RE.test(text) || text.length > 24) { skipped++; continue; }
    const readingRaw = m.reading ? cleanField(n.fields[m.reading] ?? '') : '';
    const readingHtml = m.reading ? n.fields[m.reading] ?? '' : '';
    const reading = (readingRaw ? rubyReading(readingHtml) ?? splitFurigana(readingRaw).reading ?? readingRaw : furi) || undefined;
    const meaning = m.meaning ? cleanField(n.fields[m.meaning] ?? '') || undefined : undefined;
    const sentence = m.sentence ? splitFurigana(cleanField(n.fields[m.sentence] ?? '')).base || undefined : undefined;
    const { audio, sentenceAudio } = findAudio(n.fields, m);
    const anki: AnkiInfo = {
      noteId: n.noteId,
      deck: n.deck,
      due: n.due,
      ivl: n.ivl,
      lapses: n.lapses,
      firstReviewDay: n.firstReviewDay,
      lastFailDay: n.lastFailDay,
    };
    const id = `anki:${n.noteId}`;
    const prev = existing.get(id);
    if (!prev) {
      added++;
      items.push({
        id, source: 'anki', text, reading, meaning, sentence, audio, sentenceAudio, anki,
        due: n.due, ivl: 0, reps: 0, lapses: 0, lastReviewed: null, addedDay: today,
      });
    } else {
      updated++;
      // When Anki has rescheduled the card since the last import, follow Anki's due date.
      const due = prev.anki?.due !== n.due && n.due ? n.due : prev.due;
      items.push({ ...prev, text, reading, meaning, sentence, audio, sentenceAudio, anki, due, ankiSuspended: false });
    }
  }
  return { items, added, updated, skipped };
}
