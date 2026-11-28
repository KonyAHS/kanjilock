// Pure geometry for stroke checking. Coordinates live in KanjiVG's 109×109 box.

export type Pt = [number, number];

const NUM = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[a-zA-Z]/g;

/** Flattens SVG path data (as used by KanjiVG) into a polyline. */
export function pathToPolyline(d: string, segs = 12): Pt[] {
  const tok = d.match(NUM) ?? [];
  const out: Pt[] = [];
  let i = 0;
  let cmd = '';
  let x = 0, y = 0, sx = 0, sy = 0;
  let lcx = 0, lcy = 0; // last control point (for S/T)
  let prev = '';
  const num = () => parseFloat(tok[i++]);
  const isCmd = (t: string | undefined) => t !== undefined && /[a-zA-Z]/.test(t);
  const cubic = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) => {
    for (let s = 1; s <= segs; s++) {
      const t = s / segs, u = 1 - t;
      out.push([
        u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
        u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
      ]);
    }
    lcx = x2; lcy = y2; x = x3; y = y3;
  };
  while (i < tok.length) {
    if (isCmd(tok[i])) cmd = tok[i++];
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    switch (cmd.toUpperCase()) {
      case 'M': {
        x = ox + num(); y = oy + num(); sx = x; sy = y;
        out.push([x, y]);
        cmd = rel ? 'l' : 'L';
        break;
      }
      case 'L': x = ox + num(); y = oy + num(); out.push([x, y]); break;
      case 'H': x = ox + num(); out.push([x, y]); break;
      case 'V': y = oy + num(); out.push([x, y]); break;
      case 'C': {
        const a = [num(), num(), num(), num(), num(), num()];
        cubic(ox + a[0], oy + a[1], ox + a[2], oy + a[3], ox + a[4], oy + a[5]);
        break;
      }
      case 'S': {
        const smooth = /[CS]/i.test(prev);
        const x1 = smooth ? 2 * x - lcx : x, y1 = smooth ? 2 * y - lcy : y;
        const a = [num(), num(), num(), num()];
        cubic(x1, y1, ox + a[0], oy + a[1], ox + a[2], oy + a[3]);
        break;
      }
      case 'Q': {
        const [qx, qy, ex, ey] = [ox + num(), oy + num(), ox + num(), oy + num()];
        cubic(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey);
        break;
      }
      case 'Z': x = sx; y = sy; out.push([x, y]); break;
      default: i++; // unsupported; skip token
    }
    prev = cmd;
    if (cmd.toUpperCase() === 'Z' && i < tok.length && !isCmd(tok[i])) i++;
  }
  return out;
}

export const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function polyLength(p: Pt[]): number {
  let l = 0;
  for (let i = 1; i < p.length; i++) l += dist(p[i - 1], p[i]);
  return l;
}

/** Resamples a polyline to n points evenly spaced along its length. */
export function resample(p: Pt[], n: number): Pt[] {
  if (p.length === 0) return [];
  if (p.length === 1) return Array.from({ length: n }, () => p[0]);
  const total = polyLength(p);
  if (total === 0) return Array.from({ length: n }, () => p[0]);
  const step = total / (n - 1);
  const out: Pt[] = [p[0]];
  let acc = 0;
  let j = 1;
  let prev = p[0];
  for (let k = 1; k < n - 1; k++) {
    const target = k * step;
    while (j < p.length) {
      const seg = dist(prev, p[j]);
      if (acc + seg >= target) {
        const t = seg === 0 ? 0 : (target - acc) / seg;
        const q: Pt = [prev[0] + (p[j][0] - prev[0]) * t, prev[1] + (p[j][1] - prev[1]) * t];
        acc = target;
        prev = q;
        out.push(q);
        break;
      }
      acc += seg;
      prev = p[j];
      j++;
    }
  }
  out.push(p[p.length - 1]);
  while (out.length < n) out.push(p[p.length - 1]);
  return out;
}

const centroid = (p: Pt[]): Pt => {
  let x = 0, y = 0;
  for (const q of p) { x += q[0]; y += q[1]; }
  return [x / p.length, y / p.length];
};

export interface MatchResult {
  ok: boolean;
  /** Lower is better. */
  score: number;
}

const N = 24;

/**
 * Compares a drawn stroke to an expected stroke (both polylines in 109-space).
 * Checks position, shape and direction; leniency scales every threshold.
 */
export function matchStroke(user: Pt[], expected: Pt[], leniency = 1): MatchResult {
  const L = leniency;
  const lenU = polyLength(user);
  const lenE = polyLength(expected);
  const U = resample(user, N);
  const E = resample(expected, N);
  const cU = centroid(U), cE = centroid(E);
  const cOff = dist(cU, cE);

  let avg = 0, shape = 0;
  for (let i = 0; i < N; i++) {
    avg += dist(U[i], E[i]);
    shape += dist([U[i][0] - cU[0], U[i][1] - cU[1]], [E[i][0] - cE[0], E[i][1] - cE[1]]);
  }
  avg /= N;
  shape /= N;

  // Dots and very short strokes: position matters, shape barely.
  if (lenE < 14) {
    const ok = cOff < 16 * L && lenU < 45;
    return { ok, score: cOff };
  }

  if (lenU < 4) return { ok: false, score: Infinity };

  const vU: Pt = [U[N - 1][0] - U[0][0], U[N - 1][1] - U[0][1]];
  const vE: Pt = [E[N - 1][0] - E[0][0], E[N - 1][1] - E[0][1]];
  const nU = Math.hypot(...vU), nE = Math.hypot(...vE);
  const cos = nU && nE ? (vU[0] * vE[0] + vU[1] * vE[1]) / (nU * nE) : 1;
  const ratio = lenU / lenE;
  const start = dist(U[0], E[0]);

  const closeEnough = avg < 14 * L || (shape < 9 * L && cOff < 20 * L);
  const ok =
    closeEnough &&
    start < 30 * L &&
    cos > 0.35 &&
    ratio > 0.35 / L &&
    ratio < 2.6 * L;
  return { ok, score: avg };
}
