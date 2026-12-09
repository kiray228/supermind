/** Настроения дня: смайлик и название (те же восемь, что в «Как прошёл день»; оценки — MOOD_SCORE в review/weekly.ts) */
import { t } from '../i18n/index';

export const MOODS: { e: string; name: string }[] = [
  { e: '🤩', name: t('Восторг') },
  { e: '😄', name: t('Отлично') },
  { e: '🙂', name: t('Хорошо') },
  { e: '😐', name: t('Нормально') },
  { e: '😕', name: t('Так себе') },
  { e: '😴', name: t('Устал') },
  { e: '😢', name: t('Грустно') },
  { e: '😡', name: t('Злость') },
];

/** Название настроения по смайлику (с вариационным селектором и без него) */
export function moodName(mood: string | undefined): string {
  const m = (mood ?? '').replace(/️/g, '').trim();
  return MOODS.find((x) => x.e === m)?.name ?? '';
}
