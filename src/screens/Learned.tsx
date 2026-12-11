import { useEffect, useMemo, useState } from 'react';
import { IconBack, IconChevron, IconNote, IconPlus, IconToday, IconTrace } from '../components/icons';
import { KanjiDetail } from '../components/KanjiDetail';
import { Sheet, useKanjiData, useStrokes } from '../components/ui';
import { addDays } from '../lib/date';
import { kanjiInfo, shortMeaning } from '../lib/kanjidata';
import { kanjiIn } from '../lib/kanjivg';
import { reviewsOn, today, useStore } from '../lib/store';
import type { DayKey, Item, Review } from '../lib/types';
import { itemMeaning } from './Session';

interface Props {
  start: (items: Item[], title: string, drill?: boolean) => void;
  /** Kanji to open right away (from a reminder notification). */
  openChar: string | null;
  onOpened: () => void;
}

const PRACTICE = 'practice:';

/** A throwaway item for writing one kanji without touching any schedule. */
export function practiceItem(char: string, trace: boolean): Item {
  const info = kanjiInfo(char);
  const reading = info ? (info.kun || info.on).split('、')[0].replace(/[.\-]/g, '') : '';
  return {
    id: PRACTICE + char,
    source: 'manual',
    text: char,
    reading: reading || undefined,
    meaning: info ? shortMeaning(info.meaning) : undefined,
    due: null,
    ivl: 0,
    reps: trace ? 0 : 1,
    lapses: 0,
    lastReviewed: null,
    addedDay: today(),
  };
}

