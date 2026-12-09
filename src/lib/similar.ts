// Visually similar kanji foundation adapted from bee-san/kanji_anki (Kani):
// - Pair list & stroke-based likeness scores (public/data/similar.json)
// - Anki deck culprit analysis (healthy words clear innocent kanji in multi-kanji failures)
// - Deciding-stroke detection to highlight the visual difference between two look-alikes
import { addDays, diffDays } from './date.ts';
import { pathToPolyline, resample, type Pt } from './geometry.ts';
import type { KanjiInfo } from './kanjidata.ts';
import type { DayKey, Item, MixupStat } from './types.ts';

const KANJI_RE = /[㐀-䶿一-鿿豈-﫿々〆]/;
const kanjiChars = (text: string) => [...new Set([...text].filter((c) => KANJI_RE.test(c)))];

/** Look-alike practice earns half the unlock time of active writing. */
export const LOOK_ALIKE_EARN_RATE = 0.5;

/** Kanji proven in this many healthy Anki words are cleared when another word fails. */
export const CLEARED_MIN_HEALTHY = 3;
const HEALTHY_MIN_IVL = 14;

export type SimilarEntry = [char: string, likeness: number];
export type SimilarMap = Map<string, SimilarEntry[]>;

export const pairKey = (a: string, b: string) => (a <= b ? `${a}|${b}` : `${b}|${a}`);

let data: SimilarMap | null = null;
let loading: Promise<SimilarMap> | null = null;

export function loadSimilarData(): Promise<SimilarMap> {
  if (data) return Promise.resolve(data);
  if (!loading) {
    loading = fetch(new URL('data/similar.json', document.baseURI))
      .then((r) => r.json() as Promise<Record<string, SimilarEntry[]>>)
      .then((raw) => {
        data = new Map(Object.entries(raw));
        return data;
      });
  }
  return loading;
}

export const similarData = () => data;
export const similarOf = (char: string): SimilarEntry[] => data?.get(char) ?? [];
export const likenessOf = (a: string, b: string): number =>
  data?.get(a)?.find(([c]) => c === b)?.[1] ?? 0;

// ---------- Anki deck analysis (adapted from Kani's ScanAnalyzer + LookAlikes) ----------

export type PairReason = 'mixup' | 'flagged' | 'new' | 'deck' | 'similar';

export interface LookAlikePair {
  key: string;
  a: string;
  b: string;
  likeness: number;
  bothInDeck: boolean;
  aInDeck: boolean;
  bInDeck: boolean;
  reason: PairReason;
  /** Number of lapses/fails attributed to this pair's kanji in Anki/KanjiLock. */
  trouble: number;
  /** True when the pair hasn't been practiced today and is due (or never practiced). */
  dueToday: boolean;
  /** Higher = study sooner. */
  priority: number;
}

export interface DeckLookAlikeAnalysis {
  pairs: LookAlikePair[];
  /** Number of visually similar pairs where both kanji appear in the user's active deck. */
  deckPairCount: number;
  /** Number of culprit kanji from failing/lapsed words that have at least one look-alike. */
  flaggedKanjiCount: number;
  /** Distinct pairs practiced today. */
  doneToday: number;
  /** Active items grouped by kanji character, best prompt word first. */
  kanjiWords: Map<string, Item[]>;
}

interface KanjiSignal {
  healthyWords: number;
  flagged: boolean;
  failedToday: boolean;
  recentFail: boolean;
  dueToday: boolean;
  isNew: boolean;
  lapses: number;
}

function isHealthyItem(it: Item): boolean {
  if (it.anki) return it.anki.ivl >= HEALTHY_MIN_IVL && it.anki.lapses === 0 && it.lapses === 0;
  return it.ivl >= 7 && it.lapses === 0;
}

function isProblemItem(it: Item, today: DayKey): boolean {
  if (it.anki?.lastFailDay === today) return true;
  if ((it.anki?.lapses ?? 0) > 0 || it.lapses > 0) return true;
  if (it.anki?.lastFailDay && diffDays(today, it.anki.lastFailDay) <= 7) return true;
  return false;
}

