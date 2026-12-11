import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { buildPieArcs, parseRuby, rankMeter, sliceColor } from '../src/lib/bees.ts';

test('parseRuby parses mixed plain text and ruby segments losslessly', () => {
  assert.deepEqual(parseRuby('{典|てん}{型|けい}{的|てき}'), [
    { text: '典', rt: 'てん' },
    { text: '型', rt: 'けい' },
    { text: '的', rt: 'てき' },
  ]);
  assert.deepEqual(parseRuby('{生|い}きる'), [
    { text: '生', rt: 'い' },
    { text: 'きる' },
  ]);
  assert.deepEqual(parseRuby('plain'), [{ text: 'plain' }]);
  assert.deepEqual(parseRuby(''), []);
});

test('buildPieArcs handles single 100% slice and multi-slice pies', () => {
  const full = buildPieArcs([['てん', 100]]);
  assert.equal(full.length, 1);
  assert.equal(full[0].path, null);
  assert.deepEqual(full[0].labelPos, [60, 60]);

  const multi = buildPieArcs([
    ['せい', 54],
    ['い', 11],
    ['なま', 9],
    ['う', 8],
    ['Other', 18],
  ]);
  assert.equal(multi.length, 5);
  assert.ok(multi.every((a) => a.path && a.path.startsWith('M ')));
  // Dominant 54% slice definitely fits its label inside
  assert.ok(multi[0].labelPos !== null);
  // Other slice uses neutral grey
  assert.equal(multi[4].color, sliceColor('Other', 4));
  // Tiny slice should omit inside label so it never overflows
  const tiny = buildPieArcs([
    ['てん', 96],
    ['のり', 2],
    ['でん', 2],
  ]);
  assert.equal(tiny[1].labelPos, null);
  assert.equal(tiny[2].labelPos, null);
});

test('rankMeter maps Jiten frequency ranks monotonically to commonness tiers', () => {
  const top = rankMeter(19);
  const mid = rankMeter(1378);
  const rare = rankMeter(6500);
  assert.equal(top.tier, 'Very common');
  assert.equal(mid.tier, 'Common');
  assert.equal(rare.tier, 'Rare');
  assert.ok(top.fillPct > mid.fillPct && mid.fillPct > rare.fillPct);
});

test('generated public/data/bees.json contains valid enriched entries', () => {
  const raw = JSON.parse(fs.readFileSync('public/data/bees.json', 'utf8'));
  assert.ok(Object.keys(raw).length > 3500);
  assert.equal(raw['典'].k, 'code');
  assert.equal(raw['典'].r, 1378);
  assert.equal(
    raw['典'].w.reduce((sum: number, [, p]: [string, number]) => sum + p, 0),
    100,
  );
  assert.ok(raw['語'].p && raw['語'].p[0] === '吾');
});
