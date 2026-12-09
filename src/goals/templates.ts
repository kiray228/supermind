/**
 * Шаблоны целей (как у Strides): готовая цель одним касанием — название, «зачем», сфера, срок, способ счёта
 * и этапы с шагами. Снимают страх пустого листа; всё можно поменять перед созданием.
 */
import type { Goal, GoalPeriod, GoalStage, GoalTarget, ProgressMode } from './model';
import { uid } from '../utils/tree';
import { t } from '../i18n/index';

export interface GoalTemplate {
  id: string;
  emoji: string;
  title: string;
  why: string;
  areaId: string;
  period: GoalPeriod;
  mode: ProgressMode;
  target?: Omit<GoalTarget, 'current'>;
  stages?: { title: string; steps: string[] }[];
}

export const GOAL_TEMPLATES: GoalTemplate[] = [
  {
    id: 'books12',
    emoji: '📚',
    title: t('Прочитать 12 книг за год'),
    why: t('Книга в месяц — двенадцать новых идей за год вместо ленты.'),
    areaId: 'area-growth',
    period: 'year',
    mode: 'target',
    target: { start: 0, target: 12, unit: t('книг'), step: 1 },
  },
  {
    id: 'run10k',
    emoji: '🏃',
    title: t('Пробежать 10 км'),
    why: t('Больше сил и энергии, крепкое сердце — и гордость за себя на финише.'),
    areaId: 'area-health',
    period: 'quarter',
    mode: 'stages',
    stages: [
      { title: t('Втянуться'), steps: [t('Купить удобные кроссовки'), t('3 пробежки по 2–3 км в неделю')] },
      { title: t('Набрать объём'), steps: [t('Пробежать 5 км без остановки'), t('Длинная пробежка 7 км')] },
      { title: t('Финиш'), steps: [t('Выбрать забег или маршрут'), t('Пробежать 10 км')] },
    ],
  },
  {
    id: 'cushion',
    emoji: '🐷',
    title: t('Подушка безопасности на 3 месяца'),
    why: t('Спокойствие, если что-то пойдёт не так: болезнь, смена работы, ремонт.'),
    areaId: 'area-finance',
    period: 'year',
    mode: 'savings',
  },
  {
    id: 'weight5',
    emoji: '⚖️',
    title: t('Сбросить 5 кг'),
    why: t('Лёгкость, здоровье и любимая одежда снова впору.'),
    areaId: 'area-health',
    period: 'quarter',
    mode: 'target',
    target: { start: 0, target: 5, unit: t('кг'), step: 0.5 },
  },
  {
    id: 'english',
    emoji: '🗣️',
    title: t('Английский до уровня B1'),
    why: t('Свободно путешествовать, смотреть фильмы в оригинале и открыть новые возможности в работе.'),
    areaId: 'area-growth',
    period: 'year',
    mode: 'stages',
    stages: [
      { title: t('Основа'), steps: [t('Заниматься 20 минут в день'), t('Выучить 500 слов')] },
      { title: t('Практика'), steps: [t('Посмотреть сериал с субтитрами'), t('10 разговорных занятий')] },
      { title: t('Проверка'), steps: [t('Пройти тест на уровень')] },
    ],
  },
  {
    id: 'meditate30',
    emoji: '🧘',
    title: t('Медитировать 30 дней подряд'),
    why: t('Меньше тревоги, больше ясности — и привычка, которая останется.'),
    areaId: 'area-health',
    period: 'month',
    mode: 'target',
    target: { start: 0, target: 30, unit: t('дней'), step: 1 },
  },
  {
    id: 'job',
    emoji: '💼',
    title: t('Найти работу мечты'),
    why: t('Делать то, что нравится, и получать за это достойно.'),
    areaId: 'area-career',
    period: 'quarter',
    mode: 'stages',
    stages: [
      { title: t('Понять, чего хочу'), steps: [t('Список компаний мечты'), t('Обновить резюме')] },
      { title: t('Отклики'), steps: [t('20 откликов'), t('5 собеседований')] },
      { title: t('Выбор'), steps: [t('Получить оффер')] },
    ],
  },
  {
    id: 'trip',
    emoji: '✈️',
    title: t('Путешествие мечты'),
    why: t('Новые места и впечатления, которые останутся на всю жизнь.'),
    areaId: 'area-fun',
    period: 'year',
    mode: 'stages',
    stages: [
      { title: t('План'), steps: [t('Выбрать страну и даты'), t('Посчитать бюджет поездки')] },
      { title: t('Подготовка'), steps: [t('Накопить на поездку'), t('Купить билеты'), t('Забронировать жильё')] },
      { title: t('Поездка'), steps: [t('Поехать!')] },
    ],
  },
  {
    id: 'save10',
    emoji: '💰',
    title: t('Откладывать 10% дохода'),
    why: t('Деньги начинают работать на меня, а не уходить незаметно.'),
    areaId: 'area-finance',
    period: 'quarter',
    mode: 'stages',
    stages: [
      { title: t('Начать'), steps: [t('Посчитать доходы и расходы за месяц'), t('Открыть накопительный счёт')] },
      { title: t('Привычка'), steps: [t('Отложить 10% в первый месяц'), t('Во второй месяц'), t('В третий месяц')] },
    ],
  },
  {
    id: 'guitar',
    emoji: '🎸',
    title: t('Научиться играть на гитаре'),
    why: t('Играть любимые песни для себя и друзей.'),
    areaId: 'area-fun',
    period: 'quarter',
    mode: 'stages',
    stages: [
      { title: t('Аккорды'), steps: [t('Выучить Am, C, G, Em'), t('Чисто менять аккорды')] },
      { title: t('Песни'), steps: [t('Первая простая песня'), t('Ещё две песни')] },
      { title: t('Выступление'), steps: [t('Сыграть песню для друзей')] },
    ],
  },
  {
    id: 'course',
    emoji: '🎓',
    title: t('Пройти онлайн-курс'),
    why: t('Новый навык, который пригодится в работе.'),
    areaId: 'area-growth',
    period: 'quarter',
    mode: 'stages',
    stages: [
      { title: t('Старт'), steps: [t('Выбрать курс'), t('Записать время занятий в календарь')] },
      { title: t('Учёба'), steps: [t('Пройти половину курса'), t('Пройти весь курс')] },
      { title: t('Итог'), steps: [t('Получить сертификат')] },
    ],
  },
  {
    id: 'pushups100',
    emoji: '💪',
    title: t('100 отжиманий'),
    why: t('Сильное тело и уверенность в себе.'),
    areaId: 'area-health',
    period: 'quarter',
    mode: 'target',
    target: { start: 0, target: 100, unit: t('отжиманий'), step: 5 },
  },
];

const stageOf = (s: { title: string; steps: string[] }): GoalStage => ({
  id: uid(),
  title: s.title,
  steps: s.steps.map((title) => ({ id: uid(), title, done: false })),
  taskIds: [],
});

/** Заготовка цели из шаблона: всё, что нужно редактору (сфера — только если такая есть у человека) */
export function presetFromTemplate(tpl: GoalTemplate, areaIds: string[]): Partial<Goal> {
  return {
    title: tpl.title,
    emoji: tpl.emoji,
    why: tpl.why,
    period: tpl.period,
    mode: tpl.mode,
    ...(areaIds.includes(tpl.areaId) ? { areaId: tpl.areaId } : {}),
    ...(tpl.target ? { target: { ...tpl.target, current: tpl.target.start } } : {}),
    ...(tpl.stages ? { stages: tpl.stages.map(stageOf) } : {}),
  };
}
