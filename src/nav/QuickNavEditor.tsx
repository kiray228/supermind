/** Настройка кнопок «Сегодня»: спрятать ряд, выключить и переставить разделы. Меняется сразу, «Сохранить» нет */
import { useState } from 'react';
import { ArrowDown, ArrowUp } from '@phosphor-icons/react';
import { t } from '../i18n/index';
import { useApp } from '../store/appStore';
import { TAB_INFO, type TabBlock } from '../store/phoneNav';
import { IconTile } from '../ui/icons';
import { hapticSelection } from '../ui/haptics';
import { ListRow, ListSection, Switch, SwitchRow } from '../ui/list';
import { Sheet } from '../ui/sheet/Sheet';
import { todayYmd } from '../utils/mapTasks';
import { moveQuick, QUICK_AUTO, quickOrder, quickRaw } from './quickNav';
import { quickInput, setQuickNav, useQuickNav } from './quickNavStore';
import './quickNav.css';

export default function QuickNavEditor({ onClose }: { onClose: () => void }) {
  const prefs = useQuickNav((s) => s.prefs);
  const tabs = useApp((s) => s.tabs);
  const [today] = useState(todayYmd);
  const list = quickOrder(quickInput(prefs, tabs, today));
  const move = (id: TabBlock, by: -1 | 1) => {
    hapticSelection();
    setQuickNav({ order: moveQuick(list, id, by) });
  };
  const toggle = (id: TabBlock, on: boolean) => setQuickNav({ off: on ? prefs.off.filter((x) => x !== id) : [...prefs.off, id] });

  return (
    <Sheet
      title={t('Кнопки на «Сегодня»')}
      onClose={onClose}
      width={480}
      className="qn-sheet"
      size={prefs.hide ? 'auto' : 'tall'}
      primary={{ label: t('Готово'), onClick: onClose }}
      secondary={{ label: t('По умолчанию'), onClick: () => setQuickNav({ ...QUICK_AUTO, hide: undefined }), disabled: !quickRaw(prefs) }}
    >
      <ListSection footer={prefs.hide ? t('Вернуть кнопки можно здесь: Настройки → Оформление и язык.') : undefined}>
        <SwitchRow title={t('Показывать на «Сегодня»')} checked={!prefs.hide} onChange={(on) => setQuickNav({ hide: !on || undefined })} />
      </ListSection>
      {!prefs.hide && (
        <ListSection
          header={t('Разделы')}
          footer={prefs.order.length ? t('Порядок ваш. «По умолчанию» вернёт самые частые вперёд.') : t('Первыми стоят те, что вы открываете чаще. Переставите сами — порядок останется вашим.')}
        >
          {list.map((id, i) => {
            const name = TAB_INFO[id].label;
            const on = !prefs.off.includes(id);
            return (
              <ListRow
                key={id}
                className={`qn-row${on ? '' : ' is-off'}`}
                icon={<IconTile section={id} size="list" />}
                title={name}
                trailing={
                  <span className="qn-tools">
                    <button className="icon-btn" disabled={i === 0} onClick={() => move(id, -1)} aria-label={`${name}: ${t('Выше')}`}>
                      <ArrowUp size={18} weight="bold" />
                    </button>
                    <button className="icon-btn" disabled={i === list.length - 1} onClick={() => move(id, 1)} aria-label={`${name}: ${t('Ниже')}`}>
                      <ArrowDown size={18} weight="bold" />
                    </button>
                    <Switch checked={on} onChange={(v) => toggle(id, v)} label={name} />
                  </span>
                }
              />
            );
          })}
        </ListSection>
      )}
    </Sheet>
  );
}
