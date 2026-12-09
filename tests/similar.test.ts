import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  analyzeDeckLookAlikes,
  applyLookAlikeReview,
  buildLookAlikeQuestions,
  decidingStrokes,
  fallbackLookAlikePairs,
  LOOK_ALIKE_EARN_RATE,
  pairKey,
  type SimilarEntry,
  type SimilarMap,
} from '../src/lib/similar.ts';
import { addDays } from '../src/lib/date.ts';
import type { Item } from '../src/lib/types.ts';

const TODAY = '2026-12-09';

function makeItem(text: string, opts: {
  ivl?: number;
  lapses?: number;
  lastFailDay?: string | null;
  firstReviewDay?: string | null;
  due?: string | null;
  reading?: string;
  meaning?: string;
  suspended?: boolean;
  ankiSuspended?: boolean;
} = {}): Item {
  return {
    id: `anki:${text}`,
    source: 'anki',
    text,
    reading: opts.reading ?? 'よみ',
    meaning: opts.meaning ?? `meaning of ${text}`,
    anki: {
      noteId: text.codePointAt(0)!,
      deck: 'Japanese',
      due: opts.due ?? addDays(TODAY, 5),
      ivl: opts.ivl ?? 20,
      lapses: opts.lapses ?? 0,
      firstReviewDay: opts.firstReviewDay ?? addDays(TODAY, -30),
      lastFailDay: opts.lastFailDay ?? null,
    },
    due: opts.due ?? addDays(TODAY, 5),
    ivl: 0,
    reps: 1,
    lapses: 0,
    lastReviewed: null,
    addedDay: addDays(TODAY, -30),
    suspended: opts.suspended,
    ankiSuspended: opts.ankiSuspended,
  };
}

function makeSimilar(entries: Record<string, SimilarEntry[]>): SimilarMap {
  return new Map(Object.entries(entries));
}

test('bundled public/data/similar.json has valid bee-san/kanji_anki look-alike data', () => {
  const raw = JSON.parse(fs.readFileSync('public/data/similar.json', 'utf8')) as Record<string, SimilarEntry[]>;
  assert.ok(Object.keys(raw).length > 1000, 'expected >1000 kanji');
  assert.ok(raw['待']?.some(([c]) => c === '持'), '待 should list 持');
  assert.ok(raw['末']?.some(([c]) => c === '未'), '末 should list 未');
  for (const [k, list] of Object.entries(raw)) {
    for (const [other, score] of list) {
      assert.notEqual(other, k);
      assert.ok(score >= 0.33 && score <= 1, `unexpected score ${score} for ${k}/${other}`);
      assert.ok(raw[other]?.some(([c]) => c === k), `expected symmetric entry for ${k} <-> ${other}`);
    }
  }
});

test('look-alike earn rate is half of writing rate', () => {
  assert.equal(LOOK_ALIKE_EARN_RATE, 0.5);
});

test('culprit detection clears kanji proven in >=3 healthy words and flags the struggling kanji', () => {
  const sim = makeSimilar({
    '待': [['持', 0.67]],
    '持': [['待', 0.67]],
    '合': [['台', 0.5]],
    '台': [['合', 0.5]],
  });

  const items: Item[] = [
    // Failing word with both 待 and 合
    makeItem('待ち合わせ', { ivl: 1, lapses: 2, lastFailDay: TODAY }),
    // 3 healthy words proving 合 is known -> 合 should be cleared!
    makeItem('場合', { ivl: 30, lapses: 0 }),
    makeItem('都合', { ivl: 25, lapses: 0 }),
    makeItem('合計', { ivl: 40, lapses: 0 }),
    // Healthy words for the look-alikes so both pairs are in the Anki deck
    makeItem('気持ち', { ivl: 20, lapses: 0 }),
    makeItem('台所', { ivl: 20, lapses: 0 }),
  ];

  const analysis = analyzeDeckLookAlikes(items, sim, {}, TODAY);
  assert.equal(analysis.deckPairCount, 2);
  assert.equal(analysis.flaggedKanjiCount, 1, 'only 待 should be flagged, not 合');

  const waitPair = analysis.pairs.find((p) => p.key === pairKey('待', '持'))!;
  const fitPair = analysis.pairs.find((p) => p.key === pairKey('合', '台'))!;
  assert.equal(waitPair.reason, 'flagged');
  assert.equal(fitPair.reason, 'deck');
  assert.ok(waitPair.priority > fitPair.priority, 'flagged Anki pair should rank ahead of healthy pair');
});

