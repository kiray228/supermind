/** «Первые шаги» на «Сегодня»: новичок ли человек и что показывать в карточке */
import { useEffect, useMemo, useState } from 'react';
import { isNative } from '../platform';
import { toast, useApp } from '../store/appStore';
import { useTasks } from '../tasks/store';
import { notifyPermission, requestNotifyPermission } from '../tasks/sync';
import { enablePush, pushActive, pushSupported } from '../store/push';
import { ensureProgressSources, useProgressExtra } from '../progress/hooks';
import { checklistHidden, firstSteps, hasHistory, hideChecklist, newcomerWindow, type Step } from './checklist';
import { ONBOARDED_EVENT } from './state';
import { t } from '../i18n/index';
import { openSettings } from '../settings/nav';

/** Уведомления действительно дойдут: в вебе с push — только при активной подписке */
async function notificationsReady(): Promise<boolean> {
  if (!isNative() && pushSupported()) return pushActive();
  return (await notifyPermission().catch(() => 'unsupported')) === 'granted';
}

const readWindow = () => ({ open: newcomerWindow(), hidden: checklistHidden() });

export interface FirstStepsCardData {
  steps: Step[];
  done: number;
  dismiss: () => void;
  pick: (s: Step) => Promise<void>;
}

/**
 * newcomer — первые дни и записей ещё мало; card — null, если карточка скрыта, пройдена или не нужна.
 * settled — уже известно, что карточки нет и сама она не появится (данные загружены): можно звать к чему-то ещё.
 */
export function useFirstSteps(): { newcomer: boolean; card: FirstStepsCardData | null; settled: boolean } {
  const [win, setWin] = useState(readWindow);
  const [notify, setNotify] = useState<boolean | null>(null);
  const tasks = useTasks((s) => s.data);
  const planner = useProgressExtra((s) => s.planner);
  const docs = useProgressExtra((s) => s.docs);
  const go = useApp((s) => s.go);

  // «Сегодня» открыто уже под окном знакомства — узнать, что оно закончилось
  useEffect(() => {
    const on = () => setWin(readWindow());
    window.addEventListener(ONBOARDED_EVENT, on);
    return () => window.removeEventListener(ONBOARDED_EVENT, on);
  }, []);

  useEffect(() => {
    if (!win.open) return;
    ensureProgressSources();
    let alive = true;
    void notificationsReady()
      .catch(() => false)
      .then((v) => alive && setNotify(v));
    return () => {
      alive = false;
    };
  }, [win.open]);

  const ready = win.open && !!tasks && !!planner && !!docs;
  const newcomer = useMemo(() => ready && !hasHistory({ tasks, planner, docs }), [ready, tasks, planner, docs]);
  const steps = useMemo(
    () => (newcomer ? firstSteps({ tasks, planner, docs, notifications: !!notify }) : []),
    [newcomer, tasks, planner, docs, notify],
  );
  const done = steps.filter((s) => s.done).length;

  const pick = async (s: Step) => {
    if (s.to !== 'notify') return go(s.to);
    if (isNative()) {
      const r = await requestNotifyPermission();
      if (r === 'denied') toast(t('Уведомления запрещены — разрешите их в настройках телефона'));
    } else if (pushSupported()) {
      const r = await enablePush().catch(() => ({ ok: false, message: t('Не удалось включить уведомления') }));
      toast(r.message);
    } else {
      // iPhone в Safari (не с экрана «Домой») — там подсказка, как включить
      return openSettings('day');
    }
    setNotify(await notificationsReady());
  };
  const dismiss = () => {
    hideChecklist();
    setWin((w) => ({ ...w, hidden: true }));
  };

  // разрешение на уведомления ещё проверяется — не мигать карточкой
  const show = newcomer && !win.hidden && notify !== null && done < steps.length;
  const settled = !win.open || (ready && (!newcomer || win.hidden || (notify !== null && done >= steps.length)));
  return { newcomer, card: show ? { steps, done, dismiss, pick } : null, settled };
}
