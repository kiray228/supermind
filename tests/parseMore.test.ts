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

test('быстрый ввод: теги на хинди, тайском и арабском целиком (гласные знаки — часть слова)', () => {
  assert.deepEqual(p('hi', 'माँ को फ़ोन करना कल 18:30 बजे #परिवार').tags, ['परिवार']);
  assert.deepEqual(p('th', 'โทรหาแม่ พรุ่งนี้ 18:30 #ครอบครัว').tags, ['ครอบครัว']);
  assert.deepEqual(p('ar', 'الاتصال بأمي غدًا الساعة 18:30 #العائلة').tags, ['العائلة']);
  assert.equal(p('th', 'โทรหาแม่ พรุ่งนี้ 18:30 #ครอบครัว').title, 'โทรหาแม่');
});

test('быстрый ввод: «с … до …», «на час», «на полчаса» на новых языках', () => {
  const RANGE: Partial<Record<MoreCode, string>> = {
    de: 'Meeting morgen von 14 bis 16 Uhr', fr: 'Meeting demain de 14h à 16h', pt: 'Meeting amanhã das 14h às 16h', it: 'Meeting domani dalle 14 alle 16',
    pl: 'Meeting jutro od 14 do 16', uk: 'Meeting завтра з 14 до 16', nl: 'Meeting morgen van 14 tot 16 uur', id: 'Meeting besok jam 14 sampai 16',
    vi: 'Meeting ngày mai từ 14h đến 16h', hi: 'Meeting कल 14 से 16 बजे', ar: 'Meeting غدًا من الساعة 14 إلى 16', zh: '明天下午2点到4点Meeting',
    ja: '明日14時から16時 Meeting', ko: '내일 오후 2시부터 4시까지 Meeting', th: 'Meeting พรุ่งนี้ 14:00 ถึง 16:00', tr: 'Meeting yarın 14:00-16:00',
  };
  for (const [l, s] of Object.entries(RANGE) as [MoreCode, string][]) {
    const x = p(l, s);
    assert.deepEqual([x.title, x.date, x.time, x.duration], ['Meeting', '2026-12-24', '14:00', 120], l);
  }
  const HOUR: Partial<Record<MoreCode, [string, number]>> = {
    de: ['Lesen heute um 15 Uhr für eine Stunde', 60], fr: ['Lesen aujourd’hui à 15h pendant une heure', 60], pt: ['Lesen hoje às 15h por uma hora', 60],
    nl: ['Lesen vandaag om 15 uur voor een half uur', 30], pl: ['Lesen dzisiaj o 15:00 na pół godziny', 30], ar: ['Lesen اليوم الساعة 15 لمدة ساعة', 60],
    zh: ['今天15点持续1小时Lesen', 60], ja: ['今日15時 1時間半 Lesen', 90], ko: ['오늘 15시 1시간 반 동안 Lesen', 90],
  };
  for (const [l, [s, d]] of Object.entries(HOUR) as [MoreCode, [string, number]][]) {
    const x = p(l, s);
    assert.deepEqual([x.title, x.date, x.time, x.duration], ['Lesen', '2026-12-23', '15:00', d], l);
  }
  assert.equal(p('ja', '会議 明日18時30分').time, '18:30');
});

test('быстрый ввод: несколько дней недели, каждое утро, следующая неделя', () => {
  assert.deepEqual([p('zh', '每周一三五跑步').title, p('zh', '每周一三五跑步').repeat?.weekdays], ['跑步', [1, 3, 5]]);
  assert.deepEqual([p('ko', '매주 월·수·금 운동').title, p('ko', '매주 월·수·금 운동').repeat?.weekdays], ['운동', [1, 3, 5]]);
  assert.deepEqual([p('ja', '毎週月水金 ジム').title, p('ja', '毎週月水金 ジム').repeat?.weekdays], ['ジム', [1, 3, 5]]);
  const run = p('ja', '毎朝7時 ランニング');
  assert.deepEqual([run.title, run.time, run.repeat?.freq], ['ランニング', '07:00', 'daily']);
  assert.deepEqual([p('zh', '每晚9点看书').title, p('zh', '每晚9点看书').time], ['看书', '21:00']);
  assert.equal(p('ja', '毎週日記を書く').title, '日記を書く');
  assert.equal(p('zh', '下周三交作业').date, '2026-12-30');
  assert.equal(p('zh', '周五交作业').date, '2026-12-25');
  assert.equal(p('ja', '来週の月曜日 出張').date, '2026-12-28');
  assert.deepEqual([p('pt', 'Dentista sexta às 15h').title, p('pt', 'Dentista sexta às 15h').date], ['Dentista', '2026-12-25']);
});

