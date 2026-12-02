/** Окно «Что нового» */
import { Gift } from 'lucide-react';
import { Sheet } from '../ui/sheet/Sheet';
import { APP_VERSION } from '../store/safety';
import { entriesFor } from './changelog';
import { useWhatsNew } from './state';
import { t } from '../i18n/index';

export default function WhatsNew({ onClose }: { onClose: () => void }) {
  const open = useWhatsNew((s) => s.open);
  const since = useWhatsNew((s) => s.since);
  const entries = entriesFor(APP_VERSION, since, open === 'all');
  if (!entries.length) return null;
  const [head, ...rest] = entries;

  return (
    <Sheet
      onClose={onClose}
      width={480}
      size={rest.length ? 'tall' : 'auto'}
      className="wn-sheet"
      label={t('Что нового')}
      head={
        <div className="wn-head">
          <span className="wn-badge" aria-hidden="true">
            <Gift size={22} />
          </span>
          <div>
            <h2 id="wn-title">{t('Что нового')}</h2>
            <p className="wn-sub">
              SuperMind {head.version} · {head.title}
            </p>
          </div>
        </div>
      }
      primary={{ label: t('Отлично'), onClick: onClose }}
    >
      <ul className="wn-items">
        {head.items.map((it) => (
          <li key={it.title}>
            <span className="wn-ico" aria-hidden="true">
              <it.icon size={18} />
            </span>
            <span>
              <b>{it.title}</b>
              <small>{it.text}</small>
            </span>
          </li>
        ))}
      </ul>
      {rest.map((e) => (
        <details key={e.version} className="wn-older" open={open === 'auto'}>
          <summary>
            <span className="wn-ver">{e.version}</span> {e.title}
          </summary>
          <ul className="wn-items wn-items-sm">
            {e.items.map((it) => (
              <li key={it.title}>
                <span className="wn-ico" aria-hidden="true">
                  <it.icon size={16} />
                </span>
                <span>
                  <b>{it.title}</b>
                  <small>{it.text}</small>
                </span>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </Sheet>
  );
}
