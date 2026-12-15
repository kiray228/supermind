/** Быстрый ввод по-испански и валюты Латинской Америки (испанский интерфейс, с 1.61) */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const { parseTask } = await import('../src/tasks/parse.ts');
const { CURRENCIES, esCurrency, curSymbol } = await import('../src/finance/model.ts');
const { esMoneyWords } = await import('../src/voice/speak.ts');

// вторник, 15 декабря 2026, 9:00
const NOW = new Date(2026, 11, 15, 9);
const p = (s: string) => parseTask(s, NOW);

describe('быстрый ввод по-испански', () => {
  test('пример из подсказки: «Reunión mañana a las 15:00 por 1,5 horas», «Informe vie»', () => {
    const a = p('Reunión mañana a las 15:00 por 1,5 horas');
    assert.equal(a.title, 'Reunión');
    assert.equal(a.date, '2026-12-16');
    assert.equal(a.time, '15:00');
    assert.equal(a.duration, 90);
    const b = p('Informe vie');
    assert.equal(b.title, 'Informe');
    assert.equal(b.date, '2026-12-18');
    // пример из описания в магазинах (store/listing-es.md)
    const c = p('llamar a mamá mañana a las 18:30 #familia');
    assert.equal(c.title, 'llamar a mamá');
    assert.equal(c.date, '2026-12-16');
    assert.equal(c.time, '18:30');
    assert.deepEqual(c.tags, ['familia']);
  });

  test('hoy, mañana, pasado mañana (и с «para»)', () => {
    assert.equal(p('pagar la luz hoy').date, '2026-12-15');
    assert.equal(p('dentista pasado mañana').date, '2026-12-17');
    const c = p('comprar pan para mañana');
    assert.equal(c.date, '2026-12-16');
    assert.equal(c.title, 'comprar pan');
    assert.equal(p('llamar manana').date, '2026-12-16');
  });

  test('«por la mañana» и «esta mañana» — утро, а не завтра', () => {
    const a = p('gimnasio por la mañana');
    assert.equal(a.title, 'gimnasio');
    assert.equal(a.time, '09:00');
    // дата — не из слов (время уже прошло — задача встанет на завтра сама, как и с «18:30»)
    assert.ok(!a.parts.some((x) => x.kind === 'date'));
    const b = p('llamar a mamá mañana en la mañana');
    assert.equal(b.title, 'llamar a mamá');
    assert.equal(b.date, '2026-12-16');
    assert.equal(b.time, '09:00');
    // время уже есть — «por la mañana» остаётся словами, но датой «завтра» не становится
    assert.ok(!p('yoga a las 18:30 y luego por la mañana').parts.some((x) => x.kind === 'date'));
    const c = p('cena esta noche');
    assert.equal(c.date, '2026-12-15');
    assert.equal(c.time, '20:00');
    assert.equal(p('almuerzo al mediodía').time, '12:00');
  });

  test('«a las»: со словом уходит, «de la tarde/noche», голый час днём', () => {
    const a = p('llamar a mamá a las 18:30 #familia');
    assert.equal(a.title, 'llamar a mamá');
    assert.equal(a.time, '18:30');
    assert.deepEqual(a.tags, ['familia']);
    assert.equal(p('cita a las 5 de la tarde').time, '17:00');
    assert.equal(p('fiesta a las 10 de la noche').time, '22:00');
    assert.equal(p('café a las 3').time, '15:00');
    assert.equal(p('correr a las 7').time, '07:00');
    assert.equal(p('pastilla a la 1 de la tarde').time, '13:00');
  });

  test('дни недели и даты с месяцем', () => {
    assert.equal(p('limpiar el sábado').date, '2026-12-19');
    assert.equal(p('reunión para el lunes').date, '2026-12-21');
    assert.equal(p('cita el próximo martes').date, '2026-12-22');
    assert.equal(p('cita el martes').date, '2026-12-15');
    assert.equal(p('cine el viernes que viene').date, '2026-12-18');
    const d = p('pagar renta el 25 de diciembre');
    assert.equal(d.title, 'pagar renta');
    assert.equal(d.date, '2026-12-25');
    assert.equal(p('vacaciones 3 de enero de 2027').date, '2027-01-03');
    // «mar» — море, «los lunes» без «todos» — не дата
    assert.equal(p('ir al mar').date, undefined);
    assert.equal(p('los lunes yoga').date, undefined);
  });

  test('повторы и длительность', () => {
    assert.equal(p('tomar agua cada día').repeat?.freq, 'daily');
    assert.equal(p('leer todos los días').repeat?.freq, 'daily');
    assert.deepEqual(p('correr todos los lunes a las 7').repeat?.weekdays, [1]);
    assert.deepEqual(p('trabajo de lunes a viernes a las 9:30').repeat?.weekdays, [1, 2, 3, 4, 5]);
    assert.equal(p('trabajo de lunes a viernes a las 9:30').time, '09:30');
    assert.equal(p('limpieza cada semana').repeat?.freq, 'weekly');
    assert.equal(p('pagar renta cada mes').repeat?.freq, 'monthly');
    // длительность — только вместе со временем (как «for 2 hours»)
    assert.equal(p('estudio a las 18:00 por una hora y media').duration, 90);
    assert.equal(p('siesta a las 15 por media hora').duration, 30);
    assert.equal(p('reunión hoy a las 11 durante 45 minutos').duration, 45);
    assert.equal(p('estudio por una hora y media').duration, undefined);
  });

  test('русский и английский разбор не изменился', () => {
    const r = p('Позвонить маме завтра в 18:30');
    assert.equal(r.title, 'Позвонить маме');
    assert.equal(r.date, '2026-12-16');
    assert.equal(r.time, '18:30');
    const e = p('Meeting tomorrow at 15:00 for 1.5 hours');
    assert.equal(e.title, 'Meeting');
    assert.equal(e.date, '2026-12-16');
    assert.equal(e.duration, 90);
  });
});

describe('валюты Латинской Америки', () => {
  test('песо, соль, гуарани… есть в списке, символы различимы', () => {
    for (const c of ['MXN', 'ARS', 'COP', 'CLP', 'PEN', 'UYU', 'BOB', 'PYG', 'GTQ', 'CRC', 'DOP']) assert.ok(CURRENCIES.some((x) => x.code === c), c);
    const symbols = CURRENCIES.map((c) => c.symbol);
    assert.equal(new Set(symbols).size, symbols.length, 'символы не повторяются (MXN ≠ USD)');
    assert.equal(curSymbol('MXN'), 'MX$');
  });

  test('основная валюта по стране испанского языка системы', () => {
    assert.equal(esCurrency('es-MX'), 'MXN');
    assert.equal(esCurrency('es_AR'), 'ARS');
    assert.equal(esCurrency('es-CO'), 'COP');
    assert.equal(esCurrency('es-ES'), 'EUR');
    assert.equal(esCurrency('es-US'), 'USD');
    assert.equal(esCurrency('es-419'), 'USD');
    assert.equal(esCurrency('es'), 'USD');
  });

  test('озвучка по-испански: символы — словами', () => {
    assert.equal(esMoneyWords('Gastaste 1 200 MX$ hoy'), 'Gastaste 1 200 pesos hoy');
    assert.equal(esMoneyWords('50 S/ y 3 Q'), '50 soles y 3 quetzales');
    assert.equal(esMoneyWords('10 000 ₲, 5 $U'), '10 000 guaraníes, 5 pesos');
    assert.equal(esMoneyWords('Quinoa y Bs'), 'Quinoa y Bs');
  });
});
