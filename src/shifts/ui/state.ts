/** Какое окно графика смен открыто. Отдельно от окон: открыть их можно, не загружая сами окна */
import { create } from 'zustand';
import type { ID } from '../../types';

interface ShiftUi {
  /** график смен: месяц, итоги, отпуск; plan — какой показать */
  plan: { id?: ID } | null;
  /** настройка графика; id нет — новый */
  edit: { id?: ID } | null;
  /** один день графика */
  day: { plan: ID; date: string } | null;
}

export const useShiftUi = create<ShiftUi>(() => ({ plan: null, edit: null, day: null }));

/** «График смен» из меню, поиска и настроек: графиков нет — сразу форма нового */
export const openShifts = (id?: ID) => useShiftUi.setState({ plan: { id } });
export const openShiftEditor = (id?: ID) => useShiftUi.setState({ edit: { id } });
export const openShiftDay = (plan: ID, date: string) => useShiftUi.setState({ day: { plan, date } });
export const closeShifts = (what: keyof ShiftUi) => useShiftUi.setState({ [what]: null });
