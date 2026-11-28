import { useEffect, useState } from 'react';
import { kanjiInfo, shortMeaning } from '../lib/kanjidata';
import { getNote, setNote } from '../lib/store';
import type { KanjiStrokes } from '../lib/types';
import { StrokeView } from './StrokeView';

/** Kanji card: stroke-order animation, components, readings, and the user's own memory note. */
export function KanjiDetail({ char, data }: { char: string; data: KanjiStrokes | null | undefined }) {
  const info = kanjiInfo(char);
  const [replay, setReplay] = useState(0);
  const [note, setNoteText] = useState('');
  useEffect(() => {
    getNote(char).then(setNoteText);
  }, [char]);

  return (
    <div>
      <div className="big-kanji">
        {data ? (
          <StrokeView key={replay} data={data} animate colored grid onClick={() => setReplay((r) => r + 1)} />
        ) : (
          <div className="jp" style={{ fontSize: 96, textAlign: 'center', lineHeight: '150px' }}>{char}</div>
        )}
      </div>
      {data && data.parts.length > 1 && (
        <div className="parts" style={{ marginBottom: 14 }}>
          {data.parts.map((p, i) => {
            const m = shortMeaning(kanjiInfo(p.el)?.meaning ?? (p.original ? kanjiInfo(p.original)?.meaning : ''));
            return (
              <span key={i} style={{ display: 'contents' }}>
                {i > 0 && <span className="plus">+</span>}
                <span className="part">
                  <b>{p.el}</b>
                  <span>{m || p.original || ' '}</span>
                </span>
              </span>
            );
          })}
        </div>
      )}
      <div className="card" style={{ marginBottom: 10 }}>
        {info ? (
          <>
            <div className="spread" style={{ marginBottom: 4 }}>
              <strong style={{ fontSize: 17 }}>{info.meaning || '—'}</strong>
              <span className="muted small">{info.strokes} strokes</span>
            </div>
            {info.on && <div className="small"><span className="muted">On </span><span className="jp">{info.on}</span></div>}
            {info.kun && <div className="small"><span className="muted">Kun </span><span className="jp">{info.kun}</span></div>}
            <div className="muted small" style={{ marginTop: 4 }}>
              {[info.grade && info.grade <= 6 ? `Grade ${info.grade}` : info.grade === 8 ? 'Jōyō (secondary)' : info.grade >= 9 ? 'Jinmeiyō' : '',
                info.jlpt ? `JLPT N${info.jlpt}` : ''].filter(Boolean).join(' · ')}
            </div>
          </>
        ) : (
          <div className="muted small">{data ? `${data.strokes.length} strokes` : 'No dictionary entry'}</div>
        )}
      </div>
      <label className="field">
        <span>My note</span>
        <textarea
          className="input"
          placeholder="How you remember this one"
          value={note}
          onChange={(e) => setNoteText(e.target.value)}
          onBlur={() => setNote(char, note)}
        />
      </label>
    </div>
  );
}
