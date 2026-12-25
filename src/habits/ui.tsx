import { useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { Archive, ArchiveRestore, Bell, BellOff, Check, ChevronDown, ChevronRight, ChevronUp, Flame, HeartCrack, Minus, Pause, PenLine, Plus, Snowflake, Timer as TimerIcon, Trash2, Trophy } from 'lucide-react';
import { Sheet } from '../ui/sheet/Sheet';
import { Button } from '../ui/kit/Button';
import { Chip, ChipRow } from '../ui/kit/Chip';
import { Field } from '../ui/kit/Field';
import { DateField } from '../ui/kit/date/DateField';
import { Segmented } from '../ui/kit/Segmented';
import { Stepper } from '../ui/kit/Stepper';
import { TimeField } from '../ui/kit/time/TimeField';
import { DeleteAsk, FormLabel, NoteLine } from './sheetParts';
import { NOTE_MAX } from './note';
import { HabitNotes } from './dayNoteUi';
import { dayNoteOf } from './dayNotes';
import type { Habit, HabitFreq, HabitPart, PlannerData } from '../types';
import { addDaysYmd, fromYmd, todayYmd } from '../utils/mapTasks';
import { uid } from '../utils/tree';
import {
  allActiveHabits,
  byOrder,
  compareByTime,
  moveHabitOrder,
  bestStreak,
  cleanHabit,
  completion,
  countOn,
  currentStreak,
  doneOn,
  durationLabel,
  freqLabel,
  freqOf,
  frozenOn,
  HABIT_COLORS,
  HABIT_EMOJIS,
  heatmap,
  historyDays,
  isQuit,
  partOf,
  PARTS,
  pausedOn,
  perWeekOf,
  everyDaysOf,
  pauseUntilLabel,
  reminderTimeOf,
  scheduledOn,
  streakText,
  targetOf,
  unitText,
  timeRangeLabel,
  totalDone,
  WD_SHORT_BY_DAY,
  WEEK_ORDER,
  weekCount,
  weekGoal,
} from './model';
import { curSymbol } from '../finance/model';
import { quitFromOf, quitHeat, quitStats } from './quit';
import type { QuitCell } from './quit';
import { MonthBars, QuitLegend, QuitRow, QuitStatsBlock, StrengthBlock, YearHeat } from './quitUi';
import { dayLong, quitDaysText, useMainCurrency } from './quitText';
import { HABIT_CATEGORIES, HABIT_LIBRARY, habitFromPreset } from './library';
import type { HabitCategory, HabitPreset } from './library';
import { isEn, isEs, isRu, lowerDate, more, t, tn } from '../i18n/index';
import { fmtDate } from '../i18n/dates';
import '../views/habits.css';
import './freeze.css';

type Days = PlannerData['days'];

const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const dayTitle = (ymd: string) => {
  const d = fromYmd(ymd);
  if (!isRu) return fmtDate(d, { weekday: 'short', month: 'long', day: 'numeric' });
  return `${WD_SHORT_BY_DAY[d.getDay()]}, ${d.getDate()} ${MONTHS_GEN[d.getMonth()]}`;
};
/** «янв» / «Jan» / «қаң.» — подпись месяца над тепловой картой */
const monthShort = (d: Date) => (!isRu ? fmtDate(d, { month: 'short' }) : MONTHS_GEN[d.getMonth()].slice(0, 3));

/** Мелкие подписи под названием: время, длительность, частота, счётчик */
function metaParts(h: Habit, days: Days, date: string): string[] {
  const out: string[] = [];
  const goal = targetOf(h);
  if (goal > 1) out.push(`${countOn(days[date], h)} / ${goal} ${unitText(h)}`.trim());
  const tr = timeRangeLabel(h);
  if (tr) out.push(tr);
  else if (h.duration) out.push(durationLabel(h.duration));
  const f = freqOf(h);
  if (f === 'weekly') out.push(t('{n} из {total} за неделю', { n: weekCount(days, h, date), total: weekGoal(days, h, date) }));
  else if (f === 'weekdays' || f === 'every') out.push(freqLabel(h));
  const fz = frozenOn(days, h, date);
  if (fz) out.unshift(fz === 'skip' ? t('❄️ пропуск') : t('⏸ на паузе {until}', { until: pauseUntilLabel(h, date) ?? '' }).trim());
  return out;
}

// ---------- Строка привычки в Ежедневнике ----------

export function HabitRow({
  h,
  days,
  date,
  off,
  onTap,
  onMinus,
  onOpen,
}: {
  h: Habit;
  days: Days;
  date: string;
  /** не по плану на этот день */
  off?: boolean;
  /** нажатие на кружок: отметка или +1 */
  onTap: () => void;
  /** −1 для счётчика */
  onMinus: () => void;
  onOpen: () => void;
}) {
  const on = doneOn(days, h, date);
  const goal = targetOf(h);
  const count = countOn(days[date], h);
  const streak = currentStreak(days, h, date);
  const ring = goal > 1 && !on;
  const meta = metaParts(h, days, date);
  return (
    <div className={`pl-habit${on ? ' on' : ''}${off ? ' off' : ''}${frozenOn(days, h, date) ? ' frozen' : ''}`} style={{ '--hc': h.color, '--p': Math.min(1, count / goal) } as CSSProperties}>
      <button
        className={`pl-habit-toggle${ring ? ' ring' : ''}`}
        onClick={onTap}
        aria-pressed={on}
        aria-label={goal > 1 && !on ? `${h.name}: +1` : on ? t('{name}: снять отметку', { name: h.name }) : t('{name}: отметить', { name: h.name })}
        title={goal > 1 && !on ? t('Нажмите, чтобы добавить +1') : undefined}
      >
        {on ? (
          <Check size={18} strokeWidth={3} />
        ) : (
          <span className="pl-habit-emoji">{h.icon ?? (goal > 1 ? count : '')}</span>
        )}
      </button>
      <button className="grow pl-habit-body" onClick={onOpen} title={t('Статистика и настройки')}>
        <span className="pl-habit-name ellipsis">{h.name}</span>
        {meta.length > 0 && <span className="pl-habit-meta ellipsis">{meta.join(' · ')}</span>}
        <NoteLine note={h.note} />
        <span className="pl-habit-week" aria-hidden>
          {Array.from({ length: 7 }, (_, i) => {
            const d = addDaysYmd(date, i - 6);
            const sc = scheduledOn(h, d);
            const fz = frozenOn(days, h, d);
            return (
              <span
                key={d}
                className={`pl-habit-cell${doneOn(days, h, d) ? ' on' : ''}${!sc ? ' skip' : ''}${fz ? ' frozen' : ''}${d === date ? ' cur' : ''}`}
                title={`${dayTitle(d)}${fz === 'skip' ? t(' — пропуск') : fz === 'pause' ? t(' — пауза') : ''}`}
              />
            );
          })}
        </span>
      </button>
      {goal > 1 && count > 0 && !on && (
        <button className="pl-habit-minus" onClick={onMinus} aria-label={t('Убавить на 1')}>
          <Minus size={15} />
        </button>
      )}
      <span className={`pl-streak${streak.n > 0 ? ' active' : ''}`} title={t('Серия: {n}', { n: streakText(streak) })}>
        <Flame size={14} />
        {streak.n}
        {streak.unit === 'week' && <small>{t('нед')}</small>}
      </span>
    </div>
  );
}

// ---------- Привычки дня, по частям дня ----------

export function HabitsToday({
  habits,
  days,
  date,
  dueIds,
  quit = [],
  today,
  onTap,
  onMinus,
  onOpen,
  onSlip,
}: {
  habits: Habit[];
  days: Days;
  date: string;
  dueIds: Set<string>;
  /** привычки «бросить»: отдельная группа «Бросаю», в план дня не входят */
  quit?: Habit[];
  today?: string;
  onTap: (h: Habit) => void;
  onMinus: (h: Habit) => void;
  onOpen: (h: Habit) => void;
  /** круглая кнопка «Срыв» */
  onSlip?: (h: Habit) => void;
}) {
  const [showOff, setShowOff] = useState(false);
  const cur = useMainCurrency(quit.some((h) => !!h.quitCost));
  const due = habits.filter((h) => dueIds.has(h.id));
  const rest = habits.filter((h) => !dueIds.has(h.id));
  const groups = PARTS.map((p) => ({
    ...p,
    list: due.filter((h) => partOf(h) === p.id).sort(compareByTime),
  })).filter((g) => g.list.length);
  const single = groups.length === 1 && groups[0].id === 'any';
  const row = (h: Habit, off?: boolean) => (
    <HabitRow key={h.id} h={h} days={days} date={date} off={off} onTap={() => onTap(h)} onMinus={() => onMinus(h)} onOpen={() => onOpen(h)} />
  );
  return (
    <div className="pl-habits">
      {due.length === 0 && habits.length > 0 && <div className="pl-empty-line">{t('На этот день привычек нет по плану')}</div>}
      {groups.map((g) => {
        const done = g.list.filter((h) => doneOn(days, h, date)).length;
        return (
          <div key={g.id} className="pl-habit-group">
            {!single && (
              <div className="pl-habit-ghead">
                <span className="pl-habit-gicon">{g.icon}</span>
                <span className="grow">{g.label}</span>
                <span className={`pl-habit-gcount${done === g.list.length ? ' full' : ''}`}>
                  {done}/{g.list.length}
                </span>
              </div>
            )}
            {g.list.map((h) => row(h))}
          </div>
        );
      })}
      {quit.length > 0 && onSlip && (
        <div className="pl-habit-group">
          <div className="pl-habit-ghead">
            <span className="pl-habit-gicon">🚫</span>
            <span className="grow">{t('Бросаю')}</span>
            <span className="pl-habit-gcount">{quit.length}</span>
          </div>
          {quit.map((h) => (
            <QuitRow key={h.id} h={h} days={days} date={date} today={today ?? date} cur={cur} onSlip={() => onSlip(h)} onOpen={() => onOpen(h)} />
          ))}
        </div>
      )}
      {rest.length > 0 && (
        <div className="pl-habit-group">
          <button className="pl-habit-offbtn" onClick={() => setShowOff((v) => !v)} aria-expanded={showOff}>
            {showOff ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            <span className="grow">{t('Не по плану сегодня')}</span>
            <span className="pl-habit-gcount">{rest.length}</span>
          </button>
          {showOff && rest.map((h) => row(h, true))}
        </div>
      )}
    </div>
  );
}

// ---------- Карточка привычки: статистика ----------

export function HabitDetail({
  h,
  days,
  today,
  onClose,
  onEdit,
  onArchive,
  onDelete,
  onToggleDay,
  onNote,
  onTimer,
  freeze,
  onSlipToday,
}: {
  h: Habit;
  days: Days;
  today: string;
  onClose: () => void;
  onEdit: () => void;
  onArchive: (archived: boolean) => void;
  onDelete: () => void;
  /** клик по дню карты: отметка выполнения, а у «бросить» — срыв */
  onToggleDay: (ymd: string) => void;
  /** запись за день: открыть окно «пара слов» */
  onNote?: (ymd: string) => void;
  /** начать эту привычку с таймером */
  onTimer?: () => void;
  /** заморозка серии: пропуск сегодня, пауза, возобновление */
  freeze?: { onSkip: (on: boolean) => void; onPause: () => void; onResume: () => void };
  /** «бросить»: кнопка «Отметить срыв сегодня» (с вопросом) */
  onSlipToday?: () => void;
}) {
  const quit = isQuit(h);
  const [range, setRange] = useState<'w12' | 'year'>('w12');
  const cur = useMainCurrency(quit && !!h.quitCost);
  const fzToday = quit ? null : frozenOn(days, h, today);
  const pauseAhead = !quit && !!h.pauses?.some((p) => p.to >= today);
  const streak = quit ? null : currentStreak(days, h, today);
  const best = quit ? null : bestStreak(days, h, today);
  const c30 = quit ? null : completion(days, h, today, 30);
  const total = quit ? 0 : totalDone(days, h);
  const cols = useMemo(() => (quit ? null : heatmap(days, h, today, 12)), [quit, days, h, today]);
  const qcols = useMemo(() => (quit ? quitHeat(days, h, today, 12) : null), [quit, days, h, today]);
  const remind = reminderTimeOf(h);
  const goal = targetOf(h);
  const hc = { '--hc': h.color } as CSSProperties;
  const info = quit
    ? t('Бросаю с {date} · {days}', { date: dayLong(quitFromOf(h, today)), days: quitDaysText(quitStats(days, h, today).days) })
    : [freqLabel(h), timeRangeLabel(h) || (h.duration ? durationLabel(h.duration) : ''), goal > 1 ? t('цель ×{n}', { n: goal }) + (h.unit ? ` (${h.unit})` : '') : '']
        .filter(Boolean)
        .join(' · ');
  // подписи месяцев над столбцами — там, где месяц сменился
  const firstDays = (cols ?? qcols!).map((col) => col[0].ymd);
  const monthMarks = firstDays.map((ymd, i) => {
    const m = fromYmd(ymd).getMonth();
    return i === 0 || fromYmd(firstDays[i - 1]).getMonth() !== m ? monthShort(fromYmd(ymd)) : '';
  });
  const head = (
    <div className="hb-detail-head" style={hc}>
      <span className="hb-big-icon">{h.icon ?? (quit ? '🚫' : '🔥')}</span>
      <div className="grow">
        <h2 className="hb-title">{h.name}</h2>
        <div className="hb-info">{info}</div>
        {h.note && <div className="hb-note">{h.note}</div>}
        <div className="hb-remind">
          {remind ? <Bell size={13} /> : <BellOff size={13} />}
          {remind ? t('Напоминание в {time}', { time: remind }) : t('Без напоминания')}
          {h.archived && <span className="hb-tag">{t('В архиве')}</span>}
        </div>
      </div>
    </div>
  );
  return (
    <Sheet
      head={head}
      label={h.name}
      width={500}
      className="hb-sheet hb-detail"
      onClose={onClose}
      trail={
        <button type="button" className="icon-btn hb-del" onClick={onDelete} aria-label={t('Удалить привычку')} title={t('Удалить')}>
          <Trash2 size={20} />
        </button>
      }
      secondary={{ label: h.archived ? t('Вернуть') : t('В архив'), onClick: () => onArchive(!h.archived) }}
      primary={{ label: t('Изменить'), onClick: onEdit }}
    >
      <div style={hc}>
        {freeze && !h.archived && (fzToday || pauseAhead) && (
          <div className="hb-freeze">
            <span className="hb-freeze-ic" aria-hidden>
              {fzToday === 'skip' ? '❄️' : '⏸'}
            </span>
            <span className="grow">
              {fzToday === 'skip'
                ? t('Сегодня пропуск — серия не прервётся')
                : pausedOn(h, today)
                  ? t('На паузе {until}', { until: pauseUntilLabel(h, today) ?? '' })
                  : t('Пауза с {day}', { day: lowerDate(dayTitle(h.pauses!.find((p) => p.to >= today)!.from)) })}
            </span>
            <Button size="m" kind="secondary" onClick={fzToday === 'skip' ? () => freeze.onSkip(false) : freeze.onResume}>
              {fzToday === 'skip' ? t('Отменить') : t('Возобновить')}
            </Button>
          </div>
        )}

        {quit ? (
          <QuitStatsBlock h={h} days={days} today={today} cur={cur} />
        ) : (
          <>
            <div className="hb-stats">
              <div className="hb-stat">
                <Flame size={16} className="hb-stat-ic fire" />
                <b>{streak!.n}</b>
                <span>{streak!.unit === 'week' ? t('нед. серия') : t('дн. серия')}</span>
              </div>
              <div className="hb-stat">
                <Trophy size={16} className="hb-stat-ic gold" />
                <b>{best!.n}</b>
                <span>{t('лучшая')}</span>
              </div>
              <div className="hb-stat">
                <span className="hb-pct" style={{ '--v': c30!.rate } as CSSProperties} />
                <b>{Math.round(c30!.rate * 100)}%</b>
                <span>{t('за 30 дней')}</span>
              </div>
              <div className="hb-stat">
                <Check size={16} className="hb-stat-ic ok" />
                <b>{total}</b>
                <span>{t('всего')}</span>
              </div>
            </div>
            <StrengthBlock h={h} days={days} today={today} />
          </>
        )}

        {onNote && <HabitNotes h={h} days={days} today={today} onEdit={onNote} />}

        <div className="hq-range">
          <Segmented
            label={t('Период карты')}
            value={range}
            onChange={setRange}
            options={[
              { value: 'w12', label: t('12 недель') },
              { value: 'year', label: t('Год') },
            ]}
          />
        </div>
        <div className="hb-sec-title">
          <span className="hb-sec-sub">{quit ? t('нажмите на день, чтобы отметить или убрать срыв') : t('нажмите на день, чтобы изменить отметку')}</span>
        </div>
        {range === 'year' ? (
          <YearHeat h={h} days={days} today={today} quit={quit} onToggle={onToggleDay} />
        ) : (
          <div className="hb-heat" style={{ gridTemplateColumns: `22px repeat(${firstDays.length}, minmax(0, 1fr))` }}>
            <span />
            {monthMarks.map((m, i) => (
              <span key={i} className="hb-heat-month">
                {m}
              </span>
            ))}
            {Array.from({ length: 7 }, (_, r) => (qcols ? <QuitHeatRow key={r} r={r} cols={qcols} onToggle={onToggleDay} /> : <HeatRow key={r} r={r} cols={cols!} onToggle={onToggleDay} />))}
          </div>
        )}
        {quit ? (
          <QuitLegend />
        ) : (
          <div className="hb-legend">
            <span>{t('меньше')}</span>
            {[0, 0.34, 0.67, 1].map((v) => (
              <i key={v} style={{ '--lv': v } as CSSProperties} className={v === 0 ? 'zero' : ''} />
            ))}
            <span>{t('больше')}</span>
            <span className="grow" />
            <i className="skip" /> <span>{t('не по плану')}</span>
            {freeze && (
              <>
                <i className="frozen" /> <span>{t('пропуск')}</span>
              </>
            )}
          </div>
        )}
        {range === 'year' && <MonthBars h={h} days={days} today={today} quit={quit} />}

        {!h.archived && (onNote || onTimer) && (
          <div className="hb-actions hb-freeze-actions">
            {onNote && (
              <Button kind="secondary" icon={<PenLine size={17} />} onClick={() => onNote(today)}>
                {dayNoteOf(days[today], h.id) ? t('Запись за сегодня') : t('Записать@@habit')}
              </Button>
            )}
            {onTimer && !doneOn(days, h, today) && (
              <Button kind="secondary" icon={<TimerIcon size={17} />} onClick={onTimer}>
                {t('С таймером')}
              </Button>
            )}
          </div>
        )}
        {freeze && !h.archived && !quit && (
          <div className="hb-actions hb-freeze-actions">
            {!fzToday && !doneOn(days, h, today) && (
              <Button kind="secondary" icon={<Snowflake size={17} />} onClick={() => freeze.onSkip(true)} label={t('Пропуск по уважительной причине — серия не прервётся')}>
                {t('Пропустить сегодня')}
              </Button>
            )}
            <Button kind="secondary" icon={<Pause size={17} />} onClick={freeze.onPause} label={t('Больничный, отпуск: не по плану, без напоминаний, серия не прерывается')}>
              {pausedOn(h, today) ? t('Продлить паузу…') : t('Пауза…')}
            </Button>
          </div>
        )}
        {quit && onSlipToday && !h.archived && (
          <div className="hb-actions">
            <Button kind="secondary" icon={<HeartCrack size={17} />} onClick={onSlipToday} label={t('Счётчик начнётся заново, рекорд сохранится.')}>
              {quitStats(days, h, today).lastSlip === today ? t('Убрать срыв сегодня') : t('Отметить срыв сегодня')}
            </Button>
          </div>
        )}
      </div>
    </Sheet>
  );
}

/** Строка недели карты «бросить»: без срыва / срыв; до начала и будущее — не нажимаются */
function QuitHeatRow({ r, cols, onToggle }: { r: number; cols: QuitCell[][]; onToggle: (ymd: string) => void }) {
  const wd = WEEK_ORDER[r];
  return (
    <>
      <span className="hb-heat-wd">{r % 2 === 0 ? WD_SHORT_BY_DAY[wd] : ''}</span>
      {cols.map((col) => {
        const c = col[r];
        if (c.state === 'future') return <span key={c.ymd} className="hb-cell future" />;
        if (c.state === 'before') return <span key={c.ymd} className="hb-cell skip" title={`${dayTitle(c.ymd)}${t(' — до начала')}`} />;
        return (
          <button key={c.ymd} className={`hb-cell ${c.state === 'slip' ? 'hq-slip-cell' : 'hq-clean-cell'}`} title={`${dayTitle(c.ymd)}${c.state === 'slip' ? t(' — срыв') : t(' — без срыва')}`} onClick={() => onToggle(c.ymd)} />
        );
      })}
    </>
  );
}

function HeatRow({ r, cols, onToggle }: { r: number; cols: ReturnType<typeof heatmap>; onToggle: (ymd: string) => void }) {
  const wd = WEEK_ORDER[r];
  return (
    <>
      <span className="hb-heat-wd">{r % 2 === 0 ? WD_SHORT_BY_DAY[wd] : ''}</span>
      {cols.map((col) => {
        const c = col[r];
        const fz = c.frozen ? ` frozen ${c.frozen}` : '';
        const fzTitle = c.frozen === 'skip' ? t(' — пропуск, серия сохранена') : c.frozen === 'pause' ? t(' — пауза') : '';
        if (c.level === null) return <span key={c.ymd} className={`hb-cell future${fz}`} title={fz ? `${dayTitle(c.ymd)}${fzTitle}` : undefined} />;
        const cls = `hb-cell${c.level === -1 ? ' skip' : c.level === 0 ? ' zero' : ''}${fz}`;
        return (
          <button
            key={c.ymd}
            className={cls}
            style={{ '--lv': Math.max(0, c.level) } as CSSProperties}
            title={`${dayTitle(c.ymd)}${c.level === 1 ? t(' — выполнено') : c.level > 0 ? ` — ${Math.round(c.level * 100)}%` : fzTitle}`}
            onClick={() => onToggle(c.ymd)}
          />
        );
      })}
    </>
  );
}

// ---------- Удаление привычки ----------

/**
 * Вопрос об удалении привычки с историей: дерево — что пропадёт, и кнопка «В архив», которая историю сохраняет.
 * Без истории спрашивать не нужно — хватит тоста «Вернуть».
 */
export function HabitDeleteAsk({ h, days, today, onYes, onArchive, onClose }: { h: Habit; days: Days; today: string; onYes: () => void; onArchive?: () => void; onClose: () => void }) {
  const n = historyDays(days, h);
  const done = totalDone(days, h);
  const quit = isQuit(h);
  const streak = currentStreak(days, h, today);
  const lose = [
    quit ? t('История срывов и счётчик дней без них') : t('История за {n} {days}: отметки и пропуски', { n, days: tn(n, 'день', 'дня', 'дней') }),
    ...(quit ? [t('Рекорд: {n} {days}', { n: quitStats(days, h, today).record, days: tn(quitStats(days, h, today).record, 'день', 'дня', 'дней') })] : streak.n > 0 ? [t('Серия {streak}', { streak: streakText(streak) })] : []),
    ...(h.remind || h.time ? [t('Напоминания этой привычки')] : []),
  ];
  return (
    <DeleteAsk
      title={t('Удалить привычку?')}
      root={{ icon: <span className="hb-ask-ic">{h.icon ?? '🔥'}</span>, title: h.name, sub: quit ? quitDaysText(quitStats(days, h, today).days) : [freqLabel(h), t('выполнено {n} раз', { n: done })].filter(Boolean).join(' · ') }}
      lose={lose}
      note={
        onArchive && (
          <>
            {t('Чтобы сохранить историю, отправьте привычку в архив.')}
            <br />
            <button
              type="button"
              className="hgf-link"
              onClick={() => {
                onClose();
                onArchive();
              }}
            >
              {t('В архив')}
            </button>
          </>
        )
      }
      onYes={onYes}
      onClose={onClose}
    />
  );
}

// ---------- Редактор привычки ----------

const DURATIONS = [5, 10, 15, 20, 30, 45, 60, 90];
const FREQS: { id: HabitFreq; label: string }[] = [
  { id: 'daily', label: t('Каждый день') },
  { id: 'weekdays', label: t('По дням') },
  { id: 'weekly', label: t('N в неделю') },
  { id: 'every', label: t('Раз в N дней') },
];

export function HabitEditor({
  habit,
  colorIndex = 0,
  onSave,
  onClose,
  onDelete,
}: {
  /** нет — новая привычка */
  habit?: Habit;
  colorIndex?: number;
  onSave: (h: Habit) => void;
  onClose: () => void;
  onDelete?: () => void;
}) {
  const isNew = !habit;
  const [first] = useState<Habit>(() => habit ?? { id: uid(), name: '', color: HABIT_COLORS[colorIndex % HABIT_COLORS.length], icon: '🔥', createdAt: Date.now() });
  const [d, setD] = useState<Habit>(first);
  const [partTouched, setPartTouched] = useState(!!habit?.part);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const up = (patch: Partial<Habit>) => setD((x) => ({ ...x, ...patch }));
  const quit = isQuit(d);
  const [costText, setCostText] = useState(() => (habit?.quitCost ? String(habit.quitCost) : ''));
  const cur = useMainCurrency(quit);
  /** «Завести» ⇄ «Бросить» у новой привычки */
  const setKind = (k: 'build' | 'quit') => {
    if (k === 'quit') up({ kind: 'quit', quitFrom: d.quitFrom ?? todayYmd(), icon: d.icon === '🔥' ? '🚫' : d.icon, remind: undefined, remindOff: undefined });
    else up({ kind: undefined, quitFrom: undefined, quitCost: undefined, icon: d.icon === '🚫' ? '🔥' : d.icon, remind: undefined });
  };
  const freq: HabitFreq = d.freq ?? 'daily';
  const goal = targetOf(d);
  /** несколько раз в день: список времён (в редакторе может быть и одно — при сохранении станет обычным временем) */
  const multi = d.times !== undefined;
  const times = d.times ?? [];
  const filledCount = times.filter(Boolean).length;
  const remindMode = d.remindOff ? 'off' : multi ? 'each' : d.remind ? 'custom' : d.time ? 'time' : 'off';
  // несколько раз в день без ручного выбора — часть дня меняется сама, ни один вариант не выделен
  const part = partTouched ? (d.part ?? 'any') : multi ? null : partOf({ time: d.time });
  // новая без названия — терять нечего
  const dirty = d !== first && (!isNew || !!d.name.trim());

  const setTime = (time: string) => {
    const patch: Partial<Habit> = { time: time || undefined };
    if (!partTouched) patch.part = undefined;
    up(patch);
  };
  const toggleDay = (wd: number) => {
    const cur = d.days ?? [];
    up({ days: cur.includes(wd) ? cur.filter((x) => x !== wd) : [...cur, wd] });
  };
  const setMulti = (on: boolean) => {
    if (on) {
      // утро и вечер — самый частый случай («таблетки утром и вечером»)
      const start = d.time || '08:00';
      up({ times: [start, start < '20:00' ? '20:00' : '22:00'], remind: undefined, remindOff: d.remindOff ?? false, unit: undefined });
    } else up({ times: undefined, target: undefined, time: times[0] || d.time });
  };
  const setSlot = (i: number, v: string) => up({ times: times.map((x, k) => (k === i ? v : x)) });
  const addSlot = () => {
    const last = times[times.length - 1] ?? '08:00';
    const [hh, mm] = last.split(':').map(Number);
    const next = `${String(Math.min(23, (hh || 0) + 4)).padStart(2, '0')}:${String(mm || 0).padStart(2, '0')}`;
    up({ times: [...times, next] });
  };
  const setRemind = (m: 'off' | 'time' | 'custom' | 'each') => {
    if (m === 'off') up({ remindOff: true, remind: undefined });
    else if (m === 'each') up({ remindOff: false });
    else if (m === 'time') up({ remindOff: false, remind: undefined });
    else up({ remindOff: false, remind: d.remind || (d.time ?? '09:00') });
  };
  const canSave = d.name.trim().length > 0 && (quit || !(freq === 'weekdays' && !d.days?.length));
  const save = () => {
    if (!canSave) return;
    // без повторов: два одинаковых времени — один приём, а не скрытый счётчик ×2
    const filled = [...new Set(times.filter(Boolean))];
    if (quit) return onSave(cleanHabit(d));
    const out: Habit = multi ? { ...d, times: filled, target: Math.max(1, filled.length), time: filled[0] } : d;
    onSave(cleanHabit({ ...out, part: partTouched ? d.part : undefined }));
  };
  const freqText = (patch: Partial<Habit>) => freqLabel({ ...d, ...patch });

  return (
    <Sheet
      title={isNew ? (quit ? t('Бросить привычку') : t('Новая привычка')) : t('Привычка')}
      size="tall"
      width={520}
      className="hb-sheet hb-editor"
      onClose={onClose}
      dirty={dirty}
      onSave={save}
      secondary={onDelete && { label: t('Удалить'), danger: true, onClick: onDelete }}
      primary={{ label: isNew ? t('Добавить') : t('Сохранить'), onClick: save, disabled: !canSave }}
    >
      <div style={{ '--hc': d.color } as CSSProperties}>
        {isNew && (
          <div className="hq-kind">
            <Segmented
              label={t('Вид привычки')}
              value={quit ? 'quit' : 'build'}
              onChange={setKind}
              options={[
                { value: 'build', label: t('Завести') },
                { value: 'quit', label: t('Бросить') },
              ]}
            />
          </div>
        )}
        <div className="hb-name-row">
          <button type="button" className={`hb-emoji-btn${emojiOpen ? ' open' : ''}`} onClick={() => setEmojiOpen((v) => !v)} aria-label={t('Выбрать иконку')} aria-expanded={emojiOpen} title={t('Иконка')}>
            {d.icon || '🔥'}
          </button>
          <Field
            value={d.name}
            placeholder={quit ? t('Название, напр. «Не курить»') : t('Название, напр. «Зарядка»')}
            autoFocus={isNew}
            maxLength={80}
            aria-label={t('Название')}
            enterKeyHint="done"
            onChange={(v) => up({ name: v })}
            onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && save()}
          />
        </div>
        {emojiOpen && (
          <div className="hb-emojis">
            {HABIT_EMOJIS.map((e) => (
              <button
                key={e}
                type="button"
                className={e === d.icon ? 'active' : ''}
                aria-pressed={e === d.icon}
                onClick={() => {
                  up({ icon: e });
                  setEmojiOpen(false);
                }}
              >
                {e}
              </button>
            ))}
            <input
              className="hb-emoji-own"
              placeholder={t('Свой')}
              aria-label={t('Свой эмодзи')}
              maxLength={4}
              onChange={(e) => {
                const v = [...e.target.value.trim()].slice(0, 2).join('');
                if (v) up({ icon: v });
              }}
            />
          </div>
        )}
        <div className="hb-colors" role="radiogroup" aria-label={t('Цвет')}>
          {HABIT_COLORS.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={c === d.color} className={`hb-color${c === d.color ? ' on' : ''}`} onClick={() => up({ color: c })} aria-label={c}>
              <i style={{ background: c }} />
            </button>
          ))}
        </div>

        <FormLabel>{t('Описание')}</FormLabel>
        <Field
          multiline
          value={d.note ?? ''}
          placeholder={quit ? t('Например: когда тянет — выпить воды и пройтись 10 минут') : t('Например: 3 подхода по 15 приседаний, планка 1 минута')}
          aria-label={t('Описание')}
          maxLength={NOTE_MAX}
          onChange={(v) => up({ note: v })}
        />

        {quit ? (
          <>
            <FormLabel>{t('С какого дня')}</FormLabel>
            <DateField label={t('Не делаю с')} value={d.quitFrom ?? todayYmd()} max={todayYmd()} onChange={(v) => v && up({ quitFrom: v })} />
            <div className="hgf-hint">{t('Можно указать прошлую дату — например, день, когда бросили.')}</div>

            <FormLabel>{cur ? t('Сколько тратили в день, {cur}', { cur: curSymbol(cur) }) : t('Сколько тратили в день')}</FormLabel>
            <div className="hq-cost">
              <Field
                value={costText}
                inputMode="decimal"
                placeholder={t('Необязательно')}
                aria-label={t('Сколько тратили в день')}
                maxLength={12}
                onChange={(v) => {
                  const clean = v.replace(',', '.').replace(/[^0-9.]/g, '');
                  setCostText(clean);
                  const n = parseFloat(clean);
                  up({ quitCost: n > 0 ? n : undefined });
                }}
              />
            </div>
            <div className="hgf-hint">{cur ? t('Покажем, сколько вы сэкономили.') : t('Покажем, сколько вы сэкономили, в основной валюте раздела «Финансы».')}</div>

            <FormLabel>{t('Напоминание-поддержка')}</FormLabel>
            <Segmented
              label={t('Напоминание-поддержка')}
              value={d.remind ? 'on' : 'off'}
              onChange={(v) => up({ remind: v === 'on' ? (d.remind ?? '20:00') : undefined })}
              options={[
                { value: 'off', label: t('Нет') },
                { value: 'on', label: t('Раз в день') },
              ]}
            />
            {d.remind && (
              <div className="hb-times">
                <TimeField label={t('Напомнить в')} value={d.remind} onChange={(v) => up({ remind: v })} />
              </div>
            )}
            <div className="hgf-hint">{d.remind ? t('Раз в день напомним: «Держитесь: 12 дней без».') : t('Напоминаний не будет.')}</div>
          </>
        ) : (
          <>
        <FormLabel>{t('Как часто')}</FormLabel>
        <div className="hgf-chips" role="group" aria-label={t('Как часто')}>
          {FREQS.map((o) => (
            <Chip
              key={o.id}
              selected={freq === o.id}
              onClick={() =>
                up({
                  freq: o.id === 'daily' ? undefined : o.id,
                  days: o.id === 'weekdays' ? (d.days?.length ? d.days : [1, 3, 5]) : d.days,
                  perWeek: o.id === 'weekly' ? (d.perWeek ?? 3) : d.perWeek,
                  everyDays: o.id === 'every' ? (d.everyDays ?? 2) : d.everyDays,
                })
              }
            >
              {o.label}
            </Chip>
          ))}
        </div>
        {freq === 'weekdays' && (
          <div className="hb-days" role="group" aria-label={t('Дни недели')}>
            {WEEK_ORDER.map((wd) => (
              <button key={wd} type="button" aria-pressed={!!d.days?.includes(wd)} className={`hb-day${d.days?.includes(wd) ? ' active' : ''}${wd === 0 || wd === 6 ? ' we' : ''}`} onClick={() => toggleDay(wd)}>
                {WD_SHORT_BY_DAY[wd]}
              </button>
            ))}
          </div>
        )}
        {freq === 'every' && (
          <div className="hb-stepper-row">
            <Stepper label={t('Раз в N дней')} value={everyDaysOf(d)} min={2} max={30} onChange={(v) => up({ everyDays: v })} />
            <span className="hb-step-note">
              {d.everyFrom && d.everyFrom !== todayYmd()
                ? t('{freq} — отсчёт с {date}', { freq: freqText({ freq: 'every', everyDays: everyDaysOf(d) }), date: isEn || isEs || more ? fmtDate(fromYmd(d.everyFrom), { month: 'short', day: 'numeric' }) : d.everyFrom.split('-').reverse().slice(0, 2).join('.') })
                : t('{freq} — отсчёт с сегодня', { freq: freqText({ freq: 'every', everyDays: everyDaysOf(d) }) })}
            </span>
          </div>
        )}
        {freq === 'weekly' && (
          <div className="hb-stepper-row">
            <Stepper label={t('N в неделю')} value={perWeekOf(d)} min={1} max={6} onChange={(v) => up({ perWeek: v })} />
            <span className="hb-step-note">{t('{freq} — в любые дни', { freq: freqText({ freq: 'weekly', perWeek: perWeekOf(d) }).replace(/^\d+ /, '') })}</span>
          </div>
        )}

        {!multi && (
          <>
            <FormLabel>{t('Цель на день')}</FormLabel>
            <div className="hb-stepper-row">
              <Stepper label={t('Цель на день')} value={goal} min={1} max={50} onChange={(v) => up({ target: v })} />
              {goal > 1 ? (
                <div className="hb-unit">
                  <Field value={d.unit ?? ''} placeholder={t('ед., напр. «стакан»')} aria-label={t('Единица')} maxLength={20} onChange={(v) => up({ unit: v })} />
                </div>
              ) : (
                <span className="hb-step-note">{t('простая отметка «сделано»')}</span>
              )}
            </div>
            {goal > 1 && <div className="hgf-hint">{t('Каждое нажатие на кружок — +1. Привычка выполнена, когда счётчик дойдёт до {n}.', { n: goal })}</div>}
          </>
        )}

        <FormLabel>{t('Время и длительность')}</FormLabel>
        <Segmented
          label={t('Время и длительность')}
          value={multi ? 'multi' : 'one'}
          onChange={(v) => setMulti(v === 'multi')}
          options={[
            { value: 'one', label: t('Один раз в день') },
            { value: 'multi', label: t('Несколько раз') },
          ]}
        />
        {multi ? (
          <>
            <div className="hb-times">
              {times.map((tm, i) => (
                <TimeField
                  key={i}
                  label={t('Время {n}', { n: i + 1 })}
                  value={tm || undefined}
                  optional={times.length > 1}
                  onChange={(v) => (v ? setSlot(i, v) : up({ times: times.filter((_, k) => k !== i) }))}
                />
              ))}
            </div>
            {times.length < 8 && (
              <div className="hb-add-time">
                <Button kind="quiet" icon={<Plus size={17} />} onClick={addSlot}>
                  {t('Ещё время')}
                </Button>
              </div>
            )}
            <div className="hgf-hint">
              {times.filter(Boolean).length > 1
                ? t('{n} {times} в день — каждый приём отмечается отдельно, напоминание на каждое время.', { n: filledCount, times: tn(filledCount, 'раз', 'раза', 'раз') })
                : t('Добавьте второе время — например, утром и вечером.')}
            </div>
          </>
        ) : (
          <div className="hb-times">
            <TimeField label={t('Время')} value={d.time} optional onChange={(v) => setTime(v ?? '')} />
          </div>
        )}
        <div className="hgf-chips hb-durs" role="group" aria-label={t('Длительность')}>
          {DURATIONS.map((m) => (
            <Chip key={m} selected={d.duration === m} onClick={() => up({ duration: d.duration === m ? undefined : m })}>
              {durationLabel(m)}
            </Chip>
          ))}
        </div>
        {!!d.duration && <div className="hgf-hint">{t('По длительности идёт таймер: «Начать» у части дня или «С таймером» в карточке привычки.')}</div>}

        <FormLabel>{t('Часть дня')}</FormLabel>
        <div className="hgf-chips" role="group" aria-label={t('Часть дня')}>
          {PARTS.map((p) => (
            <Chip
              key={p.id}
              selected={part === p.id}
              icon={<span aria-hidden>{p.icon}</span>}
              onClick={() => {
                setPartTouched(true);
                up({ part: p.id as HabitPart });
              }}
            >
              {p.label}
            </Chip>
          ))}
        </div>
        {!partTouched && multi && times.length > 1 && <div className="hgf-hint">{t('Привычка будет в той части дня, когда пора следующий раз: утром — в «Утро», после отметки — в «Вечер».')}</div>}
        {!partTouched && !multi && d.time && <div className="hgf-hint">{t('Определяется по времени — можно выбрать вручную.')}</div>}

        <FormLabel>{t('Напоминание')}</FormLabel>
        {multi ? (
          <Segmented
            label={t('Напоминание')}
            value={remindMode === 'off' ? 'off' : 'each'}
            onChange={setRemind}
            options={[
              { value: 'off', label: t('Нет') },
              { value: 'each', label: t('В каждое время') },
            ]}
          />
        ) : (
          <Segmented
            label={t('Напоминание')}
            value={remindMode as 'off' | 'time' | 'custom'}
            onChange={setRemind}
            options={[
              { value: 'off', label: t('Нет') },
              { value: 'time', label: d.time ? t('В {time}', { time: d.time }) : t('Во время'), disabled: !d.time, title: d.time ? undefined : t('Сначала укажите время привычки') },
              { value: 'custom', label: t('Своё время') },
            ]}
          />
        )}
        {remindMode === 'custom' && (
          <div className="hb-times">
            <TimeField label={t('Напомнить в')} value={d.remind} onChange={(v) => up({ remind: v })} />
          </div>
        )}
        <div className="hgf-hint">
          {remindMode === 'off'
            ? t('Напоминаний не будет.')
            : remindMode === 'each'
              ? t('Напомним в {times}, если этот приём ещё не отмечен.', { times: times.filter(Boolean).join(', ') || '…' })
              : freq === 'daily'
                ? t('Напомним в {time} каждый день, если привычка ещё не отмечена.', { time: d.remind || d.time || '' })
                : freq === 'weekdays'
                  ? t('Напомним в {time} в выбранные дни, если привычка ещё не отмечена.', { time: d.remind || d.time || '' })
                  : freq === 'every'
                    ? t('Напомним в {time} в дни по графику, если привычка ещё не отмечена.', { time: d.remind || d.time || '' })
                    : t('Напомним в {time}, пока цель недели не выполнена, если привычка ещё не отмечена.', { time: d.remind || d.time || '' })}
        </div>
          </>
        )}
      </div>
    </Sheet>
  );
}

