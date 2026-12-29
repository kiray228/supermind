/** «Как пользоваться»: короткие подсказки «хочу → нажмите» (раздел «Помощь и идеи»). Тексты — здесь, окно — HowTo.tsx */
import { create } from 'zustand';
import { openSection } from '../nav/store';
import { openSearch } from '../search/state';
import { useApp } from '../store/appStore';
import { openQuickAdd } from '../tasks/store';
import { createThing } from '../ui/createActions';
import type { SectionId } from '../ui/icons';
import { todayYmd } from '../utils/mapTasks';
import { openVoice } from '../voice/state';
import { t } from '../i18n/index';

export const useHowTo = create<{ open: boolean; panel: boolean }>(() => ({ open: false, panel: false }));
export const openHowTo = () => useHowTo.setState({ open: true });

export interface HowTip {
  id: string;
  /** раздел — значок и цвет; без него значок задаёт окно */
  section?: SectionId;
  want: string;
  how: string;
  /** открыть нужное место */
  run: () => void;
  only?: 'phone' | 'wide';
}

const today = () => useApp.getState().go('today');

export const HOW_TIPS: HowTip[] = [
  {
    id: 'task',
    section: 'tasks',
    want: t('Хочу не забыть о деле'),
    how: t('На «Сегодня» нажмите «+ Задача» и напишите «завтра в 10 позвонить маме». В это время придёт напоминание.'),
    run: () => {
      today();
      openQuickAdd({ hintDate: todayYmd() });
    },
  },
  {
    id: 'voice',
    want: t('Хочу записать, не печатая'),
    how: t('Нажмите на сферу внизу и скажите: «потратил 500 на такси» или «завтра в 9 к врачу».'),
    run: openVoice,
    only: 'phone',
  },
  {
    id: 'voice',
    want: t('Хочу записать, не печатая'),
    how: t('Нажмите «Голосом» в меню слева и скажите: «потратил 500 на такси» или «завтра в 9 к врачу».'),
    run: openVoice,
    only: 'wide',
  },
  {
    id: 'expense',
    section: 'finance',
    want: t('Хочу знать, куда уходят деньги'),
    how: t('На «Сегодня» нажмите «+ трата», введите сумму и выберите категорию. Итоги — в «Финансах».'),
    run: () => {
      today();
      void createThing('expense');
    },
  },
  {
    id: 'habit',
    section: 'habits',
    want: t('Хочу завести привычку'),
    how: t('Откройте «Привычки» → «Библиотека», выберите готовую и отмечайте её каждый день.'),
    run: () => openSection('habits', 'library'),
  },
  {
    id: 'goal',
    section: 'goals',
    want: t('Хочу дойти до большой цели'),
    how: t('В «Целях» нажмите «+», назовите цель и запишите первый маленький шаг.'),
    run: () => void createThing('goal'),
  },
  {
    id: 'map',
    section: 'home',
    want: t('Хочу навести порядок в мыслях'),
    how: t('В «Картах» нажмите «+»: в центре — тема, от неё ветки. Готовые карты — на вкладке «Шаблоны».'),
    run: () => openSection('home', 'recent'),
  },
  {
    id: 'focus',
    section: 'focus',
    want: t('Хочу поработать и не отвлекаться'),
    how: t('В «Фокусе» выберите время и нажмите «Старт». SuperMind подскажет, когда пора отдохнуть.'),
    run: () => openSection('focus', 'pomo'),
  },
  {
    id: 'panel',
    want: t('Хочу другие кнопки внизу'),
    how: t('Откройте «Ещё» → «Нижняя панель» и выберите три раздела, которые нужны чаще всего.'),
    run: () => useHowTo.setState({ panel: true }),
    only: 'phone',
  },
  {
    id: 'search',
    want: t('Хочу найти старую запись'),
    how: t('Нажмите Ctrl+K и напишите любое слово: поиск смотрит задачи, карты, заметки и траты.'),
    run: () => openSearch(),
    only: 'wide',
  },
];
