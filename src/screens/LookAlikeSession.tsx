import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IconArrowRight, IconBack, IconCheck, IconChevron, IconCompare, IconPlay, IconRefresh, IconSpeaker, IconToday } from '../components/icons';
import { KanjiInspectSheet } from '../components/KanjiDetail';
import { NoteInline } from '../components/NoteField';
import { StrokeView } from '../components/StrokeView';
import { useStrokes } from '../components/ui';
import { loadBeesData } from '../lib/bees';
import { playSentence, playWord, preloadAudio } from '../lib/audio';
import { formatMinutes } from '../lib/date';
import { kanjiInfo, shortMeaning } from '../lib/kanjidata';
import {
  buildLookAlikeQuestions,
  decidingStrokes,
  LOOK_ALIKE_EARN_RATE,
  type LookAlikePair,
  type LookAlikeQuestion,
} from '../lib/similar';
import { earn, recordLookAlikeResult, useStore } from '../lib/store';
import type { Item } from '../lib/types';
import { itemMeaning } from './Session';

/** Tracks active look-alike study time: gaps over 20 s don't count, per-step cap 60 s. */
function useActiveTimer() {
  const last = useRef(Date.now());
  const acc = useRef(0);
  const ping = () => {
    const now = Date.now();
    const gap = now - last.current;
    if (gap < 20_000) acc.current += gap;
    last.current = now;
  };
  const take = (cap = 60_000) => {
    ping();
    const v = Math.min(acc.current, cap);
    acc.current = 0;
    return v;
  };
  return { ping, take };
}

interface Props {
  pairs: LookAlikePair[];
  kanjiWords: Map<string, Item[]>;
  title: string;
  onExit: () => void;
  onMore?: () => void;
  onWriteMissed?: (chars: string[]) => void;
}

