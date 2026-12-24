/** Настройка нижней панели телефона: какие три раздела в ней стоят и в каком порядке («Ещё» — всегда) */
import { Fragment, useState } from 'react';
import { Check, DotsThreeCircle, Microphone } from '@phosphor-icons/react';
import { CaretLeft } from './dirIcons';
import { toast, useApp } from '../store/appStore';
import { DEFAULT_TABS, TAB_BLOCKS, TAB_INFO, TAB_SLOTS, type TabBlock } from '../store/phoneNav';
import { IconTile } from './icons';
import { Sheet } from './sheet/Sheet';
import { tabIcon } from './tabIcons';
import { t } from '../i18n/index';
import './tabs-editor.css';

export function TabsEditor({ onClose }: { onClose: () => void }) {
  const [sel, setSel] = useState<TabBlock[]>(() => useApp.getState().tabs);
  const [first] = useState(sel);
  const left = TAB_SLOTS - sel.length;
  const changed = !same(sel, first);

  // по свежему состоянию: несколько быстрых нажатий подряд не теряются
  const toggle = (tab: TabBlock) => {
    if (!sel.includes(tab) && sel.length >= TAB_SLOTS) toast(t('В панели {n} места — сначала уберите один раздел', { n: TAB_SLOTS }));
    setSel((cur) => (cur.includes(tab) ? cur.filter((x) => x !== tab) : cur.length < TAB_SLOTS ? [...cur, tab] : cur));
  };
  const moveLeft = (i: number) => {
    if (i <= 0) return;
    setSel((cur) => {
      const n = [...cur];
      [n[i - 1], n[i]] = [n[i], n[i - 1]];
      return n;
    });
  };
  const save = () => {
    useApp.getState().setTabs(sel);
    toast(t('Панель обновлена'));
    onClose();
  };

  return (
    <Sheet
      title={t('Нижняя панель')}
      onClose={onClose}
      width={480}
      className="te-modal"
      dirty={changed && left === 0}
      onSave={save}
      secondary={{ label: t('По умолчанию'), onClick: () => setSel(DEFAULT_TABS), disabled: same(sel, DEFAULT_TABS) }}
      primary={{
        label:
          left > 0 ? (
            t('Выберите ещё {n}', { n: left })
          ) : (
            <>
              <Check size={16} weight="bold" aria-hidden="true" /> {t('Готово')}
            </>
          ),
        onClick: save,
        disabled: left > 0,
      }}
    >
        <p className="te-text">{t('Выберите {n} раздела, которыми пользуетесь чаще всего. Остальные будут в «Ещё».', { n: TAB_SLOTS })}</p>

        <div className="te-bar" aria-label={t('Как будет выглядеть панель')}>
          {Array.from({ length: TAB_SLOTS }, (_, i) => {
            const tab = sel[i];
            return (
              <Fragment key={i}>
                <span className={`te-slot${tab ? '' : ' empty'}`}>
                  {tab ? <TabIco id={tab} /> : <span className="te-dash" />}
                  <small>{tab ? TAB_INFO[tab].label : i + 1}</small>
                  {tab && i > 0 && (
                    <button className="te-move" onClick={() => moveLeft(i)} aria-label={t('{name}: левее', { name: TAB_INFO[tab].label })}>
                      <CaretLeft size={12} weight="bold" />
                    </button>
                  )}
                </span>
                {/* микрофон — после второго раздела, как в панели */}
                {i === 1 && (
                  <span className="te-slot te-mic" aria-hidden="true">
                    <Microphone size={20} weight="fill" />
                  </span>
                )}
              </Fragment>
            );
          })}
          <span className="te-slot te-fixed" aria-hidden="true">
            <DotsThreeCircle size={22} />
            <small>{t('Ещё')}</small>
          </span>
        </div>

        <div className="te-list">
          {TAB_BLOCKS.map((tab) => {
            const n = sel.indexOf(tab);
            return (
              <button key={tab} className={`te-item${n >= 0 ? ' on' : ''}`} onClick={() => toggle(tab)} aria-pressed={n >= 0}>
                <IconTile section={tab} size="list" />
                <span className="te-item-x">
                  <b>{TAB_INFO[tab].title}</b>
                  <small>{TAB_INFO[tab].hint}</small>
                </span>
                <span className="te-num">{n >= 0 ? n + 1 : ''}</span>
              </button>
            );
          })}
        </div>
    </Sheet>
  );
}

const same = (a: TabBlock[], b: TabBlock[]) => a.length === b.length && a.every((x, i) => x === b[i]);

function TabIco({ id }: { id: TabBlock }) {
  const I = tabIcon(id);
  return <I size={22} />;
}
