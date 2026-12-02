/** Действия из виджетов: ничего не теряется, не удваивается и не попадает другому человеку */
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';
import type { Inbox, InboxDeps, Owner } from '../src/native/widgetInbox.ts';
import type { PendingAction } from '../src/native/widget.ts';

(globalThis as Record<string, unknown>).window ??= Object.assign(new EventTarget(), { location: { search: '' } });

const kv = await import('../src/store/kv.ts');
const tasks = await import('../src/tasks/store.ts');
const finance = await import('../src/finance/store.ts');
const fm = await import('../src/finance/model.ts');
const core = await import('../src/native/widgetCore.ts');
const ib = await import('../src/native/widgetInbox.ts');
const { inboxDeps } = await import('../src/native/widgetApply.ts');
const { readOwner } = await import('../src/native/widgetOwner.ts');
const { todayYmd, addDaysYmd } = await import('../src/utils/mapTasks.ts');
const { useApp } = await import('../src/store/appStore.ts');

const today = todayYmd();
const day = (n: number) => addDaysYmd(today, n);
const A = ib.widgetOwner({ user: { id: 'user-a' } }, { userId: 'user-a', lastSync: 1 }, false);
const B = ib.widgetOwner({ user: { id: 'user-b' } }, { userId: 'user-b', lastSync: 1 }, false);

let n = 0;
const uid = () => `AAAA-0000-${++n}`;
const added = (title: string, date?: string, u = uid()) => ({ type: 'add_task' as const, src: 'widget' as const, uid: u, at: Date.now(), title, ...(date ? { date } : {}) });
const spent = (over: Record<string, unknown> = {}) => ({ type: 'add_tx' as const, uid: uid(), at: Date.now(), amount: 4500, categoryId: 'c-food', accountId: 'a-card', date: today, time: '10:15', ...over });

/** Новый запуск приложения: журнал читается из базы, в памяти этого запуска ничего нет */
function launch(over: Partial<InboxDeps> = {}) {
  const box = ib.createInbox({ ...inboxDeps(async () => {}), owner: async () => A, ...over });
  return {
    box,
    async deliver(...actions: PendingAction[]) {
      await box.open();
      const direct = await box.take(actions);
      return { direct, ...(await box.run()) };
    },
  };
}
const journal = async () => ib.normalizeInbox(await kv.get(ib.INBOX_KEY));
const onDisk = async (id: string) => (await kv.get<{ tasks: { id: string }[] }>('tasks'))?.tasks.filter((x) => x.id === id).length;
const txs = (id: string) => finance.financeData()!.transactions.filter((x) => x.id === id);

before(async () => {
  await tasks.ensureTasks();
  await finance.ensureFinance();
});

