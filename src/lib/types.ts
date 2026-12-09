export type DayKey = string; // YYYY-MM-DD in "study day" terms (respects rollover hour)

export type ItemSource = 'anki' | 'manual';

export interface AnkiInfo {
  noteId: number;
  deck: string;
  /** Due day according to Anki at the last import (null = new / unknown). */
  due: DayKey | null;
  /** Anki interval in days at last import. */
  ivl: number;
  lapses: number;
  /** First day this note was ever reviewed in Anki. */
  firstReviewDay: DayKey | null;
  /** Most recent day the note had an "Again" answer. */
  lastFailDay: DayKey | null;
}

export interface Item {
  id: string;
  source: ItemSource;
  /** The word/phrase/kanji as written, e.g. 平身低頭 or 頼み込む. */
  text: string;
  reading?: string;
  meaning?: string;
  sentence?: string;
  /** Anki media file names (from [sound:…]) for the word and the sentence. */
  audio?: string;
  sentenceAudio?: string;
  anki?: AnkiInfo;

  // Writing schedule (KanjiLock's own state)
  /** Day the item is due for writing practice; null = waiting (never scheduled). */
  due: DayKey | null;
  ivl: number;
  reps: number;
  lapses: number;
  lastReviewed: DayKey | null;
  addedDay: DayKey;
  /** Paused by the user in KanjiLock. */
  suspended?: boolean;
  /** Suspended in Anki or no longer in the collection (set on sync). */
  ankiSuspended?: boolean;
}

export interface Settings {
  dailyCount: number;
  /** Free minutes earned per minute of active practice. */
  earnRatio: number;
  /** Maximum debt in minutes. 0 disables debt. */
  maxDebt: number;
  rolloverHour: number;
  prefetchDays: number;
  shortcutName: string;
  strictOrder: boolean;
  /** Draw freely and grade yourself instead of having each stroke checked. */
  freeDraw: boolean;
  /** 0.7 (strict) … 1.5 (lenient). */
  leniency: number;
  /** Mistakes per kanji allowed before the item counts as failed. */
  mistakesAllowed: number;
  speak: boolean;
  /** Per-notetype field mapping remembered between imports. */
  ankiMappings: Record<string, FieldMapping>;
  ankiDecks: string[] | null;
  /** Push one of the user's kanji notes every so often. */
  reminders: boolean;
  /** Average minutes between reminders. */
  reminderEvery: number;
  /** Local hours [quietFrom, quietTo) without reminders. */
  quietFrom: number;
  quietTo: number;
}

export interface FieldMapping {
  word: string;
  reading: string;
  meaning: string;
  sentence: string;
}

export const DEFAULT_SETTINGS: Settings = {
  dailyCount: 5,
  earnRatio: 3,
  maxDebt: 30,
  rolloverHour: 4,
  prefetchDays: 3,
  shortcutName: 'KanjiLock',
  strictOrder: true,
  freeDraw: false,
  leniency: 1,
  mistakesAllowed: 2,
  speak: true,
  ankiMappings: {},
  ankiDecks: null,
  reminders: false,
  reminderEvery: 120,
  quietFrom: 23,
  quietTo: 8,
};

export type LedgerKind = 'earn' | 'spend' | 'refund' | 'adjust';

export interface LedgerEntry {
  id?: number;
  ts: number;
  kind: LedgerKind;
  /** Minutes, positive = added to balance. */
  minutes: number;
  note?: string;
}

export interface UnlockState {
  start: number;
  until: number;
  minutes: number;
}

export interface KanjiStrokes {
  char: string;
  strokes: string[]; // SVG path data in a 109x109 box
  /** Top-level components, e.g. 鳴 → [{el:'口'}, {el:'鳥'}]. */
  parts: { el: string; original?: string }[];
}

export interface Review {
  id?: number;
  ts: number;
  day: DayKey;
  itemId: string;
  pass: boolean;
  mistakes: number;
  activeMs: number;
}

export interface MixupStat {
  right: number;
  wrong: number;
  ivl: number;
  lastDay: DayKey | null;
  due: DayKey | null;
}
