import { useEffect, useMemo, useRef, useState } from 'react';
import { IconArrowRight, IconBack, IconCheck, IconChevron, IconPenFree, IconRepeat, IconSpeaker, IconToday, IconTrace } from '../components/icons';
import { KanjiDetail, KanjiInspectSheet } from '../components/KanjiDetail';
import { NoteInline } from '../components/NoteField';
import { StrokeView } from '../components/StrokeView';
import { useStrokes } from '../components/ui';
import { FreePad, WritingPad, type PadResult } from '../components/WritingPad';
import { playSentence, playWord, preloadAudio } from '../lib/audio';
import { formatMinutes } from '../lib/date';
import { kanjiInfo, shortMeaning } from '../lib/kanjidata';
import { isKanji, kanjiIn } from '../lib/kanjivg';
import { earn, getState, recordResult, updateSettings, useStore } from '../lib/store';
import type { Item } from '../lib/types';

type Phase = 'study' | 'trace' | 'recall';
interface Entry { item: Item; phase: Phase; schedule: boolean; key: number }

let keySeq = 0;
const entry = (item: Item, phase: Phase, schedule: boolean): Entry => ({ item, phase, schedule, key: ++keySeq });

function buildQueue(items: Item[], drill: boolean): Entry[] {
  // A drill re-practices words without touching their schedule (tracing first if never written).
  if (drill) return items.flatMap((it) => (it.reps === 0 ? [entry(it, 'trace', false), entry(it, 'recall', false)] : [entry(it, 'recall', false)]));
  const now: Entry[] = [];
  const later: Entry[] = [];
  for (const it of items) {
    if (it.reps === 0) {
      now.push(entry(it, 'study', false), entry(it, 'trace', false));
      later.push(entry(it, 'recall', true));
    } else {
      now.push(entry(it, 'recall', true));
    }
  }
  return [...now, ...later];
}

/** Tracks active time: gaps longer than 30 s between interactions don't count. */
function useActiveTimer() {
  const last = useRef(Date.now());
  const acc = useRef(0);
  const ping = () => {
    const now = Date.now();
    const gap = now - last.current;
    if (gap < 30_000) acc.current += gap;
    last.current = now;
  };
  const take = (cap = 5 * 60_000) => {
    ping();
    const v = Math.min(acc.current, cap);
    acc.current = 0;
    return v;
  };
  return { ping, take };
}

interface Props {
  items: Item[];
  title: string;
  onExit: () => void;
  onMore?: () => void;
  /** Practice without updating the writing schedule. */
  drill?: boolean;
}

