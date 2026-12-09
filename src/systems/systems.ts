/**
 * «Системы жизни» (как шаблоны Notion, но без конструктора): одним касанием — цель, привычки, задачи и карта
 * для большой темы: учёба, спорт, свой бизнес… Чистые данные и сборка; создание — systems/apply.ts.
 */
import type { Habit } from '../types';
import { HABIT_LIBRARY, habitFromPreset } from '../habits/library';
import { cleanHabit } from '../habits/model';
import { GOAL_TEMPLATES, type GoalTemplate } from '../goals/templates';
import { uid } from '../utils/tree';
import { t } from '../i18n/index';

/** Привычка системы: из библиотеки (по названию) или своя */
export type SystemHabit = { lib: string } | (Omit<Habit, 'id' | 'color'> & { color?: string });

export interface LifeSystem {
  id: string;
  emoji: string;
  title: string;
  sub: string;
  color: string;
  /** id шаблона цели или своя цель */
  goal: string | GoalTemplate;
  habits: SystemHabit[];
  /** задачи (без даты, привязаны к цели) */
  tasks: string[];
  /** карта: заголовок и ветки в markdown-списке */
  map?: { title: string; md: string };
}

export const LIFE_SYSTEMS: LifeSystem[] = [
  {
    id: 'study',
    emoji: '🎓',
    title: t('Учёба'),
    sub: t('Курс, расписание и повторение'),
    color: '#6366f1',
    goal: 'course',
    habits: [
      { name: t('Учиться час'), icon: '📖', freq: 'weekdays', days: [1, 2, 3, 4, 5], time: '18:00', duration: 60, part: 'evening' },
      { name: t('Повторение 15 минут'), icon: '🔁', time: '21:00', duration: 15, part: 'evening' },
    ],
    tasks: [t('Составить расписание учёбы'), t('Собрать материалы в одном месте'), t('Выбрать три темы на эту неделю')],
    map: {
      title: t('Учёба'),
      md: [`# ${t('Учёба')}`, `- ${t('Предметы и темы')}`, `- ${t('Расписание')}`, `- ${t('Материалы')}`, `- ${t('Экзамены и сроки')}`, `- ${t('Вопросы')}`].join('\n'),
    },
  },
  {
    id: 'sport',
    emoji: '🏃',
    title: t('Спорт'),
    sub: t('Тренировки, шаги и вода'),
    color: '#f97316',
    goal: 'run10k',
    habits: [{ lib: 'Тренировка' }, { lib: '10 000 шагов' }, { lib: 'Пить воду' }],
    tasks: [t('Составить план тренировок на месяц'), t('Записать стартовые замеры: вес, обхваты, время на 1 км')],
  },
  {
    id: 'business',
    emoji: '💼',
    title: t('Свой бизнес'),
    sub: t('Идея, первые клиенты, план'),
    color: '#3b82f6',
    goal: {
      id: 'clients10',
      emoji: '🚀',
      title: t('Первые 10 клиентов'),
      why: t('Проверить, что идея нужна людям, и заработать первые деньги своим делом.'),
      areaId: 'area-career',
      period: 'quarter',
      mode: 'target',
      target: { start: 0, target: 10, unit: t('клиентов'), step: 1 },
    },
    habits: [
      { name: t('Час на свой бизнес'), icon: '💼', time: '20:00', duration: 60, part: 'evening' },
      { name: t('Написать одному клиенту'), icon: '✉️', freq: 'weekdays', days: [1, 2, 3, 4, 5], part: 'day' },
    ],
    tasks: [t('Описать идею на одной странице'), t('Поговорить с 5 будущими клиентами'), t('Посчитать стартовый бюджет')],
    map: {
      title: t('Бизнес-план'),
      md: [`# ${t('Бизнес-план')}`, `- ${t('Идея')}`, `- ${t('Клиенты')}`, `- ${t('Продукт')}`, `- ${t('Деньги')}`, `- ${t('Продвижение')}`, `- ${t('Риски')}`].join('\n'),
    },
  },
  {
    id: 'money',
    emoji: '💰',
    title: t('Финансы в порядке'),
    sub: t('Бюджет, траты и накопления'),
    color: '#22c55e',
    goal: 'save10',
    habits: [{ lib: 'Записать расходы' }, { lib: 'Без импульсивных покупок' }],
    tasks: [t('Задать бюджет на месяц'), t('Проверить подписки'), t('Посчитать, сколько нужно на 3 месяца жизни')],
  },
  {
    id: 'sleep',
    emoji: '😴',
    title: t('Сон и энергия'),
    sub: t('Режим, вечер без экранов, прогулки'),
    color: '#8b5cf6',
    goal: {
      id: 'sleep30',
      emoji: '😴',
      title: t('Высыпаться 30 дней подряд'),
      why: t('Просыпаться бодрым, меньше кофе и больше сил на важное.'),
      areaId: 'area-health',
      period: 'month',
      mode: 'target',
      target: { start: 0, target: 30, unit: t('дней'), step: 1 },
    },
    habits: [{ lib: 'Лечь спать до 23:00' }, { lib: 'Без экранов перед сном' }, { lib: 'Прогулка' }],
    tasks: [t('Сделать спальню тёмной и прохладной')],
  },
  {
    id: 'reading',
    emoji: '📚',
    title: t('Чтение'),
    sub: t('12 книг за год'),
    color: '#a855f7',
    goal: 'books12',
    habits: [{ lib: 'Чтение' }],
    tasks: [t('Выбрать первые 3 книги'), t('Найти время и место для чтения')],
  },
  {
    id: 'calm',
    emoji: '🧘',
    title: t('Спокойствие'),
    sub: t('Медитация и благодарность'),
    color: '#14b8a6',
    goal: 'meditate30',
    habits: [{ lib: 'Медитация' }, { lib: 'Дневник благодарности' }],
    tasks: [t('Выбрать тихое место для практики')],
  },
];

/** Цель системы: шаблон по id или своя */
export function systemGoal(s: LifeSystem): GoalTemplate | undefined {
  return typeof s.goal === 'string' ? GOAL_TEMPLATES.find((g) => g.id === s.goal) : s.goal;
}

/** Привычки системы готовыми объектами; названия из библиотеки сравниваются с русским ключом и переводом */
export function systemHabits(s: LifeSystem): Habit[] {
  return s.habits.flatMap((h) => {
    if ('lib' in h) {
      const p = HABIT_LIBRARY.find((x) => x.name === t(h.lib) || x.name === h.lib);
      return p ? [habitFromPreset(p)] : [];
    }
    const { color, ...rest } = h;
    return [cleanHabit({ ...rest, id: uid(), color: color ?? s.color, createdAt: Date.now() } as Habit)];
  });
}

/** Привычки, которых у человека ещё нет (по названию без учёта регистра) */
export function newHabitsOnly(list: Habit[], existing: Habit[]): Habit[] {
  const have = new Set(existing.filter((h) => !h.deleted).map((h) => h.name.trim().toLowerCase()));
  return list.filter((h) => !have.has(h.name.trim().toLowerCase()));
}