describe('доставка', () => {
  test('задача и трата: свой id, название буквально, дата и время — из виджета; журнал пуст', async () => {
    const a = added('Купить хлеб завтра в 9', day(-1));
    const x = spent({ date: day(-1), time: '23:58' });
    const r = await launch().deliver(a, x);
    assert.equal(r.done.length, 2);
    const t = tasks.getTask('w-' + a.uid)!;
    assert.equal(t.title, 'Купить хлеб завтра в 9');
    assert.equal(t.date, day(-1));
    assert.equal(t.time, undefined);
    assert.equal(await onDisk(t.id), 1, 'сохранено до конца');
    const tx = txs('w-' + x.uid)[0];
    assert.deepEqual([tx.type, tx.amount, tx.accountId, tx.categoryId, tx.date, tx.time], ['expense', 4500, 'a-card', 'c-food', day(-1), '23:58']);
    assert.equal((await journal()).items.length, 0);
    assert.equal(kv.isSynced(ib.INBOX_KEY), false, 'журнал только на этом устройстве');
  });

  test('повторная доставка — в том же и в новом запуске, и без памяти о выполненных', async () => {
    const a = added('Один раз');
    const x = spent();
    const app = launch();
    await app.deliver(a, x, a, x);
    await app.deliver(a, x);
    await launch().deliver(a, x);
    await kv.del(ib.INBOX_KEY);
    await launch().deliver(a, x);
    assert.equal(tasks.tasksData()!.tasks.filter((t) => t.id === 'w-' + a.uid).length, 1);
    assert.equal(txs('w-' + x.uid).length, 1);
  });

  test('запись удалили в приложении (в корзину, навсегда, операция) — повтор её не вернёт', async () => {
    const a = added('В корзину');
    const b = added('Навсегда');
    const x = spent();
    await launch().deliver(a, b, x);
    tasks.trashTask('w-' + a.uid);
    tasks.purgeTask('w-' + b.uid);
    finance.deleteTransaction('w-' + x.uid, false);
    await Promise.all([tasks.flushTasks(), finance.flushFinance()]);
    await Promise.all([tasks.reloadTasks(), finance.reloadFinance()]);
    await kv.del(ib.INBOX_KEY);
    await launch().deliver(a, b, x, { type: 'complete', id: 'w-' + a.uid, uid: uid() });
    assert.ok(tasks.getTask('w-' + a.uid)!.deleted);
    assert.equal(tasks.getTask('w-' + a.uid)!.done, false);
    assert.equal(tasks.getTask('w-' + b.uid), undefined);
    assert.equal(txs('w-' + x.uid).length, 0);
  });

  test('приложение убили между получением и сохранением — применится при следующем запуске', async () => {
    const a = added('Не потерять', today);
    const x = spent();
    const killed = launch().box;
    await killed.open();
    const direct = await killed.take([a, { type: 'complete', id: 'w-' + a.uid, date: today, uid: uid() }, x, { type: 'open_view', view: 'tasks' }, { type: 'focus', action: 'start' }]);
    assert.deepEqual(direct.map((d) => d.type), ['open_view', 'focus']);
    assert.equal((await journal()).items.length, 3, 'переходов и таймера в журнале нет');
    const r = await launch().deliver();
    assert.deepEqual(r.direct, [], 'переходы второй раз не выполняются');
    assert.equal(r.done.length, 3);
    assert.equal(tasks.getTask('w-' + a.uid)!.done, true);
    assert.equal(txs('w-' + x.uid).length, 1);
    assert.equal((await journal()).items.length, 0);
  });

  test('не удалось сохранить: остаётся в журнале, второй раз не применяется, потом уходит', async () => {
    const s = tasks.addTask({ title: 'Серия для сбоя', date: today, repeat: { freq: 'daily', interval: 1 } })!;
    let bad = true;
    const base = inboxDeps(async () => {});
    const app = launch({ save: async (d) => (bad ? ['complete', 'add_task'] : base.save(d)) });
    const a = added('После сбоя');
    // без date: день повтора запоминается в журнале до применения
    const r = await app.deliver(a, { type: 'complete', id: s.id, uid: uid() });
    assert.equal(r.failed.length, 2);
    assert.equal(r.done.length, 0);
    assert.equal(tasks.getTask(s.id)!.date, day(1));
    const left = (await journal()).items;
    assert.equal(left.length, 2);
    assert.equal((left[1].a as { date?: string }).date, today);
    // другой запуск применяет то же самое — следующий повтор не отмечен
    await launch({ save: async () => ['complete', 'add_task'] }).deliver();
    assert.equal(tasks.getTask(s.id)!.date, day(1));
    bad = false;
    assert.equal((await app.deliver()).done.length, 2);
    assert.equal(tasks.getTask(s.id)!.date, day(1));
    assert.equal(tasks.tasksData()!.tasks.filter((t) => t.id === 'w-' + a.uid).length, 1);
    assert.equal((await journal()).items.length, 0);
  });

  for (const keys of [['tasks', 'finance'], ['tasks', 'finance', 'sync:widget-inbox']])
    test(`запись в базу сорвалась, потом приложение открыли снова: ничего не пропало (${keys.length})`, async () => {
      const a = tasks.addTask({ title: 'Отметить в виджете', date: today })!;
      const b = tasks.addTask({ title: 'Было', date: today })!;
      assert.ok((await tasks.saveTasksNow()) && (await finance.saveFinanceNow()));
      const app = launch();
      const x = spent();
      const put = IDBObjectStore.prototype.put;
      // как при нехватке места: запись начата, но база её отменяет
      IDBObjectStore.prototype.put = function (this: IDBObjectStore, v: unknown, k?: IDBValidKey) {
        const r = put.call(this, v, k);
        if (keys.includes(k as string)) this.transaction.abort();
        return r;
      };
      let mine: { id: string } | null | undefined;
      try {
        assert.equal((await app.deliver({ type: 'complete', id: a.id, date: today, uid: uid(), at: Date.now() }, x)).failed.length, 2);
        tasks.updateTask(b.id, { title: 'Стало' });
        mine = finance.addTransaction({ type: 'expense', amount: 777, accountId: 'a-card', date: today }, { silent: true });
        await Promise.all([tasks.flushTasks(), finance.flushFinance()]);
        // база ещё не работает: память не затирается старыми данными
        await app.deliver();
        assert.deepEqual([tasks.getTask(a.id)!.done, tasks.getTask(b.id)!.title], [true, 'Стало']);
      } finally {
        IDBObjectStore.prototype.put = put;
      }
      await app.deliver();
      await Promise.all([tasks.reloadTasks(), finance.reloadFinance()]);
      assert.deepEqual([tasks.getTask(a.id)!.done, tasks.getTask(b.id)!.title], [true, 'Стало']);
      assert.equal(txs('w-' + x.uid).length, 1);
      assert.ok(mine && txs(mine.id).length === 1, 'трата, записанная в приложении, на месте');
      assert.equal((await journal()).items.length, 0);
    });

  test('ошибка записи в базу видна: saveTasksNow и saveFinanceNow — false, затем сохраняют то же самое', async () => {
    const put = IDBObjectStore.prototype.put;
    tasks.addTask({ id: 'disk-fail', title: 'Диск полон' });
    finance.addTransaction({ type: 'expense', amount: 1, accountId: 'a-card', date: today }, { id: 'disk-fail-tx', silent: true });
    IDBObjectStore.prototype.put = () => {
      throw new Error('QuotaExceeded');
    };
    try {
      assert.equal(await tasks.saveTasksNow(), false);
      assert.equal(await finance.saveFinanceNow(), false);
    } finally {
      IDBObjectStore.prototype.put = put;
    }
    assert.equal(await onDisk('disk-fail'), 0);
    assert.equal(await tasks.saveTasksNow(), true);
    assert.equal(await finance.saveFinanceNow(), true);
    assert.equal(await onDisk('disk-fail'), 1);
    finance.deleteTransaction('disk-fail-tx', false);
  });

  test('журнал не записался — действия всё равно применяются', async () => {
    const a = added('Без журнала');
    await launch({ store: async () => Promise.reject(new Error('full')) }).deliver(a);
    assert.equal(await onDisk('w-' + a.uid), 1);
  });

  test('ошибка в одном действии не мешает остальным; отметка и перенос несозданной задачи ждут её', async () => {
    const base = inboxDeps(async () => {});
    const a = added('Сломалась', day(-2));
    const b = added('Обычная', today);
    const x = spent();
    let broken = true;
    const app = launch({
      apply: async (e) => {
        if (broken && e.uid === a.uid) throw new Error('boom');
        return base.apply(e);
      },
    });
    const r = await app.deliver(a, b, { type: 'move_overdue', ids: ['w-' + a.uid], to: today, uid: uid() }, { type: 'complete', id: 'w-' + a.uid, date: today, uid: uid() }, x, { type: 'complete', id: 'w-' + b.uid, date: today, uid: uid() });
    assert.equal(r.done.length, 3);
    assert.equal(r.failed.length, 3);
    assert.ok(tasks.getTask('w-' + b.uid)!.done);
    assert.equal(txs('w-' + x.uid).length, 1);
    broken = false;
    assert.equal((await app.deliver()).done.length, 3);
    const t = tasks.getTask('w-' + a.uid)!;
    assert.deepEqual([t.date, t.done], [today, true]);
  });

  test('испорченные действия и журнал ничего не ломают', async () => {
    assert.deepEqual(ib.normalizeInbox('x'), { v: 1, items: [], seen: [] });
    assert.equal(ib.normalizeInbox({ items: [null, { k: 'a' }, { k: 'open:1', uid: '1', own: 'a', a: { type: 'search' } }] }).items.length, 0);
    const before = tasks.tasksData()!.tasks.length;
    const r = await launch().deliver(null as never, {} as never, added('   '), { type: 'move_overdue', ids: 'x', to: 'завтра', uid: uid() } as never, { type: 'habit', id: 'нет', date: today, n: 1 });
    assert.equal(r.failed.length, 0);
    assert.equal(tasks.tasksData()!.tasks.length, before);
    assert.equal((await journal()).items.length, 0);
  });

  test('Siri (без src) — дата из текста, как раньше; заметка сохраняется целиком и не удваивается', async () => {
    const s = { type: 'add_task' as const, title: 'позвонить маме завтра в 18:30', uid: uid() };
    const note = { type: 'add_note' as const, text: 'Идея\nПодробный текст', uid: uid() };
    await launch().deliver(s, note);
    await kv.del(ib.INBOX_KEY);
    await launch().deliver(s, note);
    const t = tasks.tasksData()!.tasks.filter((x) => x.id === 'w-' + s.uid);
    assert.equal(t.length, 1);
    assert.deepEqual([t[0].date, t[0].time], [day(1), '18:30']);
    const notes = await import('../src/notes/store.ts');
    assert.equal(notes.useNotes.getState().data!.notes.filter((x) => x.id === 'w-' + note.uid).length, 1);
    assert.match(JSON.stringify(await kv.get('note:w-' + note.uid)), /Подробный текст/);
  });

  test('«Поделиться»: окно открывается один раз, после сбоя — при следующем запуске', async () => {
    const shown: string[] = [];
    const deps = { ...inboxDeps(async (s) => void shown.push(s.text ?? '')), owner: async () => A };
    const killed = ib.createInbox(deps);
    await killed.open();
    await killed.take([{ type: 'share', text: 'ссылка' }]);
    const next = ib.createInbox(deps);
    await next.open();
    await next.run();
    await next.run();
    assert.deepEqual(shown, ['ссылка']);
  });
});

