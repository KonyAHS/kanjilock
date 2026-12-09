import { test } from 'node:test';
import assert from 'node:assert/strict';
import initSqlJs from 'sql.js';
import { readCollection } from '../src/lib/ankiRead.ts';
import { cleanField, guessMapping, mergeNotes, rubyReading, splitFurigana } from '../src/lib/ankiCore.ts';
import { addDays, dayKeyOf } from '../src/lib/date.ts';
import { applyReview, planDay } from '../src/lib/scheduler.ts';
import type { Item } from '../src/lib/types.ts';

const R = 4;
const now = Date.now();
const today = dayKeyOf(now, R);
const DAY = 86400_000;

async function makeCollection() {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  const t = new Date(now - R * 3600_000);
  const crt = new Date(t.getFullYear(), t.getMonth(), t.getDate() - 100, R).getTime() / 1000;
  db.run(`create table col (crt int, models text, decks text);
    create table notes (id int, mid int, flds text);
    create table cards (id int, nid int, did int, type int, queue int, due int, ivl int, lapses int, odid int, odue int);
    create table revlog (id int, cid int, ease int, type int);`);
  const models = { 1: { id: 1, name: 'Japanese', flds: [{ name: 'Expression', ord: 0 }, { name: 'Reading', ord: 1 }, { name: 'Meaning', ord: 2 }, { name: 'Sentence', ord: 3 }] } };
  const decks = { 10: { id: 10, name: 'Japanese::Core' } };
  db.run('insert into col values (?,?,?)', [crt, JSON.stringify(models), JSON.stringify(decks)]);
  const note = (id: number, ...f: string[]) => db.run('insert into notes values (?,?,?)', [id, 1, f.join('\x1f')]);
  note(100, '赤', 'あか', 'red', '<b>赤</b>い車');
  note(200, '平身低頭', 'へいしんていとう', 'prostrating oneself', '平身低頭で頼み込み');
  note(300, '新しい', 'あたらしい', 'new', '');
  note(400, '本[ほん]', '', 'book&nbsp;', '');
  note(500, '鳴く', 'なく', 'to chirp', '');
  const card = (id: number, nid: number, type: number, queue: number, due: number, ivl: number, lapses = 0) =>
    db.run('insert into cards values (?,?,?,?,?,?,?,?,?,?)', [id, nid, 10, type, queue, due, ivl, lapses, 0, 0]);
  card(1, 100, 2, 2, 100, 2); // review, due today (day 100)
  card(2, 200, 3, 1, Math.floor(now / 1000) + 600, 0, 1); // relearning, due in 10 min
  card(3, 300, 0, 0, 5, 0); // new, never studied
  card(4, 400, 1, 3, 101, 0); // day-learning, due tomorrow
  card(5, 500, 2, -1, 90, 30); // suspended review card
  const rev = (ts: number, cid: number, ease: number, type: number) => db.run('insert into revlog values (?,?,?,?)', [ts, cid, ease, type]);
  rev(now - 2 * DAY, 1, 3, 0);
  rev(now - 5 * DAY, 2, 3, 0);
  rev(now - 60_000, 2, 1, 1); // failed today
  rev(now - 30_000, 4, 3, 0); // first seen today
  rev(now - 40 * DAY, 5, 3, 0);
  return db;
}

test('reads due dates, first review and failures from a collection', async () => {
  const p = readCollection(await makeCollection(), R);
  assert.deepEqual(p.decks, [{ name: 'Japanese::Core', count: 3 }]);
  const by = Object.fromEntries(p.notes.map((n) => [n.noteId, n]));
  assert.equal(by[100].due, today);
  assert.equal(by[100].firstReviewDay, addDays(today, -2));
  assert.equal(by[100].lastFailDay, null);
  assert.equal(by[200].lastFailDay, today);
  assert.equal(by[300], undefined); // never studied
  assert.equal(by[500], undefined); // suspended
  assert.equal(by[400].due, addDays(today, 1));
  assert.equal(by[400].firstReviewDay, today);
});

test('merges into items and builds today\'s plan', async () => {
  const p = readCollection(await makeCollection(), R);
  const m = guessMapping(p.notetypes[0].fields);
  assert.deepEqual(m, { word: 'Expression', reading: 'Reading', meaning: 'Meaning', sentence: 'Sentence' });
  const res = mergeNotes(p.notes, { Japanese: m }, new Map(), today);
  assert.equal(res.added, 3);
  assert.equal(res.skipped, 0);
  const book = res.items.find((i) => i.text === '本')!;
  assert.equal(book.reading, 'ほん');
  assert.equal(book.meaning, 'book');
  assert.equal(res.items.find((i) => i.text === '赤')!.sentence, '赤い車');

  const plan = planDay(res.items, today, 2);
  assert.deepEqual(plan.core.map((c) => [c.item.text, c.reason]), [['平身低頭', 'failed'], ['本', 'learned']]);
  assert.deepEqual(plan.more.map((c) => c.item.text), ['赤']);
});

