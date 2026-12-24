/** Какая страница настроек открыта и куда на ней показать. Открыть нужную — openSettings('look') из любого места */
import { create } from 'zustand';
import { useApp } from '../store/appStore';
import type { SettingsPage } from './pages';

interface SettingsNav {
  /** null — список страниц (на компьютере рядом открыта первая) */
  page: SettingsPage | null;
  /** название строки или группы, которую показать и подсветить */
  row: string | null;
}

export const useSettingsNav = create<SettingsNav>(() => ({ page: null, row: null }));

export function openSettings(page: SettingsPage, row: string | null = null): void {
  useSettingsNav.setState({ page, row });
  if (useApp.getState().view !== 'settings') useApp.getState().go('settings');
}

export const closeSettingsPage = (): void => useSettingsNav.setState({ page: null, row: null });

/** Прокрутить к строке и на миг подсветить: страница может ещё достраиваться */
export function revealRow(root: HTMLElement, title: string): () => void {
  let tries = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const find = () => {
    const el = [...root.querySelectorAll<HTMLElement>('.ls-title, .ls-header')].find((x) => x.textContent?.trim() === title);
    const row = el?.closest<HTMLElement>('.ls-row, .ls-header') ?? [...root.querySelectorAll<HTMLElement>('.ls-cell [aria-label]')].find((x) => x.getAttribute('aria-label') === title)?.closest<HTMLElement>('.ls-cell');
    if (!row) {
      if (++tries < 40) timer = setTimeout(find, 50);
      return;
    }
    row.scrollIntoView({ block: 'center' });
    row.classList.add('is-found');
    timer = setTimeout(() => row.classList.remove('is-found'), 1800);
  };
  find();
  return () => clearTimeout(timer);
}