// ---------- Мои привычки и библиотека ----------

interface ManagerProps {
  habits: Habit[];
  onEdit: (h: Habit) => void;
  onAddPreset: (h: Habit) => void;
  onRestore: (h: Habit) => void;
  /** порядок изменён: сохранить эти привычки */
  onReorder?: (changed: Habit[]) => void;
}

/** «Мои» и «Библиотека» окном — откуда угодно; в самом разделе «Привычки» это страницы (HabitsList) */
export function HabitsManager({ initialTab = 'mine', onCreate, onClose, ...rest }: ManagerProps & { initialTab?: 'mine' | 'library'; onCreate: () => void; onClose: () => void }) {
  const [tab, setTab] = useState<'mine' | 'library'>(initialTab);
  const count = allActiveHabits(rest.habits).length;
  return (
    <Sheet
      title={t('Привычки')}
      size="tall"
      width={520}
      className="hb-sheet hb-manager"
      onClose={onClose}
      primary={tab === 'mine' ? { label: t('Новая привычка'), onClick: onCreate } : undefined}
    >
      <div className="hb-tabs">
        <Segmented
          label={t('Привычки')}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'mine', label: `${t('Мои')}${count ? ` · ${count}` : ''}` },
            { value: 'library', label: t('Библиотека'), title: t('Библиотека привычек') },
          ]}
        />
      </div>
      <HabitsList {...rest} tab={tab} onLibrary={() => setTab('library')} />
    </Sheet>
  );
}

