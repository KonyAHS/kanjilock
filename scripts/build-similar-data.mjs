// Builds public/data/similar.json from bee-san/kanji_anki (Kani).
// Similar pairs originate from Kiku (youyoumu/kiku, WaniKani visually similar kanji);
// likeness scores (0..1) come from Kani's KanjiVG stroke/part comparison (CC BY-SA 3.0).
// Usage: node scripts/build-similar-data.mjs [similar_kanji.tsv] [look_alike_scores.tsv]
// Output format: { "<kanji>": [["<similar>", likeness], ...] } (filtered to likeness >= 0.33, closest first)
import fs from 'node:fs';

const BASE = 'https://raw.githubusercontent.com/bee-san/kanji_anki/main/app/src/main/res/raw/';
const MIN_LIKENESS = 0.33;

const readText = async (arg, name) =>
  arg ? fs.readFileSync(arg, 'utf8') : await (await fetch(BASE + name)).text();

const [simTxt, scoreTxt] = await Promise.all([
  readText(process.argv[2], 'similar_kanji.tsv'),
  readText(process.argv[3], 'look_alike_scores.tsv'),
]);

const pairKey = (a, b) => (a <= b ? `${a}\t${b}` : `${b}\t${a}`);

const scores = new Map();
for (const line of scoreTxt.split(/\r?\n/)) {
  if (!line || line.startsWith('#') || line.startsWith('kanji_a')) continue;
  const [a, b, s] = line.trim().split('\t');
  const v = Number.parseFloat(s);
  if (a && b && Number.isFinite(v)) scores.set(pairKey(a, b), v);
}

const adj = new Map();
let keptPairs = 0;
for (const line of simTxt.split(/\r?\n/)) {
  if (!line || line.startsWith('#') || line.startsWith('kanji_a')) continue;
  const [a, b] = line.trim().split('\t');
  if (!a || !b || a === b) continue;
  const score = scores.get(pairKey(a, b)) ?? 0;
  if (score < MIN_LIKENESS) continue;
  keptPairs++;
  if (!adj.has(a)) adj.set(a, []);
  if (!adj.has(b)) adj.set(b, []);
  adj.get(a).push([b, score]);
  adj.get(b).push([a, score]);
}

const out = {};
for (const [k, list] of [...adj.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const seen = new Set();
  const dedup = list
    .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
    .filter(([c]) => !seen.has(c) && seen.add(c))
    .map(([c, s]) => [c, Math.round(s * 100) / 100]);
  if (dedup.length) out[k] = dedup;
}

fs.writeFileSync('public/data/similar.json', JSON.stringify(out));
console.log(`wrote ${Object.keys(out).length} kanji (${keptPairs} pairs >= ${MIN_LIKENESS})`);
