/** Окно «Дневник в PDF»: за какой период сохранить. Выбор сразу собирает файл */
import { useEffect, useState } from 'react';
import { t } from '../i18n/index';
import { toast } from '../store/appStore';
import { ChoiceSheet } from '../ui/kit/Choice';
import { todayYmd } from '../utils/mapTasks';
import type { DiaryPeriod } from './diaryCore';

/** Собрать и сохранить дневник: год с фото собирается несколько секунд — об этом сразу сообщение */
export async function saveDiary(period: DiaryPeriod): Promise<void> {
  try {
    toast(t('Собираю дневник…'));
    const { exportDiary } = await import('./diaryExport');
    if (await exportDiary(period)) toast(t('Дневник сохранён'));
    else toast(t('За этот период записей нет'));
  } catch {
    toast(t('Не удалось сохранить файл'));
  }
}

export function DiarySheet({ onClose }: { onClose: () => void }) {
  const [years, setYears] = useState<number[]>([]);
  useEffect(() => {
    let alive = true;
    void import('./diaryExport')
      .then((m) => m.loadDiaryYears())
      .then((y) => alive && setYears(y))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  const now = Number(todayYmd().slice(0, 4));
  const list = years.includes(now) ? years : [now, ...years];
  return (
    <ChoiceSheet<DiaryPeriod>
      title={t('Дневник в PDF')}
      options={[
        { value: 'month', label: t('Этот месяц') },
        ...list.slice(0, 12).map((y) => ({ value: `${y}` as DiaryPeriod, label: String(y) })),
        ...(list.length > 1 ? [{ value: 'all' as const, label: t('За всё время') }] : []),
      ]}
      pick={(v) => {
        onClose();
        void saveDiary(v);
      }}
      onClose={onClose}
    />
  );
}
