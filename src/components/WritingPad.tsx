import { useMemo, useRef, useState } from 'react';
import { matchStroke, pathToPolyline, type Pt } from '../lib/geometry';
import type { KanjiStrokes } from '../lib/types';

export interface PadResult {
  mistakes: number;
  revealed: boolean;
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
      <div className="row" style={{ justifyContent: 'center', gap: 8 }}>
        <button className="btn sm" onClick={showHint} disabled={finished.current}>Hint</button>
        <button className="btn sm" onClick={reveal} disabled={revealed || trace || finished.current}>Show</button>
        <span className="muted small" style={{ marginLeft: 6 }}>
          {done.filter(Boolean).length}/{data.strokes.length} strokes
        </span>
      </div>
    </div>
  );
}
