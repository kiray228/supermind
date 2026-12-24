/** Настройки → «Аккаунт и синхронизация» */
import { useState } from 'react';
import { ArrowsClockwise } from '@phosphor-icons/react';
import { t } from '../i18n/index';
import { prefsShared, setPrefsShared } from '../store/sharedPrefs';
import { AccountCard } from '../ui/AccountCard';
import { IconTile } from '../ui/icons';
import { ListSection, SwitchRow } from '../ui/list';

export function AccountPage() {
  const [shared, setShared] = useState(prefsShared);
  return (
    <>
      <AccountCard />
      <ListSection
        header={t('Устройства')}
        footer={t('Тема, цвет, стекло, фон, анимации, озвучка ответов и что видит ассистент — одинаковые на всех устройствах аккаунта. Код-пароль и защита экрана всегда остаются только на этом устройстве.')}
      >
        <SwitchRow
          icon={<IconTile icon={ArrowsClockwise} tone="blue" size="list" />}
          title={t('Одинаковые настройки')}
          subtitle={shared ? t('Изменения переходят на другие устройства') : t('Только на этом устройстве')}
          checked={shared}
          onChange={(v) => {
            setPrefsShared(v);
            setShared(v);
          }}
        />
      </ListSection>
    </>
  );
}
