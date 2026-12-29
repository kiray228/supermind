/**
 * Первое дело знакомства — настоящая запись: создаётся теми же функциями, что и в разделах, и сразу пишется в базу.
 * Возвращает, что показать на «Готово», о чём напомнит телефон и где созданное видно.
 */
import { openDoc } from '../actions';
import { addTransaction, ensureFinance, flushFinance, mutateFinance } from '../finance/store';
import { fmtMoney } from '../finance/model';
import { addGoal, ensureGoals, flushGoals } from '../goals/store';
import { habitFromPreset, type HabitPreset } from '../habits/library';
import { cleanHabit } from '../habits/model';
import { createNote, ensureNotes, flushNotes } from '../notes/store';
import { quickNote } from '../notes/quickCore';
import { useApp } from '../store/appStore';
import { loadPlanner, saveDoc, savePlanner } from '../store/db';
import { titleOf } from '../store/mapTitle';
import { whenLabel, type TaskItem } from '../tasks/model';
import type { ParsedTask } from '../tasks/parse';
import { addTask, ensureTasks, flushTasks, tasksData } from '../tasks/store';
import { SPEND_REMINDER_DEFAULT, syncSoon } from '../tasks/sync';
import { docFromMarkdown } from '../templates';
import type { Habit } from '../types';
import { addDaysYmd, todayYmd } from '../utils/mapTasks';
import { uid } from '../utils/tree';
import { nw, t } from '../i18n/index';
import { openTasksSmart } from '../views/tasksNav';
import { taskRemind, type Remind, type When } from './deed';
import type { Interest } from './picks';
import { showOnToday } from './reveal';

export interface Deed {
  id: Interest;
  title: string;
  sub?: string;
  /** эмодзи привычки, цели, категории — вместо значка раздела */
  emoji?: string;
  remind: Remind | null;
  /** открыть раздел, где созданное видно */
  open: () => void;
}

/** Утренний план — напоминание, которое есть у всех (выключили — обещать нечего) */
export function morningPlan(): Remind | null {
  const time = tasksData()?.prefs.briefing ?? '08:00';
  return time ? { kind: 'brief', time } : null;
}
const go = (v: 'finance' | 'notes') => () => useApp.getState().go(v);

/** Задача видна на «Сегодня», если она на сегодня или без даты; остальные — в «Ближайших» или во всех */
function openTaskPlace(x: TaskItem) {
  const today = todayYmd();
  if (!x.date || x.date <= today) return showOnToday(`[data-flip="${x.id}"]`);
  openTasksSmart(x.date <= addDaysYmd(today, 6) ? 'week' : 'all');
}

/** Дело: текст уже разобран («завтра в 15 к врачу»), when — выбранный день и время */
export async function saveTask(p: ParsedTask, when: When): Promise<Deed | null> {
  await ensureTasks();
  const x = addTask({
    title: p.title.trim(),
    ...when,
    ...(p.repeat && when.date ? { repeat: p.repeat } : {}),
    ...(p.duration && when.time ? { duration: p.duration } : {}),
    ...(p.priority ? { priority: p.priority } : {}),
    ...(p.tags.length ? { tags: p.tags } : {}),
  });
  if (!x) return null;
  await flushTasks();
  return { id: 'tasks', title: x.title, sub: whenLabel(x) || t('Без даты'), remind: taskRemind(x, Date.now()) ?? morningPlan(), open: () => openTaskPlace(x) };
}

/** Трата за сегодня. Валюту сменили прямо здесь, а записей ещё нет — она становится основной, и счета тоже в ней */
export async function saveExpense(amount: number, categoryId: string | undefined, currency: string): Promise<Deed | null> {
  const d = await ensureFinance();
  if (currency !== d.prefs.mainCurrency && !d.transactions.length) {
    const now = Date.now();
    mutateFinance((x) => {
      x.prefs = { ...x.prefs, mainCurrency: currency, updatedAt: now };
      for (const a of x.accounts) if (!a.initial) Object.assign(a, { currency, updatedAt: now });
    });
  }
  const cur = await ensureFinance();
  const accounts = cur.accounts.filter((a) => !a.archived);
  const acc = accounts.find((a) => a.id === cur.prefs.lastAccountId) ?? accounts[0];
  if (!acc) return null;
  const tx = addTransaction({ type: 'expense', amount, accountId: acc.id, categoryId, date: todayYmd() });
  if (!tx) return null;
  await flushFinance();
  const cat = cur.categories.find((c) => c.id === categoryId);
  const ask = tasksData()?.prefs.spendReminder ?? SPEND_REMINDER_DEFAULT;
  return {
    id: 'finance',
    title: fmtMoney(-tx.amount, acc.currency),
    sub: cat?.name ?? t('Трата'),
    emoji: cat?.emoji,
    remind: ask ? { kind: 'spend', time: ask } : morningPlan(),
    open: go('finance'),
  };
}

