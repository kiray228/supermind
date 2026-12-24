/** Разделы плитками: «Ещё» и лист «Все разделы» */
import type { ReactNode } from 'react';
import type { View } from '../store/appStore';
import { TAB_INFO, type TabBlock } from '../store/phoneNav';
import { IconTile } from '../ui/icons';
import './nav.css';

export function SectionTiles({ items, current, badge, onPick, children }: { items: readonly TabBlock[]; current?: View; badge?: Partial<Record<TabBlock, number>>; onPick: (id: TabBlock) => void; children?: ReactNode }) {
  return (
    <div className="nv-tiles">
      {items.map((id) => {
        const n = badge?.[id] ?? 0;
        return (
          <button key={id} className={`nv-tile${current === id ? ' is-on' : ''}`} onClick={() => onPick(id)} aria-current={current === id ? 'page' : undefined} title={TAB_INFO[id].hint}>
            <span className="nv-tile-ic">
              <IconTile section={id} size="md" />
              {n > 0 && <i className="nav-badge">{n > 99 ? '99+' : n}</i>}
            </span>
            <span className="nv-tile-tx">{TAB_INFO[id].label}</span>
          </button>
        );
      })}
      {children}
    </div>
  );
}

/** Плитка не-раздела (настройка панели, настройки) — тем же видом */
export function PlainTile({ icon, label, current, onClick }: { icon: ReactNode; label: string; current?: boolean; onClick: () => void }) {
  return (
    <button className={`nv-tile${current ? ' is-on' : ''}`} onClick={onClick} aria-current={current ? 'page' : undefined}>
      <span className="nv-tile-ic">{icon}</span>
      <span className="nv-tile-tx">{label}</span>
    </button>
  );
}
