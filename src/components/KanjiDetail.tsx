import { useState } from 'react';
import {
  buildPieArcs,
  parseRuby,
  rankMeter,
  type FrequencySlice,
  type VocabPair,
} from '../lib/bees';
import { kanjiInfo, shortMeaning } from '../lib/kanjidata';
import { similarOf } from '../lib/similar';
import type { KanjiStrokes } from '../lib/types';
import { IconBack, IconClose, IconRefresh } from './icons';
import { NoteField } from './NoteField';
import { StrokeView } from './StrokeView';
import { Sheet, useBeesData, useStrokes } from './ui';

/** Renders a `{base|rt}` encoded Japanese vocabulary word with native `<ruby>` furigana. */
function RubyWord({ encoded }: { encoded: string }) {
  const segs = parseRuby(encoded);
  return (
    <span className="bee-word jp" lang="ja">
      {segs.map((s, i) =>
        s.rt ? (
          <ruby key={i}>
            {s.text}
            <rt>{s.rt}</rt>
          </ruby>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </span>
  );
}

/** Interactive SVG Frequency Weight pie chart faithful to Bee's Ultimate Kanji Dictionary. */
function FrequencyPie({ weights }: { weights: FrequencySlice[] }) {
  const arcs = buildPieArcs(weights, 60, 60, 52);
  const [active, setActive] = useState<number | null>(null);
  if (!arcs.length) return null;

  const summary = weights.map(([r, p]) => `${r} ${p}%`).join(', ');

  return (
    <div className="bee-chart-block">
      <div className="bee-section-cap">Frequency weight</div>
      <div className="bee-pie-row">
        <svg
          className="bee-pie"
          viewBox="0 0 120 120"
          role="img"
          aria-label={`Reading frequency weight: ${summary}`}
        >
          {arcs.map((arc, i) => {
            const isAct = active === i;
            const tx = isAct ? arc.popOffset[0] : 0;
            const ty = isAct ? arc.popOffset[1] : 0;
            return (
              <g
                key={`${arc.reading}-${i}`}
                className={`bee-slice${isAct ? ' active' : ''}`}
                transform={`translate(${tx.toFixed(2)}, ${ty.toFixed(2)})`}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
                onClick={() => setActive((cur) => (cur === i ? null : i))}
              >
                {arc.path === null ? (
                  <circle cx={60} cy={60} r={52} fill={arc.color} />
                ) : (
                  <path d={arc.path} fill={arc.color} stroke="var(--surface)" strokeWidth={1.4} strokeLinejoin="round" />
                )}
                {arc.labelPos && (
                  <text
                    x={arc.labelPos[0]}
                    y={arc.labelPos[1]}
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="bee-slice-label"
                  >
                    {arc.reading}
                  </text>
                )}
                <title>{`${arc.reading}: ${arc.percent}%`}</title>
              </g>
            );
          })}
        </svg>

        <ul className="bee-legend">
          {arcs.map((arc, i) => {
            const isAct = active === i;
            return (
              <li
                key={`${arc.reading}-${i}`}
                className={`bee-legend-row${isAct ? ' active' : ''}`}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
                onClick={() => setActive((cur) => (cur === i ? null : i))}
              >
                <div className="bee-legend-head">
                  <span className="bee-swatch" style={{ background: arc.color }} aria-hidden="true" />
                  <span className={arc.reading === 'Other' ? 'bee-legend-name' : 'bee-legend-name jp'}>
                    {arc.reading}
                  </span>
                  <span className="bee-legend-pct">{arc.percent}%</span>
                </div>
                <div className="bee-mini-bar" aria-hidden="true">
                  <i style={{ width: `${Math.max(3, arc.percent)}%`, background: arc.color }} />
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/** Visual logarithmic frequency rank gauge for Jiten kanji ranks. */
function RankGauge({ rank }: { rank: number }) {
  const { fillPct, tier } = rankMeter(rank);
  return (
    <div className="bee-rank-gauge" aria-label={`Jiten frequency rank ${rank}, ${tier}`}>
      <div className="bee-rank-head">
        <span className="bee-rank-label">Jiten Rank <b>#{rank.toLocaleString()}</b></span>
        <span className="bee-rank-tier">{tier}</span>
      </div>
      <div className="bee-rank-track" aria-hidden="true">
        <div className="bee-rank-fill" style={{ width: `${fillPct}%` }} />
      </div>
    </div>
  );
}

function VocabGrid({ items }: { items: VocabPair[] }) {
  return (
    <div className="bee-vocab-grid">
      {items.map(([word, gloss], i) => (
        <div key={i} className="bee-vocab-item">
          <RubyWord encoded={word} />
          {gloss && <span className="bee-vocab-gloss">{gloss}</span>}
        </div>
      ))}
    </div>
  );
}

function gradeBadge(grade: number | undefined): string {
  if (!grade) return '';
  if (grade <= 6) return `Grade ${grade}`;
  if (grade === 8) return 'Jōyō (secondary)';
  if (grade >= 9) return 'Jinmeiyō';
  return '';
}

/** Kanji card: animated stroke order, Bee's Ultimate Kanji Dictionary graphs & vocab, readings, components, and personal note. */
export function KanjiDetail({
  char,
  data,
  onSelectChar,
}: {
  char: string;
  data: KanjiStrokes | null | undefined;
  onSelectChar?: (nextChar: string) => void;
}) {
  const info = kanjiInfo(char);
  const beesMap = useBeesData();
  const bees = beesMap?.get(char);
  const similar = similarOf(char).slice(0, 6);
  const [replay, setReplay] = useState(0);

  const keyword = bees?.keyword || shortMeaning(info?.meaning);
  const meaning = bees?.meaning || info?.meaning;
  const strokeCount = data?.strokes.length ?? bees?.strokes ?? info?.strokes;
  const gradeLabel = bees?.grade || gradeBadge(info?.grade);
  const jlptLabel = bees?.jlpt || (info?.jlpt ? `JLPT N${info.jlpt}` : '');

  const onReadings = bees?.on?.length ? bees.on : info?.on ? info.on.split('、').filter(Boolean) : [];
  const kunReadings = bees?.kun?.length ? bees.kun : info?.kun ? info.kun.split('、').filter(Boolean) : [];
  const hasTopChips = Boolean(bees?.topReadings?.length);
  const hasAllReadings = onReadings.length > 0 || kunReadings.length > 0;
  const hasParts = Boolean(data && data.parts.length > 1);
  const hasComponents = Boolean(bees?.components?.length);
  const hasLearningAids = Boolean(bees?.phonetic || hasParts || hasComponents);

  return (
    <div className="kdetail">
      <div className="bee-hero-row">
        {data ? (
          <button
            type="button"
            className="big-kanji interactive"
            onClick={() => setReplay((r) => r + 1)}
            aria-label={`Replay stroke order for ${char}`}
            title="Tap to replay stroke order"
          >
            <StrokeView key={replay} data={data} animate colored grid numbers speed={0.4} />
            <span className="contrast-play-badge light" aria-hidden="true">
              <IconRefresh />
            </span>
          </button>
        ) : (
          <div className="big-kanji">
            <div className="jp" style={{ fontSize: 78, textAlign: 'center', lineHeight: '116px' }}>{char}</div>
          </div>
        )}

        <div className="bee-hero-meta">
          <div className="bee-hero-title">
            <span className="bee-hero-glyph jp" lang="ja">{char}</span>
            {keyword && <span className="bee-hero-kw">{keyword}</span>}
          </div>
          {hasTopChips && (
            <div className="bee-chips" aria-label="Top readings">
              {bees!.topReadings!.map((r, i) => (
                <span key={i} className="bee-chip jp" lang="ja">{r}</span>
              ))}
            </div>
          )}
          <div className="bee-badges">
            {strokeCount ? <span className="bee-badge">{strokeCount} strokes</span> : null}
            {gradeLabel && <span className="bee-badge">{gradeLabel}</span>}
            {jlptLabel && <span className="bee-badge">{jlptLabel}</span>}
          </div>
        </div>
      </div>

      {/* Primary card: meanings, Bee's Frequency Weight pie chart, Jiten rank meter, and top common vocabulary */}
      <div className="card" style={{ marginBottom: 10 }}>
        {meaning ? (
          <div className="bee-meaning">{meaning}</div>
        ) : (
          <div className="muted small">{strokeCount ? `${strokeCount} strokes` : 'No dictionary entry'}</div>
        )}

        {!hasTopChips && (onReadings.length > 0 || kunReadings.length > 0) && (
          <div style={{ marginTop: 8 }}>
            {onReadings.length > 0 && (
              <div className="small"><span className="muted">On </span><span className="jp">{onReadings.join('、')}</span></div>
            )}
            {kunReadings.length > 0 && (
              <div className="small"><span className="muted">Kun </span><span className="jp">{kunReadings.join('、')}</span></div>
            )}
          </div>
        )}

        {bees?.weights && bees.weights.length > 0 && <FrequencyPie weights={bees.weights} />}

        {bees?.rank ? <RankGauge rank={bees.rank} /> : null}

        {bees?.vocab && bees.vocab.length > 0 && (
          <div className="bee-vocab-section">
            <div className="bee-section-cap">Common words</div>
            <VocabGrid items={bees.vocab} />
          </div>
        )}
      </div>

      {/* Collapsible Bee's dictionary sections (above-the-fold stays clean; deep info one tap away) */}
      {hasAllReadings && hasTopChips && (
        <details className="bee-details">
          <summary>All readings</summary>
          <div className="bee-details-body">
            {onReadings.length > 0 && (
              <div className="bee-rgroup">
                <span className="bee-rlabel">ON</span>
                <div className="bee-chips">
                  {onReadings.map((r, i) => <span key={i} className="bee-chip jp" lang="ja">{r}</span>)}
                </div>
              </div>
            )}
            {kunReadings.length > 0 && (
              <div className="bee-rgroup">
                <span className="bee-rlabel">KUN</span>
                <div className="bee-chips">
                  {kunReadings.map((r, i) => <span key={i} className="bee-chip jp" lang="ja">{r}</span>)}
                </div>
              </div>
            )}
          </div>
        </details>
      )}

      {bees?.moreVocab && bees.moreVocab.length > 0 && (
        <details className="bee-details">
          <summary>More vocabulary</summary>
          <div className="bee-details-body">
            {bees.moreVocab.map(([label, items], i) => (
              <div key={i} className="bee-mv-group">
                <div className="bee-rlabel">{label}</div>
                <ul className="bee-mv-list">
                  {items.map(([w, g], j) => (
                    <li key={j} className="bee-mv-item">
                      <RubyWord encoded={w} />
                      {g && <span className="bee-vocab-gloss"> — {g}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </details>
      )}

      {hasLearningAids && (
        <details className="bee-details" open={Boolean(bees?.phonetic || hasParts)}>
          <summary>Components &amp; phonetic family</summary>
          <div className="bee-details-body">
            {bees?.phonetic && (
              <div className="bee-phon-block">
                <div className="small muted" style={{ marginBottom: 6 }}>
                  Phonetic <span className="jp" style={{ color: 'var(--ink)', fontWeight: 700 }}>音 {bees.phonetic.component}</span>
                </div>
                <div className="sim-chips">
                  {bees.phonetic.members.map((m) =>
                    onSelectChar ? (
                      <button key={m} type="button" className="sim-chip clickable" onClick={() => onSelectChar(m)}>
                        <b className="jp">{m}</b>
                        <span>{shortMeaning(kanjiInfo(m)?.meaning) || 'Inspect'}</span>
                      </button>
                    ) : (
                      <span key={m} className="sim-chip">
                        <b className="jp">{m}</b>
                        <span>{shortMeaning(kanjiInfo(m)?.meaning) || ''}</span>
                      </span>
                    ),
                  )}
                </div>
              </div>
            )}

            {hasParts ? (
              <div className="parts" style={{ marginTop: bees?.phonetic ? 12 : 2 }}>
                {data!.parts.map((p, i) => {
                  const m = shortMeaning(kanjiInfo(p.el)?.meaning ?? (p.original ? kanjiInfo(p.original)?.meaning : ''));
                  return (
                    <span key={i} style={{ display: 'contents' }}>
                      {i > 0 && <span className="plus">+</span>}
                      <span className="part">
                        <b>{p.el}</b>
                        <span>{m || p.original || '\u00a0'}</span>
                      </span>
                    </span>
                  );
                })}
              </div>
            ) : hasComponents ? (
              <div className="small muted" style={{ marginTop: bees?.phonetic ? 10 : 0 }}>
                Components: <span className="jp" style={{ color: 'var(--ink)' }}>{bees!.components!.join('、')}</span>
              </div>
            ) : null}
          </div>
        </details>
      )}

      {similar.length > 0 && (
        <div className="card" style={{ marginBottom: 10, padding: '12px 14px' }}>
          <div className="muted small" style={{ marginBottom: 8 }}>Looks like</div>
          <div className="sim-chips">
            {similar.map(([c, score]) =>
              onSelectChar ? (
                <button
                  key={c}
                  type="button"
                  className="sim-chip clickable"
                  title={`${Math.round(score * 100)}% similar`}
                  onClick={() => onSelectChar(c)}
                >
                  <b className="jp">{c}</b>
                  <span>{shortMeaning(kanjiInfo(c)?.meaning) || `${Math.round(score * 100)}%`}</span>
                </button>
              ) : (
                <span key={c} className="sim-chip" title={`${Math.round(score * 100)}% similar`}>
                  <b className="jp">{c}</b>
                  <span>{shortMeaning(kanjiInfo(c)?.meaning) || `${Math.round(score * 100)}%`}</span>
                </span>
              ),
            )}
          </div>
        </div>
      )}

      <label className="field">
        <span>My note</span>
        <NoteField key={char} char={char} />
      </label>

      {bees && (
        <div className="bee-credit">
          Bee&apos;s Ultimate Kanji Dictionary · Jiten &amp; KanjiVG
        </div>
      )}
    </div>
  );
}

/** Navigable bottom sheet for inspecting any kanji (opened from "See more" in Look-alikes & Writing sessions). */
export function KanjiInspectSheet({ initialChar, onClose }: { initialChar: string; onClose: () => void }) {
  const [stack, setStack] = useState<string[]>([initialChar]);
  const char = stack[stack.length - 1];
  const prev = stack.length > 1 ? stack[stack.length - 2] : null;
  const strokes = useStrokes([char]);

  const pushChar = (next: string) => {
    if (next === char) return;
    setStack((s) => [...s, next]);
  };
  const popChar = () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));

  return (
    <Sheet onClose={onClose}>
      <div className="spread" style={{ marginBottom: 8 }}>
        {prev ? (
          <button type="button" className="pill-link" onClick={popChar}>
            <IconBack /> <span className="jp">{prev}</span>
          </button>
        ) : (
          <span className="eyebrow blue" style={{ margin: 0 }}>Kanji details</span>
        )}
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
          <IconClose />
        </button>
      </div>
      <KanjiDetail key={char} char={char} data={strokes[char]} onSelectChar={pushChar} />
    </Sheet>
  );
}