describe('трата', () => {
  const entry = (over: Record<string, unknown> = {}, cur = 'KZT') => ({ k: 'k', uid: 'u', own: 'o', cur, a: spent(over) });

  test('сумма: конечная, больше 0, не больше 1e12, округлена до знаков валюты', () => {
    const d = fm.emptyFinance();
    for (const amount of [0, -5, NaN, Infinity, 1e12 + 1, 0.4, '100']) assert.equal(ib.widgetTx(d, entry({ amount })), null, String(amount));
    assert.equal((ib.widgetTx(d, entry({ amount: 10.6 })) as { amount: number }).amount, 11);
    assert.equal((ib.widgetTx(d, entry({ amount: 1e12 })) as { amount: number }).amount, 1e12);
    d.accounts[0].currency = 'USD';
    assert.equal((ib.widgetTx(d, entry({ amount: 10.456 }, 'USD')) as { amount: number }).amount, 10.46);
  });

  test('счёт исчез, в архиве или в другой валюте — первый подходящий; категория исчезла или доходная — без неё', () => {
    const d = fm.emptyFinance();
    const acc = (over = {}) => (ib.widgetTx(d, entry(over)) as { accountId: string }).accountId;
    assert.equal(acc(), 'a-card');
    assert.equal(acc({ accountId: 'нет' }), 'a-cash');
    d.accounts[1].archived = true;
    assert.equal(acc(), 'a-cash');
    d.accounts[1] = { ...d.accounts[1], archived: false, currency: 'USD' };
    assert.equal(acc(), 'a-cash');
    for (const categoryId of ['нет', 'i-salary', undefined]) assert.equal((ib.widgetTx(d, entry({ categoryId })) as { categoryId?: string }).categoryId, undefined);
    d.accounts = [];
    assert.equal(ib.widgetTx(d, entry()), 'wait');
  });

  test('даты и времени нет или они неверные — берётся момент записи', () => {
    const at = new Date(Date.now() - 86400000);
    const x = ib.widgetTx(fm.emptyFinance(), entry({ at: at.getTime(), date: '2026-02-31', time: '25:00' })) as { date: string; time: string };
    assert.equal(x.date, day(-1));
    assert.equal(x.time, `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`);
  });

  test('подходящего счёта нет — ждёт в журнале и записывается, когда счёт появился', async () => {
    const saved = structuredClone(finance.financeData()!.accounts);
    finance.mutateFinance((d) => void d.accounts.forEach((a) => (a.archived = true)));
    await finance.flushFinance();
    const x = spent();
    const r = await launch().deliver(x, added('Рядом с тратой'));
    assert.deepEqual([r.waiting.length, r.done.length], [1, 1]);
    const left = (await journal()).items;
    assert.equal(left.length, 1);
    assert.equal(left[0].cur, 'KZT', 'сумма не перейдёт в другую валюту, если основную поменяют');
    assert.equal((await launch().deliver()).waiting.length, 1);
    finance.mutateFinance((d) => void (d.accounts = saved.map((a) => ({ ...a, updatedAt: Date.now() }))));
    assert.equal((await launch().deliver()).done.length, 1);
    assert.equal(txs('w-' + x.uid).length, 1);
    assert.equal((await journal()).items.length, 0);
  });
});