export function analyzeDeckLookAlikes(
  items: Iterable<Item>,
  similar: SimilarMap,
  mixups: Record<string, MixupStat>,
  today: DayKey,
): DeckLookAlikeAnalysis {
  const active = [...items].filter((i) => !i.suspended && !i.ankiSuspended);
  const kanjiWords = new Map<string, Item[]>();
  const signals = new Map<string, KanjiSignal>();
  const getSig = (c: string): KanjiSignal => {
    let s = signals.get(c);
    if (!s) {
      s = { healthyWords: 0, flagged: false, failedToday: false, recentFail: false, dueToday: false, isNew: false, lapses: 0 };
      signals.set(c, s);
    }
    return s;
  };

  // Pass 1: gather words and healthy-word counts per kanji.
  for (const it of active) {
    const ks = kanjiChars(it.text);
    const healthy = isHealthyItem(it);
    const isNew = it.anki ? it.anki.firstReviewDay === today : it.reps === 0 && it.addedDay === today;
    const dueToday = (it.due != null && it.due <= today) || (it.anki?.due != null && it.anki.due <= today);
    for (const k of ks) {
      let list = kanjiWords.get(k);
      if (!list) { list = []; kanjiWords.set(k, list); }
      list.push(it);
      const sig = getSig(k);
      if (healthy) sig.healthyWords++;
      if (isNew) sig.isNew = true;
      if (dueToday) sig.dueToday = true;
    }
  }

  // Pass 2: attribute problem words only to culprit kanji (clearing kanji proven in >= 3 healthy words).
  for (const it of active) {
    if (!isProblemItem(it, today)) continue;
    const ks = kanjiChars(it.text);
    if (!ks.length) continue;
    let culprits = ks.filter((k) => getSig(k).healthyWords < CLEARED_MIN_HEALTHY);
    if (!culprits.length) {
      culprits = [ks.reduce((best, k) => (getSig(k).healthyWords < getSig(best).healthyWords ? k : best), ks[0])];
    }
    const failedToday = it.anki?.lastFailDay === today;
    const recentFail = it.anki?.lastFailDay != null && diffDays(today, it.anki.lastFailDay) <= 7;
    const itemLapses = (it.anki?.lapses ?? 0) + it.lapses;
    for (const k of culprits) {
      const sig = getSig(k);
      sig.flagged = true;
      if (failedToday) sig.failedToday = true;
      if (recentFail) sig.recentFail = true;
      sig.lapses += Math.max(1, itemLapses);
    }
  }

  // Sort each kanji's words so the best prompt word comes first.
  for (const list of kanjiWords.values()) {
    list.sort((a, b) => {
      const score = (it: Item) =>
        (it.meaning ? 4 : 0) +
        (it.reading ? 2 : 0) +
        (it.text.length >= 2 && it.text.length <= 4 ? 3 : it.text.length === 1 ? 1 : 0) +
        (it.anki?.lastFailDay === today ? 4 : 0) +
        Math.min(3, (it.anki?.lapses ?? 0) + it.lapses);
      return score(b) - score(a);
    });
  }

  const deckKanji = new Set(kanjiWords.keys());
  const flaggedWithLookAlike = new Set<string>();
  const pairMap = new Map<string, LookAlikePair>();

  const considerPair = (a: string, b: string, likeness: number) => {
    const key = pairKey(a, b);
    if (pairMap.has(key)) return;
    const aIn = deckKanji.has(a);
    const bIn = deckKanji.has(b);
    // Keep the deck kanji in slot `a` when only one is in the deck.
    const [ca, cb] = !aIn && bIn ? [b, a] : [a, b];
    const [inA, inB] = [deckKanji.has(ca), deckKanji.has(cb)];
    const bothInDeck = inA && inB;
    const sA = signals.get(ca);
    const sB = signals.get(cb);
    const stat = mixups[key];

    const practicedToday = stat?.lastDay === today;
    const dueToday = !practicedToday && (!stat?.due || stat.due <= today);
    const hasMixup = (stat?.wrong ?? 0) > 0 && (stat?.wrong ?? 0) >= (stat?.right ?? 0) * 0.5;
    const failedToday = Boolean(sA?.failedToday || sB?.failedToday);
    const flagged = Boolean(sA?.flagged || sB?.flagged);
    const isNew = Boolean(sA?.isNew || sB?.isNew);
    const trouble = (sA?.lapses ?? 0) + (sB?.lapses ?? 0) + (stat?.wrong ?? 0) * 2;

    let reason: PairReason = 'similar';
    if (hasMixup) reason = 'mixup';
    else if (failedToday || flagged) reason = 'flagged';
    else if (isNew && bothInDeck) reason = 'new';
    else if (bothInDeck) reason = 'deck';

    let priority = likeness * 20;
    if (bothInDeck) priority += 50;
    if (dueToday) priority += 35;
    if (practicedToday) priority -= 80;
    if (hasMixup) priority += 45 + Math.min(20, (stat?.wrong ?? 0) * 5);
    if (failedToday) priority += 40;
    else if (sA?.recentFail || sB?.recentFail) priority += 25;
    else if (flagged) priority += 20;
    if (isNew && bothInDeck) priority += 18;
    if (sA?.dueToday || sB?.dueToday) priority += 10;
    priority += Math.min(20, trouble * 2);

    pairMap.set(key, {
      key,
      a: ca,
      b: cb,
      likeness,
      bothInDeck,
      aInDeck: inA,
      bInDeck: inB,
      reason,
      trouble,
      dueToday,
      priority,
    });
  };

  for (const k of deckKanji) {
    const sims = similar.get(k);
    if (!sims?.length) continue;
    if (signals.get(k)?.flagged) flaggedWithLookAlike.add(k);
    const inDeckSims = sims.filter(([other]) => deckKanji.has(other));
    if (inDeckSims.length) {
      for (const [other, score] of inDeckSims) considerPair(k, other, score);
    }
    // Also add the single closest dictionary look-alike if this kanji is flagged or has no in-deck twin.
    if (!inDeckSims.length || signals.get(k)?.flagged) {
      const bestExt = sims.find(([other]) => !deckKanji.has(other));
      if (bestExt) considerPair(k, bestExt[0], bestExt[1]);
    }
  }

  const pairs = [...pairMap.values()].sort(
    (x, y) => y.priority - x.priority || y.likeness - x.likeness || x.key.localeCompare(y.key),
  );
  const deckPairCount = pairs.filter((p) => p.bothInDeck).length;
  const doneToday = Object.values(mixups).filter((m) => m.lastDay === today).length;

  return {
    pairs,
    deckPairCount,
    flaggedKanjiCount: flaggedWithLookAlike.size,
    doneToday,
    kanjiWords,
  };
}

