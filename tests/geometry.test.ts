import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchStroke, pathToPolyline, polyLength, resample, type Pt } from '../src/lib/geometry.ts';

// Strokes of 鳴 from KanjiVG
const S1 = 'M13.17,38.73c0.93,0.93,1.5,1.9,1.62,2.77c0.92,3.74,1.68,10.13,2.44,16.01c0.18,1.37,0.34,2.72,0.48,4';
const S9 = 'M51.36,57.22c10.98-0.84,30.89-3.61,35.6-4.14c1.65-0.18,4.68-0.35,5.52-0.1';
const S10 = 'M49.3,71.59c11.95-2.09,35.4-4.92,41.04-5.41c3.67-0.32,6,1.99,4.9,5.55c-2.62,8.51-5.62,16.76-9.01,22.7C83.92,98.52,80.5,98,76.5,93.5';
const DOT = 'M32.9,81.88c-0.52,5.37-2.07,10.78-4.38,13.57';

const jitter = (p: Pt[], amt: number, dx = 0, dy = 0): Pt[] =>
  resample(p, 12).map(([x, y], i) => [x + dx + Math.sin(i * 1.7) * amt, y + dy + Math.cos(i * 2.3) * amt]);

test('parses KanjiVG paths', () => {
  const p = pathToPolyline(S10);
  assert.ok(p.length > 20);
  assert.deepEqual(p[0], [49.3, 71.59]);
  const last = p[p.length - 1];
  assert.ok(Math.abs(last[0] - 76.5) < 1e-6 && Math.abs(last[1] - 93.5) < 1e-6);
  assert.ok(polyLength(p) > 60);
});

test('accepts the exact and a sloppy copy', () => {
  for (const s of [S1, S9, S10]) {
    const e = pathToPolyline(s);
    assert.ok(matchStroke(e, e).ok, 'exact');
    assert.ok(matchStroke(jitter(e, 2.5, 6, -5), e).ok, 'sloppy ' + s.slice(0, 10));
  }
});

test('rejects reversed strokes', () => {
  for (const s of [S9, S10]) {
    const e = pathToPolyline(s);
    assert.equal(matchStroke([...e].reverse(), e).ok, false);
  }
});

test('rejects the wrong stroke', () => {
  const a = pathToPolyline(S1), b = pathToPolyline(S9), c = pathToPolyline(S10);
  assert.equal(matchStroke(a, b).ok, false);
  assert.equal(matchStroke(b, c).ok, false);
  assert.equal(matchStroke(c, a).ok, false);
});

test('short strokes are judged by position', () => {
  const e = pathToPolyline(DOT);
  assert.ok(matchStroke(jitter(e, 1, 4, 3), e).ok);
  assert.equal(matchStroke(jitter(e, 1, 40, 0), e).ok, false);
});
