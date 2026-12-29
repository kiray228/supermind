/** Открыть «Сегодня» и показать там созданное: прокрутить к нему и на миг подсветить */
import { useApp } from '../store/appStore';

const FLASH_MS = 1800;

export function showOnToday(selector: string): void {
  if (useApp.getState().view !== 'today') useApp.getState().go('today');
  let tries = 0;
  const find = () => {
    const el = document.querySelector<HTMLElement>(`.td-page :is(${selector})`);
    // раздел ещё загружается или запись только что сохранилась
    if (!el) return void (++tries < 60 && setTimeout(find, 100));
    const box = el.closest<HTMLElement>('.td-row-wrap, .td-group, .td-card') ?? el;
    const calm = document.documentElement.dataset.motion === 'lite' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    box.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
    box.classList.add('td-flash');
    setTimeout(() => box.classList.remove('td-flash'), FLASH_MS);
  };
  // окно знакомства ещё закрывается
  setTimeout(find, 250);
}