/** Fallback common Jōyō pairs when the user hasn't imported Anki yet. */
export function fallbackLookAlikePairs(
  similar: SimilarMap,
  kanjiMap: Map<string, KanjiInfo> | null,
  mixups: Record<string, MixupStat>,
  today: DayKey,
  limit = 20,
): LookAlikePair[] {
  const seen = new Set<string>();
  const out: LookAlikePair[] = [];
  for (const [a, list] of similar) {
    const infoA = kanjiMap?.get(a);
    if (kanjiMap && (!infoA || !infoA.grade || infoA.grade > 8)) continue;
    for (const [b, likeness] of list) {
      const key = pairKey(a, b);
      if (seen.has(key)) continue;
      const infoB = kanjiMap?.get(b);
      if (kanjiMap && (!infoB || !infoB.grade || infoB.grade > 8)) continue;
      seen.add(key);
      const stat = mixups[key];
      const practicedToday = stat?.lastDay === today;
      const dueToday = !practicedToday && (!stat?.due || stat.due <= today);
      const freqScore = infoA && infoB ? Math.max(0, 2500 - ((infoA.freq || 2500) + (infoB.freq || 2500)) / 2) / 100 : 0;
      const priority = likeness * 40 + freqScore + (dueToday ? 20 : 0) - (practicedToday ? 60 : 0) + (stat?.wrong ?? 0) * 8;
      out.push({
        key,
        a,
        b,
        likeness,
        bothInDeck: false,
        aInDeck: false,
        bInDeck: false,
        reason: (stat?.wrong ?? 0) > 0 ? 'mixup' : 'similar',
        trouble: stat?.wrong ?? 0,
        dueToday,
        priority,
      });
    }
  }
  return out.sort((x, y) => y.priority - x.priority || y.likeness - x.likeness).slice(0, limit);
}

