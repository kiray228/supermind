/** Настройки → «Защита и приватность»: код-пароль, что видит ассистент, отчёты об ошибках */
import { useState } from 'react';
import { ShieldCheck, Warning } from '@phosphor-icons/react';
import { t } from '../i18n/index';
import { AiPrivacySettings } from '../ui/AiPrivacySettings';
import { errorReportsOn, setErrorReports } from '../ui/errorReport';
import { IconTile } from '../ui/icons';
import { openExternal, PRIVACY_URL } from '../ui/links';
import { ListRow, ListSection, SwitchRow } from '../ui/list';
import { LockSettings } from '../ui/LockSettings';

export function PrivacyPage() {
  const [errorReports, setErrorReportsState] = useState(errorReportsOn);
  return (
    <>
      <LockSettings />
      <AiPrivacySettings />
      <ListSection header={t('Приватность')} footer={t('Отчёты об ошибках содержат только текст ошибки, версию и устройство — без ваших данных.')}>
        <SwitchRow
          icon={<IconTile icon={Warning} tone="orange" size="list" />}
          title={t('Отправлять отчёты об ошибках')}
          subtitle={t('Помогает находить и исправлять сбои')}
          checked={errorReports}
          onChange={(v) => {
            setErrorReports(v);
            setErrorReportsState(v);
          }}
        />
        <ListRow icon={<IconTile icon={ShieldCheck} tone="gray" size="list" />} title={t('Политика конфиденциальности')} subtitle={t('Какие данные хранятся и куда передаются')} chevron onClick={() => void openExternal(PRIVACY_URL)} />
      </ListSection>
    </>
  );
}
