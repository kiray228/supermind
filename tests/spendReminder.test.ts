/** 1.59: вечером «Записать траты за сегодня?» с кнопкой «+ трата» — только если за день ни одной траты */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const sync = await import('../src/tasks/sync.ts');
const tasks = await import('../src/tasks/store.ts');
const fin = await import('../src/finance/store.ts');
const { todayYmd, addDaysYmd, fromYmd } = await import('../src/utils/mapTasks.ts');

const today = todayYmd();
const tomorrow = addDaysYmd(today, 1);
const exp = (date: string) => ({ type: 'expense', date });
const dayStart = fromYmd(today).getTime();
const window2 = [dayStart, dayStart + 2 * 86400000] as const;

async function plan(pref: string | undefined, txs: { type: string; date: string }[]) {
  const out: Awaited<ReturnType<typeof sync.planReminders>> = [];
  await sync.planSpendReminder(pref, txs, window2[0], window2[1], out);
  return out;
}

describe('кому по умолчанию', () => {
  test('траты за последние две недели — да; давно или только доходы — нет', () => {
    assert.equal(sync.financeActive([exp(addDaysYmd(today, -10))], today), true);
    assert.equal(sync.financeActive([exp(addDaysYmd(today, -20))], today), false);
    assert.equal(sync.financeActive([{ type: 'income', date: today }], today), false);
    assert.equal(sync.financeActive(undefined, today), false);
  });

  test('не задано и финансы не ведут — не напоминаем', async () => {
    assert.deepEqual(await plan(undefined, []), []);
  });
});

describe('расписание', () => {
  test('сегодня трат нет — сегодня и завтра в 21:00, с кнопкой «+ трата»', async () => {
    const out = await plan('21:00', [exp(addDaysYmd(today, -1))]);
    assert.deepEqual(out.map((p) => p.extra.date), [today, tomorrow]);
    for (const p of out) {
      assert.equal(p.extra.spend, 1);
      assert.equal(p.extra.btn, '+ трата');
      assert.equal(new Date(p.at).getHours(), 21);
    }
    assert.match(out[0].title, /Записать траты/);
  });

  test('сегодня трата уже есть — только завтра', async () => {
    const out = await plan('21:00', [exp(today)]);
    assert.deepEqual(out.map((p) => p.extra.date), [tomorrow]);
  });

  test('выключено — ничего; своё время — своё', async () => {
    assert.deepEqual(await plan('', []), []);
    const out = await plan('22:30', []);
    assert.equal(new Date(out[0].at).getMinutes(), 30);
  });

  test('в общем расписании: напоминание по настройке задач и тратам из «Финансов»', async () => {
    await tasks.ensureTasks();
    tasks.setPrefs({ notify: true, spendReminder: '21:00' });
    await fin.ensureFinance();
    const has = async () => (await sync.planReminders(window2[0], window2[1])).filter((p) => p.extra.spend).map((p) => p.extra.date);
    assert.deepEqual(await has(), [today, tomorrow]);
    // первая трата за день — сегодняшнее напоминание уходит
    fin.mutateFinance((d) => void d.transactions.push({ id: 'sr1', type: 'expense', amount: 1500, accountId: d.accounts[0]?.id ?? 'a', categoryId: '', date: today, createdAt: Date.now(), updatedAt: Date.now() } as never));
    assert.deepEqual(await has(), [tomorrow]);
  });
});