/** Updates spaced-repetition stats for a look-alike pair after an answer. */
export function applyLookAlikeReview(prev: MixupStat | undefined, correct: boolean, today: DayKey): MixupStat {
  const cur: MixupStat = prev ?? { right: 0, wrong: 0, ivl: 0, lastDay: null, due: null };
  let ivl: number;
  if (!correct) ivl = 1;
  else if (cur.ivl <= 0) ivl = 2;
  else if (cur.ivl < 3) ivl = 4;
  else ivl = Math.round(cur.ivl * 2.2);
  return {
    right: cur.right + (correct ? 1 : 0),
    wrong: cur.wrong + (correct ? 0 : 1),
    ivl: correct ? ivl : 0,
    lastDay: today,
    due: addDays(today, ivl),
  };
}

// ---------- Session question builder ----------

export interface LookAlikeQuestion {
  id: string;
  pair: LookAlikePair;
  target: string;
  distractor: string;
  /** The two visually similar choices in randomized display order. */
  options: [string, string];
  /** Optional Anki/manual word containing target (and NOT distractor). */
  word?: Item;
  /** Optional example word for the distractor (shown in feedback contrast). */
  distractorWord?: Item;
}

function pickWordFor(target: string, distractor: string, kanjiWords: Map<string, Item[]>): Item | undefined {
  const words = kanjiWords.get(target);
  if (!words?.length) return undefined;
  return words.find((w) => !w.text.includes(distractor));
}