export function Session({ items, title, onExit, onMore, drill = false }: Props) {
  const { settings } = useStore();
  const [queue, setQueue] = useState<Entry[]>(() => buildQueue(items, drill));
  const [idx, setIdx] = useState(0);
  const [earned, setEarned] = useState(0);
  const [stats, setStats] = useState({ pass: 0, fail: 0 });
  const retried = useRef(new Set<string>());
  const timer = useActiveTimer();

  useEffect(() => {
    if (settings.speak) preloadAudio(items);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cur = queue[idx] as Entry | undefined;
  const finished = !cur;

  const credit = async (note: string) => {
    const ms = timer.take();
    const m = await earn(ms, note);
    setEarned((e) => e + m);
  };

  // Credit whatever is pending when leaving mid-session.
  const exit = async () => {
    if (!finished) await credit('Practice');
    onExit();
  };

  const advance = () => setIdx((i) => i + 1);

  const finishEntry = async (pass: boolean, mistakes: number) => {
    if (!cur) return;
    const ms = timer.take();
    const m = await earn(ms, cur.item.text);
    setEarned((e) => e + m);
    await recordResult(cur.item, pass, mistakes, ms, cur.schedule);
    if (cur.phase === 'recall') {
      setStats((s) => (pass ? { ...s, pass: s.pass + 1 } : { ...s, fail: s.fail + 1 }));
      if (!pass && !retried.current.has(cur.item.id)) {
        retried.current.add(cur.item.id);
        setQueue((q) => [...q, entry(cur.item, 'trace', false), entry(cur.item, 'recall', false)]);
      }
    }
  };

  const progress = queue.length ? Math.min(1, idx / queue.length) : 1;

  return (
    <div className="app full" onPointerDown={timer.ping} onScroll={timer.ping}>
      <div className="top" style={{ marginBottom: 8 }}>
        <button className="icon-btn" onClick={exit} aria-label="Back"><IconBack /></button>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>{title}</div>
          <div className="sub">{Math.min(idx + 1, queue.length)} / {queue.length}</div>
        </div>
        <span className="chip live">+{formatMinutes(earned)}</span>
      </div>
      <div className="bar" style={{ marginBottom: 16 }}><i style={{ width: `${progress * 100}%` }} /></div>

      {finished ? (
        <Summary stats={stats} earned={earned} onDone={onExit} onMore={onMore} />
      ) : cur.phase === 'study' ? (
        <Study key={cur.key} item={cur.item} onNext={() => { timer.ping(); advance(); }} />
      ) : (
        <Write
          key={cur.key}
          entry={cur}
          leniency={settings.leniency}
          strictOrder={settings.strictOrder}
          mistakesAllowed={settings.mistakesAllowed}
          freeDraw={settings.freeDraw}
          speakOn={settings.speak}
          onActivity={timer.ping}
          onGraded={finishEntry}
          onNext={advance}
        />
      )}
    </div>
  );
}

export const itemMeaning = (item: Item) =>
  item.meaning ||
  kanjiIn(item.text)
    .map((c) => shortMeaning(kanjiInfo(c)?.meaning))
    .filter(Boolean)
    .join(' · ');

function WordHeader({ item, speakOn }: { item: Item; speakOn: boolean }) {
  return (
    <div className="spread" style={{ alignItems: 'flex-start' }}>
      <div>
        {item.reading && <div className="muted" style={{ fontSize: 14 }}>{item.reading}</div>}
        <div style={{ fontSize: 16, fontWeight: 600 }}>{itemMeaning(item)}</div>
      </div>
      {speakOn && (
        <button className="icon-btn" aria-label="Play" onClick={() => playWord(item)}>
          <IconSpeaker />
        </button>
      )}
    </div>
  );
}

function Study({ item, onNext }: { item: Item; onNext: () => void }) {
  const chars = useMemo(() => kanjiIn(item.text), [item.text]);
  const strokes = useStrokes(chars);
  return (
    <div>
      <div className="card">
        <p className="eyebrow red">New</p>
        <div className="jp" style={{ fontSize: 40, lineHeight: 1.2, marginBottom: 6 }}>{item.text}</div>
        <WordHeader item={item} speakOn={getState().settings.speak} />
        {item.sentence && (
          <div className="spread" style={{ alignItems: 'flex-start', marginTop: 8 }}>
            <p className="prompt" style={{ fontSize: 16, margin: 0 }}>{highlight(item.sentence, item.text)}</p>
            {getState().settings.speak && (
              <button className="icon-btn" aria-label="Play sentence" onClick={() => playSentence(item)}>
                <IconSpeaker />
              </button>
            )}
          </div>
        )}
      </div>
      {chars.map((c) => (
        <div key={c} className="card">
          <KanjiDetail char={c} data={strokes[c]} />
        </div>
      ))}
      <button className="btn primary block cta" onClick={onNext}>
        <span className="cta-main"><IconToday /><span>Write</span></span>
        <IconArrowRight />
      </button>
    </div>
  );
}

function highlight(sentence: string, word: string, replaceWith?: string) {
  const i = sentence.indexOf(word);
  if (i < 0) return sentence;
  return (
    <>
      {sentence.slice(0, i)}
      <mark>{replaceWith ?? word}</mark>
      {sentence.slice(i + word.length)}
    </>
  );
}

interface WriteProps {
  entry: Entry;
  leniency: number;
  strictOrder: boolean;
  mistakesAllowed: number;
  freeDraw: boolean;
  speakOn: boolean;
  onActivity: () => void;
  onGraded: (pass: boolean, mistakes: number) => Promise<void>;
  onNext: () => void;
}

function Write({ entry: e, leniency, strictOrder, mistakesAllowed, freeDraw, speakOn, onActivity, onGraded, onNext }: WriteProps) {
  const item = e.item;
  const chars = useMemo(() => [...item.text], [item.text]);
  const kanjiPositions = useMemo(() => chars.map((c, i) => (isKanji(c) ? i : -1)).filter((i) => i >= 0), [chars]);
  const strokes = useStrokes(useMemo(() => kanjiIn(item.text), [item.text]));
  const [pos, setPos] = useState(0); // index into kanjiPositions
  const [results, setResults] = useState<Record<number, PadResult>>({});
  const [graded, setGraded] = useState<boolean | null>(null);

  const charIndex = kanjiPositions[pos];
  const char = chars[charIndex];
  const data = char ? strokes[char] : undefined;

  const complete = (r: Record<number, PadResult>) => {
    const vals = Object.values(r);
    const mistakes = vals.reduce((a, x) => a + x.mistakes, 0);
    const pass = vals.every((x) => (x.grade ? x.grade !== 'wrong' : !x.revealed && x.mistakes <= mistakesAllowed));
    setGraded(pass);
    onGraded(e.phase === 'trace' ? true : pass, mistakes);
  };

  const record = (r: PadResult) => {
    const next = { ...results, [charIndex]: r };
    setResults(next);
    if (pos + 1 < kanjiPositions.length) setPos(pos + 1);
    else complete(next);
  };

  // Characters without stroke data are skipped.
  useEffect(() => {
    if (graded === null && char && data === null) record({ mistakes: 0, revealed: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [char, data, graded]);

  const recallPrompt = e.phase === 'recall';

  return (
    <div>
      <div className="card">
        <p className="eyebrow" style={{ color: e.phase === 'trace' ? 'var(--green)' : 'var(--ink-2)' }}>
          {e.phase === 'trace' ? 'Trace' : e.schedule ? 'Recall' : 'Retry'}
        </p>
        {item.sentence && item.sentence.includes(item.text) ? (
          <p className="prompt">
            {graded !== null || !recallPrompt
              ? highlight(item.sentence, item.text)
              : highlight(item.sentence, item.text, item.reading || '＿＿')}
          </p>
        ) : (
          <div className="jp" style={{ fontSize: 30, lineHeight: 1.3 }}>
            {graded !== null || !recallPrompt ? item.text : item.reading || '？'}
          </div>
        )}
        <div style={{ marginTop: 8 }}>
          <WordHeader item={{ ...item, reading: recallPrompt && graded === null && !item.sentence ? undefined : item.reading }} speakOn={speakOn} />
        </div>
      </div>

      <div className="slots" aria-label="Kanji progress">
        {chars.map((c, i) => {
          if (!isKanji(c)) return <span key={i} className="slot kana jp">{c}</span>;
          const r = results[i];
          const isCur = graded === null && i === charIndex;
          return (
            <span key={i} className={`slot${isCur ? ' cur' : ''}${r && (r.grade ? r.grade === 'wrong' : r.revealed || r.mistakes > mistakesAllowed) ? ' miss' : ''}`}>
              {r ? c : ''}
            </span>
          );
        })}
      </div>

      {graded === null && data && (
        <div className="seg" style={{ maxWidth: 260, margin: '0 auto 8px' }}>
          <button className={freeDraw ? '' : 'on'} onClick={() => updateSettings({ freeDraw: false })}>
            <IconTrace /> Guided
          </button>
          <button className={freeDraw ? 'on' : ''} onClick={() => updateSettings({ freeDraw: true })}>
            <IconPenFree /> Free
          </button>
        </div>
      )}

      {graded === null ? (
        data && freeDraw ? (
          <FreePad key={`${e.key}-${pos}-free`} data={data} trace={e.phase === 'trace'} onDone={record} onActivity={onActivity} />
        ) : data ? (
          <WritingPad
            key={`${e.key}-${pos}`}
            data={data}
            trace={e.phase === 'trace'}
            leniency={leniency}
            strictOrder={strictOrder}
            onDone={record}
            onActivity={onActivity}
          />
        ) : (
          <div className="empty">{data === undefined ? 'Loading strokes…' : ''}</div>
        )
      ) : (
        <ResultPanel item={item} pass={graded} results={results} chars={chars} strokes={strokes} trace={e.phase === 'trace'} onNext={onNext} />
      )}
    </div>
  );
}

const GRADE_LABEL = { good: 'you said correct', half: 'you said half', wrong: 'you said wrong' } as const;

function ResultPanel({ item, pass, results, chars, strokes, trace, onNext }: {
  item: Item; pass: boolean; results: Record<number, PadResult>; chars: string[];
  strokes: ReturnType<typeof useStrokes>; trace: boolean; onNext: () => void;
}) {
  const [inspectChar, setInspectChar] = useState<string | null>(null);
  const [animKeys, setAnimKeys] = useState<Record<string, number>>({});
  const shown = new Set<string>();
  return (
    <>
      <div className="panel">
        <div className="head">
          <span className={`ring${pass || trace ? '' : ' x'}`} />
          {trace ? 'Traced' : pass ? 'Correct' : 'Needs work'}
        </div>
        {chars.map((c, i) => {
          if (!isKanji(c) || shown.has(c)) return null;
          shown.add(c);
          const info = kanjiInfo(c);
          const reading = (info?.on || info?.kun || '').split('、')[0];
          const r = results[i];
          const playKey = animKeys[c] ?? 0;
          return (
            <div key={i} className="kblock">
              <div className="krow">
                <span className="big">{c}</span>
                {strokes[c] ? (
                  <button
                    type="button"
                    className="mini mini-btn"
                    onClick={() => setAnimKeys((m) => ({ ...m, [c]: (m[c] ?? 0) + 1 }))}
                    aria-label={`Play stroke order for ${c}`}
                    title="Tap to animate stroke order"
                  >
                    <StrokeView key={playKey} data={strokes[c]!} colored animate={playKey > 0} speed={0.38} />
                  </button>
                ) : (
                  <span className="mini" />
                )}
                <span className="info">
                  <span className="r jp">{reading}</span>
                  {info && <span className="pill">{shortMeaning(info.meaning)}</span>}
                  <div className="m">
                    {strokes[c]?.strokes.length ?? info?.strokes ?? '?'} strokes
                    {r && !trace ? ` · ${r.grade ? GRADE_LABEL[r.grade] : r.revealed ? 'shown' : r.mistakes === 0 ? 'no mistakes' : `${r.mistakes} mistake${r.mistakes > 1 ? 's' : ''}`}` : ''}
                  </div>
                </span>
                <button
                  type="button"
                  className="contrast-more compact"
                  onClick={() => setInspectChar(c)}
                  aria-label={`See more details for ${c}`}
                >
                  More <IconChevron />
                </button>
              </div>
              <NoteInline char={c} />
            </div>
          );
        })}
      </div>
      {!pass && !trace && <p className="muted small" style={{ textAlign: 'center' }}>{item.text} comes back at the end of this session and again tomorrow.</p>}
      <button className="btn primary block" onClick={onNext}>
        Next <IconArrowRight />
      </button>
      {inspectChar && <KanjiInspectSheet initialChar={inspectChar} onClose={() => setInspectChar(null)} />}
    </>
  );
}

function Summary({ stats, earned, onDone, onMore }: { stats: { pass: number; fail: number }; earned: number; onDone: () => void; onMore?: () => void }) {
  return (
    <div>
      <div className="card" style={{ textAlign: 'center', padding: '28px 18px' }}>
        <div className="jp" style={{ fontSize: 56, color: 'var(--accent)', lineHeight: 1.1 }}>済</div>
        <h2 style={{ marginTop: 10 }}>Session finished</h2>
        <p>{stats.pass} written correctly{stats.fail ? ` · ${stats.fail} to repeat` : ''}</p>
        <div className="balance"><div className="num">+{formatMinutes(earned)}</div></div>
        <div className="muted small">added to your time</div>
      </div>
      {onMore && (
        <button className="btn block" style={{ marginBottom: 10 }} onClick={onMore}>
          <IconRepeat /> More
        </button>
      )}
      <button className="btn primary block" onClick={onDone}>
        <IconCheck /> Done
      </button>
    </div>
  );
}