test('follows Anki when it reschedules, keeps own schedule otherwise', async () => {
  const p = readCollection(await makeCollection(), R);
  const maps = { Japanese: guessMapping(p.notetypes[0].fields) };
  const first = mergeNotes(p.notes, maps, new Map(), today).items;
  const red = first.find((i) => i.text === '赤')!;
  const written = applyReview(red, true, false, today);
  assert.equal(written.lastReviewed, today);
  assert.equal(written.due, addDays(today, 2));

  // Re-import with the same Anki data: KanjiLock's own due date stays.
  const again = mergeNotes(p.notes, maps, new Map([[written.id, written]]), today).items.find((i) => i.id === red.id)!;
  assert.equal(again.due, addDays(today, 2));

  // Anki rescheduled it to 6 days out: follow Anki.
  const moved = p.notes.map((n) => (n.noteId === 100 ? { ...n, due: addDays(today, 6) } : n));
  const after = mergeNotes(moved, maps, new Map([[written.id, written]]), today).items.find((i) => i.id === red.id)!;
  assert.equal(after.due, addDays(today, 6));
  assert.equal(after.reps, 1);
});

test('failed writing comes back tomorrow; done items leave today\'s plan', () => {
  const base: Item = { id: 'manual:鳴', source: 'manual', text: '鳴', due: today, ivl: 0, reps: 0, lapses: 0, lastReviewed: null, addedDay: today };
  const failed = applyReview(base, false, false, today);
  assert.equal(failed.due, addDays(today, 1));
  assert.equal(failed.lapses, 1);
  assert.equal(planDay([failed], today, 5).core.length, 0);
  assert.equal(planDay([failed], today, 5).doneToday, 1);
  assert.equal(planDay([failed], addDays(today, 1), 5).core[0].reason, 'due');
});

test('reads ruby furigana', () => {
  const html = '<ruby>駆<rp>(</rp><rt>か</rt><rp>)</rp></ruby>け<ruby>出<rp>(</rp><rt>だ</rt><rp>)</rp></ruby>し';
  assert.equal(cleanField(html), '駆け出し');
  assert.equal(rubyReading(html), 'かけだし');
  assert.equal(rubyReading('駆け出し'), null);
});

test('cleans fields', () => {
  assert.equal(cleanField('<div>食べる</div>[sound:x.mp3]&amp;'), '食べる&');
  assert.deepEqual(splitFurigana('日本語[にほんご]を 勉強[べんきょう]する'), { base: '日本語を勉強する', reading: 'にほんごをべんきょうする' });
});

test('findAudio: word and sentence audio from Kiku-style fields', async () => {
  const { findAudio } = await import('../src/lib/ankiCore.ts');
  const fields = {
    Expression: '処断',
    ExpressionReading: 'しょだん',
    ExpressionAudio: '[sound:word_1.ogg]',
    Sentence: 'その処断について',
    SentenceAudio: '[sound:sent 2.ogg]',
  };
  const m = { word: 'Expression', reading: 'ExpressionReading', meaning: '', sentence: 'Sentence' };
  assert.deepEqual(findAudio(fields, m), { audio: 'word_1.ogg', sentenceAudio: 'sent 2.ogg' });
  // No audio fields: falls back to [sound:] inside the word field.
  assert.deepEqual(findAudio({ Front: '猫[sound:neko.mp3]', Back: 'cat' }, { word: 'Front', reading: '', meaning: 'Back', sentence: '' }), {
    audio: 'neko.mp3',
    sentenceAudio: undefined,
  });
});

