/**
 * «Настройки»: на телефоне — короткий список страниц, на компьютере — список слева и страница справа.
 * Сами страницы — в src/settings; открыть нужную из другого места — openSettings('look').
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Bell, CalendarBlank, CloudArrowUp, HardDrives, Info, MagnifyingGlass, Palette, ShieldCheck, X, type Icon } from '@phosphor-icons/react';
import { isAndroidApp, isNative } from '../platform';
import { t } from '../i18n/index';
import { useSectionNav } from '../nav/store';
import { PageTitle } from '../nav/PageTitle';
import { useWide } from '../nav/useWide';
import { AboutPage } from '../settings/AboutPage';
import { AccountPage } from '../settings/AccountPage';
import { CalendarPage } from '../settings/CalendarPage';
import { DayPage } from '../settings/DayPage';
import { LookPage } from '../settings/LookPage';
import { closeSettingsPage, revealRow, useSettingsNav } from '../settings/nav';
import { findSettings, SETTINGS_PAGES, type SettingRef, type SettingsPage } from '../settings/pages';
import { PrivacyPage } from '../settings/PrivacyPage';
import { useApp } from '../store/appStore';
import { useCloud } from '../store/cloud';
import { useAppUpdate } from '../ui/appUpdate';
import { DataCard } from '../ui/DataCard';
import { onBack } from '../ui/dialogs';
import { IconTile } from '../ui/icons';
import type { Tone } from '../ui/sections';
import { ListRow, ListSection } from '../ui/list';
import { InboxHost, useSupportAdmin } from '../ui/SupportInbox';
import './settings.css';

const PAGE_ICON: Record<SettingsPage, [Icon, Tone]> = {
  account: [CloudArrowUp, 'blue'],
  day: [Bell, 'red'],
  look: [Palette, 'violet'],
  calendar: [CalendarBlank, 'orange'],
  privacy: [ShieldCheck, 'green'],
  data: [HardDrives, 'teal'],
  about: [Info, 'gray'],
};

const PAGE_BODY: Record<SettingsPage, () => ReactNode> = {
  account: () => <AccountPage />,
  day: () => <DayPage />,
  look: () => <LookPage />,
  calendar: () => <CalendarPage />,
  privacy: () => <PrivacyPage />,
  data: () => <DataCard />,
  about: () => <AboutPage />,
};

const open = (page: SettingsPage, row: string | null = null) => useSettingsNav.setState({ page, row });

export default function Settings() {
  const { page, row } = useSettingsNav();
  const wide = useWide();
  const body = useRef<HTMLDivElement>(null);
  /** на компьютере справа всегда открыта какая-то страница */
  const cur = page ?? (wide ? 'account' : null);
  const info = cur ? SETTINGS_PAGES.find((p) => p.id === cur) : undefined;
  const inPage = !!page && !wide;
  useSectionNav('settings', { deep: inPage });

  // «Назад» Android со страницы — к списку настроек; ушли из раздела — в следующий раз снова список
  useEffect(() => {
    if (!inPage) return;
    return onBack(() => (closeSettingsPage(), true));
  }, [inPage]);
  useEffect(
    () => () => {
      if (useApp.getState().view !== 'settings') closeSettingsPage();
    },
    [],
  );
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
    if (row && body.current) return revealRow(body.current, row);
  }, [cur, row]);

  return (
    <div className="page set-view">
      <div className="page-header">
        <IconTile section="settings" size="sm" className="ph-tile" />
        <PageTitle title={inPage && info ? info.title : t('Настройки')} onBack={inPage ? closeSettingsPage : undefined} backTo={t('Настройки')} />
      </div>
      <div className="page-body" ref={body}>
        <div key={wide ? 'wide' : (cur ?? 'list')} className={`settings${wide ? ' is-wide' : ''}`}>
          {!inPage && <PageList current={wide ? cur : null} />}
          {info && cur && (
            <section key={cur} className="set-page" aria-label={info.title}>
              {wide && <h2 className="set-title">{info.title}</h2>}
              {PAGE_BODY[cur]()}
            </section>
          )}
        </div>
      </div>
      <InboxHost />
    </div>
  );
}

/** Семь страниц и поиск по всем настройкам */
function PageList({ current }: { current: SettingsPage | null }) {
  const [q, setQ] = useState('');
  const account = useCloud((s) => s.account);
  const update = useAppUpdate((s) => !!s.update);
  const support = useSupportAdmin();
  const fits = (x: SettingRef) => !x.need || (x.need === 'account' ? !!account : x.need === 'android' ? isAndroidApp() : x.need === 'app' ? isNative() : !isNative());
  const found = findSettings(q).filter(fits).slice(0, 12);
  const hint = (id: SettingsPage, text: string) => (id === 'account' && account ? account.user.name || account.user.email : text);
  const pick = (x: SettingRef) => {
    open(x.page, x.title);
    setQ('');
  };
  return (
    <nav className="set-list" aria-label={t('Настройки')}>
      <div className="set-search" role="search">
        <MagnifyingGlass size={18} aria-hidden="true" />
        <input
          type="search"
          value={q}
          placeholder={t('Поиск по настройкам')}
          aria-label={t('Поиск по настройкам')}
          enterKeyHint="search"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && found[0]) pick(found[0]);
            else if (e.key === 'Escape' && q) {
              e.stopPropagation();
              setQ('');
            }
          }}
        />
        {q && (
          <button className="icon-btn" onClick={() => setQ('')} aria-label={t('Очистить поиск')}>
            <X size={16} weight="bold" />
          </button>
        )}
      </div>
      <ListSection>
        {q.trim() ? (
          found.length ? (
            found.map((x) => {
              const p = SETTINGS_PAGES.find((y) => y.id === x.page);
              return <ListRow key={x.page + x.title} icon={<PageTile id={x.page} />} title={x.title} subtitle={p?.title === x.title ? p.hint : p?.title} chevron onClick={() => pick(x)} />;
            })
          ) : (
            <ListRow title={t('Ничего не найдено')} subtitle={t('Попробуйте другое слово')} />
          )
        ) : (
          SETTINGS_PAGES.map((p) => (
            <ListRow
              key={p.id}
              className={current === p.id ? 'is-on' : undefined}
              current={current === p.id}
              icon={<PageTile id={p.id} />}
              title={p.title}
              subtitle={hint(p.id, p.hint)}
              value={p.id === 'about' && (update || !!support.openCount) ? <i className="set-dot" role="img" aria-label={t('Есть новое')} /> : undefined}
              chevron
              onClick={() => open(p.id)}
            />
          ))
        )}
      </ListSection>
    </nav>
  );
}

function PageTile({ id }: { id: SettingsPage }) {
  const [I, tone] = PAGE_ICON[id];
  return <IconTile icon={I} tone={tone} size="list" />;
}
