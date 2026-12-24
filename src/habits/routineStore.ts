/**
 * «Начать утро» — сохранённый проход (на этом устройстве) и открытие экрана откуда угодно:
 * из «Привычек», с «Сегодня», из карточки привычки и по нажатию на напоминание.
 */
import { useSyncExternalStore } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Habit, HabitPart } from '../types';
import { loadPlanner } from '../store/db';
import { t } from '../i18n/index';
import { todayYmd } from '../utils/mapTasks';
import { activeHabits, countOn, doneOn, isDueOn, partNow } from './model';
import { continueRun, parseRun, pendingIn, startRun, unfinished, type RoutinePart, type RoutineRun } from './routine';

const KEY = 'sm-routine';
let run: RoutineRun | null | undefined;
const subs = new Set<() => void>();

export function getRun(): RoutineRun | null {
  if (run === undefined) {
    try {
      run = parseRun(localStorage.getItem(KEY));
    } catch {
      run = null;
    }
  }
  return run;
}

export function setRun(next: RoutineRun | null) {
  if (next === getRun()) return;
  run = next;
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch {
    /* хранилище полно или недоступно — проход живёт, пока приложение открыто */
  }
  subs.forEach((f) => f());
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
export const useRun = () => useSyncExternalStore(subscribe, getRun, getRun);

// ---------- Подписи ----------

/** «Начать утро» / «Продолжить» — кнопка на «Сегодня», где не видно, к какой части дня она относится */
export function startLabel(part: HabitPart, going: boolean): string {
  if (going) return t('Продолжить');
  if (part === 'morning') return t('Начать утро');
  if (part === 'day') return t('Начать день');
  if (part === 'evening') return t('Начать вечер');
  return t('Начать@@habit');
}

// ---------- Открыть ----------

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function close() {
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
}

async function show() {
  const [{ RoutinePlayer }, { createElement }] = await Promise.all([import('./RoutinePlayer'), import('react')]);
  close();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const mine = root;
  // закрытие приходит из обработчика внутри этого же корня — размонтировать после него
  root.render(createElement(RoutinePlayer, { onClose: () => setTimeout(() => root === mine && close(), 0) }));
}

/** Пройти часть дня подряд; начатый сегодня проход продолжается с того же места */
export async function openRoutine(part: RoutinePart, only?: Habit): Promise<void> {
  const p = await loadPlanner();
  const days = p.days ?? {};
  const habits = activeHabits(p.habits);
  const day = todayYmd();
  const now = Date.now();
  const saved = getRun();
  if (saved && saved.part === part && unfinished(saved, days, habits, day) && (!only || saved.ids.includes(only.id))) setRun(continueRun(saved, days, habits, now));
  else {
    const list = part === 'one' ? (only ? [only] : []) : pendingIn(days, habits, day, part);
    if (!list.length) return;
    setRun(startRun(day, part, list, now));
  }
  await show();
}

/**
 * Нажали на напоминание привычки: если в её части дня ждут ещё, открываем проход с неё — отметить и идти дальше.
 * Одна привычка или уже отмечена — просто раздел.
 */
export async function openRoutineFor(habitId: string, date: string): Promise<boolean> {
  const day = todayYmd();
  if (date !== day) return false;
  const p = await loadPlanner();
  const days = p.days ?? {};
  const habits = activeHabits(p.habits);
  const h = habits.find((x) => x.id === habitId);
  if (!h || doneOn(days, h, day) || !isDueOn(days, h, day)) return false;
  const part = partNow(h, countOn(days[day], h));
  const list = pendingIn(days, habits, day, part);
  if (list.length < 2) return false;
  const saved = getRun();
  if (saved?.part === part && unfinished(saved, days, habits, day)) setRun(continueRun(saved, days, habits, Date.now()));
  else setRun(startRun(day, part, [h, ...list.filter((x) => x.id !== h.id)], Date.now()));
  await show();
  return true;
}
