/** Сохранить привычки таблицей (CSV): из «Данные и копии» и со страницы «Мои» */
import { t } from '../i18n/index';
import { downloadText } from '../io/download';
import { toast } from '../store/appStore';
import type { PlannerData } from '../types';
import { todayYmd } from '../utils/mapTasks';

export async function saveHabitsTable(p?: PlannerData): Promise<void> {
  try {
    const [{ loadPlannerData }, { habitsCsv }] = await Promise.all([import('../journal/data'), import('./table')]);
    const today = todayYmd();
    const csv = habitsCsv(p ?? (await loadPlannerData()), today);
    if (!csv) return toast(t('Отметок привычек пока нет'));
    await downloadText(csv, `${t('Привычки')} ${today}.csv`, 'text/csv');
  } catch {
    toast(t('Не удалось сохранить файл'));
  }
}