const shuffle = <T,>(a: T[]) => {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

function dayLabel(day: DayKey, t: DayKey) {
  if (day === t) return 'Today';
  if (day === addDays(t, -1)) return 'Yesterday';
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

interface KanjiRow { char: string; missed: boolean; words: string[] }

/** What was written on a day: words (real items) and every kanji in them, in the order first written. */
function summarize(reviews: Review[], items: Map<string, Item>) {
  const words = new Map<string, { item: Item; missed: boolean }>();
  const kanji = new Map<string, KanjiRow>();
  for (const r of reviews) {
    const item = items.get(r.itemId);
    const text = item?.text ?? (r.itemId.startsWith(PRACTICE) ? r.itemId.slice(PRACTICE.length) : null);
    if (!text) continue;
    if (item) {
      const w = words.get(item.id);
      words.set(item.id, { item, missed: (w?.missed ?? false) || !r.pass });
    }
    for (const c of kanjiIn(text)) {
      const k = kanji.get(c) ?? { char: c, missed: false, words: [] };
      if (!r.pass) k.missed = true;
      if (item && !k.words.includes(item.text) && item.text !== c) k.words.push(item.text);
      kanji.set(c, k);
    }
  }
  return { words: [...words.values()], kanji: [...kanji.values()] };
}

export function Learned({ start, openChar, onOpened }: Props) {
  const s = useStore();
  useKanjiData(); // meanings for the rows
  const t = today();
  const [mode, setMode] = useState<'day' | 'notes'>('day');
  const [day, setDay] = useState(t);
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState('');

  useEffect(() => {
    if (!openChar) return;
    setOpen(openChar);
    onOpened();
  }, [openChar, onOpened]);

  useEffect(() => {
    let live = true;
    setReviews(null);
    reviewsOn(day).then((r) => live && setReviews(r));
    return () => void (live = false);
  }, [day]);

  const sum = useMemo(() => (reviews ? summarize(reviews, s.items) : null), [reviews, s.items]);
  const label = dayLabel(day, t);
  const openRow = sum?.kanji.find((k) => k.char === open);

  const query = q.trim();
  const notes = useMemo(() => {
    const list = [...s.notes].map(([char, text]) => ({ char, text }));
    return query ? list.filter((n) => n.char.includes(query) || n.text.toLowerCase().includes(query.toLowerCase())) : list;
  }, [s.notes, query]);
  const newNoteChar = kanjiIn(query).find((c) => !s.notes.has(c));

  const writeKanji = (chars: string[], trace: boolean, title: string) => {
    setOpen(null);
    start(chars.map((c) => practiceItem(c, trace)), title, true);
  };

  return (
    <div>
      <div className="top">
        <div style={{ flex: 1 }}>
          <h1>覚え</h1>
        </div>
      </div>

      <div className="seg">
        <button className={mode === 'day' ? 'on' : ''} onClick={() => setMode('day')}>
          <IconToday /> Learned
        </button>
        <button className={mode === 'notes' ? 'on' : ''} onClick={() => setMode('notes')}>
          <IconNote /> Notes · {s.notes.size}
        </button>
      </div>

      {mode === 'day' ? (
        <>
          <div className="daynav">
            <button className="icon-btn" aria-label="Previous day" onClick={() => setDay(addDays(day, -1))}><IconBack /></button>
            <span className="label">{label}</span>
            <button className="icon-btn" aria-label="Next day" disabled={day >= t} onClick={() => setDay(addDays(day, 1))}>
              <span style={{ display: 'inline-flex', transform: 'scaleX(-1)' }}><IconBack /></span>
            </button>
          </div>

          {!sum ? (
            <div className="empty">Loading…</div>
          ) : sum.kanji.length === 0 ? (
            <div className="card">
              <div className="empty">
                <span className="jp">空</span>
                {day === t ? 'Nothing written yet today.' : `Nothing written ${label === 'Yesterday' ? 'yesterday' : 'that day'}.`}
              </div>
            </div>
          ) : (
            <>
              <div className="card">
                <div className="spread" style={{ marginBottom: 4 }}>
                  <h3 style={{ margin: 0 }}>Kanji</h3>
                  <span className="pill-badge">{sum.kanji.length}</span>
                </div>
                <ul className="list">
                  {sum.kanji.map((k) => (
                    <KanjiListRow key={k.char} char={k.char} note={s.notes.get(k.char)} missed={k.missed} onPick={() => setOpen(k.char)} />
                  ))}
                </ul>
                <div className="row" style={{ marginTop: 12 }}>
                  <button
                    className="btn primary"
                    style={{ flex: 1 }}
                    onClick={() => writeKanji(shuffle(sum.kanji.map((k) => k.char)), false, `Kanji · ${label}`)}
                  >
                    <IconToday /> Recall · {sum.kanji.length}
                  </button>
                  {sum.kanji.some((k) => k.missed) && (
                    <button
                      className="btn soft-red"
                      style={{ flex: 1 }}
                      onClick={() => writeKanji(sum.kanji.filter((k) => k.missed).map((k) => k.char), true, 'Missed kanji')}
                    >
                      <IconTrace /> Missed · {sum.kanji.filter((k) => k.missed).length}
                    </button>
                  )}
                </div>
              </div>

              {sum.words.length > 0 && (
                <div className="card">
                  <div className="spread" style={{ marginBottom: 4 }}>
                    <h3 style={{ margin: 0 }}>Words</h3>
                    <span className="pill-badge">{sum.words.length}</span>
                  </div>
                  <ul className="list">
                    {sum.words.map(({ item, missed }) => (
                      <li key={item.id}>
                        <button className="rowbtn" onClick={() => start([item], item.text, true)}>
                          <span className="word">{item.text}</span>
                          <span className="meta">
                            <div className="small" style={{ fontWeight: 600 }}>{item.reading ?? ''}</div>
                            <div className="muted small">{itemMeaning(item)}</div>
                          </span>
                          {missed && <span className="tag failed">Missed</span>}
                          <IconChevron />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <input
            className="input"
            placeholder="Search notes, or type a kanji to add one"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            lang="ja"
            style={{ marginBottom: 12 }}
          />
          {newNoteChar && (
            <button className="btn block" style={{ marginBottom: 12 }} onClick={() => setOpen(newNoteChar)}>
              <IconPlus /> Note for <span className="jp">{newNoteChar}</span>
            </button>
          )}
          <div className="card" style={{ padding: '6px 16px' }}>
            {notes.length === 0 ? (
              <div className="empty">{query ? 'No matches.' : 'No notes yet. Open a kanji and write how you remember it.'}</div>
            ) : (
              <ul className="list">
                {notes.map((n) => (
                  <KanjiListRow key={n.char} char={n.char} note={n.text} onPick={() => setOpen(n.char)} />
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      {open && (
        <Sheet onClose={() => setOpen(null)}>
          <KanjiSheet
            char={open}
            words={openRow?.words ?? []}
            onSelectChar={setOpen}
            onWrite={(trace) => writeKanji([open], trace, open)}
          />
        </Sheet>
      )}
    </div>
  );
}

function KanjiListRow({ char, note, missed, onPick }: { char: string; note?: string; missed?: boolean; onPick: () => void }) {
  const info = kanjiInfo(char);
  const reading = info ? (info.on || info.kun).split('、')[0] : '';
  return (
    <li>
      <button className="rowbtn" onClick={onPick}>
        <span className="kchar">{char}</span>
        <span className="meta">
          <div className="small" style={{ fontWeight: 600 }}>
            {[reading, shortMeaning(info?.meaning)].filter(Boolean).join(' · ')}
          </div>
          <div className={`notepreview${note ? '' : ' none'}`}>{note || 'No note yet'}</div>
        </span>
        {missed && <span className="tag failed">Missed</span>}
        <IconChevron />
      </button>
    </li>
  );
}

function KanjiSheet({ char, words, onSelectChar, onWrite }: { char: string; words: string[]; onSelectChar: (c: string) => void; onWrite: (trace: boolean) => void }) {
  const strokes = useStrokes([char]);
  return (
    <div>
      <KanjiDetail key={char} char={char} data={strokes[char]} onSelectChar={onSelectChar} />
      {words.length > 0 && <p className="muted small" style={{ marginTop: 0 }}>In: <span className="jp">{words.join('、')}</span></p>}
      <div className="row">
        <button className="btn" style={{ flex: 1 }} onClick={() => onWrite(true)}>
          <IconTrace /> Trace
        </button>
        <button className="btn primary" style={{ flex: 1 }} onClick={() => onWrite(false)}>
          <IconToday /> Recall
        </button>
      </div>
    </div>
  );
}
