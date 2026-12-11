import { useMemo, useState } from 'react';
import { IconBook, IconCalendar, IconGrid, IconPause, IconPlay, IconPlus, IconToday, IconTrash } from '../components/icons';
import { KanjiDetail } from '../components/KanjiDetail';
import { Sheet, toast, useKanjiData, useStrokes } from '../components/ui';
import { formatDue } from '../lib/date';
import { GRADE_LABELS, joyoByGrade, kanjiInfo, shortMeaning } from '../lib/kanjidata';
import { isKanji, kanjiIn } from '../lib/kanjivg';
import { addManual, deleteItem, putItems, today, useStore } from '../lib/store';
import type { Item } from '../lib/types';
import { itemMeaning } from './Session';

interface Props {
  start: (items: Item[], title: string) => void;
}

export function Library({ start }: Props) {
  const s = useStore();
  const data = useKanjiData();
  const [tab, setTab] = useState<'mine' | 'joyo'>('mine');
  const [q, setQ] = useState('');
  const [openItem, setOpenItem] = useState<Item | null>(null);
  const [openKanji, setOpenKanji] = useState<string | null>(null);
  const t = today();

  const written = useMemo(() => new Set([...s.items.values()].flatMap((i) => kanjiIn(i.text))), [s.items]);
  const query = q.trim();
  const hasKanji = /[㐀-鿿]/.test(query);

  const mine = useMemo(() => {
    const list = [...s.items.values()];
    const f = query
      ? list.filter((i) => i.text.includes(query) || i.reading?.includes(query) || i.meaning?.toLowerCase().includes(query.toLowerCase()))
      : list;
    return f.sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999')).slice(0, 300);
  }, [s.items, query]);

  const meaningHits = useMemo(() => {
    if (!data || !query || hasKanji || query.length < 2) return [];
    const ql = query.toLowerCase();
    return [...data.values()]
      .filter((k) => k.grade && k.meaning.toLowerCase().split('; ').some((m) => m.startsWith(ql)))
      .sort((a, b) => (a.freq || 9999) - (b.freq || 9999))
      .slice(0, 24);
  }, [data, query, hasKanji]);

  const grades = useMemo(() => (data ? joyoByGrade(data) : null), [data]);

  const add = async (text: string, practice: boolean) => {
    const single = text.length === 1 ? kanjiInfo(text) : undefined;
    const reading = single ? (single.kun || single.on).split('、')[0].replace(/[.\-]/g, '') : '';
    const item = await addManual(text, single ? { meaning: shortMeaning(single.meaning), reading: reading || undefined } : {});
    if (practice) start([item], text);
    else toast(`${text} added to today`);
  };

  return (
    <div>
      <div className="top"><h1>字典</h1></div>
      <input
        className="input"
        placeholder="Type a word, kanji, or English meaning"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        lang="ja"
        style={{ marginBottom: 12 }}
      />

      {hasKanji && (
        <div className="card">
          <div className="spread">
            <span className="jp" style={{ fontSize: 28 }}>{query}</span>
            <div className="row">
              <button className="btn sm" onClick={() => add(query, false)}><IconPlus /> Queue</button>
              <button className="btn sm primary" onClick={() => add(query, true)}><IconToday /> Write</button>
            </div>
          </div>
          <div className="muted small" style={{ marginTop: 6 }}>
            {kanjiIn(query).map((c) => `${c} ${shortMeaning(kanjiInfo(c)?.meaning) || ''}`).join('  ·  ')}
          </div>
        </div>
      )}

      {meaningHits.length > 0 && (
        <div className="card">
          <h3>Kanji meaning “{query}”</h3>
          <div className="kgrid">
            {meaningHits.map((k) => (
              <button key={k.char} className={`tile${written.has(k.char) ? ' have' : ''}`} onClick={() => setOpenKanji(k.char)}>{k.char}</button>
            ))}
          </div>
        </div>
      )}

      <div className="seg">
        <button className={tab === 'mine' ? 'on' : ''} onClick={() => setTab('mine')}>
          <IconBook /> Words · {s.items.size}
        </button>
        <button className={tab === 'joyo' ? 'on' : ''} onClick={() => setTab('joyo')}>
          <IconGrid /> Jōyō
        </button>
      </div>

      {tab === 'mine' ? (
        <div className="card" style={{ padding: '6px 16px' }}>
          {mine.length === 0 ? (
            <div className="empty">{query ? 'No matches.' : 'No words yet.'}</div>
          ) : (
            <ul className="list">
              {mine.map((i) => (
                <li key={i.id}>
                  <button className="rowbtn" onClick={() => setOpenItem(i)}>
                    <span className="word">{i.text}</span>
                    <span className="meta">
                      <div className="small" style={{ fontWeight: 600 }}>{i.reading ?? ''}</div>
                      <div className="muted small">{itemMeaning(i)}</div>
                    </span>
                    <span className="muted small" style={{ whiteSpace: 'nowrap' }}>
                      {i.suspended ? 'Paused' : i.ankiSuspended ? 'Suspended in Anki' : formatDue(i.due, t)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : !grades ? (
        <div className="empty">Loading…</div>
      ) : (
        GRADE_LABELS.map(([g, label]) => (
          <div key={g} className="card">
            <div className="spread" style={{ marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>{label}</h3>
              <span className="muted small">
                {grades.get(g)!.filter((k) => written.has(k.char)).length} / {grades.get(g)!.length}
              </span>
            </div>
            <div className="kgrid">
              {grades.get(g)!.map((k) => (
                <button key={k.char} className={`tile${written.has(k.char) ? ' have' : ''}`} onClick={() => setOpenKanji(k.char)}>{k.char}</button>
              ))}
            </div>
          </div>
        ))
      )}

      {openKanji && (
        <Sheet onClose={() => setOpenKanji(null)}>
          <KanjiSheet char={openKanji} onSelectChar={setOpenKanji} onAdd={(p) => { add(openKanji, p); setOpenKanji(null); }} />
        </Sheet>
      )}
      {openItem && (
        <Sheet onClose={() => setOpenItem(null)}>
          <ItemSheet
            item={s.items.get(openItem.id) ?? openItem}
            onPractice={(i) => { setOpenItem(null); start([i], i.text); }}
            onClose={() => setOpenItem(null)}
          />
        </Sheet>
      )}
    </div>
  );
}

function KanjiSheet({ char, onSelectChar, onAdd }: { char: string; onSelectChar: (c: string) => void; onAdd: (practice: boolean) => void }) {
  const strokes = useStrokes([char]);
  return (
    <div>
      <KanjiDetail key={char} char={char} data={strokes[char]} onSelectChar={onSelectChar} />
      <div className="row">
        <button className="btn" style={{ flex: 1 }} onClick={() => onAdd(false)}><IconPlus /> Queue</button>
        <button className="btn primary" style={{ flex: 1 }} onClick={() => onAdd(true)}><IconToday /> Write</button>
      </div>
    </div>
  );
}

function ItemSheet({ item, onPractice, onClose }: { item: Item; onPractice: (i: Item) => void; onClose: () => void }) {
  const chars = useMemo(() => kanjiIn(item.text), [item.text]);
  const strokes = useStrokes(chars);
  const [sel, setSel] = useState(chars[0]);
  const t = today();
  return (
    <div>
      <div className="jp" style={{ fontSize: 40, lineHeight: 1.2 }}>{item.text}</div>
      {item.reading && <div className="muted">{item.reading}</div>}
      <p style={{ margin: '6px 0 10px', fontWeight: 600 }}>{itemMeaning(item)}</p>
      {item.sentence && <p className="jp muted" style={{ marginTop: 0 }}>{item.sentence}</p>}
      <div className="muted small" style={{ marginBottom: 12 }}>
        {item.source === 'anki' ? `Anki · ${item.anki?.deck}` : 'Added by you'} · Writing {formatDue(item.due, t).toLowerCase()}
        {item.reps ? ` · written ${item.reps}×` : ''}
        {item.anki?.due ? ` · Anki due ${item.anki.due}` : ''}
      </div>
      {chars.length > 1 && (
        <div className="row" style={{ marginBottom: 12 }}>
          {chars.map((c) => (
            <button key={c} className="tile" style={{ width: 48, borderColor: c === sel ? 'var(--accent)' : undefined }} onClick={() => setSel(c)}>{c}</button>
          ))}
        </div>
      )}
      {sel && isKanji(sel) && <KanjiDetail key={sel} char={sel} data={strokes[sel]} />}
      <div className="row wrap">
        <button className="btn primary" style={{ flex: 1 }} onClick={() => onPractice(item)}><IconToday /> Write</button>
        <button className="btn" style={{ flex: 1 }} onClick={async () => { await putItems([{ ...item, due: t, suspended: false }]); toast('Due today'); onClose(); }}>
          <IconCalendar /> Today
        </button>
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <button className="btn ghost sm" onClick={async () => { await putItems([{ ...item, suspended: !item.suspended }]); onClose(); }}>
          {item.suspended ? <><IconPlay /> Resume</> : <><IconPause /> Pause</>}
        </button>
        {item.source === 'manual' && (
          <button className="btn ghost sm" style={{ color: 'var(--accent)' }} onClick={async () => { await deleteItem(item.id); onClose(); }}>
            <IconTrash /> Remove
          </button>
        )}
      </div>
    </div>
  );
}