describe('отметки и перенос', () => {
  test('создали в виджете, перенесли и выполнили — всё в одной очереди', async () => {
    const a = added('Сразу сделано', day(-1));
    const id = 'w-' + a.uid;
    await launch().deliver(a, { type: 'move_overdue', ids: [id], to: today, uid: uid(), at: Date.now() }, { type: 'complete', id, date: today, uid: uid(), at: Date.now() });
    const t = tasks.getTask(id)!;
    assert.deepEqual([t.date, t.done], [today, true]);
  });

  test('открыли на следующий день: перенос — на день нажатия; перенесённое дальше и выполненное не трогается', async () => {
    const late = tasks.addTask({ title: 'Старая', date: day(-5) })!;
    const ahead = tasks.addTask({ title: 'Уже перенесли', date: day(2) })!;
    const same = tasks.addTask({ title: 'Уже на сегодня', date: today })!;
    const done = tasks.addTask({ title: 'Сделана', date: day(-3) })!;
    tasks.toggleDone(done.id);
    const to = day(-1);
    await launch().deliver({ type: 'move_overdue', ids: [late.id, ahead.id, same.id, done.id, 'нет такой'], to, uid: uid(), at: Date.now() - 86400000 });
    assert.equal(tasks.getTask(late.id)!.date, to);
    assert.equal(tasks.getTask(ahead.id)!.date, day(2));
    assert.equal(tasks.getTask(same.id)!.date, today);
    assert.equal(tasks.getTask(done.id)!.date, day(-3));
  });

  test('открыли на следующий день: ежедневная задача, выполненная вчера, ждёт сегодня; время — когда отметили', async () => {
    const daily = tasks.addTask({ title: 'Каждый день', date: day(-1), repeat: { freq: 'daily', interval: 1 } })!;
    const plain = tasks.addTask({ title: 'Разовая', date: day(-1) })!;
    const at = Date.now() - 86400000;
    await launch().deliver({ type: 'complete', id: daily.id, date: day(-1), uid: uid(), at }, { type: 'complete', id: plain.id, date: day(-1), uid: uid(), at });
    assert.equal(tasks.getTask(daily.id)!.date, today, 'сегодняшний повтор не пропал');
    assert.equal(tasks.getTask(plain.id)!.completedAt, at);
    assert.equal(tasks.tasksData()!.log.filter((l) => l.taskId === daily.id)[0].at, at);
  });

  test('повторяющаяся: повтор — отдельная задача, отметка из виджета попадает в неё; повтор доставки безопасен; «Отменить»', async () => {
    const start = day(-2);
    const make = () => tasks.addTask({ title: 'Раз в неделю', date: start, repeat: { freq: 'weekly', interval: 1 } })!;
    const s = make();
    const move = { type: 'move_overdue' as const, ids: [s.id], to: today, uid: uid(), at: Date.now() };
    await launch().deliver(move);
    const copyId = ib.movedCopyId(move.uid, s.id);
    assert.equal(tasks.getTask(copyId)!.date, today);
    assert.equal(tasks.getTask(copyId)!.repeat, undefined);
    const next = tasks.getTask(s.id)!.date!;
    assert.ok(next > today);
    await kv.del(ib.INBOX_KEY);
    await launch().deliver(move);
    assert.equal(tasks.getTask(s.id)!.date, next);
    assert.equal(tasks.tasksData()!.tasks.filter((t) => ib.isMovedCopy(t.id, s.id)).length, 1);
    // виджет знает только id серии
    await launch().deliver({ type: 'complete', id: s.id, date: today, uid: uid(), at: Date.now() });
    assert.equal(tasks.getTask(copyId)!.done, true);
    assert.equal(tasks.getTask(s.id)!.date, next, 'серия не тронута');

    const u = make();
    const copy = 'w-x.' + u.id;
    const notify = tasks.moveOverdueTo([u.id], today, () => copy)!;
    assert.ok(tasks.getTask(copy));
    notify();
    assert.match(useApp.getState().toast!, /Перенесено на сегодня: 1/);
    useApp.getState().toastAction!.run();
    assert.equal(tasks.getTask(copy), undefined);
    assert.equal(tasks.getTask(u.id)!.date, start);
    assert.ok(tasks.tasksData()!.gone![copy]);
  });

  test('«На сегодня» в два разных дня, приложение не открывали: повтор серии — на последнем дне', async () => {
    for (const repeat of [{ freq: 'daily', interval: 3 }, { freq: 'weekly', interval: 1 }, { freq: 'monthly', interval: 1 }] as const) {
      const s = tasks.addTask({ title: 'Дважды: ' + repeat.freq, date: day(-2), repeat })!;
      const m1 = { type: 'move_overdue' as const, ids: [s.id], to: day(-1), uid: uid(), at: Date.now() - 86400000 };
      const m2 = { type: 'move_overdue' as const, ids: [s.id], to: today, uid: uid(), at: Date.now() };
      const copies = () => tasks.tasksData()!.tasks.filter((t) => ib.isMovedCopy(t.id, s.id));
      await launch().deliver(m1, m2);
      assert.deepEqual(copies().map((t) => t.date), [today]);
      const next = tasks.getTask(s.id)!.date!;
      assert.ok(next > today);
      // то же самое доставлено снова
      await kv.del(ib.INBOX_KEY);
      await launch().deliver(m1, m2);
      assert.deepEqual([copies().map((t) => t.date), tasks.getTask(s.id)!.date], [[today], next]);
      await launch().deliver({ type: 'complete', id: s.id, date: today, uid: uid(), at: Date.now() });
      assert.deepEqual(copies().map((t) => t.done), [true]);
      assert.equal(tasks.getTask(s.id)!.date, next);
    }
  });

  test('ежедневная просроченная: в новый день повтор у серии и так есть — без копии', async () => {
    const s = tasks.addTask({ title: 'Ежедневная просроченная', date: day(-3), repeat: { freq: 'daily', interval: 1 } })!;
    await launch().deliver({ type: 'move_overdue', ids: [s.id], to: day(-1), uid: uid(), at: Date.now() });
    assert.equal(tasks.getTask(s.id)!.date, day(-1));
    assert.equal(tasks.tasksData()!.tasks.filter((t) => ib.isMovedCopy(t.id, s.id)).length, 0);
  });
});

