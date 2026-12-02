/**
 * Разовая подсказка о свайпах под строкой задачи. Только сенсорный экран, только под одной строкой;
 * исчезает после первого свайпа или по кнопке и больше не появляется на этом устройстве.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { t } from '../../i18n/index';
import { moveAround } from '../../ui/motion/listMove';

const KEY = 'sm-swipe-hint';
const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

const readSeen = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

let seen = !coarse || readSeen();
/** строки, готовые показать подсказку: показывает первая */
const waiting = new Set<object>();
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};

/** Свайп освоен (или «Понятно») — больше не показывать. now — список меняется прямо сейчас, двинется всё вместе */
export function hideSwipeHint(now = false) {
  if (seen) return;
  seen = true;
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    /* хранилище недоступно — до перезапуска */
  }
  if (now) emit();
  // после текущего рендера: список сходится плавно
  else queueMicrotask(() => moveAround([document.querySelector('.tkd-hint')], emit));
}

/** skip — у повторяющейся задачи свайп влево пропускает только этот повтор */
export function SwipeHint({ skip }: { skip: boolean }) {
  const [me] = useState(() => ({}));
  const show = useSyncExternalStore(subscribe, () => !seen && waiting.values().next().value === me);
  useEffect(() => {
    if (seen) return;
    waiting.add(me);
    if (waiting.size === 1) emit();
    return () => {
      const first = waiting.values().next().value === me;
      waiting.delete(me);
      if (first) emit();
    };
  }, [me]);
  if (!show) return null;
  return (
    <div className="tkd-hint" role="note">
      <span>{skip ? t('Смахните вправо — готово, влево — пропустить') : t('Смахните вправо — готово, влево — удалить')}</span>
      <button type="button" onClick={() => hideSwipeHint()}>
        {t('Понятно')}
      </button>
    </div>
  );
}