test('practiced-today pairs drop below due pairs, and mix-ups get boosted next day', () => {
  const sim = makeSimilar({
    '末': [['未', 0.8]],
    '未': [['末', 0.8]],
    '待': [['持', 0.67]],
    '持': [['待', 0.67]],
  });
  const items = [makeItem('週末'), makeItem('未来'), makeItem('期待'), makeItem('気持ち')];

  const afterRight = applyLookAlikeReview(undefined, true, TODAY);
  assert.equal(afterRight.lastDay, TODAY);
  assert.equal(afterRight.due, addDays(TODAY, 2));

  const mixups = { [pairKey('末', '未')]: afterRight };
  const analysis = analyzeDeckLookAlikes(items, sim, mixups, TODAY);
  assert.equal(analysis.doneToday, 1);
  assert.equal(analysis.pairs[0].key, pairKey('待', '持'), 'unpracticed pair should come first');

  // If 末/未 was missed yesterday, it is due today and tagged as a mix-up.
  const missedYesterday = applyLookAlikeReview(undefined, false, addDays(TODAY, -1));
  assert.equal(missedYesterday.due, TODAY);
  const nextDay = analyzeDeckLookAlikes(items, sim, { [pairKey('末', '未')]: missedYesterday }, TODAY);
  assert.equal(nextDay.pairs[0].key, pairKey('末', '未'));
  assert.equal(nextDay.pairs[0].reason, 'mixup');
});

test('buildLookAlikeQuestions avoids distractor leaks and spaces both directions apart', () => {
  const sim = makeSimilar({
    '待': [['持', 0.67]],
    '持': [['待', 0.67]],
    '末': [['未', 0.8]],
    '未': [['末', 0.8]],
    '微': [['徴', 0.65]],
    '徴': [['微', 0.65]],
  });
  const items = [
    // Contains BOTH 待 and 持 — must NOT be picked as prompt word for 待 vs 持
    makeItem('待持', { reading: 'bad', meaning: 'leak' }),
    makeItem('期待', { reading: 'きたい', meaning: 'expectation' }),
    makeItem('気持ち', { reading: 'きもち', meaning: 'feeling' }),
    makeItem('週末', { reading: 'しゅうまつ', meaning: 'weekend' }),
    makeItem('未来', { reading: 'みらい', meaning: 'future' }),
    // Only 微 is in the deck (徴 is not)
    makeItem('微妙', { reading: 'びみょう', meaning: 'subtle' }),
  ];

  const analysis = analyzeDeckLookAlikes(items, sim, {}, TODAY);
  const qs = buildLookAlikeQuestions(analysis.pairs, analysis.kanjiWords, () => 0.3);

  // 2 both-in-deck pairs (4 questions) + 1 one-in-deck pair (1 question) = 5 questions
  assert.equal(qs.length, 5);
  for (const q of qs) {
    assert.equal(q.options.length, 2);
    assert.ok(q.options.includes(q.target));
    assert.ok(q.options.includes(q.distractor));
    if (q.word) {
      assert.ok(q.word.text.includes(q.target));
      assert.ok(!q.word.text.includes(q.distractor), `word ${q.word.text} leaked distractor ${q.distractor}`);
    }
  }
  const waitQ = qs.find((q) => q.target === '待')!;
  assert.equal(waitQ.word?.text, '期待');

  // Verify the one-in-deck pair (微 vs 徴) only quizzes the in-deck kanji 微 in multi-pair sessions
  assert.equal(qs.filter((q) => q.pair.key === pairKey('微', '徴')).length, 1);
  assert.equal(qs.find((q) => q.pair.key === pairKey('微', '徴'))!.target, '微');

  // Verify single-pair drill quizzes both sides even for a one-in-deck pair
  const onePair = analysis.pairs.find((p) => p.key === pairKey('微', '徴'))!;
  assert.equal(buildLookAlikeQuestions([onePair], analysis.kanjiWords, () => 0.3).length, 2);
});

test('fallbackLookAlikePairs returns pairs when no Anki deck is imported', () => {
  const sim = makeSimilar({
    '末': [['未', 0.8]],
    '未': [['末', 0.8]],
    '待': [['持', 0.67]],
    '持': [['待', 0.67]],
  });
  const fb = fallbackLookAlikePairs(sim, null, {}, TODAY, 5);
  assert.equal(fb.length, 2);
  assert.equal(fb[0].key, pairKey('末', '未'), 'higher likeness pair comes first');
});

test('decidingStrokes highlights differing strokes and handles near-identical shapes', () => {
  // Two shapes sharing a vertical stem + right component, differing only in stroke 0 (left side)
  const shared1 = 'M 55 15 L 55 95';
  const shared2 = 'M 40 40 L 90 40';
  const shared3 = 'M 40 70 L 90 70';
  const leftA = 'M 15 20 L 25 50';
  const leftB = 'M 15 80 L 30 85';

  const diffA = decidingStrokes([leftA, shared1, shared2, shared3], [leftB, shared1, shared2, shared3]);
  assert.ok(diffA.has(0), 'differing stroke 0 should be highlighted');
  assert.ok(!diffA.has(1) && !diffA.has(2) && !diffA.has(3), 'shared strokes should not be highlighted');

  // Near-identical shapes (like 末 vs 未): top bar differs in length, all else identical
  const sue = ['M 15 30 L 94 30', 'M 28 52 L 81 52', 'M 54 12 L 54 96'];
  const mi = ['M 28 30 L 81 30', 'M 15 52 L 94 52', 'M 54 12 L 54 96'];
  const diffSue = decidingStrokes(sue, mi);
  assert.ok(diffSue.size >= 1, 'must highlight at least one deciding stroke for near-identical pairs');
  assert.ok(!diffSue.has(2), 'shared center vertical stroke should not be the only deciding stroke');
});
