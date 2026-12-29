/**
 * Состояния планеты для обхода экранов (scripts/tour/planet.json): новичок, месяц, год, одна сфера, сон.
 * После каждого — открыть страницу заново (reload).
 */
import * as kv from '../../src/store/kv';
import { DEED, noXp, type AreaXp } from '../../src/planet/model';
import { addDaysYmd, todayYmd } from '../../src/utils/mapTasks';

const EVEN: AreaXp = { tasks: 0.3, habits: 0.28, goals: 0.06, focus: 0.12, journal: 0.09, finance: 0.07, knowledge: 0.08 };
const LOCAL = ['sm-planet-seen', 'sm-planet-stage', 'sm-planet-icon', 'sm-planet-visit', 'sm-progress-seen', 'sm-streak-milestones', 'sm-progress-fresh'];
export const forget = () => LOCAL.forEach((k) => localStorage.removeItem(k));

/** Пустое приложение */
export async function empty() {
  const settings = await kv.get('settings');
  await kv.clear();
  await kv.set('settings', settings);
  forget();
}

/** Планета с этим числом дел: weights — доли сфер (по умолчанию всего понемногу), seen — её уже видели (без показа роста) */
export async function planet(n: number, o: { seed?: number; weights?: Partial<AreaXp>; name?: string; days?: number; seen?: boolean } = {}) {
  await empty();
  const w = { ...noXp(), ...(o.weights ?? EVEN) };
  const sum = Object.values(w).reduce((a, b) => a + b, 0);
  const max = Object.fromEntries(Object.entries(w).map(([a, v]) => [a, Math.round((n * v * DEED[a as keyof AreaXp]) / sum)]));
  await kv.set('planet', { seed: o.seed ?? 3, seedAt: 1, born: addDaysYmd(todayYmd(), 1 - (o.days ?? 42)), ...(o.name ? { name: o.name, nameAt: 1 } : {}), max });
  if (o.seen) localStorage.setItem('sm-planet-seen', JSON.stringify({ seed: o.seed ?? 3, deeds: Object.fromEntries(Object.entries(max).map(([a, v]) => [a, v / DEED[a as keyof AreaXp]])) }));
}

/** Сделать n дел сегодня */
export async function tasks(n: number) {
  const m = await import('../../src/tasks/store');
  await m.ensureTasks();
  for (let i = 0; i < n; i++) {
    const t = m.addTask({ title: ['Полить цветы', 'Ответить на письмо', 'Купить хлеб', 'Позвонить маме', 'Разобрать стол'][i % 5], date: todayYmd() });
    if (t) m.toggleDone(t.id, true);
  }
  await m.flushTasks();
}

/** Снять все сегодняшние отметки и удалить задачи */
export async function undo() {
  const m = await import('../../src/tasks/store');
  for (const t of [...(m.useTasks.getState().data?.tasks ?? [])]) if (t.done) m.toggleDone(t.id, true);
  await m.flushTasks();
}

/** Как будто в последний раз заходили days дней назад */
export function away(days: number) {
  localStorage.setItem('sm-planet-visit', addDaysYmd(todayYmd(), -days));
}
