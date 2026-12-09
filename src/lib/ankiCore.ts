// Pure helpers for Anki import: field cleanup, field-name guessing, and merging into items.
import type { AnkiInfo, DayKey, FieldMapping, Item } from './types.ts';

const KANJI_RE = /[㐀-䶿一-鿿豈-﫿々〆]/;

export interface ParsedNote {
  noteId: number;
  notetype: string;
  deck: string;
  fields: Record<string, string>;
  due: DayKey | null;
  ivl: number;
  lapses: number;
  firstReviewDay: DayKey | null;
  lastFailDay: DayKey | null;
}

export interface ParsedCollection {
  notetypes: { name: string; fields: string[]; count: number }[];
  decks: { name: string; count: number }[];
  notes: ParsedNote[];
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Reading from HTML ruby markup: <ruby>駆<rt>か</rt></ruby>け → かけ. null if there's no ruby. */
export function rubyReading(s: string): string | null {
  if (!/<rt>/i.test(s)) return null;
  return cleanField(s.replace(/<rp>[^]*?<\/rp>/gi, '').replace(/<ruby>[^]*?<rt>([^]*?)<\/rt>[^]*?<\/ruby>/gi, '$1')).replace(/ /g, '');
}

export function cleanField(s: string): string {
  return s
    .replace(/<rp>[^]*?<\/rp>|<rt>[^]*?<\/rt>/gi, '')
    .replace(/\[sound:[^\]]*\]/g, '')
    .replace(/<br\s*\/?>|<div>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
      if (e[0] === '#') return String.fromCodePoint(parseInt(e[1] === 'x' || e[1] === 'X' ? e.slice(2) : e.slice(1), e[1] === 'x' || e[1] === 'X' ? 16 : 10));
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

// --- Dictionary glossaries (Yomitan exports: Jitendex, 大辞林, …) ---

interface HNode { tag: string; attrs: string; children: (HNode | string)[] }

const VOID = new Set(['br', 'img', 'hr', 'input', 'meta', 'link', 'wbr', 'source']);
const SKIP = new Set(['style', 'script', 'rt', 'rp']);
const BLOCK = new Set(['div', 'li', 'p', 'br', 'ol', 'ul', 'tr', 'td', 'table', 'details', 'summary']);

/** Minimal forgiving HTML tree builder (no DOM in Node, and Anki HTML is small). */
function parseHtml(html: string): HNode {
  const root: HNode = { tag: '#root', attrs: '', children: [] };
  const stack = [root];
  const re = /<!--[^]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|[^<]+|</g;
  for (const m of html.matchAll(re)) {
    const top = stack[stack.length - 1];
    if (m[0].startsWith('<!--')) continue;
    if (!m[2]) { top.children.push(m[0]); continue; }
    const tag = m[2].toLowerCase();
    if (m[1]) {
      const at = stack.map((n) => n.tag).lastIndexOf(tag);
      if (at > 0) stack.length = at;
      continue;
    }
    const node: HNode = { tag, attrs: m[3], children: [] };
    top.children.push(node);
    if (!VOID.has(tag) && !m[3].trim().endsWith('/')) stack.push(node);
  }
  return root;
}

const attr = (n: HNode, name: string) => n.attrs.match(new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'))?.slice(1).find((v) => v != null);
const sc = (n: HNode) => attr(n, 'data-sc-content');
/** hoshidicts-style structured content (大辞林 exports) names its parts with data-sc-name. */
const scName = (n: HNode) => attr(n, 'data-sc-name');

function findAll(n: HNode, pred: (n: HNode) => boolean, out: HNode[] = [], descendIntoMatch = false): HNode[] {
  for (const c of n.children) {
    if (typeof c === 'string' || SKIP.has(c.tag)) continue;
    if (pred(c)) { out.push(c); if (!descendIntoMatch) continue; }
    findAll(c, pred, out, descendIntoMatch);
  }
  return out;
}

/** Text of a node, minus styles, furigana and the given sc-content sections. */
function textOf(n: HNode | string, drop: Set<string> = new Set()): string {
  if (typeof n === 'string') return n;
  if (SKIP.has(n.tag) || drop.has(sc(n) ?? '') || drop.has(scName(n) ?? '')) return '';
  const inner = n.children.map((c) => textOf(c, drop)).join('');
  return BLOCK.has(n.tag) ? ` ${inner} ` : inner;
}

const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
const numbered = (senses: string[]) =>
  senses.length === 1 ? senses[0] : senses.map((s, i) => `${CIRCLED[i] ?? `${i + 1}.`} ${s}`).join(' ');

/** Jitendex-style structured content: keep only the glosses, one group per sense. */
function structuredGlosses(entry: HNode): string | null {
  const lists = findAll(entry, (n) => sc(n) === 'glossary');
  if (!lists.length) return null;
  const senses = lists
    .map((ul) => {
      const items = findAll(ul, (n) => n.tag === 'li');
      const parts = (items.length ? items : [ul]).map((li) => cleanField(textOf(li)));
      return [...new Set(parts.filter(Boolean))].join('; ');
    })
    .filter(Boolean);
  return senses.length ? numbered([...new Set(senses)]) : null;
}

/** Inside a 大辞林 語釈: furigana, field labels like 〘仏〙, notes and cross-references. */
const DEF_NOISE = new Set(['ルビG', '専門', '用例', '補説G', '参照G', '出典']);
const SENTENCE_RE = /[^.。!?！？]+(?:[.。!?！？]+[)）」』"”’]*|$)\s*/g;

/**
 * Bilingual 大辞林 exports put the English translation first and the original Japanese after it
 * ("To use; to employ. つかう。"). Keep the English sentences; a purely Japanese definition stays whole.
 */
function englishPart(t: string): string {
  const out: string[] = [];
  for (const s of t.match(SENTENCE_RE) ?? []) {
    if (!/[A-Za-z]/.test(s)) break;
    out.push(s.trim());
  }
  return out.length ? out.join(' ') : t;
}

/**
 * 大辞林-style entries (data-sc-name="語釈"): keep only the definitions, numbered per sense.
 * Headword, part of speech, etymology, usage examples (「━を…」) and compound lists (「使役・使丁…」) drop out.
 */
function daijirinGlosses(entry: HNode): string | null {
  const defs = findAll(entry, (n) => scName(n) === '語釈');
  if (!defs.length) return null;
  const senses = defs
    .map((d) => englishPart(cleanField(textOf(d, DEF_NOISE)).replace(/^(?:〔[^〕]*〕\s*)+/, '')))
    .map((s) => s.replace(/\(\s*\)/g, '').replace(/\s+([.,;。、])/g, '$1').trim())
    .filter(Boolean);
  return senses.length ? numbered([...new Set(senses)]) : null;
}

/** Yomitan's "(子, …)" / "(句, …)" entries only link derived words and phrases (処断刑, 誠にもって …). */
const isChildEntry = (entry: HNode) => /^\s*\((?:子|句)[,、]/.test(cleanField(textOf(findAll(entry, (n) => n.tag === 'i')[0] ?? '')));

const NOISE = new Set(['attribution', 'forms', 'forms-label', 'example-sentence', 'xref', 'xref-glossary', 'antonym', 'references', 'extra-info']);
const MAX_PLAIN = 160;

/** Monolingual dictionaries (大辞林 etc.): drop the headword line and usage examples, keep it short. */
function plainGloss(entry: HNode): string {
  let t = cleanField(textOf(entry, NOISE))
    .replace(/^\(([^()]*)\)\s*/, '') // Yomitan's "(dictionary name)" label
    .replace(/^[^\s【]{1,20}\s*【[^】]*】\s*/, '') // しょくざい【贖罪】
    .replace(/「[^「」]*[―－][^「」]*」/g, '') // 「―の生活」 usage examples
    .replace(/\s+([。、])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length > MAX_PLAIN) t = t.slice(0, MAX_PLAIN).replace(/[^。、;\s]*$/, '').trim() + '…';
  return t;
}

/**
 * Meaning field → short readable text. Yomitan glossaries (Jitendex, 大辞林, …) are reduced to
 * their definitions; anything else is cleaned like a normal field.
 */
export function cleanMeaning(html: string): string {
  if (!/data-dictionary|data-sc-content|yomitan-glossary/i.test(html)) return cleanField(html.replace(/<style[^]*?<\/style>/gi, ''));
  const root = parseHtml(html);
  let entries = findAll(root, (n) => attr(n, 'data-dictionary') != null);
  if (!entries.length) entries = [root];
  const out: string[] = [];
  for (const e of entries) {
    if (isChildEntry(e)) continue;
    const s = daijirinGlosses(e) ?? structuredGlosses(e) ?? plainGloss(e);
    if (s && !out.includes(s)) out.push(s);
  }
  return out.join(' / ');
}

/** Anki furigana:"日本語[にほんご]を 勉強[べんきょう]する" → base and reading. */
export function splitFurigana(s: string): { base: string; reading: string | null } {
  if (!/\[[^\]]+\]/.test(s)) return { base: s, reading: null };
  const base = s.replace(/\[[^\]]*\]/g, '').replace(/ /g, '');
  const reading = s.replace(/ ?([^ [\]]+)\[([^\]]+)\]/g, '$2').replace(/ /g, '');
  return { base, reading };
}

const has = (n: string, ...keys: string[]) => keys.some((k) => n.includes(k));

/** First [sound:file] in a field. */
export const soundIn = (s: string | undefined) => s?.match(/\[sound:([^\]]+)\]/)?.[1]?.trim() || undefined;

/** Word and sentence audio: from fields named like audio/sound, else [sound:] in the word or reading field. */
export function findAudio(fields: Record<string, string>, m: FieldMapping) {
  const names = Object.keys(fields);
  const isAudio = (n: string) => has(n.toLowerCase(), 'audio', 'sound', '音声');
  const isSentence = (n: string) => has(n.toLowerCase(), 'sentence', '例文');
  const from = (pred: (n: string) => boolean) => names.filter(pred).map((n) => soundIn(fields[n])).find(Boolean);
  return {
    audio: from((n) => isAudio(n) && !isSentence(n)) ?? soundIn(fields[m.word]) ?? (m.reading ? soundIn(fields[m.reading]) : undefined),
    sentenceAudio: from((n) => isAudio(n) && isSentence(n)) ?? (m.sentence ? soundIn(fields[m.sentence]) : undefined),
  };
}

export function guessMapping(fields: string[]): FieldMapping {
  const low = fields.map((f) => f.toLowerCase());
  const pick = (pred: (n: string) => boolean) => fields[low.findIndex(pred)] ?? '';
  const isAux = (n: string) => has(n, 'audio', 'sound', 'image', 'pitch', 'furigana', 'reading', 'kana', 'meaning', 'english', 'sentence', 'translation', 'note');
  const word =
    pick((n) => !isAux(n) && has(n, 'expression', 'vocab', 'word', 'kanji', 'japanese', 'term', '単語', '表記')) ||
    pick((n) => n === 'front') ||
    fields[0] ||
    '';
  const reading = pick((n) => has(n, 'reading', 'kana', 'furigana', '読み') && !has(n, 'sentence', 'audio'));
  const meaning =
    pick((n) => has(n, 'meaning', 'definition', 'gloss', 'english', '意味') && !has(n, 'sentence')) ||
    pick((n) => n === 'back') ||
    (fields[1] !== word ? fields[1] ?? '' : '');
  const sentence = pick(
    (n) => has(n, 'sentence', '例文') && !has(n, 'audio', 'english', 'translation', 'meaning', 'furigana', 'reading', 'kana'),
  );
  return { word, reading, meaning, sentence };
}

export interface MergeResult {
  items: Item[];
  added: number;
  updated: number;
  skipped: number;
}

/** Turns parsed notes into items, keeping KanjiLock's own writing history. */
export function mergeNotes(
  notes: ParsedNote[],
  mappings: Record<string, FieldMapping>,
  existing: Map<string, Item>,
  today: DayKey,
): MergeResult {
  const items: Item[] = [];
  let added = 0, updated = 0, skipped = 0;
  for (const n of notes) {
    const m = mappings[n.notetype];
    if (!m?.word || !n.firstReviewDay) { skipped++; continue; }
    const wordHtml = n.fields[m.word] ?? '';
    const { base: text, reading: bracketFuri } = splitFurigana(cleanField(wordHtml));
    const furi = rubyReading(wordHtml) ?? bracketFuri;
    if (!text || !KANJI_RE.test(text) || text.length > 24) { skipped++; continue; }
    const readingRaw = m.reading ? cleanField(n.fields[m.reading] ?? '') : '';
    const readingHtml = m.reading ? n.fields[m.reading] ?? '' : '';
    const reading = (readingRaw ? rubyReading(readingHtml) ?? splitFurigana(readingRaw).reading ?? readingRaw : furi) || undefined;
    const meaning = m.meaning ? cleanMeaning(n.fields[m.meaning] ?? '') || undefined : undefined;
    const sentence = m.sentence ? splitFurigana(cleanField(n.fields[m.sentence] ?? '')).base || undefined : undefined;
    const { audio, sentenceAudio } = findAudio(n.fields, m);
    const anki: AnkiInfo = {
      noteId: n.noteId,
      deck: n.deck,
      due: n.due,
      ivl: n.ivl,
      lapses: n.lapses,
      firstReviewDay: n.firstReviewDay,
      lastFailDay: n.lastFailDay,
    };
    const id = `anki:${n.noteId}`;
    const prev = existing.get(id);
    if (!prev) {
      added++;
      items.push({
        id, source: 'anki', text, reading, meaning, sentence, audio, sentenceAudio, anki,
        due: n.due, ivl: 0, reps: 0, lapses: 0, lastReviewed: null, addedDay: today,
      });
    } else {
      updated++;
      // When Anki has rescheduled the card since the last import, follow Anki's due date.
      const due = prev.anki?.due !== n.due && n.due ? n.due : prev.due;
      items.push({ ...prev, text, reading, meaning, sentence, audio, sentenceAudio, anki, due, ankiSuspended: false });
    }
  }
  return { items, added, updated, skipped };
}
