/** «Все разделы»: открывается удержанием «Главной» — перейти в другой раздел, минуя главный экран */
import { useApp } from '../store/appStore';
import { Sheet } from '../ui/sheet/Sheet';
import { IconTile } from '../ui/icons';
import { t } from '../i18n/index';
import { NAV_GROUPS } from './groups';
import { PlainTile, SectionTiles } from './SectionTiles';
import { closeSections } from './store';

export default function SectionsSheet() {
  const view = useApp((s) => s.view);
  const go = useApp((s) => s.go);
  const open = (v: Parameters<typeof go>[0]) => {
    closeSections();
    go(v);
  };
  return (
    <Sheet title={t('Все разделы')} onClose={closeSections} width={460} className="nv-sheet">
      {NAV_GROUPS.map((g) => (
        <section key={g.id} className="nv-group" aria-label={g.label}>
          <h3 className="nv-group-h">{g.label}</h3>
          <SectionTiles items={g.items} current={view} onPick={open}>
            {g.id === 'mind' && <PlainTile icon={<IconTile section="settings" size="md" />} label={t('Настройки')} current={view === 'settings'} onClick={() => open('settings')} />}
          </SectionTiles>
        </section>
      ))}
    </Sheet>
  );
}
