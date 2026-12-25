import { useEffect, useState } from 'react';
import { EyeSlash, Fingerprint, LockKey, Timer, Password } from '@phosphor-icons/react';
import { toast } from '../store/appStore';
import { IconTile } from './icons';
import { ListRow, ListSection, SelectRow, SwitchRow } from './list';
import { biometricAvailable, biometricKind, biometricLabels, biometricOn, disableLock, LOCK_AFTER_OPTIONS, lockAppToo, lockConfig, secureWindow, setBiometric, setLockAfter, setPin, setSecure, useLock } from './lock';
import { isAndroidApp } from '../platform';
import { CodeSheet } from './CodeSheet';
import { PinPad } from './LockScreen';
import { hasLockedNotes } from '../notes/noteLock';
import { Sheet } from './sheet/Sheet';
import { t } from '../i18n/index';

/** Установка кода: придумать и повторить. save — как сохранить (у замка заметок код не запирает приложение) */
export function PinSetup({ onClose, onDone, save = setPin, hint }: { onClose: () => void; onDone: () => void; save?: (pin: string) => Promise<void>; hint?: string }) {
  const [first, setFirst] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const done = async (pin: string) => {
    if (!first) {
      setFirst(pin);
      setError('');
      return;
    }
    if (pin !== first) {
      setFirst(null);
      setError(t('Коды не совпали — придумайте заново'));
      return;
    }
    setBusy(true);
    try {
      await save(pin);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Не удалось сохранить код'));
      setFirst(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title={t('Код-пароль')} onClose={onClose} width={400} className="pin-sheet" locked={busy}>
      <PinPad
        key={first ? 'repeat' : 'first'}
        title={first ? t('Повторите код') : t('Придумайте код')}
        hint={first ? undefined : (hint ?? t('От 4 до 6 цифр'))}
        error={error}
        busy={busy}
        onDone={(p) => void done(p)}
      />
    </Sheet>
  );
}

/** Настройки → «Защита»: код-пароль на запуск и возврат в приложение */
export function LockSettings() {
  const enabled = useLock((s) => s.enabled);
  const [setup, setSetup] = useState(false);
  /** есть закрытые заметки — сначала прежний код: чтобы запирать и приложение или сменить код */
  const [ask, setAsk] = useState<'on' | 'change' | null>(null);
  const [after, setAfter] = useState(() => lockConfig()?.after ?? 1);
  const [secure, setSecureState] = useState(secureWindow);
  const [bio, setBio] = useState(biometricOn);
  const [bioAvail, setBioAvail] = useState(false);
  const [bioLabel, setBioLabel] = useState(() => biometricLabels('fingerprint').setting);
  useEffect(() => {
    void biometricAvailable().then(async (ok) => {
      setBioAvail(ok);
      setBioLabel(biometricLabels(await biometricKind()).setting);
    });
  }, []);

  return (
    <ListSection
      header={t('Защита')}
      footer={t('Код спрашивается при запуске и при возврате в приложение. Он хранится только на этом устройстве — в облако не попадает.')}
    >
      <SwitchRow
        icon={<IconTile icon={LockKey} tone="green" size="list" />}
        title={t('Код-пароль')}
        subtitle={enabled ? t('Включён') : t('Чтобы финансы и дневник не открыл посторонний')}
        checked={enabled}
        onChange={(v) => {
          // код уже есть у закрытых заметок: иначе новый код открыл бы их кому угодно
          if (v) return lockConfig() ? setAsk('on') : setSetup(true);
          void hasLockedNotes()
            .catch(() => true)
            .then((keep) => {
              disableLock(keep);
              toast(keep ? t('Код-пароль выключен. Закрытые заметки по-прежнему открываются кодом') : t('Код-пароль выключен'));
            });
        }}
      />
      {enabled && (
        <>
          <SelectRow
            icon={<IconTile icon={Timer} tone="orange" size="list" />}
            title={t('Запирать')}
            value={String(after)}
            options={LOCK_AFTER_OPTIONS.map((o) => ({ value: String(o.value), label: o.label }))}
            onChange={(v) => {
              setAfter(Number(v));
              setLockAfter(Number(v));
            }}
          />
          {bioAvail && (
            <SwitchRow
              icon={<IconTile icon={Fingerprint} tone="blue" size="list" />}
              title={bioLabel}
              subtitle={t('Код остаётся запасным способом')}
              checked={bio}
              onChange={(v) => {
                setBiometric(v);
                setBio(v);
              }}
            />
          )}
          <ListRow icon={<IconTile icon={Password} tone="gray" size="list" />} title={t('Сменить код')} chevron onClick={() => void hasLockedNotes().catch(() => true).then((has) => (has ? setAsk('change') : setSetup(true)))} />
        </>
      )}
      {isAndroidApp() && (
        <SwitchRow
          icon={<IconTile icon={EyeSlash} tone="indigo" size="list" />}
          title={t('Прятать в недавних')}
          subtitle={t('Вместо содержимого — пустой экран в списке приложений. Скриншоты при этом недоступны')}
          checked={secure}
          onChange={(v) => {
            setSecure(v);
            setSecureState(v);
          }}
        />
      )}
      {ask && (
        <CodeSheet
          title={t('Код-пароль')}
          reason={t('Разблокировать приложение')}
          onClose={() => setAsk(null)}
          onOk={() => {
            setAsk(null);
            if (ask === 'change') return setSetup(true);
            lockAppToo();
            setAfter(lockConfig()?.after ?? 1);
            toast(t('Код-пароль включён'));
          }}
        />
      )}
      {setup && (
        <PinSetup
          onClose={() => setSetup(false)}
          onDone={() => {
            setSetup(false);
            setAfter(lockConfig()?.after ?? 1);
            toast(t('Код-пароль включён'));
          }}
        />
      )}
    </ListSection>
  );
}