describe('данные для виджетов', () => {
  test('половин эмодзи в JSON нет, целые эмодзи на месте', () => {
    const d = structuredClone(finance.financeData()!);
    const food = d.categories.find((c) => c.id === 'c-food')!;
    food.name = 'Продукты для дома 🛍️';
    const raw = core.financeAdd(d)!.cats.find((c) => c.id === 'c-food')!.n;
    assert.match(raw, /\p{Cs}/u, 'обрезка действительно попала внутрь эмодзи');
    const sent = JSON.parse(core.widgetJson({ add: core.financeAdd(d), whole: '🦆🏖️🇰🇿👨‍👩‍👧', n: 1, none: undefined }));
    assert.equal(sent.add.cats.find((c: { id: string }) => c.id === 'c-food').n, 'Продукты для дома …');
    assert.doesNotMatch(JSON.stringify(sent), /\\ud[89a-f]/i);
    assert.deepEqual([sent.whole, sent.n, 'none' in sent], ['🦆🏖️🇰🇿👨‍👩‍👧', 1, false]);
  });
});

describe('смена аккаунта', () => {
  test('метка — без личных данных, одинаковая после выхода и входа, у разных людей разная', () => {
    assert.match(A.tag, /^[a-z0-9]{6,12}$/);
    assert.notEqual(A.tag, B.tag);
    const out = ib.widgetOwner(null, { userId: 'user-a', lastSync: 1 }, false);
    assert.deepEqual(out, { tag: A.tag, open: false, ready: false });
    assert.deepEqual(ib.widgetOwner(null, undefined, true), { tag: ib.LOCAL_OWNER, open: true, ready: true });
    assert.equal(ib.widgetOwner({ user: { id: 'user-a' } }, { userId: 'user-a' }, false).ready, false, 'до первой синхронизации');
    assert.equal(ib.widgetOwner({ user: { id: 'user-b' } }, { userId: 'user-a', lastSync: 1 }, false).ready, false, 'вход записан, а meta ещё прежнего человека');
    assert.equal(ib.widgetOwner({ user: { id: 'user-a' } }, { lastSync: 1 }, false).ready, true, 'старая meta без userId');
  });

  test('владелец читается из сохранённого входа', async () => {
    await kv.set('sync:account', { token: 'x', user: { id: 'user-a' } });
    await kv.set(kv.META_KEY, { userId: 'user-a', lastSync: 5, cursor: 1, seqs: {} });
    assert.deepEqual(await readOwner(async () => false), A);
    await kv.del('sync:account');
    assert.deepEqual(await readOwner(async () => false), { tag: A.tag, open: false, ready: false });
    await kv.del(kv.META_KEY);
  });

  test('записанное одним не попадает другому и ждёт своего владельца', async () => {
    let who: Owner = B;
    const a = { ...added('Моё, не чужое'), own: A.tag };
    const x = { ...spent(), own: A.tag };
    const app = launch({ owner: async () => who });
    const r = await app.deliver(a, x, added('Без метки — того, кто открыл'), { type: 'focus', action: 'start', own: A.tag });
    assert.equal(r.done.length, 1);
    assert.deepEqual(r.direct, [], 'чужая кнопка не запускает таймер');
    assert.equal(tasks.getTask('w-' + a.uid), undefined);
    assert.equal(txs('w-' + x.uid).length, 0);
    // вышли из аккаунта — действия A и без метки ждут его же
    who = { ...A, open: false, ready: false };
    const b = added('После выхода');
    assert.equal((await app.deliver(b)).done.length, 0);
    who = B;
    assert.equal((await app.deliver()).done.length, 0);
    // вошёл снова, но данные аккаунта ещё не получены
    who = { ...A, ready: false };
    assert.equal((await app.deliver()).done.length, 0);
    who = A;
    assert.equal((await app.deliver()).done.length, 3);
    assert.ok(tasks.getTask('w-' + a.uid) && tasks.getTask('w-' + b.uid));
    assert.equal(txs('w-' + x.uid).length, 1);
  });

  test('без входа окна поверх экрана входа не открываются; «Поделиться» ждёт входа', async () => {
    const shown: string[] = [];
    let who: Owner = { ...A, open: false, ready: false };
    const box = ib.createInbox({ ...inboxDeps(async (s) => void shown.push(s.text ?? '')), owner: async () => who });
    await box.open();
    const direct = await box.take([{ type: 'quick_add' }, { type: 'add_expense' }, { type: 'search' }, { type: 'focus', action: 'stop', own: A.tag }, { type: 'share', text: 'после выхода' }]);
    assert.deepEqual(direct.map((a) => a.type), ['focus'], 'таймер фокуса остановить можно');
    await box.run();
    assert.deepEqual(shown, []);
    who = B;
    await box.open();
    await box.run();
    assert.deepEqual(shown, [], 'другому человеку не показано');
    who = { ...A, ready: false };
    await box.open();
    assert.equal((await box.take([{ type: 'quick_add' }])).length, 1);
    await box.run();
    assert.deepEqual(shown, ['после выхода']);
    assert.equal((await journal()).items.length, 0);
  });

  test('аккаунт сменился посреди применения — остальное ждёт; данные до первого входа переходят в аккаунт', async () => {
    let who: Owner = A;
    const base = inboxDeps(async () => {});
    const a = added('Первая');
    const b = added('Вторая');
    const app = launch({
      owner: async () => who,
      apply: async (e) => {
        const r = await base.apply(e);
        who = B;
        return r;
      },
    });
    const r = await app.deliver(a, b);
    assert.deepEqual([r.done.length, r.failed.length], [1, 0]);
    assert.equal(tasks.getTask('w-' + b.uid), undefined);
    await launch().deliver();
    assert.ok(tasks.getTask('w-' + b.uid));

    const local: Inbox = { v: 1, items: [], seen: [] };
    const signedOut = ib.widgetOwner(null, undefined, false);
    const t = ib.takeActions(local, [added('До входа')], signedOut, uid).box;
    assert.equal(t.items[0].own, ib.LOCAL_OWNER);
    assert.equal(ib.takeActions(local, [{ ...added('Старые данные виджета'), own: ib.LOCAL_OWNER }], A, uid).box.items[0].own, A.tag);
    const first = ib.createInbox({ ...base, load: async () => t, store: async () => {}, owner: async () => A });
    await first.open();
    assert.equal((await first.run()).done.length, 1);
  });

  test('не удалось перечитать данные — старые действия ждут, новые применяются', async () => {
    const killed = launch().box;
    await killed.open();
    const old = added('Прошлый раз');
    await killed.take([old]);
    const now = added('Сейчас');
    const r = await launch({ refresh: async () => Promise.reject(new Error('db')) }).deliver(now);
    assert.deepEqual(r.done.map((e) => e.uid), [now.uid]);
    await launch().deliver();
    assert.ok(tasks.getTask('w-' + old.uid));
  });
});