test('быстрый ввод: утро и вечер, каждый день на арабском', () => {
  const EVE: Partial<Record<MoreCode, string>> = { hi: 'Meeting कल शाम 7 बजे', vi: 'Meeting ngày mai lúc 7h tối', id: 'Meeting besok jam 7 malam', tr: "Meeting yarın akşam 7'de", ar: 'Meeting غدًا الساعة 7 مساءً', zh: '明天晚上7点Meeting', ko: '내일 저녁 7시 Meeting', ja: '明日の夜7時 Meeting' };
  for (const [l, s] of Object.entries(EVE) as [MoreCode, string][]) assert.deepEqual([p(l, s).time, p(l, s).date], ['19:00', '2026-12-24'], l);
  for (const l of ['hi', 'vi', 'id', 'tr', 'ar', 'zh', 'ko'] as MoreCode[]) assert.equal(p(l, EVE[l]!).title, 'Meeting', l);
  const run = p('ar', 'تمرين كل يوم الساعة 7 صباحًا');
  assert.deepEqual([run.title, run.time, run.repeat?.freq], ['تمرين', '07:00', 'daily']);
  assert.deepEqual([p('ar', 'تمرين كل يوم إثنين').title, p('ar', 'تمرين كل يوم إثنين').repeat?.weekdays], ['تمرين', [1]]);
});

test('быстрый ввод: дата с месяцем, «через 3 дня», каждый месяц и год, будни, два дня недели', () => {
  const T: Record<MoreCode, [date: string, inDays: string, monthly: string, md: string, two: string]> = {
    de: ['X am 25. Januar', 'X in 3 Tagen', 'X jeden Monat', 'X am 5. jeden Monats', 'X jeden Dienstag und Donnerstag'],
    fr: ['X le 25 janvier', 'X dans 3 jours', 'X tous les mois', 'X tous les 5 du mois', 'X tous les mardis et jeudis'],
    pt: ['X dia 25 de janeiro', 'X em 3 dias', 'X todo mês', 'X todo dia 5', 'X toda terça e quinta'],
    it: ['X il 25 gennaio', 'X tra 3 giorni', 'X ogni mese', 'X ogni 5 del mese', 'X ogni martedì e giovedì'],
    tr: ["X 25 Ocak'ta", 'X 3 gün sonra', 'X her ay', "X her ayın 5'inde", 'X her salı ve perşembe'],
    pl: ['X 25 stycznia', 'X za 3 dni', 'X co miesiąc', 'X każdego 5 dnia miesiąca', 'X w każdy wtorek i czwartek'],
    uk: ['X 25 січня', 'X через 3 дні', 'X щомісяця', 'X щомісяця 5 числа', 'X щовівторка і щочетверга'],
    nl: ['X op 25 januari', 'X over 3 dagen', 'X elke maand', 'X elke 5e van de maand', 'X elke dinsdag en donderdag'],
    id: ['X tanggal 25 Januari', 'X 3 hari lagi', 'X setiap bulan', 'X setiap tanggal 5', 'X setiap Selasa dan Kamis'],
    vi: ['X ngày 25 tháng 1', 'X 3 ngày nữa', 'X hàng tháng', 'X ngày 5 hàng tháng', 'X mỗi thứ ba và thứ năm'],
    hi: ['X 25 जनवरी', 'X 3 दिन बाद', 'X हर महीने', 'X हर महीने की 5 तारीख को', 'X हर मंगलवार और गुरुवार'],
    ar: ['X يوم 25 يناير', 'X بعد 3 أيام', 'X كل شهر', 'X يوم 5 من كل شهر', 'X كل ثلاثاء وخميس'],
    zh: ['1月25日X', '3天后X', '每月X', '每月5号X', '每周二、四X'],
    ja: ['1月25日 X', '3日後 X', '毎月 X', '毎月5日 X', '毎週火・木曜日 X'],
    ko: ['1월 25일 X', '3일 후 X', '매월 X', '매월 5일 X', '매주 화·목 X'],
    th: ['X วันที่ 25 มกราคม', 'X อีก 3 วัน', 'X ทุกเดือน', 'X ทุกวันที่ 5', 'X ทุกวันอังคารและพฤหัส'],
  };
  for (const [l, [a, b, c, d, e]] of Object.entries(T) as [MoreCode, (typeof T)[MoreCode]][]) {
    assert.deepEqual([p(l, a).title, p(l, a).date], ['X', '2027-01-25'], `${l}: ${a}`);
    assert.deepEqual([p(l, b).title, p(l, b).date], ['X', '2026-12-26'], `${l}: ${b}`);
    assert.deepEqual([p(l, c).title, p(l, c).repeat?.freq], ['X', 'monthly'], `${l}: ${c}`);
    assert.deepEqual([p(l, d).title, p(l, d).repeat?.freq, p(l, d).date], ['X', 'monthly', '2027-01-05'], `${l}: ${d}`);
    assert.deepEqual([p(l, e).title, p(l, e).repeat?.weekdays], ['X', [2, 4]], `${l}: ${e}`);
  }
  assert.deepEqual(p('tr', 'X hafta içi her gün').repeat?.weekdays, [1, 2, 3, 4, 5]);
  assert.equal(p('tr', 'X haftaya salı').date, '2026-12-29');
  assert.deepEqual(p('id', 'telepon Ibu setiap Minggu jam 19.00').repeat?.weekdays, [0]);
  assert.equal(p('de', 'X bis 3. März 2028').date, '2028-03-03');
  assert.equal(p('zh', '2027年3月8日X').date, '2027-03-08');
});

