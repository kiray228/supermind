/**
 * «Разобрать» просроченное: все или выбранные — на сегодня, на завтра или без даты. Отмена одна на всех.
 * После переноса части лист остаётся открытым с тем, что осталось; разобрали всё — закрывается.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Repeat, X } from '@phosphor-icons/react';
import { onBack } from '../../ui/dialogs';
import { hapticSelect, hapticTick } from '../../ui/haptics';
import { rescheduleTasks } from '../../tasks/store';
import { needsDate } from '../../tasks/reschedule';
import { whenLabel, type TaskItem } from '../../tasks/model';
import { t } from '../../i18n/index';

export function OverdueSheet({ tasks, onClose }: { tasks: TaskItem[]; onClose: () => void }) {
  // хранится, что снято: сначала выбрано всё, а возвращённое «Отменить» снова выбрано
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const box = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => onBack(() => (close.current(), true)), []);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    box.current?.focus({ preventScroll: true });
    return () => prev?.focus?.({ preventScroll: true });
  }, []);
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
  const move = (to: 'today' | 'tomorrow' | 'none') => {
    // второе касание двойного нажатия перенесло бы и то, что человек оставил
    if (busy.current) return;
    if (!rescheduleTasks((to === 'none' ? dateless : picked).map((x) => x.id), to)) return;
    busy.current = true;
    setTimeout(() => (busy.current = false), 500);
    hapticSelect();
    // оставшиеся — снова все выбраны: следующим нажатием можно разобрать и их
    setOff(new Set());
  };
  if (empty) return null;

  return createPortal(
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className="modal ovs-sheet" role="dialog" aria-modal="true" aria-labelledby="ovs-title" tabIndex={-1}>
        <div className="ovs-head">
          <h2 id="ovs-title">{t('Просрочено')}</h2>
          <button className="icon-btn ovs-x" onClick={onClose} aria-label={t('Закрыть')}>
            <X size={18} weight="bold" />
          </button>
        </div>
        <div className="ovs-bar">
          <span aria-live="polite">{t('Выбрано: {n}', { n: picked.length })}</span>
          <button className="td-link" onClick={() => setOff(all ? new Set(tasks.map((x) => x.id)) : new Set())}>
            {all ? t('Снять выбор') : t('Выбрать все')}
          </button>
        </div>
        <div className="ovs-acts">
          <button className="btn btn-primary" disabled={!picked.length} onClick={() => move('today')}>
            {t('Сегодня')}
          </button>
          <button className="btn btn-tinted" disabled={!picked.length} onClick={() => move('tomorrow')}>
            {t('Завтра')}
          </button>
          <button className="btn" disabled={!dateless.length} onClick={() => move('none')} aria-describedby={repeats ? 'ovs-note' : undefined}>
            {t('Без даты')}
          </button>
        </div>
        {repeats && (
          <p id="ovs-note" className="ovs-note">
            <Repeat size={14} weight="bold" aria-hidden="true" />
            <span>{t('У повторяющихся переносится только этот повтор, остальные — по расписанию. «Без даты» для них недоступно: от даты считаются повторы.')}</span>
          </p>
        )}
        <div className="ovs-list" role="group" aria-labelledby="ovs-title">
          {tasks.map((x) => {
            const on = !off.has(x.id);
            return (
              <button key={x.id} type="button" role="checkbox" aria-checked={on} className="ovs-row" onClick={() => toggle(x.id)}>
                <span className={`ovs-check${on ? ' on' : ''}`} aria-hidden="true">
                  {on && <Check size={13} weight="bold" />}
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
      </div>
    </div>,
    document.body,
  );
}