describe('данные для виджетов', () => {
  const now = Date.now();
  const task = (title: string, over = {}): import('../src/tasks/model.ts').TaskItem => ({ id: Math.random().toString(36), title, listId: 'inbox', done: false, createdAt: now - 1000, updatedAt: 1, priority: 0, tags: [], reminders: [], checklist: [], order: 0, ...over });

  test('частые задачи: шаблоны, затем названия от 2 раз за 90 дней; без удалённых, старых, повторяющихся и сегодняшних', () => {
    const old = now - 100 * 86400000;
    const list = [
      task('Полить  цветы', { done: true }),
      task('полить цветы'),
      task('Один раз'),
      task('Удалённая', { deleted: 1 }),
      task('Удалённая'),
      task('Старая', { createdAt: old }),
      task('Старая'),
      task('Зарядка'),
      task('Зарядка'),
      task('Зарядка', { repeat: { freq: 'daily', interval: 1 }, date: day(3) }),
      task('Отчёт', { done: true }),
      task('отчет', { date: today }),
      task('д'.repeat(41)),
      task('д'.repeat(41)),
      task('Позвонить', { date: today }),
    ];
    const tpl = (title: string, createdAt: number) => ({ id: title, name: 'имя', title, priority: 0 as const, tags: [], listId: 'inbox', checklist: [], createdAt, updatedAt: 1 });
    assert.deepEqual(core.quickTasks({ tasks: list, templates: [tpl('Уборка', 1), tpl('Еженедельный обзор', 2)] }, today, now), [
      'Еженедельный обзор',
      'Уборка',
      'Полить цветы',
      'Купить продукты',
      'Ответить на письма',
      'Оплатить счета',
    ]);
    const many = Array.from({ length: 12 }, (_, i) => [task('Дело ' + i), task('Дело ' + i)]).flat();
    const q = core.quickTasks({ tasks: many }, today, now);
    assert.equal(q.length, 8);
    assert.ok(!q.includes('Позвонить'), 'своих хватает');
  });

  test('запись траты: последний счёт расхода в основной валюте, частые категории, знаки после запятой', () => {
    const d = fm.emptyFinance();
    const tx = (id: string, over = {}) => ({ id, type: 'expense' as const, amount: 1, accountId: 'a-card', date: today, tags: [], createdAt: 1, updatedAt: 1, ...over });
    assert.equal(core.financeAdd(d)!.acc, 'a-cash', 'трат ещё не было — первый счёт');
    d.accounts.push({ ...d.accounts[0], id: 'usd', currency: 'USD', order: 5 });
    d.transactions = [
      tx('1', { createdAt: 5, categoryId: 'c-pets' }),
      tx('2', { createdAt: 3, accountId: 'a-cash', categoryId: 'c-pets' }),
      tx('3', { createdAt: 9, accountId: 'usd', categoryId: 'c-kids' }),
      tx('4', { createdAt: 8, accountId: 'a-cash', type: 'income' }),
      ...['5', '6', '7'].map((id) => tx(id, { date: day(-200), categoryId: 'c-gifts' })),
    ];
    const add = core.financeWidget(d, today)!.add!;
    assert.deepEqual([add.acc, add.an, add.dec], ['a-card', 'Карта', 0]);
    assert.deepEqual(add.cats.slice(0, 3).map((c) => c.id), ['c-pets', 'c-kids', 'c-food']);
    assert.equal(add.cats.length, 8);
    assert.ok(add.cats.every((c) => c.e && c.n && c.n.length <= 20));
    d.accounts[1].archived = true;
    assert.equal(core.financeAdd(d)!.acc, 'a-cash');
    d.prefs.mainCurrency = 'USD';
    assert.deepEqual([core.financeAdd(d)!.acc, core.financeAdd(d)!.dec], ['usd', 2]);
    d.prefs.mainCurrency = 'EUR';
    assert.equal(core.financeWidget(d, today)!.add, undefined, 'нет счёта в основной валюте');
    d.prefs.mainCurrency = 'KZT';
    d.categories = d.categories.filter((c) => c.kind === 'income');
    assert.equal(core.financeAdd(d), null);
  });

  test('список урезан: все сегодняшние на месте, остальное поровну, настоящие количества в tn', () => {
    const list = (o: number, t: number, f: number) => [
      ...Array.from({ length: o }, (_, i) => ({ date: day(i - o) })),
      ...Array.from({ length: t }, () => ({ date: today })),
      ...Array.from({ length: f }, (_, i) => ({ date: day(i + 1) })),
    ];
    const run = (o: number, t: number, f: number) => {
      const r = core.trimTasks(list(o, t, f), today, 80);
      const c = (fn: (d: string) => boolean) => r.list.filter((x) => fn(x.date)).length;
      return { n: [c((d) => d < today), c((d) => d === today), c((d) => d > today)], tn: r.tn, r };
    };
    assert.deepEqual(run(10, 10, 10), { ...run(10, 10, 10), n: [10, 10, 10], tn: undefined });
    assert.deepEqual([run(100, 20, 100).n, run(100, 20, 100).tn], [[30, 20, 30], [100, 20]]);
    assert.deepEqual(run(100, 20, 5).n, [55, 20, 5]);
    assert.deepEqual(run(5, 20, 100).n, [5, 20, 55]);
    assert.deepEqual([run(50, 90, 50).n, run(50, 90, 50).tn], [[0, 90, 0], [50, 90]]);
    const r = run(100, 20, 100).r.list;
    assert.equal(r[29].date, day(-1), 'остаются ближайшие к сегодня');
    assert.equal(r[50].date, day(1));
  });
});

