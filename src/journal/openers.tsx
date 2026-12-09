/**
 * Открыть листы дневника откуда угодно: «В этот день» и «Год в пикселях».
 * Лист рисуется в своём корне React поверх приложения — разделам не нужно его монтировать; код листов грузится при первом открытии.
 */
import type { Root } from 'react-dom/client';

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function closeJournalSheet() {
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
}

async function mount(render: (onClose: () => void) => React.ReactNode) {
  const { createRoot } = await import('react-dom/client');
  closeJournalSheet();
  host = document.createElement('div');
  host.className = 'jr-host';
  document.body.appendChild(host);
  root = createRoot(host);
  const mine = root;
  // закрытие приходит из обработчика внутри этого же корня — размонтировать после него
  root.render(render(() => setTimeout(() => root === mine && closeJournalSheet(), 0)));
}

/** Лист «В этот день»: что было в этот день в прошлые годы. Без даты — сегодня */
export async function openOnThisDay(ymd?: string) {
  const [{ OnThisDaySheet }, { todayYmd }] = await Promise.all([import('./OnThisDay'), import('../utils/mapTasks')]);
  await mount((onClose) => <OnThisDaySheet ymd={ymd ?? todayYmd()} onClose={onClose} />);
}

/** Лист «Год в пикселях». Без года — нынешний */
export async function openYearPixels(year?: number) {
  const { YearPixelsSheet } = await import('./YearPixels');
  await mount((onClose) => <YearPixelsSheet year={year} onClose={onClose} />);
}
