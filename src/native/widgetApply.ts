/** Действия виджетов → хранилища приложения: применить и сохранить (журнал и проверки — в widgetInbox.ts) */
import { get, set } from '../store/kv';
import { toast } from '../store/appStore';
import { addTask, completeOccurrence, ensureTasks, getTask, moveOverdueTo, reloadTasksFromSync, saveTasksNow, tasksData } from '../tasks/store';
import { isActive } from '../tasks/model';
import { countOn } from '../habits/model';
import { bumpHabitOn } from '../habits/store';
import { loadPlanner } from '../store/db';
import { syncSoon } from '../tasks/sync';
import { uid } from '../utils/tree';
import { t } from '../i18n/index';
import { readOwner } from './widgetOwner';
import { actionTime, alreadyMade, createInbox, INBOX_KEY, isMovedCopy, isYmd, movedCopyId, widgetTask, widgetTx, type InboxDeps, type InboxEntry, type RecordType, type RunResult } from './widgetInbox';

/** Уведомления о переносе с «Отменить» — после остальных действий, чтобы их не закрыли другие */
let notices: (() => void)[] = [];

/** Отметка привычки из виджета: привести счётчик дня к значению, которое видел пользователь (повтор ничего не меняет) */
async function applyHabit(id: string, date: string, n: number) {
  if (!isYmd(date) || !Number.isFinite(n)) return;
  const p = await loadPlanner();
  const h = p.habits?.find((x) => x.id === id);
  const delta = h ? Math.max(0, n) - countOn(p.days?.[date], h) : 0;
  if (h && delta) await bumpHabitOn(h, date, delta, { auto: true });
}

/** Выполнено в виджете; после «На сегодня» у серии повтор этого дня — уже отдельная задача */
function applyComplete(id: string, date: string | undefined, at: number) {
  const task = getTask(id);
  if (date && task && task.date !== date) {
    const copy = tasksData()?.tasks.find((x) => isMovedCopy(x.id, id) && x.date === date && isActive(x));
    if (copy) return completeOccurrence(copy.id, date, at);
  }
  return completeOccurrence(id, date, at);
}

async function applyRecord(e: InboxEntry, openShare: ShareFn): Promise<'done' | 'wait'> {
  const a = e.a;
  switch (a.type) {
    case 'complete': {
      await ensureTasks();
      applyComplete(a.id, a.date, actionTime(a.at));
      return 'done';
    }
    case 'move_overdue': {
      await ensureTasks();
      if (!isYmd(a.to) || !Array.isArray(a.ids)) return 'done';
      const ids = a.ids;
      // серию уже переносили раньше — её повтор стал отдельной задачей, а виджет знает только серию
      const copies = (tasksData()?.tasks ?? []).filter((x) => ids.some((s) => isMovedCopy(x.id, s))).map((x) => x.id);
      const notify = moveOverdueTo([...ids, ...copies], a.to, (series) => movedCopyId(e.uid, series));
      if (notify) notices.push(notify);
      return 'done';
    }
    case 'add_task': {
      if (a.src !== 'widget') {
        await (await import('./systemActions')).applySiriRecord(e);
        return 'done';
      }
      const d = await ensureTasks();
      const p = widgetTask(e);
      if (!p || alreadyMade(d.tasks, d.gone, p.id)) return 'done';
      if (!addTask(p)) throw new Error('tasks');
      syncSoon(800);
      return 'done';
    }
    case 'add_note':
      await (await import('./systemActions')).applySiriRecord(e);
      return 'done';
    case 'add_tx': {
      const { addTransaction, ensureFinance } = await import('../finance/store');
      const d = await ensureFinance();
      const id = 'w-' + e.uid;
      if (alreadyMade(d.transactions, d.gone, id)) return 'done';
      const tx = widgetTx(d, e);
      if (tx === 'wait') return 'wait';
      if (tx && !addTransaction(tx, { id })) throw new Error('finance');
      return 'done';
    }
    case 'habit':
      await applyHabit(a.id, a.date, a.n);
      return 'done';
    case 'share':
      await openShare({ text: a.text ?? '', title: a.title, ...(a.images?.length ? { images: a.images } : {}) });
      return 'done';
  }
}

type ShareFn = (s: import('./share').SharedText) => Promise<void>;

/** Подключение журнала к хранилищам (в тестах часть заменяется) */
export function inboxDeps(openShare: ShareFn): InboxDeps {
  return {
    load: () => get(INBOX_KEY),
    store: (box) => set(INBOX_KEY, box),
    owner: () => readOwner(),
    newId: uid,
    async refresh() {
      const { saveFinanceNow, reloadFinance } = await import('../finance/store');
      // прошлая запись могла не удаться: перечитать базу раньше — значит потерять то, что есть только в памяти
      if (!(await saveTasksNow()) || !(await saveFinanceNow())) throw new Error('save');
      await reloadTasksFromSync();
      await reloadFinance();
    },
    async prepare(e) {
      if (e.a.type === 'add_tx' && !e.cur) {
        const d = await (await import('../finance/store')).ensureFinance();
        return { ...e, cur: d.prefs.mainCurrency };
      }
      // без дня повтора второе применение отметило бы и следующий повтор
      if (e.a.type === 'complete' && !e.a.date) {
        await ensureTasks();
        const x = getTask(e.a.id);
        if (x?.repeat && x.date) return { ...e, a: { ...e.a, date: x.date } };
      }
      return e;
    },
    apply: (e) => applyRecord(e, openShare),
    async save(done) {
      const bad: RecordType[] = [];
      const has = (...types: RecordType[]) => done.some((e) => types.includes(e.a.type));
      if (has('complete', 'move_overdue', 'add_task') && !(await saveTasksNow())) bad.push('complete', 'move_overdue', 'add_task');
      if (has('add_tx') && !(await (await import('../finance/store')).saveFinanceNow())) bad.push('add_tx');
      const notes = done.filter((e) => e.a.type === 'add_note').map((e) => 'w-' + e.uid);
      if (notes.length && !(await (await import('./systemActions')).saveSiriNotes(notes).catch(() => false))) bad.push('add_note');
      return bad;
    },
  };
}

export const widgetInbox = (openShare: ShareFn) => createInbox(inboxDeps(openShare));

const told = new Set<string>();

/** Показать, что сделано: перенос с «Отменить», траты без счёта, ошибки (каждую — один раз за запуск) */
export function reportRun(r: RunResult, openFinance: () => void) {
  const queue = notices;
  notices = [];
  const fresh = (list: InboxEntry[]) => list.filter((e) => !told.has(e.k));
  const waiting = fresh(r.waiting);
  const failed = fresh(r.failed);
  for (const e of [...waiting, ...failed]) told.add(e.k);
  for (const cur of new Set(waiting.map((e) => e.cur ?? '')))
    queue.push(() =>
      toast(t('Траты из виджета ещё не записаны ({n}): нет счёта в валюте {cur}. Добавьте такой счёт — они запишутся сами', { n: waiting.filter((e) => (e.cur ?? '') === cur).length, cur }), {
        label: t('Финансы'),
        run: openFinance,
      }),
    );
  if (failed.length) queue.push(() => toast(t('Не всё из виджета удалось сохранить — попробуем ещё раз при следующем открытии')));
  // уведомление на экране одно: следующее — когда уйдёт предыдущее
  queue.forEach((show, i) => (i ? setTimeout(show, i * 6500) : show()));
}
