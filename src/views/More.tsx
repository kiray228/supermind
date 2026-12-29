/**
 * «Ещё» на телефоне, всё на один экран: профиль с синхронизацией, разделы плитками, настройки, помощь.
 * На компьютере те же разделы — в боковой панели.
 */
import { useState } from 'react';
import { DownloadSimple, GearSix, Gift, HandPointing, Question, SlidersHorizontal, UserCircle } from '@phosphor-icons/react';
import { t } from '../i18n/index';
import { useTodayCount } from '../nav/BottomBar';
import { PlainTile, SectionTiles } from '../nav/SectionTiles';
import { openHowTo } from '../onboarding/howTips';
import { openWhatsNew } from '../onboarding/state';
import { LevelBadge } from '../progress/LevelBadge';
import { openSettings } from '../settings/nav';
import { useApp } from '../store/appStore';
import { useCloud } from '../store/cloud';
import { moreBlocks } from '../store/phoneNav';
import { APP_VERSION } from '../store/safety';
import { applyUpdate, useAppUpdate } from '../ui/appUpdate';
import { IconTile } from '../ui/icons';
import { ListRow, ListSection } from '../ui/list';
import { openSupport } from '../ui/Support';
import { TabsEditor } from '../ui/TabsEditor';
import './more.css';

export default function More() {
  const go = useApp((s) => s.go);
  const tabs = useApp((s) => s.tabs);
  const [editTabs, setEditTabs] = useState(false);
  const account = useCloud((s) => s.account);
  const status = useCloud((s) => s.status);
  const found = useAppUpdate((s) => s.update);
  const todayCount = useTodayCount();
  const name = account?.user.name || account?.user.email || t('Без аккаунта');
  const sync = status === 'syncing' ? t('Синхронизация…') : status === 'offline' ? t('Нет связи — сохранено на устройстве') : status === 'error' ? t('Ошибка синхронизации') : account ? t('Синхронизировано') : t('Данные только на этом устройстве');

  return (
    <div className="page mr-page">
      <div className="page-header">
        <h1 className="grow">{t('Ещё')}</h1>
      </div>
      <div className="page-body">
        <div className="mr-wrap">
          {/* профиль и синхронизация: открывает аккаунт; уровень — отдельная кнопка рядом (не вложенная) */}
          <div className="mr-profile">
            <button className="mr-profile-main" onClick={() => openSettings('account')}>
              <span className="mr-ava" aria-hidden="true">
                {account ? (name.trim()[0] ?? '?').toUpperCase() : <UserCircle size={26} weight="fill" />}
              </span>
              <span className="mr-profile-x">
                <b>{name}</b>
                <small className={status === 'error' ? 'is-err' : ''}>{sync}</small>
              </span>
            </button>
            <LevelBadge compact />
          </div>

          {/* разделы, которых нет в нижней панели, и сама панель */}
          <section aria-label={t('Разделы')}>
            <SectionTiles items={moreBlocks(tabs)} badge={tabs.includes('today') ? undefined : { tasks: todayCount }} onPick={go}>
              <PlainTile icon={<IconTile icon={SlidersHorizontal} tone="gray" size="md" />} label={t('Нижняя панель')} onClick={() => setEditTabs(true)} />
            </SectionTiles>
          </section>

          <ListSection>
            {found && (
              <ListRow
                icon={<IconTile icon={DownloadSimple} tone="accent" size="list" />}
                title={found.kind === 'apk' ? t('Скачать версию {version}', { version: found.version }) : t('Обновить до новой версии')}
                tone="accent"
                chevron
                onClick={() => void applyUpdate()}
              />
            )}
            <ListRow icon={<IconTile icon={GearSix} tone="gray" size="list" />} title={t('Настройки')} chevron onClick={() => go('settings')} />
            <ListRow icon={<IconTile icon={HandPointing} tone="green" size="list" />} title={t('Как пользоваться')} chevron onClick={openHowTo} />
            <ListRow icon={<IconTile icon={Question} tone="blue" size="list" />} title={t('Помощь и идеи')} chevron onClick={() => openSupport('question')} />
            <ListRow icon={<IconTile icon={Gift} tone="orange" size="list" />} title={t('Что нового')} value={APP_VERSION.replace(/\.0$/, '')} chevron onClick={openWhatsNew} />
          </ListSection>
        </div>
      </div>
      {editTabs && <TabsEditor onClose={() => setEditTabs(false)} />}
    </div>
  );
}
