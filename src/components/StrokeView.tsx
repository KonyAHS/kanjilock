import type { KanjiStrokes } from '../lib/types';

export const STROKE_COLORS = ['#b8352a', '#c8692a', '#a8842a', '#6f8a2e', '#2f7d46', '#2e7d7a', '#2e4c7e', '#5b3f8c', '#8c3f6e'];

interface Props {
  data: KanjiStrokes;
  animate?: boolean;
  colored?: boolean;
  /** Show small stroke-order numbers near each stroke's starting point. */
  numbers?: boolean;
  /** Stroke indices to highlight in accent color while muting the shared strokes. */
  highlight?: Set<number>;
  speed?: number;
  className?: string;
  onClick?: () => void;
  grid?: boolean;
}

const START_RE = /^[Mm]\s*([+-]?(?:\d+\.?\d*|\.\d+))[\s,]+([+-]?(?:\d+\.?\d*|\.\d+))/;

function strokeStart(d: string): [number, number] | null {
  const m = d.match(START_RE);
  if (!m) return null;
  return [parseFloat(m[1]), parseFloat(m[2])];
}

/** Places stroke-order numbers near each stroke's start while nudging apart coincident corners (e.g. 口 / 日 / 曲). */
function numberPositions(strokes: string[]): ([number, number] | null)[] {
  const placed: [number, number][] = [];
  return strokes.map((d) => {
    const pt = strokeStart(d);
    if (!pt) return null;
    let x = Math.min(100, Math.max(9, pt[0]));
    let y = Math.min(102, Math.max(10, pt[1] - 2.5));
    for (let attempt = 0; attempt < 4; attempt++) {
      const clash = placed.find(([px, py]) => Math.hypot(px - x, py - y) < 8.5);
      if (!clash) break;
      const dx = attempt % 2 === 0 ? 7.5 : -7.5;
      const dy = attempt < 2 ? -4.5 : 8.5;
      x = Math.min(100, Math.max(9, pt[0] + dx));
      y = Math.min(102, Math.max(10, pt[1] + dy));
    }
    placed.push([x, y]);
    return [x, y];
  });
}

/** Static or animated rendering of a kanji from KanjiVG strokes. */
export function StrokeView({ data, animate, colored, numbers, highlight, speed = 0.45, className, onClick, grid }: Props) {
  const stepGap = speed + 0.12;
  const numPos = numbers ? numberPositions(data.strokes) : null;
  return (
    <svg viewBox="0 0 109 109" className={className} onClick={onClick} role="img" aria-label={data.char}>
      {grid && (
        <g>
          <line className="gridline" x1="54.5" y1="4" x2="54.5" y2="105" stroke="var(--grid)" strokeWidth="0.5" strokeDasharray="2 2" />
          <line className="gridline" x1="4" y1="54.5" x2="105" y2="54.5" stroke="var(--grid)" strokeWidth="0.5" strokeDasharray="2 2" />
        </g>
      )}
      {animate && (
        <g fill="none" stroke="var(--ink)" strokeOpacity={0.1} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round">
          {data.strokes.map((d, i) => <path key={i} d={d} />)}
        </g>
      )}
      <g fill="none" strokeWidth={colored ? 4.2 : 4} strokeLinecap="round" strokeLinejoin="round">
        {data.strokes.map((d, i) => {
          const isHi = highlight?.has(i) ?? false;
          const stroke = highlight
            ? isHi ? 'var(--accent)' : 'var(--ink)'
            : colored ? STROKE_COLORS[i % STROKE_COLORS.length] : 'var(--ink)';
          const opacity = highlight && !isHi ? (animate ? 0.48 : 0.24) : 1;
          return (
            <path
              key={i}
              d={d}
              pathLength={1}
              stroke={stroke}
              strokeOpacity={opacity}
              strokeWidth={highlight && isHi ? 5 : undefined}
              className={animate ? 'draw-anim' : undefined}
              style={animate ? ({ '--delay': `${i * stepGap}s`, '--dur': `${speed}s` } as React.CSSProperties) : undefined}
            />
          );
        })}
      </g>
      {numPos && (
        <g aria-hidden="true" className="stroke-nums">
          {numPos.map((pt, i) => {
            if (!pt) return null;
            const isHi = highlight?.has(i) ?? false;
            const fill = highlight
              ? isHi ? 'var(--accent)' : 'var(--ink-2)'
              : colored ? STROKE_COLORS[i % STROKE_COLORS.length] : 'var(--ink-2)';
            return (
              <text
                key={i}
                x={pt[0]}
                y={pt[1]}
                textAnchor="middle"
                fontSize="8.2"
                fontWeight="700"
                fill={fill}
                className={animate ? 'num-anim' : undefined}
                style={animate ? ({ '--delay': `${i * stepGap}s` } as React.CSSProperties) : undefined}
              >
                {i + 1}
              </text>
            );
          })}
        </g>
      )}
    </svg>
  );
}
