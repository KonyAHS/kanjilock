// Enriched kanji dictionary data derived from Bee's Ultimate Kanji Dictionary
// (https://github.com/bee-san/bees-ultimate-kanji-dictionary), built from Jiten (https://jiten.moe),
// KANJIDIC2 (EDRDG, CC BY-SA 4.0), and KanjiVG (© Ulrich Apel, CC BY-SA 3.0).

export type FrequencySlice = [reading: string, percent: number];
export type VocabPair = [rubyEncoded: string, gloss: string];
export type VocabGroup = [label: string, items: VocabPair[]];

export interface BeesEntry {
  char: string;
  keyword?: string;
  meaning?: string;
  rank?: number;
  grade?: string;
  jlpt?: string;
  strokes?: number;
  topReadings?: string[];
  on?: string[];
  kun?: string[];
  /** Rank-derived reading frequency weights (top 4 + Other, summing to 100). Omitted when unavailable. */
  weights?: FrequencySlice[];
  /** Up to 6 common global vocabulary examples. */
  vocab?: VocabPair[];
  /** Additional vocabulary grouped by reading class (On / Kun / Other). */
  moreVocab?: VocabGroup[];
  /** KanjiVG phonetic family: [phoneticComponent, memberChars]. */
  phonetic?: { component: string; members: string[] };
  /** KanjiVG visual components. */
  components?: string[];
}

interface RawBeesEntry {
  k?: string;
  m?: string;
  r?: number;
  g?: string;
  j?: string;
  s?: number;
  tr?: string[];
  on?: string[];
  kun?: string[];
  w?: FrequencySlice[];
  v?: VocabPair[];
  mv?: VocabGroup[];
  p?: [string, string];
  c?: string;
}

export interface RubySegment {
  text: string;
  rt?: string;
}

/** Bee's Okabe-Ito colorblind-safe pie palette (matches Bee's Ultimate Kanji Dictionary). */
export const PIE_COLORS = ['#0072b2', '#d55e00', '#009e73', '#cc79a7', '#736d66'] as const;

export function sliceColor(reading: string, index: number): string {
  if (reading === 'Other') return PIE_COLORS[4];
  return PIE_COLORS[index % 4];
}

/** Parses `{base|rt}` ruby strings into renderable segments. */
export function parseRuby(encoded: string): RubySegment[] {
  const out: RubySegment[] = [];
  const re = /\{([^|{}]+)\|([^{}]+)\}/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(encoded))) {
    if (m.index > last) out.push({ text: encoded.slice(last, m.index) });
    out.push({ text: m[1], rt: m[2] });
    last = m.index + m[0].length;
  }
  if (last < encoded.length) out.push({ text: encoded.slice(last) });
  return out;
}

export interface PieArc {
  reading: string;
  percent: number;
  color: string;
  /** SVG path `d` for the slice (or null when 100% full circle). */
  path: string | null;
  /** Mid-angle in radians (0 = 12 o'clock, clockwise). */
  midAngle: number;
  /** Center point for an inside-slice label, if it fits legibly. */
  labelPos: [number, number] | null;
  /** Small outward offset vector for active/hover pop-out. */
  popOffset: [number, number];
}

/**
 * Computes SVG pie-chart geometry for Bee's Frequency weight slices.
 * Fit-checks slice labels against chord width so text never overflows or collides.
 */
export function buildPieArcs(weights: FrequencySlice[], cx = 60, cy = 60, r = 52): PieArc[] {
  const total = weights.reduce((s, [, p]) => s + Math.max(0, p), 0);
  if (total <= 0) return [];

  let angle = 0; // radians clockwise from 12 o'clock
  return weights.map(([reading, percent], i) => {
    const frac = Math.max(0, percent) / total;
    const sweep = frac * Math.PI * 2;
    const start = angle;
    const end = angle + sweep;
    const mid = start + sweep / 2;
    angle = end;

    const color = sliceColor(reading, i);
    const popDist = 3.5;
    const popOffset: [number, number] = [Math.sin(mid) * popDist, -Math.cos(mid) * popDist];

    let path: string | null = null;
    if (frac < 0.999) {
      const x1 = cx + r * Math.sin(start);
      const y1 = cy - r * Math.cos(start);
      const x2 = cx + r * Math.sin(end);
      const y2 = cy - r * Math.cos(end);
      const large = sweep > Math.PI ? 1 : 0;
      path = `M ${cx.toFixed(2)} ${cy.toFixed(2)} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
    }

    // Fit-check label inside slice so text sits cleanly in open space without colliding with edges.
    let labelPos: [number, number] | null = null;
    if (frac >= 0.999) {
      labelPos = [cx, cy];
    } else if (frac >= 0.8) {
      // Shift slightly away from the center apex so small neighbor wedges never touch the label.
      const labelR = r * 0.34;
      labelPos = [cx + labelR * Math.sin(mid), cy - labelR * Math.cos(mid)];
    } else {
      const labelR = r * 0.64;
      const chordW = 2 * labelR * Math.sin(Math.min(sweep, Math.PI) / 2);
      const isLatin = /^[\x00-\x7f]+$/.test(reading);
      const estW = reading.length * (isLatin ? 5.2 : 8.2) + 2;
      if (sweep >= 0.4 && chordW >= estW) {
        labelPos = [cx + labelR * Math.sin(mid), cy - labelR * Math.cos(mid)];
      }
    }

    return { reading, percent, color, path, midAngle: mid, labelPos, popOffset };
  });
}

/**
 * Maps a Jiten frequency rank (1..~8600) to a 0..100 "commonness" fill percentage
 * using a logarithmic scale so top-500 / top-1500 / top-3000 tiers are visually distinct.
 */
export function rankMeter(rank: number): { fillPct: number; tier: string } {
  const clamped = Math.max(1, rank);
  const fillPct = Math.round(Math.max(6, Math.min(100, 100 / (1 + Math.pow(clamped / 1400, 0.75)))));
  const tier =
    clamped <= 500
      ? 'Very common'
      : clamped <= 1500
        ? 'Common'
        : clamped <= 3000
          ? 'Frequent'
          : clamped <= 5000
            ? 'Uncommon'
            : 'Rare';
  return { fillPct, tier };
}

function hydrate(char: string, raw: RawBeesEntry): BeesEntry {
  return {
    char,
    keyword: raw.k,
    meaning: raw.m,
    rank: raw.r,
    grade: raw.g,
    jlpt: raw.j,
    strokes: raw.s,
    topReadings: raw.tr,
    on: raw.on,
    kun: raw.kun,
    weights: raw.w,
    vocab: raw.v,
    moreVocab: raw.mv,
    phonetic: raw.p
      ? { component: raw.p[0], members: raw.p[1].split(/[、,\s]+/).filter(Boolean) }
      : undefined,
    components: raw.c ? raw.c.split(/[、,\s]+/).filter(Boolean) : undefined,
  };
}

let data: Map<string, BeesEntry> | null = null;
let loading: Promise<Map<string, BeesEntry>> | null = null;

export function loadBeesData(): Promise<Map<string, BeesEntry>> {
  if (data) return Promise.resolve(data);
  if (!loading) {
    loading = fetch(new URL('data/bees.json', document.baseURI))
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<Record<string, RawBeesEntry>>;
      })
      .then((raw) => {
        data = new Map(Object.entries(raw).map(([char, entry]) => [char, hydrate(char, entry)]));
        return data;
      })
      .catch((err) => {
        loading = null;
        throw err;
      });
  }
  return loading;
}

export const beesInfo = (char: string) => data?.get(char);
