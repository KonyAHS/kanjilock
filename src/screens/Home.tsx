import { useEffect, useMemo, useState } from 'react';
import { IconChevron, IconPlus } from '../components/icons';
import { Sheet, useKanjiData, useSimilarData } from '../components/ui';
import { dayKeyOf, diffDays, formatMinutes } from '../lib/date';
import { kanjiInfo, shortMeaning } from '../lib/kanjidata';
import { cachedChars, kanjiIn } from '../lib/kanjivg';
import { planDay, reviewAhead, upcoming, writtenToday, type Candidate, type Reason } from '../lib/scheduler';
import {
  analyzeDeckLookAlikes,
  fallbackLookAlikePairs,
  LOOK_ALIKE_EARN_RATE,
  type LookAlikePair,
  type PairReason,
} from '../lib/similar';
import { spendable, today, useStore } from '../lib/store';
import type { Item } from '../lib/types';
import { itemMeaning } from './Session';

export const REASON_LABEL: Record<Reason, string> = {
  failed: 'Missed in Anki',
  learned: 'New in Anki',
  queued: 'Added',
  due: 'Due',
};

const PAIR_REASON_LABEL: Record<PairReason, string> = {
  mixup: 'Mix-up',
  flagged: 'Anki miss',
  new: 'New in Anki',
  deck: 'In Anki',
  similar: 'Similar',
};

const PAIR_REASON_CLASS: Record<PairReason, string> = {
  mixup: 'failed',
  flagged: 'failed',
  new: 'learned',
  deck: 'due',
  similar: '',
};

interface Props {
  start: (items: Item[], title: string, drill?: boolean) => void;
  startLookAlikes: (pairs: LookAlikePair[], kanjiWords: Map<string, Item[]>, title: string) => void;
  goLibrary: () => void;
  goTime: () => void;
  goSettings: () => void;
}

