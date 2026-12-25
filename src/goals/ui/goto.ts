/** Переходы между «Целями» и «Сегодня» */
import { useApp } from '../../store/appStore';
import { openGoal } from '../store';

/** Дождаться элемента на открывшемся экране (раздел грузится по частям) */
function whenShown(selector: string, then: (el: Element) => void) {
  let n = 0;
  const look = () => {
    const el = document.querySelector(selector);
    if (el) then(el);
    else if (n++ < 60) setTimeout(look, 50);
  };
  look();
}

/** Открыть карточку цели из другого раздела: «Цели» при входе и выходе сбрасывают открытую цель, поэтому сначала раздел */
export function goGoal(id: string) {
  useApp.getState().go('goals');
  whenShown('.gl-page', () => openGoal(id));
}

/**
 * Показать шаги целей на «Сегодня». Переход — после закрытия уведомления, из которого сюда попадают:
 * уведомление, закрытое одновременно со сменой раздела, остаётся висеть.
 */
export function goTodaySteps() {
  setTimeout(() => {
    useApp.getState().go('today');
    whenShown('.td-goals', (el) => el.scrollIntoView({ block: 'center' }));
  }, 250);
}
