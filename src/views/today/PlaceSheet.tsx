/**
 * «Разложить по времени»: дела дня без времени — в свободные окна между встречами. Сначала предложение: строку можно
 * убрать, длительность — сменить, всё сразу пересчитывается. Записывается только по «Поставить», в уведомлении — «Вернуть».
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { CaretDown, Check, Clock } from '@phosphor-icons/react';
import { hapticSelect, hapticTick } from '../../ui/haptics';
import { ListMotion } from '../../ui/motion/ListMotion';
import { Menu, MenuItem } from '../../ui/menu/Menu';
import { Sheet } from '../../ui/sheet/Sheet';
import { bulkWhen, placeTasks, tasksWord } from '../../tasks/bulk';
import { taskMinutes, type TaskItem } from '../../tasks/model';
import { placeDay, placeFrom, type Placed, type Span } from '../../tasks/placeDay';
import { askNotifyIfNeeded } from '../../tasks/sync';
import { useTasks } from '../../tasks/store';
import { busyIntervals } from '../../tasks/when';
import { addDaysYmd, todayYmd } from '../../utils/mapTasks';
import { durationLabel } from '../../habits/model';
import { clockLabel, DAY_START, dayEndMin, type LoadItem } from '../../ritual/load';
import { t } from '../../i18n/index';

type DayItem = LoadItem & { task?: TaskItem; base: boolean };

/** Дела дня, которым можно поставить время */
export const placeable = (items: DayItem[]) => items.filter((it) => it.kind === 'task' && it.task && !it.done && it.start == null);

/** Длительности на выбор, минут */
const LENGTHS = [15, 30, 45, 60, 90, 120, 180, 240];

