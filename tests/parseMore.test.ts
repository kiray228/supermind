// Быстрый ввод на языках из i18n/more.ts: день, время, повтор и чистое название
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';
import type { MoreCode } from '../src/i18n/more.ts';
const { parseTask } = await import('../src/tasks/parse.ts');

// среда, 23 декабря 2026, 10:00
const NOW = new Date(2026, 11, 23, 10, 0);
const p = (lang: MoreCode, s: string) => parseTask(s, NOW, { lang });
const SAMPLES: Record<MoreCode, { tomorrow: string; every: string; on: string; title: string }> = {
  de: { tomorrow: 'Brot kaufen morgen um 18:30', every: 'Brot kaufen jeden Freitag', on: 'Brot kaufen am Montag um 9 Uhr', title: 'Brot kaufen' },
  fr: { tomorrow: 'Acheter du pain demain à 18h30', every: 'Acheter du pain tous les vendredis', on: 'Acheter du pain lundi à 9h', title: 'Acheter du pain' },
  pt: { tomorrow: 'Comprar pão amanhã às 18:30', every: 'Comprar pão toda sexta-feira', on: 'Comprar pão na segunda às 9h', title: 'Comprar pão' },
  it: { tomorrow: 'Comprare il pane domani alle 18:30', every: 'Comprare il pane ogni venerdì', on: 'Comprare il pane lunedì alle 9', title: 'Comprare il pane' },
  tr: { tomorrow: 'Ekmek al yarın 18:30', every: 'Ekmek al her cuma', on: 'Ekmek al pazartesi saat 9', title: 'Ekmek al' },
  pl: { tomorrow: 'Kupić chleb jutro o 18:30', every: 'Kupić chleb w każdy piątek', on: 'Kupić chleb w poniedziałek o 9', title: 'Kupić chleb' },
  uk: { tomorrow: 'Купити хліб завтра о 18:30', every: 'Купити хліб щоп’ятниці', on: 'Купити хліб у понеділок о 9', title: 'Купити хліб' },
  nl: { tomorrow: 'Brood kopen morgen om 18:30', every: 'Brood kopen elke vrijdag', on: 'Brood kopen op maandag om 9 uur', title: 'Brood kopen' },
  id: { tomorrow: 'Beli roti besok jam 18.30', every: 'Beli roti setiap Jumat', on: 'Beli roti hari Senin jam 9', title: 'Beli roti' },
  vi: { tomorrow: 'Mua bánh mì ngày mai lúc 18:30', every: 'Mua bánh mì mỗi thứ sáu', on: 'Mua bánh mì thứ hai lúc 9 giờ', title: 'Mua bánh mì' },
  hi: { tomorrow: 'ब्रेड खरीदना कल 18:30 बजे', every: 'ब्रेड खरीदना हर शुक्रवार', on: 'ब्रेड खरीदना सोमवार को 9 बजे', title: 'ब्रेड खरीदना' },
  ar: { tomorrow: 'شراء الخبز غدًا الساعة 18:30', every: 'شراء الخبز كل يوم جمعة', on: 'شراء الخبز يوم الاثنين الساعة 9', title: 'شراء الخبز' },
  zh: { tomorrow: '明天下午6点半买面包', every: '每周五买面包', on: '周一9点买面包', title: '买面包' },
  ja: { tomorrow: '明日18:30に パンを買う', every: '毎週金曜日 パンを買う', on: '月曜日 9時に パンを買う', title: 'パンを買う' },
  ko: { tomorrow: '내일 오후 6시 30분에 빵 사기', every: '매주 금요일 빵 사기', on: '월요일 9시에 빵 사기', title: '빵 사기' },
  th: { tomorrow: 'ซื้อขนมปัง พรุ่งนี้ 18:30', every: 'ซื้อขนมปัง ทุกวันศุกร์', on: 'ซื้อขนมปัง วันจันทร์ เวลา 09:00', title: 'ซื้อขนมปัง' },
};

for (const [lang, s] of Object.entries(SAMPLES) as [MoreCode, (typeof SAMPLES)[MoreCode]][]) {
  test(`быстрый ввод: ${lang}`, () => {
    const a = p(lang, s.tomorrow);
    assert.deepEqual([a.title, a.date, a.time], [s.title, '2026-12-24', '18:30'], 'завтра в 18:30');
    const b = p(lang, s.every);
    assert.deepEqual([b.title, b.repeat?.freq, b.repeat?.weekdays], [s.title, 'weekly', [5]], 'каждую пятницу');
    const c = p(lang, s.on);
    assert.deepEqual([c.title, c.date, c.time], [s.title, '2026-12-28', '09:00'], 'в понедельник в 9');
  });
}

test('быстрый ввод: обычные слова остаются в названии', () => {
  assert.equal(p('de', 'Guten Morgen Karte').date, undefined);
  assert.equal(p('de', 'Bericht um 3 Seiten kürzen').time, undefined);
  assert.equal(p('pt', 'Ler a segunda parte').date, undefined);
  assert.equal(p('pl', 'Książka o 3 świnkach').time, undefined);
  // без языка интерфейса чужие слова не действуют
  assert.equal(parseTask('Brot kaufen morgen', NOW).date, undefined);
  assert.equal(p('de', 'Besprechung morgen um 15 Uhr für 1,5 Stunden').duration, 90);
  assert.equal(p('ja', '会議 明日15時 2時間').duration, 120);
  assert.equal(p('id', 'Lari setiap minggu').repeat?.freq, 'weekly');
  assert.deepEqual(p('id', 'Lari setiap hari Minggu').repeat?.weekdays, [0]);
});