export function Home({ start, startLookAlikes, goLibrary, goTime, goSettings }: Props) {
  const s = useStore();
  const similar = useSimilarData();
  const kanjiData = useKanjiData();
  const t = today();
  const [browsePairs, setBrowsePairs] = useState(false);
  const plan = useMemo(() => planDay(s.items.values(), t, s.settings.dailyCount), [s.items, t, s.settings.dailyCount]);
  const ahead = useMemo(() => reviewAhead(s.items.values(), t, s.settings.dailyCount), [s.items, t, s.settings.dailyCount]);
  const drillable = useMemo(() => writtenToday(s.items.values(), t), [s.items, t]);
  const lookAlikes = useMemo(() => {
    if (!similar) return null;
    const analysis = analyzeDeckLookAlikes(s.items.values(), similar, s.mixups, t);
    const pairs = analysis.pairs.length
      ? analysis.pairs
      : fallbackLookAlikePairs(similar, kanjiData, s.mixups, t, 20);
    return { ...analysis, pairs, usingFallback: analysis.pairs.length === 0 };
  }, [similar, kanjiData, s.items, s.mixups, t]);
  const offline = useOfflineStatus();
  const total = plan.doneToday + plan.core.length;
  const allDone = plan.core.length === 0;
  const importAge = s.lastImport ? diffDays(t, dayKeyOf(s.lastImport, s.settings.rolloverHour)) : null;
  const debt = s.balance < 0;
  const halfRate = s.settings.earnRatio * LOOK_ALIKE_EARN_RATE;
  const halfRateLabel = Number.isInteger(halfRate) ? `×${halfRate}` : `×${halfRate.toFixed(1)}`;
  const batchSize = Math.max(4, s.settings.dailyCount);
  const topPairs = lookAlikes ? lookAlikes.pairs.slice(0, batchSize) : [];

  return (
    <div>
      <div className="top">
        <div style={{ flex: 1 }}>
          <div className="sub">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
          <h1>今日</h1>
        </div>
        <button className={`chip${s.unlock ? ' live' : debt ? ' debt' : ''}`} onClick={goTime}>
          {s.unlock ? `Open · ${Math.max(0, Math.ceil((s.unlock.until - s.now) / 60000))} min left` : formatMinutes(s.balance)}
        </button>
      </div>

      {s.items.size === 0 ? (
        <div className="card">
          <h2>Start here</h2>
          <p>Import your Anki deck to practice the words you are learning, or pick any kanji to begin.</p>
          <div className="row wrap">
            <button className="btn primary" onClick={goSettings}>Import from Anki</button>
            <button className="btn" onClick={goLibrary}>Pick kanji</button>
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="spread">
            <p className="eyebrow red" style={{ margin: 0 }}>Today's set</p>
            <span className="muted small">{plan.doneToday} / {Math.max(total, s.settings.dailyCount)} written</span>
          </div>
          <div className="bar" style={{ margin: '10px 0 6px' }}>
            <i style={{ width: `${total ? (plan.doneToday / Math.max(total, s.settings.dailyCount)) * 100 : 0}%` }} />
          </div>
          {!allDone && <p className="muted small" style={{ margin: '0 0 2px' }}>Tap a word to practice just that one.</p>}
          {allDone ? (
            <div className="empty" style={{ paddingBottom: 8 }}>
              <span className="jp">{plan.doneToday ? '済' : '空'}</span>
              {plan.doneToday ? 'Done for today.' : 'Nothing due today.'}
            </div>
          ) : (
            <>
              <ItemList list={plan.core} onPick={(item) => start([item], item.text)} />
              <button className="btn primary block" style={{ marginTop: 12 }} onClick={() => start(plan.core.map((c) => c.item), "Today's set")}>
                Start · {plan.core.length} {plan.core.length === 1 ? 'word' : 'words'}
              </button>
            </>
          )}
        </div>
      )}

      {lookAlikes && topPairs.length > 0 && (
        <div className="card">
          <div className="spread">
            <p className="eyebrow" style={{ margin: 0, color: 'var(--blue)' }}>Look-alikes · {halfRateLabel} time</p>
            <span className="muted small">
              {lookAlikes.usingFallback
                ? 'Common Jōyō'
                : lookAlikes.deckPairCount > 0
                  ? `${lookAlikes.deckPairCount} pairs in Anki`
                  : `${lookAlikes.pairs.length} matched`}
            </span>
          </div>
          <p className="muted small" style={{ margin: '6px 0 8px' }}>
            {lookAlikes.usingFallback
              ? 'Pick between two similar kanji. Earns half the unlock time of writing.'
              : lookAlikes.flaggedKanjiCount > 0
                ? `${lookAlikes.flaggedKanjiCount} missed/lapsed kanji from Anki matched with look-alikes · earns ½ writing time.`
                : 'Spot the difference between similar kanji from your Anki deck · earns ½ writing time.'}
            {lookAlikes.doneToday > 0 ? ` ${lookAlikes.doneToday} practiced today.` : ''}
          </p>
          <ul className="list">
            {topPairs.slice(0, 4).map((p) => (
              <PairRow
                key={p.key}
                pair={p}
                onPick={() => startLookAlikes([p], lookAlikes.kanjiWords, `${p.a} vs ${p.b}`)}
              />
            ))}
          </ul>
          <div className="row" style={{ marginTop: 12 }}>
            <button
              className="btn dark"
              style={{ flex: 1 }}
              onClick={() => startLookAlikes(topPairs, lookAlikes.kanjiWords, 'Look-alikes')}
            >
              Start look-alikes · {topPairs.length} pairs
            </button>
            {lookAlikes.pairs.length > 4 && (
              <button className="btn" onClick={() => setBrowsePairs(true)}>All · {lookAlikes.pairs.length}</button>
            )}
          </div>
        </div>
      )}

      {(allDone || plan.more.length > 0 || drillable.length > 0) && s.items.size > 0 && (
        <div className="card">
          <h3>Extra practice</h3>
          <ul className="list">
            {drillable.length > 0 && (
              <ExtraRow
                title="Drill today's words"
                sub={`Write the ${drillable.length} ${drillable.length === 1 ? 'word' : 'words'} from today again · doesn't change their schedule`}
                onClick={() => start(writtenToday(s.items.values(), t), "Today's drill", true)}
              />
            )}
            {plan.more.length > 0 && (
              <ExtraRow
                title="More due words"
                sub={`${plan.more.length} waiting`}
                onClick={() => start(plan.more.slice(0, s.settings.dailyCount).map((c) => c.item), 'More due')}
              />
            )}
            {ahead.length > 0 && (
              <ExtraRow title="Review ahead" sub="Words you've already written, soonest due first" onClick={() => start(ahead, 'Review ahead')} />
            )}
            <ExtraRow title="Pick from Jōyō kanji" sub="Choose any character" onClick={goLibrary} />
          </ul>
        </div>
      )}

      <div className="card">
        <div className="spread">
          <div>
            <h3 style={{ margin: 0 }}>Time</h3>
            <div className="muted small">
              {formatMinutes(s.earnedToday)} earned today · {formatMinutes(Math.max(0, spendable()))} available
              {s.settings.maxDebt > 0 ? ' incl. debt' : ''}
            </div>
          </div>
          <button className="btn sm" onClick={goTime}>Unlock</button>
        </div>
      </div>

      <div className="muted small" style={{ padding: '0 4px' }}>
        {importAge === null ? 'No Anki import yet.' : importAge === 0 ? 'Anki data imported today.' : `Anki data is ${importAge} day${importAge > 1 ? 's' : ''} old.`}{' '}
        {offline && (offline.missing === 0 ? `Strokes for the next ${s.settings.prefetchDays} days are saved offline.` : `${offline.missing} kanji not saved offline yet.`)}
      </div>

      <button className="btn ghost" style={{ marginTop: 10 }} onClick={goLibrary}>
        <IconPlus /> Add a word or kanji
      </button>

      {browsePairs && lookAlikes && (
        <Sheet onClose={() => setBrowsePairs(false)}>
          <BrowsePairsSheet
            pairs={lookAlikes.pairs}
            deckPairCount={lookAlikes.deckPairCount}
            onPick={(p) => {
              setBrowsePairs(false);
              startLookAlikes([p], lookAlikes.kanjiWords, `${p.a} vs ${p.b}`);
            }}
            onStartBatch={(list, title) => {
              setBrowsePairs(false);
              startLookAlikes(list, lookAlikes.kanjiWords, title);
            }}
          />
        </Sheet>
      )}
    </div>
  );
}

