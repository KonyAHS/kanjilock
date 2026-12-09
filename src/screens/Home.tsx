import { useEffect, useMemo, useState } from 'react';
import {
  IconAhead,
  IconArrowRight,
  IconChevron,
  IconClock,
  IconCompare,
  IconDownload,
  IconGrid,
  IconPlus,
  IconRepeat,
  IconStack,
  IconToday,
  IconUnlock,
} from '../components/icons';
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
  failed: 'Missed',
  learned: 'New',
  queued: 'Added',
  due: 'Due',
};

const PAIR_REASON_LABEL: Record<PairReason, string> = {
  mixup: 'Mix-up',
  flagged: 'Missed',
  new: 'New',
  deck: 'Anki',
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
  const targetCount = Math.max(total, s.settings.dailyCount);
  const allDone = plan.core.length === 0;
  const importAge = s.lastImport ? diffDays(t, dayKeyOf(s.lastImport, s.settings.rolloverHour)) : null;
  const debt = s.balance < 0;
  const halfRate = s.settings.earnRatio * LOOK_ALIKE_EARN_RATE;
  const halfRateLabel = Number.isInteger(halfRate) ? `×${halfRate}` : `×${halfRate.toFixed(1)}`;
  const batchSize = Math.max(4, s.settings.dailyCount);
  const topPairs = lookAlikes ? lookAlikes.pairs.slice(0, batchSize) : [];
  const showModes = s.items.size > 0 && (allDone || plan.more.length > 0 || drillable.length > 0 || ahead.length > 0);

  return (
    <div>
      <div className="top">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="sub">{new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</div>
          <h1>今日</h1>
        </div>
        <button className="chip icon-only" onClick={goLibrary} aria-label="Add word or kanji" title="Add word or kanji">
          <IconPlus />
        </button>
        <button className={`chip${s.unlock ? ' live' : debt ? ' debt' : ''}`} onClick={goTime}>
          <IconClock />
          {s.unlock ? `${Math.max(0, Math.ceil((s.unlock.until - s.now) / 60000))}m left` : formatMinutes(s.balance)}
        </button>
      </div>

      {s.items.size === 0 ? (
        <div className="card">
          <h2>Start here</h2>
          <p className="muted">Import Anki or pick kanji to begin.</p>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn primary" style={{ flex: 1 }} onClick={goSettings}>
              <IconDownload /> Import Anki
            </button>
            <button className="btn" style={{ flex: 1 }} onClick={goLibrary}>
              <IconGrid /> Pick kanji
            </button>
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="spread">
            <p className="eyebrow red" style={{ margin: 0 }}>
              <IconToday /> Today
            </p>
            <span className="pill-badge red">{plan.doneToday} / {targetCount}</span>
          </div>
          <div className="bar" style={{ margin: '10px 0 8px' }}>
            <i style={{ width: `${total ? (plan.doneToday / targetCount) * 100 : 0}%` }} />
          </div>
          {allDone ? (
            <div className="empty" style={{ padding: '14px 8px 6px' }}>
              <span className="jp">{plan.doneToday ? '済' : '空'}</span>
              {plan.doneToday ? 'All done today' : 'Nothing due'}
            </div>
          ) : (
            <>
              <ItemList list={plan.core} onPick={(item) => start([item], item.text)} />
              <button
                className="btn primary block cta"
                style={{ marginTop: 12 }}
                onClick={() => start(plan.core.map((c) => c.item), "Today's set")}
              >
                <span className="cta-main">
                  <IconToday />
                  <span>Write</span>
                </span>
                <span className="cta-right">
                  <span className="btn-count">{plan.core.length}</span>
                  <IconArrowRight />
                </span>
              </button>
            </>
          )}
        </div>
      )}

      {lookAlikes && topPairs.length > 0 && (
        <div className="card">
          <div className="spread">
            <div className="row" style={{ gap: 7 }}>
              <p className="eyebrow blue" style={{ margin: 0 }}>
                <IconCompare /> Look-alikes
              </p>
              <span className="pill-badge blue" title={`Earns ${halfRateLabel} (½ writing rate)`}>½×</span>
            </div>
            {lookAlikes.pairs.length > 4 && (
              <button className="pill-link" onClick={() => setBrowsePairs(true)}>
                All {lookAlikes.pairs.length}
                <IconChevron />
              </button>
            )}
          </div>

          <div className="pair-grid">
            {topPairs.slice(0, 4).map((p) => (
              <PairChip
                key={p.key}
                pair={p}
                onPick={() => startLookAlikes([p], lookAlikes.kanjiWords, `${p.a} vs ${p.b}`)}
              />
            ))}
          </div>

          <button
            className="btn indigo block cta"
            onClick={() => startLookAlikes(topPairs, lookAlikes.kanjiWords, 'Look-alikes')}
          >
            <span className="cta-main">
              <IconCompare />
              <span>Spot pairs</span>
            </span>
            <span className="cta-right">
              <span className="btn-count">{topPairs.length}</span>
              <IconArrowRight />
            </span>
          </button>
        </div>
      )}

      {showModes && (
        <div className="mode-grid">
          {drillable.length > 0 && (
            <button
              className="mode-tile ochre"
              onClick={() => start(writtenToday(s.items.values(), t), "Today's drill", true)}
            >
              <span className="mode-ico"><IconRepeat /></span>
              <span className="mode-text">
                <div className="mode-title">Drill</div>
                <div className="mode-sub">{drillable.length} today</div>
              </span>
            </button>
          )}
          {plan.more.length > 0 && (
            <button
              className="mode-tile red"
              onClick={() => start(plan.more.slice(0, s.settings.dailyCount).map((c) => c.item), 'More due')}
            >
              <span className="mode-ico"><IconStack /></span>
              <span className="mode-text">
                <div className="mode-title">More due</div>
                <div className="mode-sub">{plan.more.length} left</div>
              </span>
            </button>
          )}
          {ahead.length > 0 && (
            <button
              className="mode-tile green"
              onClick={() => start(ahead, 'Review ahead')}
            >
              <span className="mode-ico"><IconAhead /></span>
              <span className="mode-text">
                <div className="mode-title">Ahead</div>
                <div className="mode-sub">{ahead.length} ready</div>
              </span>
            </button>
          )}
          <button className="mode-tile blue" onClick={goLibrary}>
            <span className="mode-ico"><IconGrid /></span>
            <span className="mode-text">
              <div className="mode-title">Jōyō</div>
              <div className="mode-sub">Browse</div>
            </span>
          </button>
        </div>
      )}

      <div className="card" style={{ padding: '13px 16px' }}>
        <div className="spread">
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Time</div>
            <div className="muted small">
              +{formatMinutes(s.earnedToday)} today · {formatMinutes(Math.max(0, spendable()))} avail.
            </div>
          </div>
          <button className="btn sm" onClick={goTime}>
            <IconUnlock /> Unlock
          </button>
        </div>
      </div>

      <div className="status-strip">
        <span className="status-item">
          <span className={`dot${importAge === 0 ? ' ok' : ''}`} />
          {importAge === null ? 'No Anki' : importAge === 0 ? 'Anki · today' : `Anki · ${importAge}d ago`}
        </span>
        {offline && (
          <span className="status-item">
            <span className={`dot${offline.missing === 0 ? ' ok' : ' due'}`} />
            {offline.missing === 0 ? 'Offline · ready' : `${offline.missing} uncached`}
          </span>
        )}
      </div>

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

function PairChip({ pair, onPick }: { pair: LookAlikePair; onPick: () => void }) {
  const mA = shortMeaning(kanjiInfo(pair.a)?.meaning);
  const mB = shortMeaning(kanjiInfo(pair.b)?.meaning);
  const desc = [mA, mB].filter(Boolean).join(' / ');
  const cls = PAIR_REASON_CLASS[pair.reason];
  return (
    <button className="pair-pill" onClick={onPick}>
      <span className="pair-pill-top">
        <span className="pair-pill-chars jp">
          <span className="pair-a">{pair.a}</span>
          <span className="pair-sep">・</span>
          <span className="pair-b">{pair.b}</span>
        </span>
        {cls && <span className={`dot ${cls}`} title={PAIR_REASON_LABEL[pair.reason]} />}
      </span>
      <span className="pair-pill-gloss">{desc || `${Math.round(pair.likeness * 100)}% alike`}</span>
    </button>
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
          <div className="muted small">{Math.round(pair.likeness * 100)}% alike</div>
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
            className="btn sm indigo"
            onClick={() => onStartBatch(list.slice(0, 6), filter === 'flagged' ? 'Missed look-alikes' : 'Look-alikes')}
          >
            <IconCompare /> Top {Math.min(6, list.length)}
          </button>
        )}
      </div>
      <div className="seg">
        <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>All · {pairs.length}</button>
        {flaggedCount > 0 && (
          <button className={filter === 'flagged' ? 'on' : ''} onClick={() => setFilter('flagged')}>Missed · {flaggedCount}</button>
        )}
        {deckPairCount > 0 && (
          <button className={filter === 'deck' ? 'on' : ''} onClick={() => setFilter('deck')}>Anki · {deckPairCount}</button>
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
