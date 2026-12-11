// Builds public/data/bees.json from Bee's Ultimate Kanji Dictionary (bee-san/bees-ultimate-kanji-dictionary).
// Dictionary data derived from Jiten (https://jiten.moe) & KANJIDIC2 (EDRDG), CC BY-SA 4.0.
// Phonetic families & component breakdowns derived from KanjiVG © Ulrich Apel, CC BY-SA 3.0.
// Usage: node scripts/build-bees-data.mjs [path/to/bees-ultimate-kanji-dictionary.zip]
import fs from 'node:fs';
import { unzipSync } from 'fflate';

const LATEST_ZIP =
  'https://github.com/bee-san/bees-ultimate-kanji-dictionary/releases/latest/download/bees-ultimate-kanji-dictionary.zip';

const zipBytes = process.argv[2]
  ? new Uint8Array(fs.readFileSync(process.argv[2]))
  : new Uint8Array(await (await fetch(LATEST_ZIP)).arrayBuffer());

const files = unzipSync(zipBytes);
const decode = (bytes) => JSON.parse(new TextDecoder().decode(bytes));

const meta = files['term_meta_bank_1.json'] ? decode(files['term_meta_bank_1.json']) : [];
const rankMap = new Map(meta.filter((m) => m[1] === 'freq' && Number.isFinite(m[2])).map((m) => [m[0], m[2]]));

const textOf = (n) => {
  if (typeof n === 'string') return n;
  if (Array.isArray(n)) return n.map(textOf).join('');
  if (n && typeof n === 'object' && n.content !== undefined) return textOf(n.content);
  return '';
};

const findAll = (n, role, out = []) => {
  if (!n || typeof n !== 'object') return out;
  if (Array.isArray(n)) {
    for (const x of n) findAll(x, role, out);
    return out;
  }
  if (n.data?.beeRole === role) out.push(n);
  if (n.content !== undefined) findAll(n.content, role, out);
  return out;
};

/** Encodes Yomitan ruby nodes into unambiguous `{base|rt}` notation. */
const encodeRuby = (node) => {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(encodeRuby).join('');
  if (!node || typeof node !== 'object') return '';
  if (node.tag === 'ruby') {
    const parts = Array.isArray(node.content) ? node.content : [node.content];
    let base = '';
    let rt = '';
    for (const p of parts) {
      if (p && typeof p === 'object' && p.tag === 'rt') rt += textOf(p.content);
      else base += textOf(p);
    }
    return rt ? `{${base}|${rt}}` : base;
  }
  return encodeRuby(node.content);
};

const parseVocabItem = (vi) => {
  const w = findAll(vi, 'vocab-word')[0];
  const g = findAll(vi, 'vocab-gloss')[0];
  const word = w ? encodeRuby(w.content).trim() : '';
  const gloss = g ? textOf(g).replace(/^\s*[—–-]\s*/, '').trim() : '';
  return word ? [word, gloss] : null;
};

const banks = Object.keys(files)
  .filter((n) => /^term_bank_\d+\.json$/.test(n))
  .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));

const out = {};
let pieCount = 0;
let vocabCount = 0;
let phonCount = 0;

