/**
 * Заморозка серии: лист действий привычки (пропуск дня, пауза, возобновление) и лист «Пауза…».
 * Сами данные меняет страница — через FreezeHandlers (freezeActions.ts).
 */
import { useState } from 'react';
import { ArrowLeft } from '../ui/dirIcons';
import type { Habit, PlannerData } from '../types';
import { addDaysYmd } from '../utils/mapTasks';
import { doneOn, durationLabel, frozenOn, pausedOn } from './model';
import { dayNoteOf } from './dayNotes';
import { freezeStatus, hasPauseAhead, shortDay } from './freezeActions';
import type { FreezeHandlers } from './freezeActions';
import { lowerDate, t } from '../i18n/index';
import { Sheet } from '../ui/sheet/Sheet';
import { DateField } from '../ui/kit/date/DateField';
import { SwitchLine } from './sheetParts';
import './freeze.css';

type Days = PlannerData['days'];

export function FreezeSheet({
  h,
  days,
  date,
  today,
  initial = 'menu',
  handlers,
  onOpen,
  onNote,
  onTimer,
  onDone,
  onDelete,
  onClose,
}: {
  h: Habit;
  days: Days;
  /** день, для которого открыт лист (выбранный в разделе) */
  date: string;
  today: string;
  initial?: 'menu' | 'pause';
  handlers: FreezeHandlers;
  /** «Статистика и настройки»; нет — пункта нет */
  onOpen?: () => void;
  /** «Записать»: пара слов к отметке за этот день */
  onNote?: () => void;
  /** «Начать с таймером»; нет длительности — пункта нет */
  onTimer?: () => void;
  /** «Всё-таки выполнено» для замороженного дня; нет — пункта нет */
  onDone?: () => void;
  /** «Удалить привычку»; нет — пункта нет */
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [stage, setStage] = useState(initial);
  const [all, setAll] = useState(false);
  const [until, setUntil] = useState('');
  const done = doneOn(days, h, date);
  const fz = frozenOn(days, h, date);
  const isToday = date === today;
  // пауза — с выбранного дня (прошедший день — задним числом, «болел»), но не раньше чем за 60 дней
  const from = date < addDaysYmd(today, -60) ? today : date;
  const act = (fn: () => void) => {
    fn();
    onClose();
  };
  const pause = (to: string) => act(() => handlers.pause(all ? 'all' : h, from, to));

  // одно окно на оба шага: меняется содержимое, лист не уходит и не въезжает заново
  const back = stage === 'pause' && initial === 'menu';
  const lead = back && (
    <button type="button" className="icon-btn fz-back" onClick={() => setStage('menu')} aria-label={t('Назад')}>
      <ArrowLeft size={20} weight="bold" />
    </button>
  );

  if (stage === 'pause') {
    const minUntil = addDaysYmd(from, 1);
    const ok = !!until && until >= minUntil;
    return (
      <Sheet
        title={all ? t('⏸ Пауза для всех привычек') : `${t('⏸ Пауза')} · ${h.icon ?? ''} ${h.name}`.replace(/\s+/g, ' ')}
        lead={lead || undefined}
        width={440}
        className="fz-sheet"
        onClose={onClose}
        primary={ok ? { label: t('Пауза до {day}', { day: lowerDate(shortDay(until)) }), onClick: () => pause(addDaysYmd(until, -1)) } : undefined}
      >
        <p className="fz-msg">
          {all
            ? t('Больничный, отпуск, поездка: в эти дни привычки не напоминают, не считаются пропущенными, а серия не прерывается.')
            : t('Больничный, отпуск, поездка: в эти дни привычка не напоминает, не считается пропущенной, а серия не прерывается.')}
          {from !== today && t(' Начало — {day}.', { day: shortDay(from) })}
        </p>
        <div className="sh-items">
          <button type="button" className="sh-item" onClick={() => pause(from)}>
            {from === today ? t('До завтра') : t('Только этот день')}
          </button>
          <button type="button" className="sh-item" onClick={() => pause(addDaysYmd(from, 2))}>
            {t('3 дня')}
          </button>
          <button type="button" className="sh-item" onClick={() => pause(addDaysYmd(from, 6))}>
            {t('Неделя@@duration')}
          </button>
        </div>
        <div className="fz-until">
          <DateField label={t('Возобновить с даты')} value={until || undefined} min={minUntil} optional onChange={(v) => setUntil(v ?? '')} />
        </div>
        <SwitchLine label={t('Для всех привычек')} checked={all} onChange={setAll} />
      </Sheet>
    );
  }

  const status = freezeStatus(days, h, date);
  const ahead = hasPauseAhead(h, today);
  return (
    <Sheet title={`${h.icon ?? '🔥'} ${h.name}`} width={440} className="fz-sheet" onClose={onClose}>
      <p className="fz-msg">{status ?? (isToday ? t('Сегодня') : shortDay(date))}</p>
      <div className="sh-items">
        {onTimer && (
          <button type="button" className="sh-item" onClick={() => act(onTimer)}>
            {t('⏱ Начать с таймером · {time}', { time: durationLabel(h.duration!) })}
          </button>
        )}
        {onNote && (
          <button type="button" className="sh-item" onClick={() => act(onNote)}>
            {dayNoteOf(days[date], h.id) ? t('✎ Изменить запись') : t('✎ Записать пару слов')}
          </button>
        )}
        {fz === 'skip' ? (
          <button type="button" className="sh-item" onClick={() => act(() => handlers.skip(h, date, false))}>
            {t('Отменить пропуск')}
          </button>
        ) : (
          !done &&
          !fz && (
            <button type="button" className="sh-item" onClick={() => act(() => handlers.skip(h, date, true))}>
              {isToday ? t('❄️ Пропустить сегодня (не ломая серию)') : t('❄️ Пропустить этот день (не ломая серию)')}
            </button>
          )
        )}
        {fz && onDone && date <= today && (
          <button type="button" className="sh-item" onClick={() => act(onDone)}>
            {t('✓ Всё-таки выполнено')}
          </button>
        )}
        {ahead && (
          <button type="button" className="sh-item" onClick={() => act(() => handlers.resume(h))}>
            {t('▶︎ Возобновить')}
          </button>
        )}
        <button type="button" className="sh-item" onClick={() => setStage('pause')}>
          ⏸ {pausedOn(h, date) ? t('Продлить паузу…') : t('Пауза…')}
        </button>
        {onOpen && (
          <button type="button" className="sh-item" onClick={() => act(onOpen)}>
            {t('Статистика и настройки')}
          </button>
        )}
        {onDelete && (
          <button type="button" className="sh-item is-danger" onClick={() => act(onDelete)}>
            {t('Удалить привычку')}
          </button>
        )}
      </div>
    </Sheet>
  );
}
