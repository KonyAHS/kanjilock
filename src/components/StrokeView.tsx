import type { KanjiStrokes } from '../lib/types';

export const STROKE_COLORS = ['#b8352a', '#c8692a', '#a8842a', '#6f8a2e', '#2f7d46', '#2e7d7a', '#2e4c7e', '#5b3f8c', '#8c3f6e'];

interface Props {
  data: KanjiStrokes;
  animate?: boolean;
  colored?: boolean;
  /** Stroke indices to highlight in accent color while muting the shared strokes. */
  highlight?: Set<number>;
  speed?: number;
  className?: string;
  onClick?: () => void;
  grid?: boolean;
}

/** Static or animated rendering of a kanji from KanjiVG strokes. */
export function StrokeView({ data, animate, colored, highlight, speed = 0.45, className, onClick, grid }: Props) {
  return (
    <svg viewBox="0 0 109 109" className={className} onClick={onClick} role="img" aria-label={data.char}>
      {grid && (
        <g>
          <line className="gridline" x1="54.5" y1="4" x2="54.5" y2="105" stroke="var(--grid)" strokeWidth="0.5" strokeDasharray="2 2" />
          <line className="gridline" x1="4" y1="54.5" x2="105" y2="54.5" stroke="var(--grid)" strokeWidth="0.5" strokeDasharray="2 2" />
        </g>
      )}
      {animate && (
        <g fill="none" stroke="var(--ink)" strokeOpacity={0.08} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round">
          {data.strokes.map((d, i) => <path key={i} d={d} />)}
        </g>
      )}
      <g fill="none" strokeWidth={colored ? 4.2 : 4} strokeLinecap="round" strokeLinejoin="round">
        {data.strokes.map((d, i) => {
          const isHi = highlight?.has(i) ?? false;
          const stroke = highlight
            ? isHi ? 'var(--accent)' : 'var(--ink)'
            : colored ? STROKE_COLORS[i % STROKE_COLORS.length] : 'var(--ink)';
          return (
            <path
              key={i}
              d={d}
              pathLength={1}
              stroke={stroke}
              strokeOpacity={highlight && !isHi ? 0.24 : 1}
              strokeWidth={highlight && isHi ? 5 : undefined}
              className={animate ? 'draw-anim' : undefined}
              style={animate ? ({ '--delay': `${i * (speed + 0.12)}s`, '--dur': `${speed}s` } as React.CSSProperties) : undefined}
            />
          );
        })}
      </g>
    </svg>
  );
}