test('быстрый ввод: находки переводчиков', () => {
  const at = (l: MoreCode, x: string) => [p(l, x).title, p(l, x).date, p(l, x).time];
  // «mua hàng ngày mai» — «купить товар завтра», «ngân hàng» — банк
  assert.deepEqual([p('vi', 'Mua hàng ngày mai').title, p('vi', 'Mua hàng ngày mai').repeat], ['Mua hàng', undefined]);
  assert.deepEqual(at('vi', 'Gọi ngân hàng ngày mai lúc 9 giờ'), ['Gọi ngân hàng', '2026-12-24', '09:00']);
  assert.deepEqual(at('vi', 'Họp lúc 7 giờ tối mai'), ['Họp', '2026-12-24', '19:00']);
  assert.deepEqual(at('vi', 'Họp ngày 25/12'), ['Họp', '2026-12-25', undefined]);
  assert.deepEqual(at('th', 'X พรุ่งนี้ บ่าย 3 โมง'), ['X', '2026-12-24', '15:00']);
  assert.deepEqual(at('th', 'X พรุ่งนี้ 5 โมงเย็น'), ['X', '2026-12-24', '17:00']);
  assert.deepEqual(at('th', 'X พรุ่งนี้ 2 ทุ่ม'), ['X', '2026-12-24', '20:00']);
  assert.deepEqual(p('th', 'X ทุกจันทร์').repeat?.weekdays, [1]);
  assert.deepEqual(at('de', 'X morgen um halb 9'), ['X', '2026-12-24', '08:30']);
  assert.deepEqual(at('de', 'X morgen um 7 Uhr abends'), ['X', '2026-12-24', '19:00']);
  assert.deepEqual(p('de', 'X montags').repeat?.weekdays, [1]);
  assert.deepEqual(at('nl', 'X morgen om half 9'), ['X', '2026-12-24', '08:30']);
  assert.deepEqual(at('nl', 'Call mom tomorrow at 18:30'), ['Call mom', '2026-12-24', '18:30']);
  assert.deepEqual(at('fr', 'X demain à 7h du soir'), ['X', '2026-12-24', '19:00']);
  assert.deepEqual(at('it', 'X domani alle 7 di sera'), ['X', '2026-12-24', '19:00']);
  assert.deepEqual(at('pl', 'Urodziny 15 stycznia o 10'), ['Urodziny', '2027-01-15', '10:00']);
  assert.deepEqual(at('pl', 'X za tydzień'), ['X', '2026-12-30', undefined]);
  assert.deepEqual(p('pl', 'X w poniedziałki').repeat?.weekdays, [1]);
  assert.equal(p('pl', 'X jutro o 15:00 przez godzinę').duration, 60);
  assert.deepEqual(at('uk', 'X завтра о 7 вечора'), ['X', '2026-12-24', '19:00']);
});
