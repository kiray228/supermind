/**
 * Разовые подсказки об удержании: сначала у «+» — голос, в следующий заход в раздел у «Главной» — все разделы.
 * Каждая появляется один раз на устройстве; освоили удержание раньше — не появится вовсе.
 */
import { useEffect, useState } from 'react';
import { Microphone, SquaresFour } from '@phosphor-icons/react';
import { useApp } from '../store/appStore';
import { t } from '../i18n/index';
import { nextHint, type HoldHintId } from './hint';

const KEY = 'sm-nav-hints';
const DELAY = 1400;
const SHOW = 8000;

const seen = (): string[] => {
  try {
    return (localStorage.getItem(KEY) ?? '').split(',').filter(Boolean);
  } catch {
    return ['voice', 'home'];
  }
};

/** Удержание уже знакомо — подсказка не нужна */
export function learnHold(id: HoldHintId) {
  const had = seen();
  if (had.includes(id)) return;
  try {
    localStorage.setItem(KEY, [...had, id].join(','));
  } catch {
    /* хранилище недоступно */
  }
}

export function HoldHint({ action }: { action: boolean }) {
  const [id] = useState(() => nextHint(seen(), action));
  const [on, setOn] = useState(false);
  // внизу уведомление — подсказка уступает ему место
  const busy = useApp((s) => s.toast !== null);
  useEffect(() => {
    if (!id) return;
    const show = setTimeout(() => {
      learnHold(id);
      setOn(true);
    }, DELAY);
    const hide = setTimeout(() => setOn(false), DELAY + SHOW);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [id]);
  if (!id || !on || busy) return null;
  const I = id === 'voice' ? Microphone : SquaresFour;
  return (
    // диктору об удержании говорит подпись самой кнопки
    <button className={`sb-tip is-${id}`} onClick={() => setOn(false)} aria-hidden="true" tabIndex={-1}>
      <I size={20} weight="fill" />
      <span>{id === 'voice' ? t('Удерживайте кнопку — можно сказать голосом') : t('Удерживайте «Главную» — откроются все разделы')}</span>
    </button>
  );
}
