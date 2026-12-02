/**
 * Тест виджетов iPhone на симуляторе (CI, .github/workflows/widget-ui.yml): этот файл подменяет
 * src/selftest/run.ts в тестовой сборке (VITE_SELFTEST=1) — в репозитории приложения его нет.
 *
 * Первый запуск: язык «ru», затем данные как у человека — 12 задач (5 просроченных, из них одна
 * повторяющаяся), задачи на завтра и позже, 3 привычки, финансы с одной тратой и бюджетом.
 * Каждый запуск пишет в Documents/widget-report.json всё, что нужно для проверки «ровно один раз»:
 * задачи, журнал выполнения, траты, привычки. Тест (WidgetUITests.swift) читает файл с диска симулятора.
 * Сообщения для журнала CI — строки «SMTEST {json}».
 */
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { useApp } from '../store/appStore';

const PHASE_KEY = 'sm-wui-phase';
const out = (kind: string, data: Record<string, unknown> = {}) => console.log('SMTEST ' + JSON.stringify({ kind, ...data }));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const TITLES = {
  overdue: ['Оплатить интернет', 'Отправить отчёт', 'Записаться к врачу', 'Вернуть книгу'],
  weekly: 'Полить цветы',
  today: ['Купить молоко', 'Позвонить маме', 'Тренировка', 'Разобрать почту'],
  tomorrow: ['Подготовить презентацию', 'Забрать посылку'],
  later: 'Сходить в театр',
};
const HABITS = [
  { id: 'wui-water', name: 'Вода', icon: '💧', color: '#3b82f6' },
  { id: 'wui-gym', name: 'Зарядка', icon: '🏃', color: '#22c55e' },
  { id: 'wui-read', name: 'Чтение', icon: '📚', color: '#f97316' },
];

let launch = 0;

async function writeReport(stage: string, extra: Record<string, unknown> = {}) {
  const [{ ensureTasks, tasksData }, { ensureFinance, financeData }, { loadPlanner }, { countOn }, { todayYmd }] = await Promise.all([
    import('../tasks/store'),
    import('../finance/store'),
    import('../store/db'),
    import('../habits/model'),
    import('../utils/mapTasks'),
  ]);
  await ensureTasks();
  await ensureFinance();
  const today = todayYmd();
  const td = tasksData();
  const fin = financeData();
  const p = await loadPlanner();
  const report = {
    stage,
    launch,
    at: Date.now(),
    today,
    view: useApp.getState().view,
    tasks: (td?.tasks ?? []).map((x) => ({
      id: x.id,
      title: x.title,
      date: x.date ?? null,
      time: x.time ?? null,
      done: !!x.done,
      deleted: !!x.deleted,
      wontDo: !!x.wontDo,
      repeat: x.repeat ? x.repeat.freq : null,
      repeatDone: x.repeatDone ?? 0,
    })),
    log: (td?.log ?? []).map((l) => ({ taskId: l.taskId, title: l.title, date: l.date ?? null, at: l.at })),
    tx: (fin?.transactions ?? []).map((x) => ({ id: x.id, type: x.type, amount: x.amount, categoryId: x.categoryId ?? null, accountId: x.accountId, date: x.date, note: x.note ?? null })),
    cats: (fin?.categories ?? []).filter((c) => c.kind === 'expense').map((c) => ({ id: c.id, name: c.name })),
    habits: (p.habits ?? []).map((h) => ({ id: h.id, name: h.name, today: countOn(p.days?.[today], h) })),
    ...extra,
  };
  await Filesystem.writeFile({ path: 'widget-report.json', data: JSON.stringify(report), directory: Directory.Documents, encoding: Encoding.UTF8 });
  out('report', { stage, tasks: report.tasks.length, tx: report.tx.length });
}

async function seed() {
  const [{ ensureTasks, addTask, flushTasks }, { ensureFinance, addTransaction, setBudget, flushFinance }, { loadPlanner, savePlanner }, { todayYmd, addDaysYmd }] = await Promise.all([
    import('../tasks/store'),
    import('../finance/store'),
    import('../store/db'),
    import('../utils/mapTasks'),
  ]);
  const today = todayYmd();
  const day = (n: number) => addDaysYmd(today, n);
  await ensureTasks();
  // порядок добавления обратный (addTask кладёт в начало) — неважно: виджет сортирует по дате и времени
  const overdueDays = [-3, -2, -1, -1];
  TITLES.overdue.forEach((title, i) => addTask({ title, date: day(overdueDays[i]) }));
  // еженедельная серия, просроченная на 2 дня: «На сегодня» выносит этот повтор в отдельную задачу
  const wd = new Date(day(-2) + 'T12:00:00').getDay();
  addTask({ title: TITLES.weekly, date: day(-2), repeat: { freq: 'weekly', interval: 1, weekdays: [wd] } });
  addTask({ title: TITLES.today[0], date: today });
  addTask({ title: TITLES.today[1], date: today, time: '18:30' });
  addTask({ title: TITLES.today[2], date: today, time: '08:00' });
  addTask({ title: TITLES.today[3], date: today });
  addTask({ title: TITLES.tomorrow[0], date: day(1) });
  addTask({ title: TITLES.tomorrow[1], date: day(1), time: '12:00' });
  addTask({ title: TITLES.later, date: day(3) });
  await flushTasks();

  const p = await loadPlanner();
  await savePlanner({ ...p, habits: [...(p.habits ?? []).filter((h) => !h.id.startsWith('wui-')), ...HABITS] });
  window.dispatchEvent(new Event('sm-planner-changed'));

  const f = await ensureFinance();
  const acc = f.accounts[0];
  const cat = f.categories.find((c) => c.kind === 'expense');
  if (!acc || !cat) throw new Error('нет счёта или категории расхода');
  addTransaction({ type: 'expense', amount: 1500, accountId: acc.id, categoryId: cat.id, date: today, note: 'seed' }, { silent: true });
  setBudget(undefined, 150000);
  await flushFinance();
}

export async function runSelfTest() {
  // приложение должно загрузиться, как у пользователя
  await sleep(3000);
  let phase = '';
  try {
    phase = localStorage.getItem(PHASE_KEY) ?? '';
    launch = Number(localStorage.getItem('sm-wui-launch') ?? '0') + 1;
    localStorage.setItem('sm-wui-launch', String(launch));
  } catch {
    /* без хранилища тест не пойдёт дальше */
  }
  out('launch', { launch, phase });
  try {
    if (!phase) {
      // интерфейс и виджеты по-русски, как у основной аудитории; язык читается при загрузке — перезапуск страницы
      if (localStorage.getItem('sm-lang') !== 'ru') {
        localStorage.setItem('sm-lang', 'ru');
        localStorage.setItem('sm-wui-launch', String(launch - 1));
        location.reload();
        return;
      }
      await seed();
      localStorage.setItem(PHASE_KEY, 'seeded');
      useApp.getState().go('today');
      // виджеты получают данные через 1,5 с после записи (onDirty → pushSoon)
      await sleep(6000);
      await writeReport('seeded');
      out('seeded');
      return;
    }
    // следующие запуски: приложение само забирает очередь виджетов (initWidget → applyPending)
    await writeReport('opened');
    for (const s of [5, 10, 20]) {
      await sleep(5000);
      await writeReport(`after-${s}s`);
    }
    out('done');
  } catch (e) {
    out('fail', { message: e instanceof Error ? e.message : String(e) });
    await writeReport('error', { error: e instanceof Error ? e.message : String(e) }).catch(() => undefined);
  }
}