export function PlaceSheet({ day, items, nowMin, onClose }: { day: string; items: DayItem[]; nowMin: number | null; onClose: () => void }) {
  const data = useTasks((s) => s.data);
  const dayEnd = data?.prefs.dayEnd;
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [len, setLen] = useState<ReadonlyMap<string, number>>(new Map());
  const [pick, setPick] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const done = useRef(false);

  const rows = useMemo(() => placeable(items), [items]);
  const byId = useMemo(() => new Map(rows.map((it) => [it.task!.id, it])), [rows]);
  // задачи и события SuperMind (и то, что тянется со вчера) — из задач, встречи телефона — из записей дня
  const busy = useMemo<Span[]>(
    () => [...(data ? busyIntervals(data.tasks, day, { today: todayYmd() }) : []), ...items.filter((it) => it.kind === 'phone' && it.start != null).map((it) => ({ start: it.start!, end: it.start! + it.dur }))],
    [data, day, items],
  );
  const from = placeFrom(nowMin, DAY_START);
  const end = dayEndMin(dayEnd);
  const minutesOf = (x: TaskItem) => len.get(x.id) ?? taskMinutes(x);
  const plan = placeDay(
    rows.filter((it) => !off.has(it.task!.id)).map(({ task: x }) => ({ id: x!.id, minutes: minutesOf(x!), priority: x!.priority, pinned: x!.pinned, order: x!.order })),
    busy,
    from,
    end,
  );
  const aside = rows.filter((it) => off.has(it.task!.id));

  // всё получило время или ушло на другой день (в том числе на другом устройстве)
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  const empty = rows.length === 0;
  useEffect(() => {
    if (empty) close.current();
  }, [empty]);
  if (empty) return null;

  const toggle = (id: string) => {
    hapticTick();
    const s = new Set(off);
    if (!s.delete(id)) s.add(id);
    setOff(s);
  };
  const save = () => {
    if (done.current || !plan.placed.length) return;
    done.current = true;
    hapticSelect();
    // длительность записываем, когда её выбрали здесь или она известна из плана: молчаливые 30 минут — не выбор человека
    const n = placeTasks(
      plan.placed.map((p) => {
        const x = byId.get(p.id)!.task!;
        const minutes = len.get(p.id) ?? (taskMinutes(x) !== taskMinutes({}) ? taskMinutes(x) : undefined);
        return { id: p.id, date: day, start: p.start, minutes };
      }),
    );
    if (n) void askNotifyIfNeeded(true);
    onClose();
  };
  /** на другой день едут только свои дела этого дня: у будущего повтора серия и так идёт дальше */
  const movable = plan.left.filter((id) => byId.get(id)?.base);
  const isToday = day === todayYmd();

  const row = (x: TaskItem, p?: Placed) => {
    const on = !off.has(x.id);
    const minutes = minutesOf(x);
    return (
      <div key={x.id} className="ovs-row pls-row" data-flip={x.id}>
        <button type="button" role="checkbox" aria-checked={on} className="pls-main" onClick={() => toggle(x.id)}>
          <span className={`ovs-check${on ? ' on' : ''}`} aria-hidden="true">
            {on && <Check size={14} weight="bold" />}
          </span>
          <span className="ovs-text">
            <b>{x.title || t('Без названия')}</b>
            <small className="uls-meta">{p ? `${clockLabel(p.start)}–${clockLabel(p.end)}` : on ? t('Нет свободного окна') : t('Останется без времени')}</small>
          </span>
        </button>
        <button
          type="button"
          className="pls-len"
          aria-haspopup="menu"
          aria-expanded={pick === x.id}
          aria-label={t('Сколько займёт «{name}»: {time}', { name: x.title || t('Без названия'), time: durationLabel(minutes) })}
          onClick={(e) => {
            anchor.current = e.currentTarget;
            setPick(x.id);
          }}
        >
          {durationLabel(minutes)}
          <CaretDown size={12} weight="bold" aria-hidden="true" />
        </button>
      </div>
    );
  };
  const picked = pick ? byId.get(pick)?.task : undefined;

  return (
    <Sheet
      title={t('Разложить по времени')}
      width={480}
      className="ovs-sheet uls-sheet pls-sheet"
      onClose={onClose}
      primary={{ label: plan.placed.length ? t('Поставить: {n}', { n: tasksWord(plan.placed.length) }) : t('Поставить'), onClick: save, disabled: !plan.placed.length }}
    >
      <div className={`uls-sum${plan.left.length ? '' : ' fits'}`} aria-live="polite">
        <Clock size={18} weight="bold" aria-hidden="true" />
        <span>
          {plan.left.length
            ? t('До {end} помещается не всё: {n}', { end: clockLabel(end), n: tasksWord(plan.left.length) })
            : plan.placed.length
              ? t('Всё помещается в свободные окна')
              : t('Отметьте, что поставить')}
        </span>
      </div>
      <div ref={list} className="ovs-list pls-list" role="group" aria-label={t('Дела дня')}>
        {plan.placed.map((p) => row(byId.get(p.id)!.task!, p))}
        {plan.left.length > 0 && (
          <div className="td-late-h pls-h" data-lm="">
            <span className="td-sub">{t('Не помещается')}</span>
            {movable.length > 0 && (
              <button type="button" className="td-link" onClick={() => bulkWhen(movable, { date: addDaysYmd(day, 1) }, t('Перенесено'))}>
                {isToday ? t('На завтра') : t('На следующий день')}
              </button>
            )}
          </div>
        )}
        {plan.left.map((id) => row(byId.get(id)!.task!))}
        {aside.map((it) => row(it.task!))}
        <ListMotion root={list} />
      </div>
      {picked && (
        <Menu anchor={anchor} align="end" label={t('Сколько займёт')} onClose={() => setPick(null)}>
          {[...new Set([...LENGTHS, minutesOf(picked)])]
            .sort((a, b) => a - b)
            .map((m) => (
              <MenuItem key={m} checked={m === minutesOf(picked)} onClick={() => setLen(new Map(len).set(picked.id, m))}>
                {durationLabel(m)}
              </MenuItem>
            ))}
        </Menu>
      )}
    </Sheet>
  );
}
