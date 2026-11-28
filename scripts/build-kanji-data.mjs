// Builds public/data/kanji.json from davidluzgouveia/kanji-data (KANJIDIC2-derived, CC BY-SA 4.0).
// Usage: node scripts/build-kanji-data.mjs [path/to/kanji.json]
// Output format: { "<kanji>": [strokes, grade|0, jlpt|0, freq|0, "meaning; meaning", "on、on", "kun、kun"] }
import fs from 'node:fs';

const SRC = 'https://raw.githubusercontent.com/davidluzgouveia/kanji-data/master/kanji.json';
const raw = process.argv[2]
  ? JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
  : await (await fetch(SRC)).json();

const out = {};
for (const [k, v] of Object.entries(raw)) {
  // Keep Jōyō + Jinmeiyō, plus anything with a frequency rank or JLPT level.
  if (v.grade == null && v.freq == null && v.jlpt_new == null) continue;
  out[k] = [
    v.strokes ?? 0,
    v.grade ?? 0,
    v.jlpt_new ?? 0,
    v.freq ?? 0,
    (v.meanings ?? []).slice(0, 4).join('; '),
    (v.readings_on ?? []).slice(0, 3).join('、'),
    (v.readings_kun ?? []).slice(0, 4).join('、'),
  ];
}
fs.writeFileSync('public/data/kanji.json', JSON.stringify(out));
console.log(`wrote ${Object.keys(out).length} kanji`);
