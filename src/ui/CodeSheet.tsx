/** Окно «Введите код»: тот же код, что у замка приложения. Верный код или отпечаток — onOk */
import { useEffect, useState } from 'react';
import { Fingerprint } from 'lucide-react';
import { t } from '../i18n/index';
import { biometricKind, biometricLabels, biometricOn, lockConfig, lockWait, tryUnlock, unlockWithBiometric } from './lock';
import { PinPad } from './LockScreen';
import { Sheet } from './sheet/Sheet';

export function CodeSheet({ title, reason, onOk, onClose }: { title: string; /** зачем отпечаток — подпись в системном окне */ reason: string; onOk: () => void; onClose: () => void }) {
  const [error, setError] = useState('');
  const [errorN, setErrorN] = useState(0);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(lockWait);
  const [help, setHelp] = useState(false);
  const [bio, setBio] = useState('');
  const byBio = () => void unlockWithBiometric(reason).then((ok) => ok && onOk());
  useEffect(() => {
    const id = setInterval(() => setWait(lockWait()), 1000);
    if (biometricOn()) void biometricKind().then((k) => setBio(biometricLabels(k).button));
    return () => clearInterval(id);
  }, []);
  // отпечаток — сразу; не вышло — остаётся код
  useEffect(() => {
    if (biometricOn()) byBio();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- один раз, при открытии окна
  }, []);
  const done = async (pin: string) => {
    setBusy(true);
    try {
      const r = lockConfig() ? await tryUnlock(pin) : 'ok';
      if (r === 'ok') return onOk();
      setWait(lockWait());
      setError(r === 'wait' ? t('Подождите немного') : t('Неверный код'));
      setErrorN((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet title={title} onClose={onClose} width={400} className="pin-sheet">
      <PinPad title={t('Введите код')} busy={busy || wait > 0} error={error} errorN={errorN} hint={wait > 0 ? t('Слишком много попыток. Ещё {n} с', { n: Math.ceil(wait / 1000) }) : undefined} onDone={(p) => void done(p)} />
      {bio && (
        <button type="button" className="lock-bio" onClick={byBio}>
          <Fingerprint size={20} /> {bio}
        </button>
      )}
      <button type="button" className="lock-forgot" aria-expanded={help} onClick={() => setHelp(!help)}>
        {t('Забыли код?')}
      </button>
      {help && <p className="lock-forgot-text">{t('Код хранится только на этом устройстве, и восстановить его нельзя. Можно очистить данные приложения в настройках телефона и войти в аккаунт заново — заметки, задачи и карты вернутся из облака (если синхронизация включена).')}</p>}
    </Sheet>
  );
}
