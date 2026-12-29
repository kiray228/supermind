/** Правки графиков смен. Живут в данных задач: синхронизация и слияние двух устройств — общие с задачами */
import type { ID } from '../types';
import { t } from '../i18n/index';
import { toast } from '../store/appStore';
import type { TasksData } from '../tasks/model';
import { mutateTasks, tasksData } from '../tasks/store';
import type { DayPatch, ShiftBook, ShiftDay, ShiftPlan } from './model';
import { shiftBooks } from './model';

export const bookById = (id: ID | undefined): ShiftBook | undefined => shiftBooks(tasksData()).find((b) => b.id === id);

/** Записать график: новый — в конец списка, существующий — на своё место */
export function putPlan(p: ShiftPlan) {
  mutateTasks((d) => {
    const next = { ...p, updatedAt: Date.now() };
    const list = d.shifts ?? [];
    d.shifts = list.some((x) => x.id === p.id) ? list.map((x) => (x.id === p.id ? next : x)) : [...list, next];
    unbury(d, [p.id]);
  });
}

export function patchPlan(id: ID, patch: Partial<ShiftPlan>) {
  mutateTasks((d) => {
    d.shifts = (d.shifts ?? []).map((x) => (x.id === id ? { ...x, ...patch, updatedAt: Date.now() } : x));
  });
}

/** Удалить график вместе с подменами и отпусками; «Вернуть» в сообщении возвращает всё */
export function removePlan(id: ID) {
  const d0 = tasksData();
  const plan = d0?.shifts?.find((x) => x.id === id);
  if (!plan) return;
  const at = d0!.shifts!.indexOf(plan);
  const days = (d0!.shiftDays ?? []).filter((x) => x.plan === id);
  mutateTasks((d) => {
    d.shifts = (d.shifts ?? []).filter((x) => x.id !== id);
    if (days.length) d.shiftDays = (d.shiftDays ?? []).filter((x) => x.plan !== id);
    bury(d, [id, ...days.map((x) => x.id)]);
  });
  toast(t('График удалён'), {
    label: t('Вернуть'),
    run: () =>
      mutateTasks((d) => {
        const now = Date.now();
        const list = (d.shifts ?? []).filter((x) => x.id !== id);
        list.splice(Math.min(at, list.length), 0, { ...plan, updatedAt: now });
        d.shifts = list;
        unbury(d, [id]);
        putDays(d, days, now);
      }),
  });
}

/** Записать правку дней; message — сообщение с «Вернуть» */
export function applyDays(p: DayPatch, message?: string) {
  if (!p.put.length && !p.drop.length) return;
  const ids = new Set([...p.put.map((x) => x.id), ...p.drop]);
  const before = (tasksData()?.shiftDays ?? []).filter((x) => ids.has(x.id));
  mutateTasks((d) => write(d, p));
  if (!message) return;
  toast(message, {
    label: t('Вернуть'),
    run: () => mutateTasks((d) => write(d, { put: before, drop: [...ids].filter((id) => !before.some((x) => x.id === id)) })),
  });
}

function write(d: TasksData, p: DayPatch) {
  const drop = new Set(p.drop);
  if (drop.size) {
    d.shiftDays = (d.shiftDays ?? []).filter((x) => !drop.has(x.id));
    bury(d, p.drop);
  }
  putDays(d, p.put, Date.now());
}

function putDays(d: TasksData, days: ShiftDay[], now: number) {
  if (!days.length) return;
  const ids = new Set(days.map((x) => x.id));
  d.shiftDays = [...(d.shiftDays ?? []).filter((x) => !ids.has(x.id)), ...days.map((x) => ({ ...x, updatedAt: now }))];
  unbury(d, [...ids]);
}

/** Отметка об удалении: синхронизация не вернёт запись с другого устройства */
function bury(d: TasksData, ids: ID[]) {
  const now = Date.now();
  d.gone = { ...(d.gone ?? {}), ...Object.fromEntries(ids.map((id) => [id, now])) };
}
function unbury(d: TasksData, ids: ID[]) {
  if (d.gone) for (const id of ids) delete d.gone[id];
}
