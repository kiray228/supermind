/** Телефон, «Сегодня»: разделы в одно касание. На компьютере их показывает меню слева */
import { lazy, Suspense, useMemo, useState } from 'react';
import { SlidersHorizontal } from '@phosphor-icons/react';
import { t } from '../i18n/index';
import { useApp } from '../store/appStore';
import { TAB_INFO } from '../store/phoneNav';
import { IconTile } from '../ui/icons';
import { quickRaw, quickTiles } from './quickNav';
import { firstDay, quickInput, useQuickNav } from './quickNavStore';
import { useWide } from './useWide';
import './quickNav.css';

const QuickNavEditor = lazy(() => import('./QuickNavEditor'));

export function QuickRow({ newcomer, today }: { newcomer: boolean; today: string }) {
  const wide = useWide();
  const prefs = useQuickNav((s) => s.prefs);
  const tabs = useApp((s) => s.tabs);
  const [edit, setEdit] = useState(false);
  const items = useMemo(() => quickTiles(quickInput(prefs, tabs, today)), [prefs, tabs, today]);
  const early = newcomer && !quickRaw(prefs) && firstDay(today);
  if (wide || early) return null;
  return (
    <>
      {!prefs.hide && (
        <nav className="qn" aria-label={t('Быстрый переход')}>
          {items.map((id) => (
            <button key={id} className="qn-b" onClick={() => useApp.getState().go(id)} title={TAB_INFO[id].hint}>
              <IconTile section={id} size="md" />
              <span>{TAB_INFO[id].label}</span>
            </button>
          ))}
          <button className="qn-b" onClick={() => setEdit(true)} aria-haspopup="dialog">
            <IconTile icon={SlidersHorizontal} tone="gray" size="md" />
            <span>{t('Настроить@@quick')}</span>
          </button>
        </nav>
      )}
      {edit && (
        <Suspense fallback={null}>
          <QuickNavEditor onClose={() => setEdit(false)} />
        </Suspense>
      )}
    </>
  );
}