function shuffle<T>(arr: T[], rng: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Turns selected pairs into 2-choice recognition questions.
 * Pairs where both kanji are studied (or single-pair drills / fallback pairs) quiz both directions,
 * spaced into two passes so the same pair doesn't repeat back-to-back.
 */
export function buildLookAlikeQuestions(
  pairs: LookAlikePair[],
  kanjiWords: Map<string, Item[]>,
  rng: () => number = Math.random,
): LookAlikeQuestion[] {
  const pass1: LookAlikeQuestion[] = [];
  const pass2: LookAlikeQuestion[] = [];
  let seq = 0;

  const makeQ = (pair: LookAlikePair, target: string, distractor: string): LookAlikeQuestion => {
    const options: [string, string] = rng() < 0.5 ? [target, distractor] : [distractor, target];
    return {
      id: `${pair.key}:${target}:${++seq}`,
      pair,
      target,
      distractor,
      options,
      word: pickWordFor(target, distractor, kanjiWords),
      distractorWord: pickWordFor(distractor, target, kanjiWords),
    };
  };

  const singlePairDrill = pairs.length === 1;
  for (const pair of pairs) {
    const quizBoth = pair.bothInDeck || (!pair.aInDeck && !pair.bInDeck) || singlePairDrill;
    if (quizBoth) {
      const flip = rng() < 0.5;
      const first = flip ? pair.b : pair.a;
      const second = flip ? pair.a : pair.b;
      pass1.push(makeQ(pair, first, second));
      pass2.push(makeQ(pair, second, first));
    } else {
      const target = pair.aInDeck ? pair.a : pair.b;
      const distractor = target === pair.a ? pair.b : pair.a;
      pass1.push(makeQ(pair, target, distractor));
    }
  }

  return [...shuffle(pass1, rng), ...shuffle(pass2, rng)];
}

// ---------- Deciding strokes (adapted from Kani's StrokeDiff.decidingStrokes) ----------

const DIFF_SAMPLES = 12;
const SHARED_DISTANCE = 0.075;
const SCALES = [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.4];
const OFFSETS = Array.from({ length: 13 }, (_, i) => -0.3 + i * 0.05);

function normStroke(d: string): Pt[] {
  const poly = pathToPolyline(d, 8);
  if (!poly.length) return [];
  return resample(poly, DIFF_SAMPLES).map(([x, y]) => [x / 109, y / 109] as Pt);
}

function strokeDistance(a: Pt[], b: Pt[]): number {
  let fwd = 0;
  let bwd = 0;
  const n = a.length;
  for (let i = 0; i < n; i++) {
    const ax = a[i][0], ay = a[i][1];
    const bx = b[i][0], by = b[i][1];
    fwd += Math.hypot(ax - bx, ay - by);
    const rx = b[n - 1 - i][0], ry = b[n - 1 - i][1];
    bwd += Math.hypot(ax - rx, ay - ry);
  }
  return Math.min(fwd, bwd) / n;
}

function distancesUnder(a: Pt[][], b: Pt[][], scale: number, dx: number, dy: number): number[] {
  const moved: Pt[][] = b.map((s) =>
    s.map(([x, y]) => [(x - 0.5) * scale + 0.5 + dx, (y - 0.5) * scale + 0.5 + dy] as Pt),
  );
  return a.map((sa) => {
    let min = Infinity;
    for (const sb of moved) {
      const d = strokeDistance(sa, sb);
      if (d < min) min = d;
    }
    return min;
  });
}

/**
 * Returns the stroke indices of `strokesA` that visually distinguish it from `strokesB`
 * (the "part that decides"), using Kani's scale-and-offset alignment over KanjiVG strokes.
 */
export function decidingStrokes(strokesA: string[], strokesB: string[]): Set<number> {
  if (!strokesA.length) return new Set();
  if (!strokesB.length) return new Set(strokesA.map((_, i) => i));
  const sa = strokesA.map(normStroke);
  const sb = strokesB.map(normStroke);
  if (sa.some((s) => !s.length) || sb.some((s) => !s.length)) return new Set();

  const identity = distancesUnder(sa, sb, 1, 0, 0);
  let best = identity;
  let bestSum = identity.reduce((acc, v) => acc + v, 0);
  let bestShared = identity.filter((v) => v <= SHARED_DISTANCE).length + Math.max(2, Math.floor(sa.length / 3)) - 1;
  let at: [number, number, number] = [1, 0, 0];

  const consider = (scale: number, dx: number, dy: number) => {
    const d = distancesUnder(sa, sb, scale, dx, dy);
    let shared = 0;
    let sum = 0;
    for (let i = 0; i < d.length; i++) {
      if (d[i] <= SHARED_DISTANCE) shared++;
      sum += d[i];
    }
    if (shared > bestShared || (shared === bestShared && best !== identity && sum < bestSum)) {
      best = d;
      bestSum = sum;
      bestShared = shared;
      at = [scale, dx, dy];
    }
  };

  for (const scale of SCALES) {
    for (const dx of OFFSETS) {
      for (const dy of OFFSETS) {
        consider(scale, dx, dy);
      }
    }
  }
  if (best !== identity) {
    const [s0, x0, y0] = at;
    for (let ds = -4; ds <= 4; ds++) {
      for (let ix = -4; ix <= 4; ix++) {
        for (let iy = -4; iy <= 4; iy++) {
          consider(s0 + ds * 0.02, x0 + ix * 0.0125, y0 + iy * 0.0125);
        }
      }
    }
  }

  const deciding = new Set<number>();
  for (let i = 0; i < best.length; i++) {
    if (best[i] > SHARED_DISTANCE) deciding.add(i);
  }
  if (deciding.size > 0) return deciding;

  // Near-identical shapes (e.g. 末 vs 未): highlight the single most different stroke.
  let maxIdx = 0;
  for (let i = 1; i < best.length; i++) {
    if (best[i] > best[maxIdx]) maxIdx = i;
  }
  return new Set([maxIdx]);
}