for (const bank of banks) {
  for (const entry of decode(files[bank])) {
    const ch = entry[0];
    if (!ch || [...ch].length !== 1) continue;
    const detail = entry[5]?.[0]?.content?.[0];
    if (!detail) continue;

    const donut = findAll(detail, 'reading-donut')[0];
    const vocabGrid = findAll(detail, 'vocab-grid')[0];
    const phon = findAll(detail, 'phonetic-family')[0];
    const rank = rankMap.get(ch) ?? 0;

    // Only emit entries that add Jiten / KanjiVG enrichment beyond plain KANJIDIC2.
    if (!donut && !vocabGrid && !phon && !rank) continue;

    const kw = textOf(findAll(detail, 'hero-keyword')[0]).trim();
    const meaning = textOf(findAll(detail, 'meaning')[0]).trim();
    const topChips = findAll(detail, 'reading-chips')[0];
    const topR = topChips ? findAll(topChips, 'reading-chip').map((x) => textOf(x).trim()).filter(Boolean) : [];

    const weights = donut
      ? (findAll(donut, 'donut-legend')[0]?.content ?? [])
          .map((li) => {
            const t = textOf(li).replace(/^■\s*/, '').trim();
            const m = t.match(/^(.+):\s*(\d+)%$/);
            return m ? [m[1].trim(), Number(m[2])] : null;
          })
          .filter(Boolean)
      : [];

    const vocab = vocabGrid ? findAll(vocabGrid, 'vocab-item').map(parseVocabItem).filter(Boolean) : [];

    const moreByLabel = new Map();
    for (const vg of findAll(detail, 'vocab-group')) {
      const lbl = textOf(findAll(vg, 'vocab-label')[0]).trim() || 'Other';
      const items = findAll(vg, 'vocab-item').map(parseVocabItem).filter(Boolean);
      if (!items.length) continue;
      if (!moreByLabel.has(lbl)) moreByLabel.set(lbl, []);
      moreByLabel.get(lbl).push(...items);
    }
    const moreGroups = [...moreByLabel.entries()];

    let on = [];
    let kun = [];
    for (const rg of findAll(detail, 'reading-group')) {
      const lbl = textOf(findAll(rg, 'reading-label')[0]).trim().toLowerCase();
      const chips = findAll(rg, 'reading-chip').map((x) => textOf(x).trim()).filter(Boolean);
      if (lbl === 'on') on = chips;
      else if (lbl === 'kun') kun = chips;
    }

    let phonetic = null;
    if (phon) {
      const lbl = textOf(findAll(phon, 'phon-label')[0])
        .replace(/^Phonetic\s*音\s*/i, '')
        .replace(/:\s*$/, '')
        .trim();
      const mem = textOf(findAll(phon, 'phon-members')[0]).trim();
      if (lbl && mem) phonetic = [lbl, mem];
    }

    const strokeTxt = textOf(findAll(detail, 'stroke-text')[0]);
    const compsMatch = strokeTxt.match(/components\s+(.+)$/);
    const comps = compsMatch ? compsMatch[1].trim() : '';

    const badges = findAll(detail, 'badge').map((b) => textOf(b).trim());
    let grade = '';
    let jlpt = '';
    let strokes = 0;
    for (const b of badges) {
      if (/^Grade\s+/i.test(b) || /^Jōyō/i.test(b) || /^Jinmeiyō/i.test(b)) grade = b;
      else if (/^JLPT\s+N\d$/i.test(b)) jlpt = b;
      else if (/^(\d+)\s+strokes?$/i.test(b)) strokes = Number(b.match(/^(\d+)/)[1]);
    }

    const rec = {};
    if (kw) rec.k = kw;
    if (meaning) rec.m = meaning;
    if (rank) rec.r = rank;
    if (grade) rec.g = grade;
    if (jlpt) rec.j = jlpt;
    if (strokes) rec.s = strokes;
    if (topR.length) rec.tr = topR;
    if (on.length) rec.on = on;
    if (kun.length) rec.kun = kun;
    if (weights.length) {
      rec.w = weights;
      pieCount++;
    }
    if (vocab.length) {
      rec.v = vocab;
      vocabCount++;
    }
    if (moreGroups.length) rec.mv = moreGroups;
    if (phonetic) {
      rec.p = phonetic;
      phonCount++;
    }
    if (comps) rec.c = comps;

    out[ch] = rec;
  }
}

const sorted = Object.fromEntries(Object.entries(out).sort((a, b) => a[0].localeCompare(b[0])));
fs.writeFileSync('public/data/bees.json', JSON.stringify(sorted));
console.log(
  `wrote ${Object.keys(sorted).length} enriched kanji (${pieCount} frequency pies, ${vocabCount} vocab sets, ${phonCount} phonetic families)`,
);
