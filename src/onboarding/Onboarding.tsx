/**
 * Знакомство после входа: три коротких экрана, и человек уже сделал первое дело.
 * 1. С чего начнём — до трёх плиток с пользой; 2. первое дело по первому выбору; 3. готово и напоминания.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { BellRinging, Check } from '@phosphor-icons/react';
import { ArrowLeft } from '../ui/dirIcons';
import { t } from '../i18n/index';
import { toast, useApp } from '../store/appStore';
import { ensureTasks } from '../tasks/store';
import { notifyPermission, type NotifyPermission } from '../tasks/sync';
import { onBack } from '../ui/dialogs';
import { hapticSelection } from '../ui/haptics';
import { IconTile } from '../ui/icons';
import { Button } from '../ui/kit/Button';
import { remindText } from './deed';
import { DEED_TITLE, DeedForm, type DeedHandle } from './DeedForm';
import { askNotify } from './notify';
import { INTERESTS, panelFor, PICK_MAX, savePicks, togglePick, type Interest } from './picks';
import { morningPlan, type Deed } from './saveDeed';

type Step = 0 | 1 | 2;

/** onStarted — первое дело уже записано: даже если приложение сейчас закроют, знакомство не начнётся заново */
export default function Onboarding({ onStarted, onDone }: { onStarted: () => void; onDone: () => void }) {
  const [step, setStep] = useState<Step>(0);
  const [back, setBack] = useState(false);
  const [picks, setPicks] = useState<Interest[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deed, setDeed] = useState<Deed | null>(null);
  const [perm, setPerm] = useState<NotifyPermission>('unsupported');
  const form = useRef<DeedHandle>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const first = picks[0];

  useEffect(() => {
    // настройки напоминаний нужны к третьему экрану
    void ensureTasks().catch(() => undefined);
    void notifyPermission().then(setPerm, () => undefined);
  }, []);

  const go = useCallback((n: Step) => {
    setStep((cur) => {
      setBack(n < cur);
      return n;
    });
    setReady(false);
  }, []);

  // «Назад» Android: со второго экрана — на первый; созданное не отменяем, а с первого не выходим
  useEffect(
    () =>
      onBack(() => {
        if (step === 1) go(0);
        return true;
      }),
    [step, go],
  );
  // новый экран — диктору; клавиатуру это не поднимает
  useEffect(() => {
    if (step) title.current?.focus({ preventScroll: true });
  }, [step]);

  const setUpPanel = () => {
    if (!picks.length) return;
    savePicks(picks);
    useApp.getState().setTabs(panelFor(picks));
  };
  const save = async () => {
    if (busy || !ready) return;
    setBusy(true);
    try {
      const made = await form.current?.save();
      if (!made) throw new Error('не сохранилось');
      setUpPanel();
      onStarted();
      setDeed(made);
      go(2);
    } catch {
      toast(t('Не удалось сохранить — попробуйте ещё раз'));
    } finally {
      setBusy(false);
    }
  };
  const skipDeed = () => {
    setUpPanel();
    onStarted();
    go(2);
  };
  const finish = () => {
    // разрешено раньше — вопроса не будет, только подписка этого браузера на уведомления
    if (perm === 'granted') void askNotify().catch(() => undefined);
    onDone();
    if (deed) deed.open();
    else useApp.getState().go('today');
  };
  const allow = async () => {
    setBusy(true);
    await askNotify().catch(() => undefined);
    finish();
  };
  const next = () => (step === 0 ? go(1) : void save());

  const remind = step === 2 ? (deed ? deed.remind : morningPlan()) : null;
  const ask = !!remind && perm === 'prompt';

  return (
    <div className="ob-root" role="dialog" aria-modal="true" aria-label={t('Знакомство с SuperMind')}>
      <div className="ob-card">
        <header className="ob-top">
          {step === 1 ? (
            <button className="icon-btn ob-back" onClick={() => go(0)} aria-label={t('Назад')}>
              <ArrowLeft size={20} weight="bold" />
            </button>
          ) : (
            <img className="ob-logo" src="./icon.svg" alt="SuperMind" width={28} height={28} />
          )}
          <div className="ob-dots" role="img" aria-label={t('Шаг {n} из {total}', { n: step + 1, total: 3 })}>
            {[0, 1, 2].map((i) => (
              <i key={i} className={i <= step ? 'is-on' : ''} />
            ))}
          </div>
          {step < 2 ? (
            <button className="ob-skip" onClick={step === 0 ? finish : skipDeed}>
              {t('Пропустить')}
            </button>
          ) : (
            <span className="ob-skip" />
          )}
        </header>

        <div key={step} className={`ob-page${back ? ' is-back' : ''}`} data-step={step}>
          {step === 0 && (
            <>
              <h1 className="ob-title">{t('С чего начнём?')}</h1>
              <p className="ob-text">{t('Выберите до трёх. Первое сделаем прямо сейчас.')}</p>
              <div className="ob-picks">
                {INTERESTS.map((x) => {
                  const n = picks.indexOf(x.id);
                  return (
                    <button
                      key={x.id}
                      className={`ob-pick${n >= 0 ? ' is-on' : ''}`}
                      aria-pressed={n >= 0}
                      onClick={() => {
                        hapticSelection();
                        if (n < 0 && picks.length >= PICK_MAX) toast(t('Можно выбрать три — уберите одно'));
                        setPicks(togglePick(picks, x.id));
                      }}
                    >
                      <IconTile section={x.id} size="md" />
                      <b>{x.title}</b>
                      <i className="ob-num" aria-hidden="true">
                        {n >= 0 ? n + 1 : ''}
                      </i>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {step === 1 && first && (
            <>
              <h1 className="ob-title" ref={title} tabIndex={-1}>
                {DEED_TITLE[first]}
              </h1>
              <DeedForm id={first} ref={form} onReady={setReady} onEnter={() => void save()} />
            </>
          )}

          {step === 2 && (
            <div className="ob-done">
              <span className="ob-done-ok" aria-hidden="true">
                <Check size={38} weight="bold" />
              </span>
              <h1 className="ob-title" ref={title} tabIndex={-1}>
                {t('Готово')}
              </h1>
              {deed && (
                <div className="ob-made">
                  {deed.emoji ? (
                    <span className="ob-made-e" aria-hidden="true">
                      {deed.emoji}
                    </span>
                  ) : (
                    <IconTile section={deed.id} size="md" />
                  )}
                  <span>
                    <b>{deed.title}</b>
                    {deed.sub && <small>{deed.sub}</small>}
                  </span>
                </div>
              )}
              {remind && (
                <div className="ob-remind">
                  <BellRinging size={22} weight="fill" aria-hidden="true" />
                  <span>
                    <b>{remindText(remind, new Date())}</b>
                    <small>
                      {perm === 'granted'
                        ? t('Уведомления включены')
                        : perm === 'denied'
                          ? t('Уведомления запрещены — включите их в настройках телефона или браузера.')
                          : perm === 'unsupported'
                            ? t('Этот браузер не показывает уведомления — напоминания будут видны в приложении. На телефоне установите SuperMind на главный экран.')
                            : t('Для этого разрешите уведомления')}
                    </small>
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        <footer className="ob-bottom">
          {step < 2 ? (
            <Button kind="primary" wide busy={busy} disabled={step === 0 ? !picks.length : !ready} onClick={next}>
              {step === 0 ? t('Дальше') : t('Сохранить')}
            </Button>
          ) : ask ? (
            <>
              <Button kind="primary" wide busy={busy} onClick={() => void allow()}>
                {t('Разрешить напоминания')}
              </Button>
              <Button kind="quiet" size="m" wide disabled={busy} onClick={finish}>
                {t('Не сейчас')}
              </Button>
            </>
          ) : (
            <Button kind="primary" wide onClick={finish}>
              {t('Открыть SuperMind')}
            </Button>
          )}
        </footer>
      </div>
    </div>
  );
}
