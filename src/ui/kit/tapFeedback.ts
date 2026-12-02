/**
 * Тихий щелчок выбора для обычной разметки: вкладки, сегменты, метки, дни, переключатели.
 * «Удалить» в меню — чуть заметнее.
 * Новые компоненты (src/ui/kit) откликаются сами; второй отклик подряд гасит ограничение частоты (haptics.ts).
 */
import { hapticSelection, hapticTick } from '../haptics';

/** Уже выбранное не откликается: ничего не изменилось */
const PICKS = [
  '.segmented > button:not(.active)',
  '.tab-item:not(.active)',
  'button.chip',
  '.cv-cell',
].join(', ');
const REMOVES = '.sh-item.is-danger';
const TOGGLES = '.switch, label > input[type="checkbox"]';

let started = false;

export function installTapFeedback() {
  if (started) return;
  started = true;
  // до обработчиков: отклик — в момент касания-подтверждения, а не после отрисовки
  document.addEventListener(
    'click',
    (e) => {
      const el = e.isTrusted && e.target instanceof Element ? e.target.closest<HTMLButtonElement>(`${PICKS}, ${REMOVES}`) : null;
      if (!el || el.disabled) return;
      if (el.matches(REMOVES)) hapticTick();
      else hapticSelection();
    },
    true,
  );
  document.addEventListener(
    'change',
    (e) => {
      if (e.isTrusted && e.target instanceof Element && e.target.matches(TOGGLES)) hapticSelection();
    },
    true,
  );
}
