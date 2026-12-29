/** Планета на «Сегодня»: показывать или нет (общая настройка для устройств) и последний день, когда приложение открывали */
import { shareLocal } from '../store/sharedPrefs';

const KEY = 'sm-planet-today';
const VISIT = 'sm-planet-visit';

export function planetOnToday(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

export function setPlanetOnToday(on: boolean) {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, '0');
  } catch {
    /* хранилище недоступно */
  }
  void shareLocal(KEY);
  window.dispatchEvent(new Event('sm-planet-pref'));
}

/** Прошлый день, когда открывали приложение на этом устройстве, и отметка о сегодняшнем */
export function takeVisit(today: string): string | null {
  try {
    const was = localStorage.getItem(VISIT);
    if (was !== today) localStorage.setItem(VISIT, today);
    return was;
  } catch {
    return null;
  }
}
