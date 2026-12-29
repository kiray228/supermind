/**
 * Открыть «План на год» откуда угодно: «Сегодня», «Цели», поиск. Лист рисуется в своём корне React поверх приложения:
 * карточка, из которой его открыли, может исчезнуть (план готов), а лист останется. Код листа грузится при первом открытии.
 */
import type { Root } from 'react-dom/client';
import { toast } from '../store/appStore';
import { todayYmd } from '../utils/mapTasks';
import { t } from '../i18n/index';
import { planYear } from './plan';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let opening = false;

function close() {
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
}

export async function openYearPlan(year: number = planYear(todayYmd())) {
  if (opening) return;
  opening = true;
  try {
    const [{ createRoot }, { YearSheet }, goals, tasks] = await Promise.all([import('react-dom/client'), import('./YearSheet'), import('../goals/store'), import('../tasks/store')]);
    await Promise.all([goals.ensureGoals(), tasks.ensureTasks()]);
    goals.ensureGoalPlanner();
    close();
    host = document.createElement('div');
    host.className = 'yp-host';
    document.body.appendChild(host);
    root = createRoot(host);
    const mine = root;
    // закрытие приходит из обработчика внутри этого же корня — размонтировать после него
    root.render(<YearSheet year={year} onClose={() => setTimeout(() => root === mine && close(), 0)} />);
  } catch {
    toast(t('Не удалось открыть план. Проверьте интернет и попробуйте ещё раз'));
  } finally {
    opening = false;
  }
}
