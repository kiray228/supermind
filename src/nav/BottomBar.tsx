/**
 * Нижняя панель телефона. На главных экранах («Сегодня» и «Ещё») — главная: разделы на выбор, микрофон, «Ещё».
 * В разделе — его собственная: «Главная» · вкладки раздела · главное действие. Выход всегда на одном месте.
 */
import { Fragment, lazy, Suspense, useLayoutEffect, useRef, useState } from 'react';
import { House, Plus, type Icon } from '@phosphor-icons/react';
import { defaultHub, isHub, useApp, type PhoneTab, type View } from '../store/appStore';
import { TAB_INFO } from '../store/phoneNav';
import { useTasks } from '../tasks/store';
import { isActive } from '../tasks/model';
import { todayYmd } from '../utils/mapTasks';
import { tabIcon } from '../ui/tabIcons';
import { SyncDot } from '../ui/SyncBadge';
import { VoiceFab } from '../voice/VoiceButton';
import { openVoice } from '../voice/state';
import { hapticSelection } from '../ui/haptics';
import { t } from '../i18n/index';
import { navSpec, openSections, runAction, selectTab, useNav } from './store';
import type { NavTab } from './types';
import { HoldHint, learnHold } from './HoldHint';
import { useHold } from './useHold';
import './quickNavStore';
import './nav.css';

const SectionsSheet = lazy(() => import('./SectionsSheet'));

export function BottomBar() {
  const view = useApp((s) => s.view);
  const tabs = useApp((s) => s.tabs);
  const sheet = useNav((s) => s.sheet);
  const hub = isHub(view, tabs);
  // превращение панели — только при переходе между главной и разделом, не при запуске
  const [bar, setBar] = useState({ hub, morph: false });
  if (bar.hub !== hub) setBar({ hub, morph: true });
  return (
    <>
      {hub ? <MainBar view={view} morph={bar.morph} /> : <SectionBar view={view} morph={bar.morph} />}
      {sheet && (
        <Suspense fallback={null}>
          <SectionsSheet />
        </Suspense>
      )}
    </>
  );
}

/** Задач на сегодня и просроченных — число на вкладке */
export const useTodayCount = () =>
  useTasks((s) => {
    const today = todayYmd();
    return s.data ? s.data.tasks.filter((x) => isActive(x) && !!x.date && x.date <= today).length : 0;
  });

function MainBar({ view, morph }: { view: View; morph: boolean }) {
  const go = useApp((s) => s.go);
  const tabs = useApp((s) => s.tabs);
  const todayCount = useTodayCount();
  const all: PhoneTab[] = [...tabs, 'more'];
  return (
    <nav className={`tabbar${morph ? ' is-morph' : ''}`} aria-label={t('Разделы')}>
      {all.map((id, i) => {
        const on = view === id;
        const n = id === 'today' || (id === 'tasks' && !tabs.includes('today')) ? todayCount : 0;
        const I = tabIcon(id);
        return (
          <Fragment key={id}>
            <button className={`tab-item${on ? ' active' : ''}`} onClick={() => go(id)} aria-current={on ? 'page' : undefined}>
              <span className="nav-ico">
                <I size={26} weight={on ? 'fill' : 'regular'} />
                {n > 0 && <i className="nav-badge">{n > 99 ? '99+' : n}</i>}
                {id === 'more' && <SyncDot />}
              </span>
              <span>{TAB_INFO[id].label}</span>
            </button>
            {i === 1 && <VoiceFab />}
          </Fragment>
        );
      })}
    </nav>
  );
}

function SectionBar({ view, morph }: { view: View; morph: boolean }) {
  const go = useApp((s) => s.go);
  const tabs = useApp((s) => s.tabs);
  const back = useApp((s) => s.backTab) ?? defaultHub(tabs);
  const spec = useNav((s) => navSpec(s, view));
  const home = useHold(() => go(back), () => (learnHold('home'), openSections()));
  const name = view === 'settings' ? t('Настройки') : (TAB_INFO[view as PhoneTab]?.title ?? '');
  if (spec.hidden) return null;
  return (
    <nav className={`secbar${morph ? ' is-morph' : ''}${spec.tabs.length ? '' : ' no-tabs'}`} aria-label={name}>
      <button className="sb-round sb-home" {...home} aria-label={t('Главная: {name}. Удерживайте, чтобы выбрать раздел', { name: TAB_INFO[back].title })} aria-haspopup="dialog">
        <House size={25} weight="fill" />
      </button>
      {spec.tabs.length > 0 && <SectionTabs key={view} view={view} tabs={spec.tabs} active={spec.active} />}
      {spec.action ? <SectionAction view={view} label={spec.action.label} icon={spec.action.icon ?? Plus} /> : <VoiceFab />}
      <HoldHint key={'hint-' + view} action={!!spec.action} />
    </nav>
  );
}

/** Вкладки раздела: ширина — по подписи, под открытой — стеклянная подложка, которая переезжает */
function SectionTabs({ view, tabs, active }: { view: View; tabs: readonly NavTab[]; active?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const index = tabs.findIndex((x) => x.id === active);
  const labels = tabs.map((x) => x.label).join('|');
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    // крупный шрифт в системе или длинные слова: подписи чуть мельче, но целиком
    const fit = () => {
      el.style.removeProperty('--sb-fit');
      const over = Math.max(1, ...[...el.querySelectorAll<HTMLElement>('.sb-tab > span')].map((s) => s.scrollWidth / Math.max(1, s.clientWidth)));
      if (over > 1.01) el.style.setProperty('--sb-fit', Math.max(0.82, 0.98 / over).toFixed(3));
    };
    const place = () => {
      const b = el.querySelectorAll<HTMLElement>('.sb-tab')[index];
      const p = pill.current;
      if (!p) return;
      p.style.opacity = b ? '' : '0';
      if (!b) return;
      p.style.left = '0';
      p.style.width = `${b.offsetWidth}px`;
      p.style.transform = `translate3d(${b.offsetLeft}px, 0, 0)`;
    };
    fit();
    place();
    const ro = new ResizeObserver(() => (fit(), place()));
    ro.observe(el);
    return () => ro.disconnect();
  }, [index, labels]);
  return (
    <div ref={box} className="sb-caps">
      <span ref={pill} className="sb-pill" aria-hidden="true" />
      {tabs.map((x, i) => {
        const on = i === index;
        const I = x.icon;
        return (
          <button
            key={x.id}
            className={`sb-tab${on ? ' active' : ''}`}
            onClick={() => {
              hapticSelection();
              selectTab(view, x.id);
            }}
            aria-current={on ? 'page' : undefined}
          >
            <I size={24} weight={on ? 'fill' : 'regular'} aria-hidden="true" />
            <span>{x.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function SectionAction({ view, label, icon: I }: { view: View; label: string; icon: Icon }) {
  const hold = useHold(() => runAction(view), () => (learnHold('voice'), openVoice()));
  return (
    <button className="sb-round sb-add" {...hold} aria-label={t('{action}. Удерживайте, чтобы сказать голосом', { action: label })} title={label}>
      <I size={27} weight="bold" />
    </button>
  );
}