function PairRow({ pair, onPick }: { pair: LookAlikePair; onPick: () => void }) {
  const mA = shortMeaning(kanjiInfo(pair.a)?.meaning);
  const mB = shortMeaning(kanjiInfo(pair.b)?.meaning);
  const desc = [mA, mB].filter(Boolean).join(' / ');
  return (
    <li>
      <button className="rowbtn" onClick={onPick}>
        <span className="pair-glyph jp">{pair.a}<span className="muted">・</span>{pair.b}</span>
        <span className="meta">
          <div className="small" style={{ fontWeight: 600 }}>{desc || `${Math.round(pair.likeness * 100)}% alike`}</div>
          <div className="muted small">{Math.round(pair.likeness * 100)}% similar shape</div>
        </span>
        <span className={`tag ${PAIR_REASON_CLASS[pair.reason]}`}>{PAIR_REASON_LABEL[pair.reason]}</span>
        <IconChevron />
      </button>
    </li>
  );
}

function BrowsePairsSheet({
  pairs,
  deckPairCount,
  onPick,
  onStartBatch,
}: {
  pairs: LookAlikePair[];
  deckPairCount: number;
  onPick: (pair: LookAlikePair) => void;
  onStartBatch: (pairs: LookAlikePair[], title: string) => void;
}) {
  const [filter, setFilter] = useState<'all' | 'flagged' | 'deck'>('all');
  const flaggedCount = useMemo(() => pairs.filter((p) => p.reason === 'flagged' || p.reason === 'mixup').length, [pairs]);
  const list = useMemo(() => {
    if (filter === 'flagged') return pairs.filter((p) => p.reason === 'flagged' || p.reason === 'mixup');
    if (filter === 'deck') return pairs.filter((p) => p.bothInDeck);
    return pairs;
  }, [pairs, filter]);

  return (
    <div>
      <div className="spread" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0, fontFamily: 'var(--serif)' }}>Look-alikes</h2>
        {list.length > 0 && (
          <button
            className="btn sm primary"
            onClick={() => onStartBatch(list.slice(0, 6), filter === 'flagged' ? 'Flagged look-alikes' : 'Look-alikes')}
          >
            Practice top {Math.min(6, list.length)}
          </button>
        )}
      </div>
      <div className="seg">
        <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>All · {pairs.length}</button>
        {flaggedCount > 0 && (
          <button className={filter === 'flagged' ? 'on' : ''} onClick={() => setFilter('flagged')}>Missed · {flaggedCount}</button>
        )}
        {deckPairCount > 0 && (
          <button className={filter === 'deck' ? 'on' : ''} onClick={() => setFilter('deck')}>Both in Anki · {deckPairCount}</button>
        )}
      </div>
      <div className="card" style={{ padding: '4px 14px', marginBottom: 0 }}>
        {list.length === 0 ? (
          <div className="empty">No pairs in this view.</div>
        ) : (
          <ul className="list">
            {list.slice(0, 120).map((p) => <PairRow key={p.key} pair={p} onPick={() => onPick(p)} />)}
          </ul>
        )}
      </div>
    </div>
  );
}

function ItemList({ list, onPick }: { list: Candidate[]; onPick: (item: Item) => void }) {
  return (
    <ul className="list">
      {list.map(({ item, reason }) => (
        <li key={item.id}>
          <button className="rowbtn" onClick={() => onPick(item)}>
            <span className="word">{item.text}</span>
            <span className="meta">
              <div className="small" style={{ fontWeight: 600 }}>{item.reading ?? ''}</div>
              <div className="muted small">{itemMeaning(item)}</div>
            </span>
            <span className={`tag ${reason}`}>{REASON_LABEL[reason]}</span>
            <IconChevron />
          </button>
        </li>
      ))}
    </ul>
  );
}

function ExtraRow({ title, sub, onClick }: { title: string; sub: string; onClick: () => void }) {
  return (
    <li>
      <button className="rowbtn" onClick={onClick}>
        <span className="meta">
          <div style={{ fontWeight: 600 }}>{title}</div>
          <div className="muted small">{sub}</div>
        </span>
        <IconChevron />
      </button>
    </li>
  );
}

function useOfflineStatus() {
  const s = useStore();
  const [res, setRes] = useState<{ missing: number } | null>(null);
  useEffect(() => {
    let live = true;
    const chars = [...new Set(upcoming(s.items.values(), today(), s.settings.prefetchDays).flatMap((i) => kanjiIn(i.text)))];
    cachedChars().then((have) => live && setRes({ missing: chars.filter((c) => !have.has(c)).length }));
    return () => void (live = false);
  }, [s.items, s.settings.prefetchDays, s.now]);
  return res;
}
