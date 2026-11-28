// Kanji dictionary data derived from KANJIDIC2 (EDRDG, CC BY-SA 4.0) via davidluzgouveia/kanji-data.

export interface KanjiInfo {
  char: string;
  strokes: number;
  grade: number; // 1-6 elementary, 8 secondary, 9-10 jinmeiyō, 0 other
  jlpt: number;
  freq: number;
  meaning: string;
  on: string;
  kun: string;
}

type Row = [number, number, number, number, string, string, string];

let data: Map<string, KanjiInfo> | null = null;
let loading: Promise<Map<string, KanjiInfo>> | null = null;

export function loadKanjiData(): Promise<Map<string, KanjiInfo>> {
  if (data) return Promise.resolve(data);
  if (!loading) {
    loading = fetch(new URL('data/kanji.json', document.baseURI))
      .then((r) => r.json() as Promise<Record<string, Row>>)
      .then((raw) => {
        data = new Map(
          Object.entries(raw).map(([char, r]) => [
            char,
            { char, strokes: r[0], grade: r[1], jlpt: r[2], freq: r[3], meaning: r[4], on: r[5], kun: r[6] },
          ]),
        );
        return data;
      });
  }
  return loading;
}

export const kanjiInfo = (char: string) => data?.get(char);

export const GRADE_LABELS: [number, string][] = [
  [1, 'Grade 1'],
  [2, 'Grade 2'],
  [3, 'Grade 3'],
  [4, 'Grade 4'],
  [5, 'Grade 5'],
  [6, 'Grade 6'],
  [8, 'Secondary'],
];

export function joyoByGrade(map: Map<string, KanjiInfo>): Map<number, KanjiInfo[]> {
  const out = new Map<number, KanjiInfo[]>();
  for (const [g] of GRADE_LABELS) out.set(g, []);
  for (const k of map.values()) out.get(k.grade)?.push(k);
  for (const list of out.values()) list.sort((a, b) => (a.freq || 9999) - (b.freq || 9999));
  return out;
}

export const shortMeaning = (m: string | undefined) => (m ?? '').split(';')[0].trim();
