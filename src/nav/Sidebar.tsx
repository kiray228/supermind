/** Боковая панель компьютера и планшета: разделы по группам, под открытым — его вкладки. Свёрнутая — только значки */
import { SidebarSimple } from '@phosphor-icons/react';
import { useApp } from '../store/appStore';
import { TAB_INFO } from '../store/phoneNav';
import { SearchNavButton } from '../search/SearchHost';
import { SyncNavButton } from '../ui/SyncBadge';
import { VoiceNavButton } from '../voice/VoiceButton';
import { SectionIcon, type SectionId } from '../ui/icons';
import { t } from '../i18n/index';
import { NAV_GROUPS } from './groups';
import { navSpec, selectTab, useNav } from './store';
import { useTodayCount } from './BottomBar';
import './nav.css';

export function Sidebar({ mini, onMini }: { mini: boolean; onMini: (mini: boolean) => void }) {
  const miniLabel = mini ? t('Развернуть панель') : t('Свернуть панель');
  const todayCount = useTodayCount();
  return (
    <nav className={`sidebar${mini ? ' mini' : ''}`} aria-label={t('Разделы')}>
      <div className="brand">
        <img src="./icon.svg" alt="" width={30} height={30} />
        <span>SuperMind</span>
        <button className="side-toggle" onClick={() => onMini(!mini)} title={miniLabel} aria-label={miniLabel} aria-expanded={!mini}>
          <SidebarSimple size={20} />
        </button>
      </div>
      <SearchNavButton />
      <VoiceNavButton />
      {/* неотправленные в облако изменения — только когда есть повод */}
      <SyncNavButton />
      {/* прокручиваются только разделы: «Настройки» внизу всегда на виду */}
      <div className="side-scroll">
        {NAV_GROUPS.map((g) => (
          <div key={g.id} className="side-group" role="group" aria-label={g.label}>
            <div className="side-group-h" aria-hidden="true">
              <span>{g.label}</span>
            </div>
            {g.items.map((id) => (
              <SideItem key={id} id={id} label={id === 'assistant' ? t('Ассистент') : TAB_INFO[id].label} badge={id === 'tasks' ? todayCount : 0} mini={mini} />
            ))}
          </div>
        ))}
      </div>
      <div className="side-end">
        <SideItem id="settings" label={t('Настройки')} badge={0} mini={mini} />
      </div>
    </nav>
  );
}

function SideItem({ id, label, badge, mini }: { id: Exclude<SectionId, 'more' | 'search'>; label: string; badge: number; mini: boolean }) {
  const on = useApp((s) => s.view === id);
  const go = useApp((s) => s.go);
  const spec = useNav((s) => (on && !mini ? navSpec(s, id) : undefined));
  const tabs = spec?.tabs.filter((x) => x.only !== 'phone') ?? [];
  return (
    <>
      <button className={`nav-item ${on ? 'active' : ''}`} onClick={() => go(id)} title={label} aria-label={label} aria-current={on ? 'page' : undefined}>
        <span className="nav-ico">
          <SectionIcon section={id} size={24} weight={on ? 'fill' : 'regular'} />
          {badge > 0 && <i className="nav-badge">{badge > 99 ? '99+' : badge}</i>}
        </span>
        <span>{label}</span>
      </button>
      {tabs.length > 0 && (
        <div className="side-tabs" role="group" aria-label={label}>
          {tabs.map((x) => (
            <button key={x.id} className={`side-tab${x.id === spec?.active ? ' active' : ''}`} onClick={() => selectTab(id, x.id)} aria-current={x.id === spec?.active ? 'true' : undefined}>
              {x.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
