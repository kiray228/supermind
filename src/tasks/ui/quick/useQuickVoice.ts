/**
 * Микрофон в поле быстрого ввода: касание — диктовка прямо в поле (дописывает к набранному), текст появляется по мере речи,
 * даты в нём узнаются как в набранном. Второе касание или конец фразы — стоп. Курсор остаётся в поле.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '../../../store/appStore';
import { hapticSelect } from '../../../ui/haptics';
import { focusKeyboard } from '../../../ui/kit/dock/kbMemory';
import { canListen, listen, type Listening } from '../../../voice/listen';
import { t } from '../../../i18n/index';

export function useQuickVoice(onText: (s: string) => void) {
  const [on, setOn] = useState(false);
  const ses = useRef<Listening | null>(null);
  const put = useRef(onText);
  useEffect(() => {
    put.current = onText;
  });

  const stop = useCallback(() => {
    ses.current?.stop();
    ses.current = null;
    setOn(false);
  }, []);
  useEffect(() => () => ses.current?.abort(), []);

  const start = (field: HTMLElement | null) => {
    // клавиатура не нужна, но курсор — в поле: после фразы можно сразу править
    focusKeyboard(field);
    if (!canListen()) return void toast(t('Распознавание речи недоступно'));
    hapticSelect();
    setOn(true);
    void listen({
      onText: (s) => put.current(s),
      onDone: (s) => {
        if (s) put.current(s);
        ses.current = null;
        setOn(false);
      },
      onError: (msg) => {
        ses.current = null;
        setOn(false);
        toast(msg);
      },
    }).then((l) => {
      if (!l) return setOn(false);
      ses.current = l;
    });
  };

  return { on, start, stop };
}
