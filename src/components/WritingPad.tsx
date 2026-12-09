import { useMemo, useRef, useState } from 'react';
import { matchStroke, pathToPolyline, type Pt } from '../lib/geometry';
import type { KanjiStrokes } from '../lib/types';
import { IconCheck, IconClear, IconEye, IconHint, IconUndo } from './icons';

export type Grade = 'good' | 'half' | 'wrong';

export interface PadResult {
  mistakes: number;
  revealed: boolean;
  /** Set when you graded the character yourself (free drawing). */
  grade?: Grade;
}

interface Props {
  data: KanjiStrokes;
  /** Show the full character faintly underneath. */
  trace: boolean;
  leniency: number;
  strictOrder: boolean;
  onDone: (r: PadResult) => void;
  onActivity?: () => void;
}

const toPath = (pts: Pt[]) => (pts.length ? 'M' + pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('L') : '');

export function WritingPad({ data, trace, leniency, strictOrder, onDone, onActivity }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const expected = useMemo(() => data.strokes.map((d) => pathToPolyline(d)), [data]);
  const [done, setDone] = useState<boolean[]>(() => data.strokes.map(() => false));
  const [ink, setInk] = useState<Pt[]>([]);
  const [wrong, setWrong] = useState<{ id: number; pts: Pt[] } | null>(null);
  const [hint, setHint] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const mistakes = useRef(0);
  const misses = useRef(0);
  const accepted = useRef<number[]>([]); // stroke indices in the order they were accepted, for undo
  const drawing = useRef(false);
  const finished = useRef(false);

  const next = done.findIndex((d) => !d);

  const toPt = (e: React.PointerEvent | PointerEvent): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * 109, ((e.clientY - r.top) / r.height) * 109];
  };

  const down = (e: React.PointerEvent) => {
    if (finished.current) return;
    e.preventDefault();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drawing.current = true;
    setInk([toPt(e)]);
    onActivity?.();
  };

  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const evs = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
    const pts = evs.map(toPt);
    setInk((p) => [...p, ...pts]);
  };

  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    onActivity?.();
    const user = ink;
    setInk([]);
    if (user.length < 2 && expected[next] && expected[next].length > 0) {
      // Treat a tap as a very short stroke; let the matcher decide (dots).
      user.push([user[0][0] + 0.5, user[0][1] + 0.5]);
    }
    const candidates = strictOrder ? [next] : done.map((d, i) => (d ? -1 : i)).filter((i) => i >= 0);
    let best = -1, bestScore = Infinity;
    for (const i of candidates) {
      if (i < 0) continue;
      const m = matchStroke(user, expected[i], leniency);
      if (m.ok && m.score < bestScore) { best = i; bestScore = m.score; }
    }
    if (best >= 0) {
      const nd = done.slice();
      nd[best] = true;
      setDone(nd);
      accepted.current.push(best);
      misses.current = 0;
      setHint(false);
      if (nd.every(Boolean)) {
        finished.current = true;
        setTimeout(() => onDone({ mistakes: mistakes.current, revealed }), 450);
      }
    } else {
      mistakes.current++;
      misses.current++;
      setWrong({ id: Date.now(), pts: user });
      if (misses.current >= 2) setHint(true);
    }
  };

  const showHint = () => {
    if (finished.current) return;
    if (!hint) mistakes.current++;
    setHint(true);
  };

  const reveal = () => {
    if (finished.current) return;
    setRevealed(true);
  };

  const undo = () => {
    if (finished.current) return;
    const last = accepted.current.pop();
    if (last === undefined) return;
    const nd = done.slice();
    nd[last] = false;
    setDone(nd);
    setWrong(null);
  };

  const showGhost = trace || revealed;

  return (
    <div>
      <div className="pad-wrap">
        <svg
          ref={svgRef}
          className="pad"
          viewBox="0 0 109 109"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        >
          <line className="gridline" x1="54.5" y1="3" x2="54.5" y2="106" />
          <line className="gridline" x1="3" y1="54.5" x2="106" y2="54.5" />
          <g fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth={4}>
            {showGhost && data.strokes.map((d, i) => <path key={'g' + i} d={d} className="ghost" />)}
            {data.strokes.map((d, i) => (done[i] ? <path key={'d' + i} d={d} className="done" /> : null))}
            {hint && next >= 0 && (
              <path key={'h' + next + mistakes.current} d={data.strokes[next]} className="hint draw-anim" pathLength={1} style={{ '--dur': '0.7s' } as React.CSSProperties} />
            )}
            {wrong && <path key={wrong.id} d={toPath(wrong.pts)} className="wrong" />}
            {ink.length > 0 && <path d={toPath(ink)} className="ink" />}
          </g>
        </svg>
      </div>
      <div className="pad-bar">
        <button className="btn sm" onClick={undo} disabled={finished.current || !done.some(Boolean)}>
          <IconUndo /> Undo
        </button>
        <button className="btn sm soft-ochre" onClick={showHint} disabled={finished.current}>
          <IconHint /> Hint
        </button>
        <button className="btn sm" onClick={reveal} disabled={revealed || trace || finished.current}>
          <IconEye /> Show
        </button>
        <span className="stroke-pill" aria-label={`${done.filter(Boolean).length} of ${data.strokes.length} strokes`}>
          {done.filter(Boolean).length}/{data.strokes.length}
        </span>
      </div>
    </div>
  );
}

