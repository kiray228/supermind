/** «Что повлияло»: метки дня и связь меток и привычек с настроением */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';
import type { Habit, PlannerData, PlannerDay } from '../src/types.ts';

const F = await import('../src/journal/factors.ts');
const { mergeValues } = await import('../src/store/merge.ts');

const day = (x: Partial<PlannerDay> = {}): PlannerDay => ({ journal: '', tasks: [], ...x });
const TODAY = '2026-12-25';
const d = (n: number) => {
  const x = new Date(2026, 11, 25 - n);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
/** дни назад → [настроение, метки] */
const build = (rows: [string, string[]?][], from = 1): PlannerData['days'] => Object.fromEntries(rows.map(([mood, factors], i) => [d(i + from), day({ mood, ...(factors ? { factors } : {}) })]));

describe('метки дня', () => {
  test('включить, выключить; сняли все — остаётся пустой список, чтобы другое устройство их не вернуло', () => {
    let x = F.withFactor(day({ mood: '🙂' }), 'f:sport');
    x = F.withFactor(x, 'Дорога');
    assert.deepEqual(x.factors, ['f:sport', 'Дорога']);
    x = F.withFactor(F.withFactor(x, 'f:sport'), 'Дорога');
    assert.deepEqual(x.factors, []);
    assert.equal(x.mood, '🙂');
  });
  test('своя метка: пробелы и длина; «спорт» — это готовый «Спорт»; код вписать нельзя', () => {
    assert.equal(F.ownFactor('  ранний   подъём '), 'ранний подъём');
    assert.equal(F.ownFactor('спорт'), 'f:sport');
    assert.equal(F.ownFactor('   '), null);
    assert.equal(F.ownFactor('f:zzz'), null);
    assert.equal(F.ownFactor('я'.repeat(80))!.length, F.OWN_MAX);
  });
  test('метка из новой версии не показывается, но и не теряется', () => {
    assert.equal(F.factorOf('f:weather'), null);
    assert.deepEqual(F.withFactor(day({ factors: ['f:weather'] }), 'f:sleep').factors, ['f:weather', 'f:sleep']);
  });
  test('свои метки: частые — первыми, отмеченные сегодня — всегда', () => {
    const days = { [d(3)]: day({ factors: ['кофе', 'дорога'] }), [d(2)]: day({ factors: ['дорога', 'f:work'] }), [d(0)]: day({ factors: ['редкая'] }) };
    assert.deepEqual(F.ownFactors(days, d(0), 2), ['дорога', 'кофе', 'редкая']);
  });
  test('старое устройство без меток их не стирает, снятые — не возвращает', () => {
    const p = (o: Partial<PlannerDay>): PlannerData => ({ habits: [], days: { [TODAY]: day({ mood: '🙂', ...o }) } });
    const kept = mergeValues('planner', p({ factors: ['f:work'] }), p({ journal: 'x' }), { newerIsRemote: true }) as PlannerData | undefined;
    if (kept) assert.deepEqual(kept.days[TODAY].factors, ['f:work']);
  });
});

describe('что влияет на настроение', () => {
  test('ничего не отмечено — и говорить не о чем', () => {
    assert.deepEqual(F.moodLinks({}, [], TODAY), { links: [], need: null });
    assert.deepEqual(F.moodLinks(build(Array(20).fill(['😄'])), [], TODAY), { links: [], need: null });
  });
  test('мало дней — вывода нет, есть «ещё столько-то дней»', () => {
    const r = F.moodLinks(build([['😄', ['f:sport']], ['😄', ['f:sport']], ['😐', []], ['😢', []], ['😄', ['f:sport']]]), [], TODAY);
    assert.equal(r.links.length, 0);
    assert.equal(r.need, 5, '3 дня из 5 с меткой и 2 из 5 без неё');
  });
  test('пять дней с меткой и пять без — видно, что помогает и что мешает', () => {
    const good = Array(6).fill(['😄', ['f:sport']]) as [string, string[]][];
    const bad = Array(6).fill(['😢', ['f:work']]) as [string, string[]][];
    const r = F.moodLinks(build([...good, ...bad]), [], TODAY);
    const sport = r.links.find((l) => l.id === 'f:sport')!;
    assert.deepEqual([sport.withGood, sport.noGood, sport.withDays, sport.noDays], [1, 0, 6, 6]);
    assert.ok(sport.diff > 0);
    assert.ok(r.links.find((l) => l.id === 'f:work')!.diff < 0);
    assert.equal(r.need, 0);
  });
  test('случайный разброс выводом не становится', () => {
    const rows = ['😄', '😐', '🙂', '😢', '🙂', '😐', '😄', '🙂', '😐', '🙂', '😢', '🙂'].map((m, i) => [m, i % 2 ? ['f:work'] : []] as [string, string[]]);
    const r = F.moodLinks(build(rows), [], TODAY);
    assert.deepEqual(r.links, []);
    assert.equal(r.need, 0);
  });
  test('дни до первой метки — не «дни без спорта»', () => {
    const marked = Array(5).fill(['😄', ['f:sport']]) as [string, string[]][];
    const before = Array(30).fill(['😢']) as [string][];
    const r = F.moodLinks(build([...marked, ...before]), [], TODAY);
    assert.deepEqual(r.links, []);
    assert.equal(r.need, 5);
  });
  test('дни старше года и из будущего не считаются', () => {
    const days = { ...build(Array(6).fill(['😄', ['f:sport']]), 400), ...build(Array(6).fill(['😢', []]), 380), [d(-3)]: day({ mood: '😄', factors: ['f:sport'] }) };
    assert.deepEqual(F.moodLinks(days, [], TODAY), { links: [], need: null });
  });
  test('привычки: пропуск и день до создания — не «не сделал»', () => {
    const run: Habit = { id: 'run', name: 'Бег', icon: '🏃', color: '#000', createdAt: new Date(2026, 11, 5).getTime() };
    const days: PlannerData['days'] = {};
    for (let i = 1; i <= 6; i++) days[d(i)] = day({ mood: '😄', habits: ['run'] });
    for (let i = 7; i <= 11; i++) days[d(i)] = day({ mood: '😢', skipped: ['run'] });
    for (let i = 25; i <= 40; i++) days[d(i)] = day({ mood: '😢' });
    assert.deepEqual(F.moodLinks(days, [run], TODAY).links, []);
    for (let i = 12; i <= 17; i++) days[d(i)] = day({ mood: '😢' });
    const [l] = F.moodLinks(days, [run], TODAY).links;
    assert.deepEqual([l.kind, l.id, l.withDays, l.noDays], ['habit', 'run', 6, 6]);
  });
});
