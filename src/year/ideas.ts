/**
 * Подсказки для «Плана на год» по сферам жизни: цель, первые шаги (то, что реально сделать на этой неделе) и привычки,
 * которые к ней ведут. Где есть готовый шаблон цели — берём его этапы и способ счёта.
 */
import { t } from '../i18n/index';
import { GOAL_TEMPLATES, type GoalTemplate } from '../goals/templates';
import { HABIT_LIBRARY, type HabitPreset } from '../habits/library';
import { LIFE_SYSTEMS, systemGoal } from '../systems/systems';

export interface YearIdea {
  id: string;
  emoji: string;
  title: string;
  areaId: string;
  steps: string[];
  /** названия привычек из библиотеки */
  habits: string[];
  tpl?: GoalTemplate;
}

export interface YearSphere {
  id: string;
  emoji: string;
  label: string;
  ideas: YearIdea[];
}

const tplOf = (id: string) => GOAL_TEMPLATES.find((x) => x.id === id) ?? LIFE_SYSTEMS.map(systemGoal).find((x) => x?.id === id);

/** Подсказка из готового шаблона цели */
function from(id: string, areaId: string, steps: string[], habits: string[]): YearIdea {
  const tpl = tplOf(id)!;
  return { id, emoji: tpl.emoji, title: tpl.title, areaId, steps, habits, tpl };
}
const own = (id: string, emoji: string, title: string, areaId: string, steps: string[], habits: string[]): YearIdea => ({ id, emoji, title, areaId, steps, habits });