describe('Android: полоска «Отменить» держит действие, пока открыта', () => {
  test('wait из consumePending → когда спросить снова', () => {
    assert.equal(ib.holdDelay(undefined), 0);
    assert.equal(ib.holdDelay(0), 0);
    assert.equal(ib.holdDelay(-5), 0);
    assert.equal(ib.holdDelay(Number.NaN), 0);
    assert.equal(ib.holdDelay('1000'), 0);
    // с запасом, чтобы полоска точно закрылась
    assert.equal(ib.holdDelay(119_000), 119_700);
    // не дольше 3 минут, даже если пришло странное
    assert.equal(ib.holdDelay(1e12), 180_700);
  });

  test('приложение открыли — забирает всё; в фоне — только то, что уже нельзя отменить', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../src/native/widget.ts', import.meta.url), 'utf8');
    // запуск и возврат в приложение — all: true; событие pending (приложение в фоне) — без него
    assert.match(src, /addListener\('resume', \(\) => \{\s*invalidatePhoneEvents\(\);\s*void applyPending\(true\);/);
    assert.match(src, /addListener\('pending', \(\) => void applyPending\(\)\)/);
    assert.match(src, /consumePending\(\{ all \}\)/);
    const java = readFileSync(new URL('../android/app/src/main/java/app/twomind/mindmap/WidgetBridgePlugin.java', import.meta.url), 'utf8');
    assert.match(java, /getBoolean\("all", false\)\) \|\| onScreen\(\)/);
    assert.match(java, /r\.put\("wait", d\.wait\)/);
  });

  test('мимо отменяемой записи проходят только действия, не связанные с задачами и тратами', async () => {
    const { readFileSync } = await import('node:fs');
    const core = readFileSync(new URL('../android/app/src/main/java/app/twomind/mindmap/WidgetCore.java', import.meta.url), 'utf8');
    const m = /INDEPENDENT = new HashSet<>\(java\.util\.Arrays\.asList\(([^)]*)\)\)/.exec(core);
    assert.ok(m, 'список INDEPENDENT в WidgetCore');
    const free = new Set([...m[1].matchAll(/"(\w+)"/g)].map((x) => x[1]));
    // записи задач и трат держат порядок; open_task может открыть задачу, добавленную в виджете
    for (const t of ['add_task', 'add_tx', 'add_note', 'complete', 'move_overdue', 'open_task']) assert.ok(!free.has(t), t);
    // фокус с уведомления (пауза/стоп помодоро) не ждёт до двух минут
    assert.ok(free.has('focus'));
    // все переходы и кнопки, которые приложение выполняет сразу (runAction), кроме open_task, — независимые
    const src = readFileSync(new URL('../src/native/widget.ts', import.meta.url), 'utf8');
    const run = src.slice(src.indexOf('async function runAction'), src.indexOf('/** траты, которые ждут подходящего счёта */'));
    const cases = [...run.matchAll(/case '(\w+)':/g)].map((x) => x[1]);
    assert.ok(cases.length > 5);
    for (const c of cases) if (c !== 'open_task') assert.ok(free.has(c), c);
  });
});