test('reduces Yomitan dictionary glossaries to their definitions', async () => {
  const { cleanMeaning } = await import('../src/lib/ankiCore.ts');
  const jitendex =
    '<div style="text-align: left;" class="yomitan-glossary"><ol><li data-dictionary="Jitendex.org [2026-10-03]"><i>(irregular form, Jitendex.org [2026-10-03])</i> <span>' +
    '<ul data-sc-content="sense-groups"><li data-sc-content="sense-group"><span data-sc-content="part-of-speech-info" title="noun">noun</span><span title="suru verb">suru</span>' +
    '<ol><li data-sc-content="sense"><ul data-sc-content="glossary"><li>atonement</li><li>expiation</li></ul></li>' +
    '<li data-sc-content="sense"><span data-sc-content="field-info">Christian</span><ul data-sc-content="glossary"><li>the Atonement (of Jesus Christ)</li></ul></li></ol></li>' +
    '<li data-sc-content="forms"><table><tr><th>贖罪</th><td>しょくざい</td><td>とくざい</td></tr></table></li></ul>' +
    '<div data-sc-content="attribution">JMdict</div></span></li>' +
    '<li data-dictionary="大辞林 第四版"><i>(大辞林 第四版)</i> <span>しょくざい【贖罪】<br>① 善行を積むなどして、犯した罪をつぐなうこと。罪ほろぼし。「―の日々」<br>② キリスト教で、キリストが十字架にかかって人類の罪をあがなったこと。</span></li></ol>' +
    '<style>.yomitan-glossary [data-dictionary="Jitendex.org"] span[title] { cursor: help; }</style></div>';
  assert.equal(
    cleanMeaning(jitendex),
    '① atonement; expiation ② the Atonement (of Jesus Christ) / ① 善行を積むなどして、犯した罪をつぐなうこと。罪ほろぼし。 ② キリスト教で、キリストが十字架にかかって人類の罪をあがなったこと。',
  );
  assert.equal(cleanMeaning('<div>book</div><style>b{}</style>'), 'book');
});

test('keeps only the English definitions from bilingual 大辞林 entries', async () => {
  const { cleanMeaning } = await import('../src/lib/ankiCore.ts');
  const d = 'data-dictionary="daijirin4-gpt-6-luna en-jp"';
  const meta = (label: string) => `<i class="yomitan-glossary-meta">(${label})</i> `;
  const ruby = (r: string) => `<span data-sc-name="ルビG">(${r})</span>`;
  const html =
    `<div class="yomitan-glossary"><ol><li ${d}><div>${meta('daijirin4-gpt-6-luna en-jp')}<div>` +
    `<span data-sc-name="見出部"><span data-sc-name="見出仮名">し</span><span data-sc-name="表記G">【<span data-sc-name="標準表記">使</span>】</span></span>` +
    `<div data-sc-name="解説部"><div data-sc-name="品詞G">（名）スル</div>` +
    `<div data-sc-name="語義G"><span data-sc-name="語義Gnum">①</span><span data-sc-name="語釈">A messenger; an envoy. つかい。使者。</span><div data-sc-name="用例">「<span data-sc-name="見出相当部">━</span>を立てる」</div></div>` +
    `<div data-sc-name="語義G"><span data-sc-name="語義Gnum">②</span><span data-sc-name="補説G">〔<span data-sc-name="補説">①の意から</span>〕</span>` +
    `<span data-sc-name="語釈">An abbreviation for “kebiishi” (検非違使${ruby('けびいし')}). 「検非違使${ruby('けびいし')}」の略。</span></div>` +
    `<div data-sc-name="語義G"><span data-sc-name="語義Gnum">③</span><span data-sc-name="語釈"><span data-sc-name="専門">〘仏〙</span>In Buddhism, worldly passions (煩悩${ruby('ぼんのう')}). They lead people astray. <span data-sc-name="専門">〘仏〙</span>煩悩の異名。</span></div>` +
    `</div></div></div></li>` +
    `<li ${d}><div>${meta('daijirin4-gpt-6-luna en-jp')}<div><span data-sc-name="見出部"><span data-sc-name="漢字見出G">【<span data-sc-name="漢字見出">使</span>】</span><ul data-sc-name="漢字音G"><li data-sc-name="漢字音">シ<img alt="漢" src="x.svg"></li></ul></span>` +
    `<div data-sc-name="解説部"><div data-sc-name="語義G"><span data-sc-name="語義Gnum">①</span><span data-sc-name="語釈">To use; to employ. つかう。</span>` +
    `<div data-sc-name="熟語例G">「<span data-sc-name="熟語">使役</span>・<span data-sc-name="熟語">駆使</span>」</div></div>` +
    `<div data-sc-name="語義G"><span data-sc-name="語義Gnum">②</span><span data-sc-name="語釈">使節の意。</span></div></div></div></div></li>` +
    `<li ${d}><div>${meta('子, daijirin4-gpt-6-luna en-jp')}<div><ul><li><a data-hoshidicts-query="使者">使者</a></li></ul></div></div></li>` +
    `<li ${d}><div>${meta('句, daijirin4-gpt-6-luna en-jp')}<div><a data-hoshidicts-query="使い果たす">使い果たす</a></div></div></li>` +
    `</ol></div><br>使: use, send on a mission`;
  assert.equal(
    cleanMeaning(html),
    '① A messenger; an envoy. ② An abbreviation for “kebiishi” (検非違使). ③ In Buddhism, worldly passions (煩悩). They lead people astray.' +
      ' / ① To use; to employ. ② 使節の意。',
  );
});
