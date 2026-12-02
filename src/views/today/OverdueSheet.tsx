/**
 * «Разобрать» просроченное: все или выбранные — на сегодня, на завтра, на свой день («Дата…») или без даты.
 * Отмена одна на всех. После переноса части лист остаётся открытым с тем, что осталось; разобрали всё — закрывается.
 */
import { useEffect, useRef, useState } from 'react';
import { CalendarBlank, Check, Repeat } from '@phosphor-icons/react';
import { hapticSelect, hapticTick } from '../../ui/haptics';
import { Sheet } from '../../ui/sheet/Sheet';
import { Chip, ChipRow } from '../../ui/kit/Chip';
import { rescheduleTasks } from '../../tasks/store';
import { needsDate } from '../../tasks/reschedule';
import { bulkWhen } from '../../tasks/bulk';
import { commonWhen } from '../../tasks/bulkWhen';
import { whenLabel, type TaskItem } from '../../tasks/model';
import type { When, WhenFields } from '../../tasks/when';
import { WhenSheet } from '../../tasks/ui/when/WhenSheet';
import { t } from '../../i18n/index';
import { bulkOf } from './whenBulk';

/** Окно «Когда» для выбранных: общее у всех — как есть, разное — «Разные дни» (а не «Без даты»: у просроченных дата есть) */
function sharedWhen(list: TaskItem[]): { value: Partial<When>; mixed: (keyof When)[] } {
  const c = commonWhen(list);
  const keys = ['date', 'time', 'duration', 'repeat'] as const;
  return {
    value: { date: c.date ?? undefined, time: c.time ?? undefined, duration: c.duration ?? undefined, repeat: c.repeat ?? undefined, reminders: [] },
    mixed: keys.filter((k) => c[k] === undefined),
  };
}

export function OverdueSheet({ tasks, onClose }: { tasks: TaskItem[]; onClose: () => void }) {
  // хранится, что снято: сначала выбрано всё, а возвращённое «Отменить» снова выбрано
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [when, setWhen] = useState(false);
  const busy = useRef(false);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  const empty = tasks.length === 0;
  useEffect(() => {
    if (empty) close.current();
  }, [empty]);

  const picked = tasks.filter((x) => !off.has(x.id));
  const all = picked.length === tasks.length;
  const repeats = tasks.some(needsDate);
  const dateless = picked.filter((x) => !needsDate(x));

  const toggle = (id: string) => {
    hapticTick();
    const next = new Set(off);
    if (!next.delete(id)) next.add(id);
    setOff(next);
  };
  /** второе касание двойного нажатия перенесло бы и то, что человек оставил */
  const once = (fn: () => boolean) => {
    if (busy.current || !fn()) return;
    busy.current = true;
    setTimeout(() => (busy.current = false), 500);
    hapticSelect();
    // оставшиеся — снова все выбраны: следующим нажатием можно разобрать и их
    setOff(new Set());
  };
  const move = (to: 'today' | 'tomorrow' | 'none') => once(() => !!rescheduleTasks((to === 'none' ? dateless : picked).map((x) => x.id), to));
  const moveTo = (next: WhenFields, changed: (keyof When)[]) => {
    const ch = bulkOf(next, changed);
    if (!Object.keys(ch).length) return;
    once(() => bulkWhen(picked.map((x) => x.id), ch, t('Перенесено')).changed > 0);
  };
  if (empty) return null;

  return (
    <Sheet
      title={t('Просрочено')}
      width={480}
      className="ovs-sheet"
      onClose={onClose}
      secondary={{ label: t('Завтра'), onClick: () => move('tomorrow'), disabled: !picked.length }}
      primary={{ label: t('Сегодня'), onClick: () => move('today'), disabled: !picked.length }}
    >
      <div className="ovs-bar">
        <span aria-live="polite">{t('Выбрано: {n}', { n: picked.length })}</span>
        <button type="button" className="ovs-all" onClick={() => setOff(all ? new Set(tasks.map((x) => x.id)) : new Set())}>
          {all ? t('Снять выбор') : t('Выбрать все')}
        </button>
      </div>
      {picked.length > 0 && (
        <ChipRow label={t('Перенести')} pinned={dateless.length > 0 && <Chip onClick={() => move('none')}>{t('Без даты')}</Chip>}>
          <Chip icon={<CalendarBlank size={18} weight="bold" aria-hidden="true" />} onClick={() => setWhen(true)}>
            {t('Дата…')}
          </Chip>
        </ChipRow>
      )}
      {repeats && (
        <p id="ovs-note" className="ovs-note">
          <Repeat size={14} weight="bold" aria-hidden="true" />
          <span>{t('У повторяющихся переносится только этот повтор, остальные — по расписанию. «Без даты» для них недоступно: от даты считаются повторы.')}</span>
        </p>
      )}
      <div className="ovs-list" role="group" aria-label={t('Просрочено')}>
        {tasks.map((x) => {
          const on = !off.has(x.id);
          return (
            <button key={x.id} type="button" role="checkbox" aria-checked={on} className="ovs-row" onClick={() => toggle(x.id)}>
              <span className={`ovs-check${on ? ' on' : ''}`} aria-hidden="true">
                {on && <Check size={14} weight="bold" />}
              </span>
              <span className="ovs-text">
                <b>{x.title || t('Без названия')}</b>
                <small>{whenLabel(x)}</small>
              </span>
              {needsDate(x) && (
                <span className="ovs-rep" role="img" aria-label={t('Повторяющаяся задача')}>
                  <Repeat size={15} weight="bold" />
                </span>
              )}
            </button>
          );
        })}
      </div>
      {when && <WhenSheet title={t('Перенести')} {...sharedWhen(picked)} count={picked.length} onDone={moveTo} onClose={() => setWhen(false)} />}
    </Sheet>
  );
}