/** Free drawing: nothing is checked while you write. Check shows the answer over your drawing and you grade it. */
export function FreePad({ data, trace, onDone, onActivity }: {
  data: KanjiStrokes;
  trace: boolean;
  onDone: (r: PadResult) => void;
  onActivity?: () => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [lines, setLines] = useState<Pt[][]>([]);
  const [ink, setInk] = useState<Pt[]>([]);
  const [checked, setChecked] = useState(false);
  const drawing = useRef(false);

  const toPt = (e: React.PointerEvent | PointerEvent): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * 109, ((e.clientY - r.top) / r.height) * 109];
  };

  const down = (e: React.PointerEvent) => {
    if (checked) return;
    e.preventDefault();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drawing.current = true;
    setInk([toPt(e)]);
    onActivity?.();
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const evs = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
    const pts = evs.map(toPt);
    setInk((p) => [...p, ...pts]);
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    onActivity?.();
    const line = ink.length === 1 ? [ink[0], [ink[0][0] + 0.5, ink[0][1] + 0.5] as Pt] : ink;
    if (line.length) setLines((l) => [...l, line]);
    setInk([]);
  };

  const grade = (g: Grade) => onDone({ grade: g, mistakes: g === 'good' ? 0 : 1, revealed: g === 'wrong' });

  return (
    <div>
      <div className="pad-wrap">
        <svg ref={svgRef} className="pad" viewBox="0 0 109 109" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <line className="gridline" x1="54.5" y1="3" x2="54.5" y2="106" />
          <line className="gridline" x1="3" y1="54.5" x2="106" y2="54.5" />
          <g fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth={4}>
            {trace && data.strokes.map((d, i) => <path key={'g' + i} d={d} className="ghost" />)}
            {lines.map((l, i) => <path key={i} d={toPath(l)} className="done" />)}
            {ink.length > 0 && <path d={toPath(ink)} className="ink" />}
            {checked && data.strokes.map((d, i) => <path key={'a' + i} d={d} className="answer" />)}
          </g>
        </svg>
      </div>
      {!checked ? (
        <div className="pad-bar">
          <button className="btn sm" onClick={() => setLines((l) => l.slice(0, -1))} disabled={!lines.length}>
            <IconUndo /> Undo
          </button>
          <button className="btn sm" onClick={() => setLines([])} disabled={!lines.length}>
            <IconClear /> Clear
          </button>
          {trace ? (
            <button className="btn sm primary" onClick={() => onDone({ grade: 'good', mistakes: 0, revealed: false })}>
              <IconCheck /> Done
            </button>
          ) : (
            <button className="btn sm primary" onClick={() => setChecked(true)}>
              {lines.length ? <><IconCheck /> Check</> : <><IconEye /> Show</>}
            </button>
          )}
          <span className="stroke-pill" aria-label={`${lines.length} of ${data.strokes.length} strokes`}>
            {lines.length}/{data.strokes.length}
          </span>
        </div>
      ) : (
        <>
          <p className="muted small" style={{ textAlign: 'center', margin: '0 0 8px' }}>Rate your writing</p>
          <div className="grade-row">
            <button className="grade-btn wrong" onClick={() => grade('wrong')}>
              <span className="mark">×</span>
              <span>Wrong</span>
            </button>
            <button className="grade-btn half" onClick={() => grade('half')}>
              <span className="mark">△</span>
              <span>Half</span>
            </button>
            <button className="grade-btn good" onClick={() => grade('good')}>
              <span className="mark">○</span>
              <span>Good</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
