/**
 * «Разгрузить день»: дела не помещаются до конца дня — выбрать, что перенести. Предложенное (неважное, без времени)
 * уже выбрано; внизу — сколько освободится и поместится ли день. Перенос — на следующий день или на свой («Дата…»).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarBlank, Check, Clock } from '@phosphor-icons/react';
import { hapticSelect, hapticTick } from '../../ui/haptics';
import { Sheet } from '../../ui/sheet/Sheet';
import { Chip, ChipRow } from '../../ui/kit/Chip';
import { bulkWhen } from '../../tasks/bulk';
import { taskMinutes, whenLabel, type TaskItem } from '../../tasks/model';
import type { When, WhenFields } from '../../tasks/when';
import { WhenSheet } from '../../tasks/ui/when/WhenSheet';
import { addDaysYmd } from '../../utils/mapTasks';
import { durationLabel } from '../../habits/model';
import { t } from '../../i18n/index';
import { bulkOf } from './whenBulk';
import { DEFAULT_MINUTES, suggestUnload, untimedMinutes, type DayLoad, type LoadItem, type UnloadPick } from '../../ritual/load';

export interface UnloadRow {
  task: TaskItem;
  minutes: number;
}

export function UnloadSheet({ day, rows, load, picks, onClose }: { day: string; rows: UnloadRow[]; load: DayLoad; picks: UnloadPick[]; onClose: () => void }) {
  const [on, setOn] = useState<ReadonlySet<string>>(() => new Set(picks.map((p) => p.id)));
  const [when, setWhen] = useState(false);
  const busy = useRef(false);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  const empty = rows.length === 0;
  useEffect(() => {
    if (empty) close.current();
  }, [empty]);

  const picked = rows.filter((r) => on.has(r.task.id));
  const freed = picked.reduce((s, r) => s + r.minutes, 0);
  const left = Math.max(0, load.over - freed);
  const next = addDaysYmd(day, 1);
  const sorted = useMemo(() => {
    // предложенные сверху, в порядке предложения
    const order = new Map(picks.map((p, i) => [p.id, i]));
    return [...rows].sort((a, b) => (order.get(a.task.id) ?? 1e6) - (order.get(b.task.id) ?? 1e6));
  }, [rows, picks]);

  const toggle = (id: string) => {
    hapticTick();
    const s = new Set(on);
    if (!s.delete(id)) s.add(id);
    setOn(s);
  };
  const once = (fn: () => boolean) => {
    if (busy.current || !fn()) return;
    busy.current = true;
    setTimeout(() => (busy.current = false), 500);
    hapticSelect();
    onClose();
  };
  const moveNext = () => once(() => bulkWhen(picked.map((r) => r.task.id), { date: next }, t('Перенесено')).changed > 0);
  const moveTo = (f: WhenFields, changed: (keyof When)[]) => {
    const ch = bulkOf(f, changed);
    if (!Object.keys(ch).length) return;
    once(() => bulkWhen(picked.map((r) => r.task.id), ch, t('Перенесено')).changed > 0);
  };
  if (empty) return null;

  return (
    <Sheet
      title={t('Разгрузить день')}
      width={480}
      className="ovs-sheet uls-sheet"
      onClose={onClose}
      primary={{ label: t('На следующий день'), onClick: moveNext, disabled: !picked.length }}
    >
      <p className="uls-lead">
        {t('Дел на {planned}, а времени — {free}. Перенесите неважное, чтобы день получился.', { planned: durationLabel(load.planned), free: durationLabel(load.free) })}
      </p>
      <div className={`uls-sum${left === 0 ? ' fits' : ''}`} aria-live="polite">
        <Clock size={18} weight="bold" aria-hidden="true" />
        <span>
          {picked.length === 0
            ? t('Выберите, что перенести')
            : left === 0
              ? t('Освободится {time} — день помещается', { time: durationLabel(freed) })
              : t('Освободится {time}, не помещается ещё {left}', { time: durationLabel(freed), left: durationLabel(left) })}
        </span>
      </div>
      {picked.length > 0 && (
        <ChipRow label={t('Перенести')}>
          <Chip icon={<CalendarBlank size={18} weight="bold" aria-hidden="true" />} onClick={() => setWhen(true)}>
            {t('Дата…')}
          </Chip>
        </ChipRow>
      )}
      <div className="ovs-list" role="group" aria-label={t('Дела дня')}>
        {sorted.map((r) => {
          const sel = on.has(r.task.id);
          return (
            <button key={r.task.id} type="button" role="checkbox" aria-checked={sel} className="ovs-row" onClick={() => toggle(r.task.id)}>
              <span className={`ovs-check${sel ? ' on' : ''}`} aria-hidden="true">
                {sel && <Check size={14} weight="bold" />}
              </span>
              <span className="ovs-text">
                <b>{r.task.title || t('Без названия')}</b>
                <small className="uls-meta">
                  {[r.task.time ? whenLabel(r.task) : '', r.task.duration ? durationLabel(r.minutes) : t('≈{time}', { time: durationLabel(taskMinutes(r.task)) })].filter(Boolean).join(' · ')}
                </small>
              </span>
            </button>
          );
        })}
      </div>
      {when && <WhenSheet title={t('Перенести')} value={{ date: next, reminders: [] }} mixed={['time', 'duration', 'repeat']} count={picked.length} onDone={moveTo} onClose={() => setWhen(false)} />}
    </Sheet>
  );
}

/** Запись дня с задачей: подмножество Item календаря */
type DayItem = LoadItem & { task?: TaskItem; base: boolean };

/** Лист «Разгрузить день» по записям дня: свои задачи (не будущие повторы), предложенное — выбрано */
export function DayUnloadSheet({ day, items, load, nowMin, onClose }: { day: string; items: DayItem[]; load: DayLoad; nowMin: number | null; onClose: () => void }) {
  const [own] = useState(() => items.filter((it) => it.kind === 'task' && it.task && it.base && !it.done && (it.start == null || it.start >= (nowMin ?? 0))));
  const [picks] = useState(() => suggestUnload(own, load.over, nowMin));
  const rows = own.map((it) => ({ task: it.task!, minutes: it.start == null ? untimedMinutes(it) : it.dur || DEFAULT_MINUTES }));
  return <UnloadSheet day={day} rows={rows} load={load} picks={picks} onClose={onClose} />;
}
