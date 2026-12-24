// Прошлый сеанс: закрыла ли приложение система, куда вернуться, когда включить лёгкий режим
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { judge, KEEP_PLACE, parseKill, parseSession, WEAK_FOR, type SessionRecord } from '../src/store/sessionCore.ts';
import { parseCrash } from '../src/native/crashLogCore.ts';

const NOW = 1_800_000_000_000;
const rec = (p: Partial<SessionRecord> = {}): SessionRecord => ({ start: NOW - 600_000, at: NOW - 5000, on: true, build: 'b1', quick: 0, view: 'today', ...p });

describe('закрыла ли приложение система', () => {
  test('экран был открыт и никто не сообщил о закрытии — да', () => {
    assert.equal(judge(rec(), NOW, 'b1', true).killed, true);
  });
  test('свернули, перезагрузили или закрыли — нет', () => {
    assert.equal(judge(rec({ on: false }), NOW, 'b1', true).killed, false);
  });
  test('на сайте — нет: вкладку закрывают как угодно', () => {
    assert.equal(judge(rec(), NOW, 'b1', false).killed, false);
  });
  test('поставили обновление поверх открытого приложения — нет', () => {
    assert.equal(judge(rec(), NOW, 'b2', true).killed, false);
  });
  test('телефон сел: отметка старая — нет', () => {
    assert.equal(judge(rec({ at: NOW - 6 * 60_000 }), NOW, 'b1', true).killed, false);
  });
  test('первый запуск, мусор и часы, переведённые назад, — нет', () => {
    assert.deepEqual(judge(null, NOW, 'b1', true), { killed: false, quick: 0, place: null, lastView: '' });
    assert.equal(judge(rec({ at: NOW + 3_600_000 }), NOW, 'b1', true).killed, false);
    for (const x of [null, '', '{', 'null', '1', '{}', '{"at":"1","start":2}']) assert.equal(parseSession(x), null);
  });
  test('несколько раз подряд сразу после запуска — считаем; проработало больше минуты — с нуля', () => {
    assert.equal(judge(rec({ start: NOW - 20_000 }), NOW, 'b1', true).quick, 1);
    assert.equal(judge(rec({ start: NOW - 20_000, quick: 1 }), NOW, 'b1', true).quick, 2);
    assert.equal(judge(rec({ start: NOW - 120_000, quick: 3 }), NOW, 'b1', true).quick, 0);
    assert.equal(judge(rec({ start: NOW - 20_000, quick: 1, on: false }), NOW, 'b1', true).quick, 0);
  });
});

describe('куда вернуться', () => {
  test('карта, заметка, цель, окно задачи — вместе со своим разделом', () => {
    assert.deepEqual(judge(rec({ view: 'editor', doc: 'd1' }), NOW, 'b1', true).place, { view: 'editor', doc: 'd1' });
    assert.deepEqual(judge(rec({ view: 'notes', note: 'n1' }), NOW, 'b1', true).place, { view: 'notes', note: 'n1' });
    assert.deepEqual(judge(rec({ view: 'goals', goal: 'g1' }), NOW, 'b1', true).place, { view: 'goals', goal: 'g1' });
    assert.deepEqual(judge(rec({ view: 'today', task: 't1' }), NOW, 'b1', true).place, { view: 'today', task: 't1' });
  });
  test('заметка осталась открытой, а человек уже в другом разделе — её не открываем', () => {
    assert.equal(judge(rec({ view: 'finance', note: 'n1', goal: 'g1' }), NOW, 'b1', true).place, null);
  });
  test('свёрнутое приложение, которое выгрузила система, возвращается на место, но не через день', () => {
    assert.ok(judge(rec({ on: false, view: 'editor', doc: 'd1', at: NOW - 30 * 60_000 }), NOW, 'b1', true).place);
    assert.equal(judge(rec({ on: false, view: 'editor', doc: 'd1', at: NOW - KEEP_PLACE - 1 }), NOW, 'b1', true).place, null);
  });
  test('место само роняет приложение: второй раз подряд туда не возвращаемся', () => {
    const r = judge(rec({ view: 'editor', doc: 'huge', start: NOW - 10_000, quick: 1 }), NOW, 'b1', true);
    assert.equal(r.place, null);
    assert.equal(r.quick, 2);
    assert.equal(r.lastView, 'editor');
  });
  test('в записи чужое — отбрасывается, запись не ломается', () => {
    const r = parseSession(JSON.stringify({ at: 1, start: 1, on: 1, view: 'editor', doc: { a: 1 }, note: 'x'.repeat(200), quick: -3 }))!;
    assert.deepEqual([r.on, r.view, r.doc, r.note, r.quick], [false, 'editor', undefined, undefined, 0]);
  });
});

test('лёгкий режим после закрытия экрана системой держится две недели', () => {
  assert.equal(parseKill(String(NOW - 1000), NOW), true);
  assert.equal(parseKill(String(NOW - WEAK_FOR - 1), NOW), false);
  assert.equal(parseKill(null, NOW), false);
  assert.equal(parseKill('abc', NOW), false);
  assert.equal(parseKill(String(NOW + 86_400_000), NOW), false);
});

test('отчёт с телефона: фон отличается от открытого экрана, подробности о памяти — в стеке', () => {
  const text = 'webview\nXiaomi 2312DRA50I · Android 16 (API 36)\nWebView renderer gone in background crashed=false, priority=2\n\n\n\nreopened 0 in a minute\nmemory free 512 of 3800 MB, low=true';
  const c = parseCrash(text)!;
  assert.equal(c.message, 'Android crash (webview): WebView renderer gone in background crashed=false, priority=2 · Xiaomi 2312DRA50I · Android 16 (API 36)');
  assert.match(c.stack, /memory free 512 of 3800 MB/);
});