/** Все привычки с порядком и архивом — или библиотека готовых */
export function HabitsList({ habits, tab, onLibrary, onEdit, onAddPreset, onRestore, onReorder }: ManagerProps & { tab: 'mine' | 'library'; onLibrary: () => void }) {
  const [cat, setCat] = useState<HabitCategory | 'all'>('all');
  const [archOpen, setArchOpen] = useState(false);
  const active = byOrder(allActiveHabits(habits));
  const archived = habits.filter((h) => h.archived && !h.deleted);
  const names = useMemo(() => new Set(active.map((h) => h.name.trim().toLowerCase())), [active]);
  const presets = HABIT_LIBRARY.filter((p) => cat === 'all' || p.cat === cat);

  return tab === 'mine' ? (
    <>
      {active.length === 0 ? (
        <div className="hb-empty">
          <div className="hb-empty-ic">🌱</div>
          <div>{t('Пока нет привычек')}</div>
          <div className="hb-empty-sub">{t('Создайте свою или выберите готовую в библиотеке')}</div>
          <Button kind="secondary" onClick={onLibrary}>
            {t('Открыть библиотеку')}
          </Button>
        </div>
      ) : (
        <div className="hb-list">
          {active.map((h, i) => (
            <div key={h.id} className="hb-item-row">
              <button type="button" className="hb-item grow" style={{ '--hc': h.color } as CSSProperties} onClick={() => onEdit(h)}>
                <span className="hb-item-ic">{h.icon ?? '🔥'}</span>
                <span className="grow hb-item-body">
                  <span className="hb-item-name ellipsis">{h.name}</span>
                  <span className="hb-item-meta ellipsis">
                    {isQuit(h)
                      ? t('Бросаю с {date}', { date: dayLong(quitFromOf(h, todayYmd())) })
                      : [freqLabel(h), timeRangeLabel(h), targetOf(h) > 1 ? `×${targetOf(h)}${h.unit ? ` (${h.unit})` : ''}` : ''].filter(Boolean).join(' · ')}
                  </span>
                </span>
                {reminderTimeOf(h) && <Bell size={14} className="faint" />}
                <ChevronRight size={18} className="faint" />
              </button>
              {onReorder && active.length > 1 && (
                <span className="hb-order">
                  <button type="button" className="icon-btn" disabled={i === 0} onClick={() => onReorder(moveHabitOrder(habits, h.id, -1))} aria-label={t('«{name}» выше', { name: h.name })}>
                    <ChevronUp size={18} />
                  </button>
                  <button type="button" className="icon-btn" disabled={i === active.length - 1} onClick={() => onReorder(moveHabitOrder(habits, h.id, 1))} aria-label={t('«{name}» ниже', { name: h.name })}>
                    <ChevronDown size={18} />
                  </button>
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      {archived.length > 0 && (
        <div className="hb-arch">
          <button type="button" className="pl-habit-offbtn" onClick={() => setArchOpen((v) => !v)} aria-expanded={archOpen}>
            {archOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            <Archive size={15} />
            <span className="grow">{t('Архив')}</span>
            <span className="pl-habit-gcount">{archived.length}</span>
          </button>
          {archOpen &&
            archived.map((h) => (
              <div key={h.id} className="hb-item hb-item-arch">
                <span className="hb-item-ic">{h.icon ?? '🔥'}</span>
                <button type="button" className="grow hb-item-body hb-plain" onClick={() => onEdit(h)}>
                  <span className="hb-item-name ellipsis">{h.name}</span>
                  <span className="hb-item-meta">{t('история сохранена')}</span>
                </button>
                <Button kind="secondary" size="m" icon={<ArchiveRestore size={16} />} onClick={() => onRestore(h)}>
                  {t('Вернуть')}
                </Button>
              </div>
            ))}
        </div>
      )}
    </>
  ) : (
    <>
      <ChipRow label={t('Категории')}>
        <Chip selected={cat === 'all'} onClick={() => setCat('all')}>
          {t('Все')}
        </Chip>
        {HABIT_CATEGORIES.map((c) => (
          <Chip key={c.id} selected={cat === c.id} icon={<span aria-hidden>{c.icon}</span>} onClick={() => setCat(c.id)}>
            {c.label}
          </Chip>
        ))}
      </ChipRow>
      <div className="hb-lib">
        {(cat === 'all' ? HABIT_CATEGORIES : HABIT_CATEGORIES.filter((c) => c.id === cat)).map((c) => (
          <div key={c.id} className="hb-lib-group">
            {cat === 'all' && (
              <div className="hb-lib-cat">
                {c.icon} {c.label}
              </div>
            )}
            {presets
              .filter((p) => p.cat === c.id)
              .map((p) => (
                <PresetRow key={p.name} p={p} added={names.has(p.name.toLowerCase())} onAdd={() => onAddPreset(habitFromPreset(p))} />
              ))}
          </div>
        ))}
      </div>
    </>
  );
}

function PresetRow({ p, added, onAdd }: { p: HabitPreset; added: boolean; onAdd: () => void }) {
  const h = { ...p, id: '', color: '' } as Habit;
  const meta = isQuit(p) ? t('Счётчик дней без срыва') : [freqLabel(h), timeRangeLabel(h) || (p.duration ? durationLabel(p.duration) : ''), p.target ? `×${p.target}` : ''].filter(Boolean).join(' · ');
  return (
    <div className={`hb-preset${added ? ' added' : ''}`}>
      <span className="hb-item-ic">{p.icon}</span>
      <span className="grow hb-item-body">
        <span className="hb-item-name ellipsis">{p.name}</span>
        <span className="hb-item-meta">{p.why}</span>
        <span className="hb-item-meta faint ellipsis">{meta}</span>
      </span>
      <button type="button" className={`hb-add${added ? ' done' : ''}`} onClick={onAdd} disabled={added} aria-label={added ? t('Уже добавлена') : t('Добавить «{name}»', { name: p.name })}>
        {added ? <Check size={18} strokeWidth={3} /> : <Plus size={18} />}
      </button>
    </div>
  );
}
