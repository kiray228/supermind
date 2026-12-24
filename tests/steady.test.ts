// База на iPhone оборвала связь: повторить один раз; переводчик страниц поменял узлы: React не падает; набранный текст
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';
import { steady } from '../src/store/steady.ts';
import { installDomGuard } from '../src/ui/domGuard.ts';

const fail = (name: string) => Object.assign(new Error('x'), { name });

describe('сбой связи с базой', () => {
  test('UnknownError из Safari: новое соединение и второй раз', async () => {
    let n = 0;
    let conn = 0;
    const r = await steady(async () => { if (!n++) throw fail('UnknownError'); return 'ok'; }, () => void conn++, 0);
    assert.deepEqual([r, n, conn], ['ok', 2, 1]);
  });
  test('не помогло — ошибка видна, без бесконечных попыток', async () => {
    let n = 0;
    await assert.rejects(steady(async () => { n++; throw fail('InvalidStateError'); }, () => {}, 0), { name: 'InvalidStateError' });
    assert.equal(n, 2);
  });
  test('нет места — не повторяем', async () => {
    let n = 0;
    await assert.rejects(steady(async () => { n++; throw fail('QuotaExceededError'); }, () => {}, 0), { name: 'QuotaExceededError' });
    assert.equal(n, 1);
  });
});

/** Самое простое дерево с настоящими правилами DOM: чужой узел — ошибка */
class N {
  parentNode: N | null = null;
  kids: N[] = [];
  name: string;
  constructor(name: string) {
    this.name = name;
  }
  contains(x: N): boolean {
    return x === this || this.kids.some((k) => k.contains(x));
  }
  removeChild(c: N) {
    const i = this.kids.indexOf(c);
    if (i < 0) throw fail('NotFoundError');
    this.kids.splice(i, 1);
    c.parentNode = null;
    return c;
  }
  insertBefore(c: N, ref: N | null) {
    const i = ref ? this.kids.indexOf(ref) : this.kids.length;
    if (i < 0) throw fail('NotFoundError');
    c.parentNode?.removeChild(c);
    this.kids.splice(i, 0, c);
    c.parentNode = this;
    return c;
  }
}

test('узел React уехал в обёртку переводчика: убрать и вставить можно (отчёт 39)', () => {
  const tree = () => {
    const p = new N('p'), a = new N('a'), b = new N('b'), font = new N('font');
    p.insertBefore(a, null);
    p.insertBefore(font, null);
    font.insertBefore(b, null);
    return { p, a, b, font };
  };
  // без защиты — ошибка из отчёта
  assert.throws(() => { const { p, b } = tree(); p.removeChild(b); }, { name: 'NotFoundError' });
  assert.throws(() => { const { p, b } = tree(); p.insertBefore(new N('x'), b); }, { name: 'NotFoundError' });

  installDomGuard(N.prototype as unknown as Node);
  const { p, a, b, font } = tree();
  const x = new N('x');
  p.insertBefore(x, b);
  assert.deepEqual(p.kids.map((k) => k.name), ['a', 'x', 'font']);
  p.removeChild(b);
  assert.deepEqual(font.kids, []);
  // узла нет совсем
  p.removeChild(new N('lost'));
  p.insertBefore(new N('y'), new N('gone'));
  assert.deepEqual(p.kids.map((k) => k.name), ['a', 'x', 'font', 'y']);
  // обычная работа не изменилась
  p.removeChild(a);
  assert.deepEqual(p.kids.map((k) => k.name), ['x', 'font', 'y']);
});

test('набранный текст: свежий возвращается, старый и мусор — нет', async () => {
  const { fieldKey, parseTyped } = await import('../src/ui/typed.ts');
  const now = 1_800_000_000_000;
  const raw = (at: number, f: unknown) => JSON.stringify({ at, f });
  assert.deepEqual(parseTyped(raw(now - 1000, { 'goals|Название': 'Выучить казахский', 'goals|Зачем': 'да' }), now), { 'goals|Название': 'Выучить казахский' });
  assert.deepEqual(parseTyped(raw(now - 2 * 3_600_000, { a: 'длинный текст' }), now), {});
  for (const x of [null, '', '{', '[]', raw(now, null), raw(now, { a: 5 })]) assert.deepEqual(parseTyped(x, now), {});
  assert.equal(fieldKey('goals', '  Название '), 'goals|Название');
  assert.equal(fieldKey('goals', ''), '');
});