export function LookAlikeSession({ pairs, kanjiWords, title, onExit, onMore, onWriteMissed }: Props) {
  const { settings } = useStore();
  const [queue, setQueue] = useState<LookAlikeQuestion[]>(() => buildLookAlikeQuestions(pairs, kanjiWords));
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [inspectChar, setInspectChar] = useState<string | null>(null);
  const [earned, setEarned] = useState(0);
  const [stats, setStats] = useState({ right: 0, wrong: 0 });
  const retried = useRef(new Set<string>());
  const missedChars = useRef(new Set<string>());
  const timer = useActiveTimer();
  const choicesRef = useRef<HTMLDivElement>(null);
  const revealRef = useRef<HTMLDivElement>(null);

  const cur = queue[idx] as LookAlikeQuestion | undefined;
  const finished = !cur;

  // Preload audio and Bee's dictionary data for snappy "See more" sheets.
  useEffect(() => {
    loadBeesData().catch(() => null);
    if (!settings.speak) return;
    const words = queue.map((q) => q.word).filter((w): w is Item => Boolean(w));
    if (words.length) preloadAudio(words);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load KanjiVG strokes for the current pair (and next pair for snappier transitions).
  const pairChars = useMemo(() => {
    const out: string[] = [];
    for (const q of [queue[idx], queue[idx + 1]]) {
      if (!q) continue;
      if (!out.includes(q.target)) out.push(q.target);
      if (!out.includes(q.distractor)) out.push(q.distractor);
    }
    return out;
  }, [queue, idx]);
  const strokes = useStrokes(pairChars);

  const credit = async (note: string) => {
    const ms = timer.take();
    const m = await earn(ms, note, LOOK_ALIKE_EARN_RATE, 'Look-alikes');
    setEarned((e) => e + m);
  };

  const exit = async () => {
    if (!finished) await credit('Look-alikes');
    onExit();
  };

  const choose = useCallback(async (char: string) => {
    if (!cur || picked !== null) return;
    setPicked(char);
    const correct = char === cur.target;
    const isRetry = cur.id.endsWith(':retry');
    const ms = timer.take();
    const m = await earn(ms, `${cur.target} vs ${cur.distractor}`, LOOK_ALIKE_EARN_RATE, 'Look-alikes');
    setEarned((e) => e + m);

    if (!isRetry) {
      setStats((s) => (correct ? { ...s, right: s.right + 1 } : { ...s, wrong: s.wrong + 1 }));
      await recordLookAlikeResult(cur.pair.a, cur.pair.b, correct);
    }
    if (!correct) {
      missedChars.current.add(cur.target);
      missedChars.current.add(cur.distractor);
      const retryKey = `${cur.pair.key}:${cur.target}`;
      if (!retried.current.has(retryKey)) {
        retried.current.add(retryKey);
        const options: [string, string] = Math.random() < 0.5 ? [cur.target, cur.distractor] : [cur.distractor, cur.target];
        setQueue((q) => [...q, { ...cur, id: `${cur.id}:retry`, options }]);
      }
    }
  }, [cur, picked, timer]);

  const next = useCallback(() => {
    timer.ping();
    setPicked(null);
    setIdx((i) => i + 1);
  }, [timer]);

  // After a pick, scroll the explanation and Next button into view (keeping the choices on screen).
  useEffect(() => {
    if (picked === null) return;
    const raf = requestAnimationFrame(() => {
      const reveal = revealRef.current;
      const choices = choicesRef.current;
      if (!reveal || !choices) return;
      const margin = 16;
      const toBottom = reveal.getBoundingClientRect().bottom - window.innerHeight + margin;
      const toChoices = choices.getBoundingClientRect().top - margin;
      const delta = Math.min(toBottom, toChoices);
      if (delta <= 0) return;
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      window.scrollBy({ top: delta, behavior: reduce ? 'auto' : 'smooth' });
    });
    return () => cancelAnimationFrame(raf);
  }, [picked, idx]);

  // Keyboard shortcuts: 1 / 2 to pick, Enter / Space for Next, Escape to close detail sheet.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (inspectChar) {
        if (e.key === 'Escape') { e.preventDefault(); setInspectChar(null); }
        return;
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (!cur) return;
      if (picked === null) {
        if (e.key === '1') { e.preventDefault(); choose(cur.options[0]); }
        else if (e.key === '2') { e.preventDefault(); choose(cur.options[1]); }
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        next();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cur, picked, inspectChar, choose, next]);

  const progress = queue.length ? Math.min(1, idx / queue.length) : 1;
  const halfRate = settings.earnRatio * LOOK_ALIKE_EARN_RATE;
  const halfRateLabel = Number.isInteger(halfRate) ? `×${halfRate}` : `×${halfRate.toFixed(1)}`;

  return (
    <div className="app full" onPointerDown={timer.ping} onScroll={timer.ping}>
      <div className="top" style={{ marginBottom: 8 }}>
        <button className="icon-btn" onClick={exit} aria-label="Back"><IconBack /></button>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>{title}</div>
          <div className="sub">
            {Math.min(idx + 1, queue.length)} / {queue.length} · ½×
          </div>
        </div>
        <span className="chip live">+{formatMinutes(earned)}</span>
      </div>
      <div className="bar" style={{ marginBottom: 16 }}><i style={{ width: `${progress * 100}%` }} /></div>

      {finished ? (
        <Summary
          stats={stats}
          earned={earned}
          halfRateLabel={halfRateLabel}
          missed={[...missedChars.current]}
          onDone={onExit}
          onMore={onMore}
          onWriteMissed={onWriteMissed}
        />
      ) : (
        <>
          <PromptCard q={cur} revealed={picked !== null} speakOn={settings.speak} />

          <div className="choices" ref={choicesRef}>
            {cur.options.map((ch) => {
              const isPicked = picked === ch;
              const isTarget = ch === cur.target;
              let cls = 'choice-card';
              if (picked !== null) {
                if (isTarget) cls += ' ok';
                else if (isPicked) cls += ' miss';
                else cls += ' dim';
              }
              return (
                <button
                  key={ch}
                  className={cls}
                  disabled={picked !== null}
                  onClick={() => choose(ch)}
                  aria-label={`Choose ${ch}`}
                >
                  <span className="jp">{ch}</span>
                </button>
              );
            })}
          </div>

          {picked !== null && (
            <div ref={revealRef}>
              <ContrastPanel
                q={cur}
                correct={picked === cur.target}
                targetStrokes={strokes[cur.target]}
                distractorStrokes={strokes[cur.distractor]}
                onInspect={setInspectChar}
                onNext={next}
              />
            </div>
          )}
        </>
      )}

      {inspectChar && (
        <KanjiInspectSheet initialChar={inspectChar} onClose={() => setInspectChar(null)} />
      )}
    </div>
  );
}

function maskTarget(text: string, target: string, reveal: boolean) {
  const parts = text.split(target);
  if (parts.length === 1) return text;
  return (
    <>
      {parts.map((part, i) => (
        <span key={i}>
          {part}
          {i < parts.length - 1 && (
            reveal ? <mark>{target}</mark> : <span className="blank-kanji" aria-label="blank">＿</span>
          )}
        </span>
      ))}
    </>
  );
}

function PromptCard({ q, revealed, speakOn }: { q: LookAlikeQuestion; revealed: boolean; speakOn: boolean }) {
  const info = kanjiInfo(q.target);
  const word = q.word;
  const multiCharWord = word && word.text.length > 1;
  const rawReading = word?.reading || (info ? [info.kun, info.on].filter(Boolean).join(' · ') : '');
  const rawMeaning = (word ? itemMeaning(word) : '') || info?.meaning || '—';
  const reading = revealed ? rawReading : rawReading.replaceAll(q.target, '＿');
  const meaning = revealed ? rawMeaning : rawMeaning.replaceAll(q.target, '＿');

  const reasonBadge =
    q.pair.reason === 'mixup'
      ? 'Mix-up'
      : q.pair.reason === 'flagged'
        ? 'Missed'
        : q.pair.bothInDeck || q.pair.aInDeck || q.pair.bInDeck
          ? 'Anki'
          : null;

  return (
    <div className="card">
      <div className="spread" style={{ marginBottom: 6 }}>
        <p className="eyebrow blue" style={{ margin: 0 }}>
          {multiCharWord ? 'Complete' : 'Match'}
        </p>
        {reasonBadge && <span className={`tag ${q.pair.reason === 'flagged' || q.pair.reason === 'mixup' ? 'failed' : 'due'}`}>{reasonBadge}</span>}
      </div>

      {multiCharWord ? (
        <>
          <div className="prompt" style={{ fontSize: 32, lineHeight: 1.35, marginBottom: 6 }}>
            {maskTarget(word.text, q.target, revealed)}
          </div>
          <div className="spread" style={{ alignItems: 'flex-start' }}>
            <div>
              {reading && <div className="muted" style={{ fontSize: 15 }}>{reading}</div>}
              <div style={{ fontSize: 16, fontWeight: 600 }}>{meaning}</div>
            </div>
            {speakOn && (
              <button className="icon-btn" aria-label="Play" onClick={() => playWord(word)}>
                <IconSpeaker />
              </button>
            )}
          </div>
          {word.sentence && word.sentence.includes(word.text) && (
            <div className="spread" style={{ alignItems: 'flex-start', marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
              <p className="prompt" style={{ fontSize: 16, margin: 0 }}>
                {maskTarget(word.sentence, q.target, revealed)}
              </p>
              {speakOn && (
                <button className="icon-btn" aria-label="Play sentence" onClick={() => playSentence(word)}>
                  <IconSpeaker />
                </button>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <div style={{ fontSize: 22, fontWeight: 700, lineHeight: 1.3, marginBottom: 4 }}>{meaning}</div>
          <div className="spread" style={{ alignItems: 'center' }}>
            <div className="muted jp" style={{ fontSize: 15 }}>{reading || '—'}</div>
            {speakOn && word && (
              <button className="icon-btn" aria-label="Play" onClick={() => playWord(word)}>
                <IconSpeaker />
              </button>
            )}
          </div>
          {word?.sentence && word.sentence.includes(q.target) && (
            <p className="prompt" style={{ fontSize: 16, marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
              {maskTarget(word.sentence, q.target, revealed)}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function ContrastPanel({
  q,
  correct,
  targetStrokes,
  distractorStrokes,
  onInspect,
  onNext,
}: {
  q: LookAlikeQuestion;
  correct: boolean;
  targetStrokes: ReturnType<typeof useStrokes>[string];
  distractorStrokes: ReturnType<typeof useStrokes>[string];
  onInspect: (char: string) => void;
  onNext: () => void;
}) {
  const diffTarget = useMemo(
    () => (targetStrokes && distractorStrokes ? decidingStrokes(targetStrokes.strokes, distractorStrokes.strokes) : undefined),
    [targetStrokes, distractorStrokes],
  );
  const diffDistractor = useMemo(
    () => (targetStrokes && distractorStrokes ? decidingStrokes(distractorStrokes.strokes, targetStrokes.strokes) : undefined),
    [targetStrokes, distractorStrokes],
  );

  const pct = Math.round(q.pair.likeness * 100);
  // Same left/right order as the choice buttons above, so each side lines up with what was tapped.
  const sides = q.options.map((ch) =>
    ch === q.target
      ? { char: ch, badge: 'Answer', strokes: targetStrokes, highlight: diffTarget, word: q.word }
      : { char: ch, badge: 'Look-alike', strokes: distractorStrokes, highlight: diffDistractor, word: q.distractorWord },
  );

  return (
    <>
      <div className="panel" style={{ paddingBottom: 14 }}>
        <div className="spread" style={{ marginBottom: 10 }}>
          <div className="head" style={{ margin: 0 }}>
            <span className={`ring${correct ? '' : ' x'}`} />
            {correct ? 'Correct' : `Not ${q.distractor} — it's ${q.target}`}
          </div>
          <span className="small" style={{ color: '#b9ad9f' }}>{pct}% alike</span>
        </div>

        <div className="contrast-grid">
          {sides.map((side) => (
            <ContrastSide key={side.char} {...side} onSeeMore={() => onInspect(side.char)} />
          ))}
        </div>

        <div className="small" style={{ color: '#b9ad9f', textAlign: 'center', margin: '10px 0 10px' }}>
          {diffTarget
            ? 'Red strokes mark the difference · Tap a box for stroke order'
            : targetStrokes || distractorStrokes
              ? 'Tap a box to animate stroke order'
              : ''}
        </div>

        <div className="kblock" style={{ paddingTop: 8 }}>
          <div className="small" style={{ color: '#b9ad9f', marginBottom: 4 }}>
            Note for <span className="jp" style={{ color: 'var(--panel-ink)' }}>{q.target}</span>
          </div>
          <NoteInline char={q.target} />
        </div>
        {!correct && (
          <div className="kblock" style={{ paddingTop: 8 }}>
            <div className="small" style={{ color: '#b9ad9f', marginBottom: 4 }}>
              Note for <span className="jp" style={{ color: 'var(--panel-ink)' }}>{q.distractor}</span>
            </div>
            <NoteInline char={q.distractor} />
          </div>
        )}
      </div>

      {!correct && (
        <p className="muted small" style={{ textAlign: 'center' }}>
          <span className="jp">{q.target}</span> vs <span className="jp">{q.distractor}</span> comes back at the end of this session.
        </p>
      )}
      <button className="btn primary block" onClick={onNext}>
        Next <IconArrowRight />
      </button>
    </>
  );
}

function ContrastSide({
  char,
  badge,
  strokes,
  highlight,
  word,
  onSeeMore,
}: {
  char: string;
  badge: string;
  strokes: ReturnType<typeof useStrokes>[string];
  highlight?: Set<number>;
  word?: Item;
  onSeeMore: () => void;
}) {
  const info = kanjiInfo(char);
  const reading = info ? (info.kun || info.on).split('、')[0] : '';
  const meaning = shortMeaning(info?.meaning);
  const [playKey, setPlayKey] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playKey || !strokes) return;
    setPlaying(true);
    const totalMs = Math.round((strokes.strokes.length * (0.4 + 0.12) + 0.15) * 1000);
    const id = window.setTimeout(() => setPlaying(false), totalMs);
    return () => window.clearTimeout(id);
  }, [playKey, strokes]);

  const playStrokes = () => {
    if (!strokes) return;
    setPlayKey((k) => k + 1);
  };

  return (
    <div className="contrast-side">
      <div className="small" style={{ color: '#b9ad9f', marginBottom: 6, fontWeight: 600 }}>{badge}</div>
      {strokes ? (
        <button
          type="button"
          className={`contrast-box interactive${playKey > 0 ? ' animated' : ''}${playing ? ' playing' : ''}`}
          onClick={playStrokes}
          aria-label={playKey > 0 ? `Replay stroke order for ${char}` : `Play stroke order for ${char}`}
          title={playKey > 0 ? 'Tap to replay stroke order' : 'Tap to animate stroke order'}
        >
          <StrokeView
            key={playKey}
            data={strokes}
            animate={playKey > 0}
            numbers={playKey > 0}
            grid={playKey > 0}
            speed={0.4}
            highlight={highlight}
          />
          <span className="contrast-play-badge" aria-hidden="true">
            {playKey > 0 ? <IconRefresh /> : <IconPlay />}
          </span>
        </button>
      ) : (
        <div className="contrast-box">
          <span className="jp" style={{ fontSize: 64, lineHeight: 1 }}>{char}</span>
        </div>
      )}
      <div style={{ marginTop: 8 }}>
        <div className="jp" style={{ fontWeight: 700, fontSize: 16 }}>
          {char} {reading && <span style={{ fontWeight: 400, color: '#b9ad9f', fontSize: 13 }}>{reading}</span>}
        </div>
        {meaning && <div className="small" style={{ color: '#d8cfc4' }}>{meaning}</div>}
        {word && word.text !== char && (
          <div className="small jp" style={{ color: '#b9ad9f', marginTop: 3 }}>
            {word.text}{word.reading ? ` (${word.reading})` : ''}
          </div>
        )}
        <button
          type="button"
          className="contrast-more"
          onClick={onSeeMore}
          aria-label={`See more details for ${char}`}
        >
          See more <IconChevron />
        </button>
      </div>
    </div>
  );
}

function Summary({
  stats,
  earned,
  halfRateLabel,
  missed,
  onDone,
  onMore,
  onWriteMissed,
}: {
  stats: { right: number; wrong: number };
  earned: number;
  halfRateLabel: string;
  missed: string[];
  onDone: () => void;
  onMore?: () => void;
  onWriteMissed?: (chars: string[]) => void;
}) {
  const total = stats.right + stats.wrong;
  return (
    <div>
      <div className="card" style={{ textAlign: 'center', padding: '28px 18px' }}>
        <div className="jp" style={{ fontSize: 56, color: 'var(--accent)', lineHeight: 1.1 }}>済</div>
        <h2 style={{ marginTop: 10 }}>Look-alikes finished</h2>
        <p>
          {stats.right} / {total} right on the first try
          {stats.wrong ? ` · ${stats.wrong} mixed up` : ''}
        </p>
        <div className="balance"><div className="num">+{formatMinutes(earned)}</div></div>
        <div className="muted small">added to your time ({halfRateLabel}, ½ writing rate)</div>
      </div>
      {missed.length > 0 && onWriteMissed && (
        <button className="btn soft-red block" style={{ marginBottom: 10 }} onClick={() => onWriteMissed(missed)}>
          <IconToday /> Write missed · {missed.length}
        </button>
      )}
      {onMore && (
        <button className="btn indigo block" style={{ marginBottom: 10 }} onClick={onMore}>
          <IconCompare /> More pairs
        </button>
      )}
      <button className="btn primary block" onClick={onDone}>
        <IconCheck /> Done
      </button>
    </div>
  );
}