/** Привычка из библиотеки или своя; time — когда напоминать (нет — не напоминать) */
export async function saveHabit(preset: HabitPreset | null, name: string, time: string | undefined): Promise<Deed> {
  const now = Date.now();
  const base: Habit = preset ? habitFromPreset(preset) : { id: uid(), name: name.trim(), icon: '✨', color: '#22c55e', createdAt: now };
  // своё время у привычки («Чтение» в 21:00) — оно же и напоминание; у остальных напоминание отдельно
  const h = cleanHabit({
    ...base,
    ...(preset?.time ? (time ? { time, ...(time === preset.time ? {} : { part: undefined }) } : { remindOff: true }) : time ? { remind: time } : {}),
  });
  const p = await loadPlanner();
  const habits = p.habits ?? [];
  const same = habits.find((x) => !x.deleted && !x.archived && x.name.toLowerCase() === h.name.toLowerCase());
  if (!same) {
    await savePlanner({ ...p, days: p.days ?? {}, habits: [...habits, h] });
    window.dispatchEvent(new Event('sm-planner-changed'));
    syncSoon(300);
  }
  const made = same ?? h;
  return {
    id: 'habits',
    title: made.name,
    sub: t('Каждый день'),
    emoji: made.icon,
    remind: !same && time ? { kind: 'daily', time } : morningPlan(),
    open: () => showOnToday('.td-habits'),
  };
}

/** Цель и первый шаг; у шага есть день — он сразу задача с напоминанием, связанная с целью */
export async function saveGoal(title: string, step: string, when: When): Promise<Deed | null> {
  await Promise.all([ensureGoals(), ensureTasks()]);
  const name = title.trim();
  const first = step.trim();
  const task = first && when.date ? addTask({ title: first, ...when, tags: [t('цель')], notes: t('Цель: {emoji} {title}', { emoji: '🎯', title: name }) }) : null;
  const g = addGoal({
    title: name,
    unplanned: true,
    stages: first ? [{ id: uid(), title: t('Шаги'), steps: [{ id: uid(), title: first, done: false, ...(task ? { taskId: task.id } : {}) }], taskIds: [] }] : [],
  });
  if (!g) return null;
  await Promise.all([flushGoals(), flushTasks()]);
  return {
    id: 'goals',
    title: g.title,
    sub: first ? t('Первый шаг: {step}', { step: first }) : undefined,
    emoji: g.emoji,
    remind: (task && taskRemind(task, Date.now())) ?? morningPlan(),
    open: () => showOnToday('.td-goals'),
  };
}

/** Карта: центральная тема и ветки */
export async function saveMap(title: string, branches: string[]): Promise<Deed> {
  const name = titleOf(title);
  const list = branches.map((x) => x.trim()).filter(Boolean);
  // текст ставим в темы напрямую: «- [ ]» или «#» в названии — это текст, а не разметка
  const doc = docFromMarkdown(['# 0', ...list.map((_, i) => `- ${i + 1}`)].join('\n'), name);
  const root = doc.sheets[0].root;
  root.text = name;
  root.children.forEach((c, i) => (c.text = list[i]));
  await saveDoc(doc);
  useApp.setState({ docsVersion: Date.now() });
  return { id: 'home', title: name, sub: list.length ? nw(list.length, 'ветка', 'ветки', 'веток') : undefined, remind: morningPlan(), open: () => void openDoc(doc.id) };
}

/** Заметка: первая строка — название, строки с «- » — чек-лист (как в быстрой записи) */
export async function saveNote(text: string): Promise<Deed | null> {
  await ensureNotes();
  const q = quickNote(text);
  const m = q && createNote(q);
  if (!q || !m) return null;
  await flushNotes();
  return { id: 'notes', title: q.title || t('Новая заметка'), remind: morningPlan(), open: go('notes') };
}