export const YEAR_SPHERES: YearSphere[] = [
  {
    id: 'health',
    emoji: '💪',
    label: t('Здоровье'),
    ideas: [
      from('run10k', 'area-health', [t('Выйти на первую пробежку на 15 минут'), t('Купить удобные кроссовки')], [t('Пробежка'), t('Зарядка')]),
      own('sleep', '😴', t('Высыпаться каждый день'), 'area-health', [t('Убрать телефон из спальни'), t('Лечь сегодня на полчаса раньше')], [t('Лечь спать до 23:00'), t('Без экранов перед сном')]),
      from('weight5', 'area-health', [t('Записать вес и замеры'), t('Составить меню на неделю')], [t('10 000 шагов'), t('Без сладкого'), t('Тренировка')]),
      own('checkup', '🩺', t('Пройти обследования у врачей'), 'area-health', [t('Записаться к терапевту'), t('Записаться к стоматологу')], [t('Витамины'), t('Прогулка')]),
    ],
  },
  {
    id: 'money',
    emoji: '💰',
    label: t('Деньги'),
    ideas: [
      from('cushion', 'area-finance', [t('Посчитать, сколько нужно на 3 месяца жизни'), t('Открыть накопительный счёт')], [t('Отложить деньги'), t('Записать расходы')]),
      own('debt', '🏦', t('Закрыть кредит'), 'area-finance', [t('Выписать все долги и ставки'), t('Посчитать, сколько можно платить сверх платежа')], [t('Без импульсивных покупок'), t('Проверить бюджет')]),
      from('save10', 'area-finance', [t('Посчитать доходы и расходы за месяц'), t('Открыть накопительный счёт')], [t('Записать расходы'), t('Отложить деньги')]),
      own('buy', '🏡', t('Накопить на большую покупку'), 'area-finance', [t('Узнать точную цену'), t('Открыть накопительный счёт')], [t('Отложить деньги'), t('Без импульсивных покупок')]),
    ],
  },
  {
    id: 'family',
    emoji: '👨‍👩‍👧',
    label: t('Семья'),
    ideas: [
      own('evening', '🎲', t('Вечер с семьёй каждую неделю'), 'area-family', [t('Договориться о дне недели'), t('Выбрать первую игру или фильм')], [t('Время с семьёй')]),
      own('parents', '🫶', t('Чаще видеться с родителями'), 'area-family', [t('Позвонить и договориться о встрече'), t('Записать дни рождения родных')], [t('Позвонить родителям')]),
      own('vacation', '🏖️', t('Съездить в отпуск всей семьёй'), 'area-family', [t('Спросить, куда хочет каждый'), t('Выбрать даты отпуска')], [t('Отложить деньги')]),
      own('album', '📷', t('Собрать семейный альбом'), 'area-family', [t('Отобрать 20 любимых фото'), t('Попросить у родных старые снимки')], [t('Время с семьёй')]),
    ],
  },
  {
    id: 'study',
    emoji: '📚',
    label: t('Учёба'),
    ideas: [
      from('english', 'area-growth', [t('Пройти тест на свой уровень'), t('Выбрать приложение или преподавателя')], [t('Английский')]),
      from('books12', 'area-growth', [t('Выбрать первые 3 книги'), t('Прочитать первые 10 страниц')], [t('Чтение')]),
      from('course', 'area-growth', [t('Выбрать курс'), t('Пройти первый урок')], [t('Онлайн-курс'), t('Подкаст или лекция')]),
      own('driving', '🚗', t('Получить права'), 'area-growth', [t('Выбрать автошколу'), t('Собрать документы')], [t('Онлайн-курс')]),
    ],
  },
  {
    id: 'work',
    emoji: '🚀',
    label: t('Дело'),
    ideas: [
      from('job', 'area-career', [t('Обновить резюме'), t('Список компаний мечты')], [t('Главная задача утром'), t('Глубокая работа')]),
      from('clients10', 'area-career', [t('Описать идею на одной странице'), t('Поговорить с 5 будущими клиентами')], [t('Глубокая работа'), t('Обзор недели')]),
      own('income', '📈', t('Зарабатывать больше'), 'area-career', [t('Выписать свои результаты за год'), t('Договориться о разговоре про зарплату')], [t('Главная задача утром'), t('Обзор недели')]),
      own('portfolio', '🗂️', t('Собрать портфолио'), 'area-career', [t('Выбрать три лучшие работы'), t('Попросить один отзыв')], [t('Глубокая работа')]),
    ],
  },
  {
    id: 'rest',
    emoji: '🎨',
    label: t('Отдых'),
    ideas: [
      from('trip', 'area-fun', [t('Выбрать страну и даты'), t('Посчитать бюджет поездки')], [t('Отложить деньги')]),
      from('guitar', 'area-fun', [t('Взять гитару у друзей или напрокат'), t('Выучить первый аккорд')], [t('Подкаст или лекция')]),
      own('hobby', '🧩', t('Найти занятие для души'), 'area-fun', [t('Попробовать одно занятие в выходные'), t('Вспомнить, что нравилось в детстве')], [t('Дневник благодарности')]),
      own('nature', '🏕️', t('Чаще выбираться на природу'), 'area-fun', [t('Выбрать место для первой вылазки'), t('Позвать друзей на прогулку')], [t('Прогулка')]),
    ],
  },
];

export const YEAR_IDEAS: YearIdea[] = YEAR_SPHERES.flatMap((s) => s.ideas);
export const ideaOf = (id: string | undefined): YearIdea | undefined => (id ? YEAR_IDEAS.find((x) => x.id === id) : undefined);

/** Первые шаги для своей цели: подходят к чему угодно */
export const COMMON_STEPS: string[] = [t('Уделить этому 15 минут'), t('Записать, с чего начать'), t('Спросить совета у того, кто уже смог')];
const COMMON_HABITS: string[] = [t('Главная задача утром'), t('План на день'), t('Обзор недели')];

/** Что подсказать на экране цели */
export function hintsFor(idea: string | undefined, areaId: string | undefined): { steps: string[]; habits: string[] } {
  const i = ideaOf(idea);
  if (i) return { steps: i.steps, habits: i.habits };
  const near = YEAR_IDEAS.filter((x) => x.areaId === areaId).flatMap((x) => x.habits);
  return { steps: COMMON_STEPS, habits: near.length ? [...new Set(near)].slice(0, 3) : COMMON_HABITS };
}

export const presetOf = (name: string): HabitPreset | undefined => HABIT_LIBRARY.find((x) => x.name === name);

export const YEAR_WORDS: string[] = [t('Смелость'), t('Спокойствие'), t('Здоровье'), t('Рост'), t('Свобода'), t('Радость'), t('Порядок'), t('Семья'), t('Равновесие')];
