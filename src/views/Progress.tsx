import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { Flame, ListChecks, LockSimple, NotePencil, Sparkle, Timer, Trophy } from '@phosphor-icons/react';
import { useApp } from '../store/appStore';
import { addDaysYmd, fromYmd } from '../utils/mapTasks';
import { LOCALE, t, tn } from '../i18n/index';
import { useProgress, refreshProgressSources } from '../progress/hooks';
import { LevelRing } from '../progress/LevelBadge';
import { AREA_IDS, LEVEL_TITLES, XP, xpForLevel, type AreaId, type ProgressStats } from '../progress/model';
import { achievementColor, achievementStates, AREAS, type AchievementState } from '../progress/achievements';
import { clearFresh, peekFresh } from '../progress/seen';
import { WeeklyReviewEntry } from '../review/WeeklyEntry';
import './progress.css';
import { IconTile } from '../ui/icons';
import { PROGRESS_NAV, type ProgressNav } from '../nav/catalog';
import { useSectionNav } from '../nav/store';

const fmt = (n: number) => Math.round(n).toLocaleString(LOCALE);
const WD = [t('вс'), t('пн'), t('вт'), t('ср'), t('чт'), t('пт'), t('сб')];
const MONTHS_SHORT = [t('янв'), t('фев'), t('мар'), t('апр'), t('май@@short'), t('июн'), t('июл'), t('авг'), t('сен'), t('окт'), t('ноя'), t('дек')];
const dateLabel = (ymd: string) => {
  const d = fromYmd(ymd);
  return t('{day} {month}, {weekday}', { day: d.getDate(), month: MONTHS_SHORT[d.getMonth()], weekday: WD[d.getDay()] });
};

export default function Progress() {
  const p = useProgress();
  const states = useMemo(() => (p ? achievementStates(p.counters) : []), [p]);
  // поздравляет ProgressWatcher (в любом разделе); здесь новые награды с прошлого визита помечаются «Новое»
  const [fresh] = useState(peekFresh);
  const [tab, setTab] = useState<ProgressNav>('overview');
  useSectionNav('progress', { tabs: PROGRESS_NAV, active: tab, onSelect: setTab });

  useEffect(() => {
    void refreshProgressSources();
    return () => clearFresh(fresh);
  }, [fresh]);

  return (
    <div className="page pg-page">
      <div className="page-header">
        <IconTile section="progress" size="sm" className="ph-tile" />
        <h1 className="grow">{t('Прогресс')}</h1>
        {p && (
          <span className="pg-total-chip" title={t('Весь опыт')}>
            <Sparkle size={14} weight="fill" /> {fmt(p.total)} XP
          </span>
        )}
      </div>
      <div className="page-body">
        {!p ? (
          <div className="empty">
            <Sparkle className="spin" size={22} />
            {t('Считаем опыт…')}
          </div>
        ) : (
          <div className="pg-wrap">
            <div className="segmented nav-dup">
              {PROGRESS_NAV.map((x) => (
                <button key={x.id} className={x.id === tab ? 'active' : ''} onClick={() => setTab(x.id)} aria-pressed={x.id === tab}>
                  {x.label}
                </button>
              ))}
            </div>
            {tab === 'overview' && (
              <>
                <WeeklyReviewEntry />
                <Hero p={p} states={states} />
                {p.total === 0 && <StartCard />}
                <AreasCard p={p} />
              </>
            )}
            {tab === 'activity' && (
              <>
                <XpChart p={p} />
                <Heatmap p={p} />
              </>
            )}
            {tab === 'awards' && <AchievementsCard states={states} fresh={fresh} />}
            {tab === 'rules' && <HowTo level={p.level.level} />}
          </div>
        )}
      </div>
    </div>
  );
}

// ================= Герой: уровень =================

function Hero({ p, states }: { p: ProgressStats; states: AchievementState[] }) {
  const lv = p.level;
  const next = useMemo(
    () =>
      states
        .filter((s) => !s.done)
        .sort((a, b) => b.pct - a.pct || a.a.target - b.a.target)[0],
    [states],
  );
  const got = states.filter((s) => s.done).length;
  const nextTitle = LEVEL_TITLES.find(([from]) => from > lv.level);
  return (
    <section className="card pg-hero">
      <div className="pg-hero-top">
        <LevelRing pct={lv.pct} size={104} stroke={12}>
          <span className="pg-hero-lvl">{lv.level}</span>
          <span className="pg-hero-lvl-cap">{t('уровень')}</span>
        </LevelRing>
        <div className="pg-hero-main">
          <div className="pg-hero-kicker">{t('Ваше звание')}</div>
          <div className="pg-hero-title">{lv.title}</div>
          <div className="pg-xpbar" title={t('{cur} из {need} XP', { cur: fmt(lv.cur), need: fmt(lv.need) })}>
            <span style={{ width: `${Math.max(2, lv.pct * 100)}%` }} />
          </div>
          <div className="pg-hero-sub">
            <b>{fmt(lv.cur)}</b> / {fmt(lv.need)} XP · {t('ещё {xp} до {level} ур.', { xp: fmt(lv.nextAt - lv.xp), level: lv.level + 1 })}
          </div>
          {nextTitle && (
            <div className="pg-hero-hint">
              {t('«{name}» — с {level} уровня', { name: nextTitle[1], level: nextTitle[0] })}
            </div>
          )}
        </div>
      </div>
      <div className="pg-hero-stats">
        <div className="pg-stat">
          <span className="pg-stat-v">+{fmt(p.todayXp)}</span>
          <span className="pg-stat-l">{t('сегодня')}</span>
        </div>
        <div className="pg-stat">
          <span className="pg-stat-v">+{fmt(p.weekXp)}</span>
          <span className="pg-stat-l">{t('за неделю')}</span>
        </div>
        <div className={`pg-stat${p.counters.streak ? ' hot' : ''}`}>
          <span className="pg-stat-v">
            <Flame size={17} weight="fill" /> {p.counters.streak}
          </span>
          <span className="pg-stat-l">{t('{days} подряд', { days: tn(p.counters.streak, 'день', 'дня', 'дней') })}</span>
        </div>
        <div className="pg-stat">
          <span className="pg-stat-v">
            <Trophy size={16} weight="fill" /> {got}
          </span>
          <span className="pg-stat-l">{t('из {n} наград', { n: states.length })}</span>
        </div>
      </div>
      <StreakNote p={p} />
      {next && (
        <div className="pg-hero-next">
          <span className="pg-hero-next-ic" style={{ '--c': achievementColor(next.a) } as CSSProperties}>
            <next.a.icon size={17} weight="fill" />
          </span>
          <span className="grow ellipsis">
            {t('Следующая награда:')} <b>{next.a.title}</b>
          </span>
          <span className="pg-hero-next-n">
            {fmt(Math.min(next.value, next.a.target))}/{fmt(next.a.target)}
            {next.a.unit ?? ''}
          </span>
        </div>
      )}
    </section>
  );
}

/** Серия: заморозки, активность за 30 дней, бережные слова после перерыва */
function StreakNote({ p }: { p: ProgressStats }) {
  const c = p.counters;
  if (!c.activeDays) return null;
  const restart = c.streak < 2 && c.bestStreak >= 3;
  return (
    <div className="pg-streak-note">
      {restart ? (
        <span>
          {t('Рекорд {n} {days} сохранён — начнём новую серию 🌱', { n: c.bestStreak, days: tn(c.bestStreak, 'день', 'дня', 'дней') })}
        </span>
      ) : (
        <span>
          {c.freezesUsed > 0 && <>{t('❄️ {n} {saved} серию ·', { n: c.freezesUsed, saved: tn(c.freezesUsed, 'заморозка сберегла', 'заморозки сберегли', 'заморозок сберегли') })}{' '}</>}
          {c.freezesBanked > 0 ? t('в запасе ❄️ {n}', { n: c.freezesBanked }) : t('каждые 7 дней подряд — заморозка ❄️')}
        </span>
      )}
      <span className="pg-streak-30">
        <b>{c.rolling30}</b> {t('из 30 дней')}
      </span>
    </div>
  );
}

function StartCard() {
  const go = useApp((s) => s.go);
  return (
    <section className="card pg-start">
      <div className="pg-start-title">{t('Начните копить опыт ✨')}</div>
      <div className="small muted">
        {t('Опыт начисляется за всё полезное: выполненные задачи, привычки, записи в дневнике, фокус, цели и учёт финансов. Ничего настраивать не нужно.')}
      </div>
      <div className="pg-start-btns">
        <button className="btn btn-primary btn-sm" onClick={() => go('tasks')}>
          <ListChecks size={16} weight="bold" /> {t('Задачи')}
        </button>
        <button className="btn btn-sm" onClick={() => go('planner')}>
          <NotePencil size={16} weight="bold" /> {t('Ежедневник')}
        </button>
        <button className="btn btn-sm" onClick={() => go('focus')}>
          <Timer size={16} weight="bold" /> {t('Фокус')}
        </button>
      </div>
    </section>
  );
}

// ================= Сферы жизни =================

function AreasCard({ p }: { p: ProgressStats }) {
  const [range, setRange] = useState<'all' | 30>('all');
  const rows = useMemo(() => {
    const sums: Record<AreaId, number> = { ...p.byArea };
    if (range === 30) {
      const from = addDaysYmd(p.today, -29);
      for (const a of AREA_IDS) sums[a] = 0;
      for (const [day, row] of p.byDay) if (day >= from && day <= p.today) AREA_IDS.forEach((a, i) => (sums[a] += row[i]));
    }
    return AREA_IDS.map((id) => ({ id, xp: sums[id] })).sort((a, b) => b.xp - a.xp);
  }, [p, range]);
  const max = Math.max(1, ...rows.map((r) => r.xp));
  const sum = rows.reduce((a, r) => a + r.xp, 0);
  return (
    <section className="card pg-card">
      <div className="pg-card-head">
        <h3 className="grow">{t('Сферы жизни')}</h3>
        <div className="segmented">
          <button className={range === 'all' ? 'active' : ''} onClick={() => setRange('all')}>
            {t('Всё время')}
          </button>
          <button className={range === 30 ? 'active' : ''} onClick={() => setRange(30)}>
            {t('30 дней')}
          </button>
        </div>
      </div>
      <div className="pg-areas">
        {rows.map((r) => {
          const m = AREAS[r.id];
          return (
            <div key={r.id} className={`pg-area${r.xp ? '' : ' zero'}`} style={{ '--c': m.color } as CSSProperties}>
              <span className="pg-area-ic">
                <m.icon size={18} weight="fill" />
              </span>
              <div className="pg-area-body">
                <div className="pg-area-row">
                  <span className="pg-area-name">{m.label}</span>
                  <span className="pg-area-xp">
                    {r.xp ? `${fmt(r.xp)} XP` : t('пока нет')}
                    {r.xp > 0 && sum > 0 && <span className="faint"> · {Math.round((r.xp / sum) * 100)}%</span>}
                  </span>
                </div>
                <div className="pg-area-track">
                  <span style={{ width: `${(r.xp / max) * 100}%` }} />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ================= График опыта =================

function XpChart({ p }: { p: ProgressStats }) {
  const [range, setRange] = useState<7 | 30>(7);
  const days = useMemo(() => Array.from({ length: range }, (_, i) => addDaysYmd(p.today, i - (range - 1))), [p.today, range]);
  const totals = days.map((d) => p.dayTotal.get(d) ?? 0);
  const max = Math.max(1, ...totals);
  const sum = totals.reduce((a, b) => a + b, 0);
  const best = Math.max(...totals);
  const used = AREA_IDS.filter((_, i) => days.some((d) => (p.byDay.get(d)?.[i] ?? 0) > 0));
  return (
    <section className="card pg-card">
      <div className="pg-card-head">
        <h3 className="grow">{t('Опыт по дням')}</h3>
        <div className="segmented">
          <button className={range === 7 ? 'active' : ''} onClick={() => setRange(7)}>
            {t('7 дней')}
          </button>
          <button className={range === 30 ? 'active' : ''} onClick={() => setRange(30)}>
            {t('30 дней')}
          </button>
        </div>
      </div>
      <div className={`pg-chart${range === 30 ? ' dense' : ''}`}>
        {days.map((d, i) => {
          const row = p.byDay.get(d);
          const t = totals[i];
          const label = range === 7 ? WD[fromYmd(d).getDay()] : (range - 1 - i) % 5 === 0 ? String(fromYmd(d).getDate()) : '';
          return (
            <div key={d} className={`pg-col${d === p.today ? ' today' : ''}`} title={`${dateLabel(d)}: ${fmt(t)} XP`}>
              {range === 7 && <span className="pg-col-v">{t ? fmt(t) : ''}</span>}
              <div className="pg-col-bar" style={{ height: `${(t / max) * 100}%` }}>
                {row &&
                  AREA_IDS.map((a, k) =>
                    row[k] > 0 ? <span key={a} style={{ flexGrow: row[k], background: AREAS[a].color }} /> : null,
                  )}
              </div>
              <span className="pg-col-l">{label}</span>
            </div>
          );
        })}
      </div>
      <div className="pg-legend">
        {used.map((a) => (
          <span key={a} className="pg-legend-item">
            <i style={{ background: AREAS[a].color }} />
            {AREAS[a].label}
          </span>
        ))}
      </div>
      <div className="tiny faint">
        {sum ? (
          <>
            {t('{xp} XP за {n} {days} · в среднем {avg} в день · лучший день {best}', { xp: fmt(sum), n: range, days: tn(range, 'день', 'дня', 'дней'), avg: fmt(sum / range), best: fmt(best) })}
          </>
        ) : (
          t('За этот период опыта пока нет')
        )}
      </div>
    </section>
  );
}

// ================= Карта активности =================

const WEEKS = 17;

function heatLevel(xp: number): number {
  if (xp <= 0) return 0;
  if (xp < 30) return 1;
  if (xp < 80) return 2;
  if (xp < 160) return 3;
  return 4;
}

function Heatmap({ p }: { p: ProgressStats }) {
  const { weeks, months } = useMemo(() => {
    const monday = addDaysYmd(p.today, -((fromYmd(p.today).getDay() + 6) % 7));
    const start = addDaysYmd(monday, -(WEEKS - 1) * 7);
    const weeks: string[][] = [];
    const months: string[] = [];
    for (let w = 0; w < WEEKS; w++) {
      const col = Array.from({ length: 7 }, (_, d) => addDaysYmd(start, w * 7 + d));
      weeks.push(col);
      const first = col.find((d) => fromYmd(d).getDate() === 1);
      months.push(first ? MONTHS_SHORT[fromYmd(first).getMonth()] : w === 0 ? MONTHS_SHORT[fromYmd(col[0]).getMonth()] : '');
    }
    return { weeks, months };
  }, [p.today]);
  const inRange = weeks.flat().filter((d) => d <= p.today);
  const active = inRange.filter((d) => (p.dayTotal.get(d) ?? 0) > 0).length;
  return (
    <section className="card pg-card">
      <div className="pg-card-head">
        <h3 className="grow">{t('Активность')}</h3>
        <span className="small muted">
          {t('{active} из {total} {days}', { active, total: inRange.length, days: tn(inRange.length, 'дня', 'дней', 'дней') })}
        </span>
      </div>
      <div className="pg-heat" style={{ '--weeks': WEEKS } as CSSProperties}>
        <div className="pg-heat-wd">
          {[t('пн'), '', t('ср'), '', t('пт'), '', t('вс')].map((l, i) => (
            <span key={i}>{l}</span>
          ))}
        </div>
        <div className="pg-heat-main">
          <div className="pg-heat-months">
            {months.map((m, i) => (
              <span key={i}>{m}</span>
            ))}
          </div>
          <div className="pg-heat-grid">
            {weeks.flat().map((d) => {
              const xp = p.dayTotal.get(d) ?? 0;
              const future = d > p.today;
              const frozen = !xp && p.frozen.has(d);
              return (
                <span
                  key={d}
                  className={`pg-cell l${heatLevel(xp)}${future ? ' future' : ''}${d === p.today ? ' today' : ''}${frozen ? ' frozen' : ''}`}
                  title={future ? undefined : `${dateLabel(d)}: ${xp ? fmt(xp) + ' XP' : frozen ? t('заморозка ❄️ — серия сохранена') : t('нет активности')}`}
                />
              );
            })}
          </div>
        </div>
      </div>
      <div className="pg-heat-foot">
        <span className="tiny faint grow">
          {t('Серия: {n}', { n: p.counters.streak })}
          {p.counters.freezesUsed > 0 && ` (❄️ ${p.counters.freezesUsed})`} {t(' · рекорд: {best} · всего активных дней: {active}', { best: p.counters.bestStreak, active: p.counters.activeDays })}
        </span>
        <span className="pg-heat-legend tiny faint">
          {t('меньше')}
          {[0, 1, 2, 3, 4].map((l) => (
            <span key={l} className={`pg-cell l${l}`} />
          ))}
          {t('больше')}
        </span>
      </div>
    </section>
  );
}

// ================= Достижения =================

type AchFilter = 'all' | 'done' | 'todo';
const TIER_LABEL = ['', t('Обычное'), t('Редкое'), t('Легендарное')];

function AchievementsCard({ states, fresh }: { states: AchievementState[]; fresh: Set<string> }) {
  const [filter, setFilter] = useState<AchFilter>('all');
  const got = states.filter((s) => s.done).length;
  const list = useMemo(() => {
    const l = states.filter((s) => (filter === 'all' ? true : filter === 'done' ? s.done : !s.done));
    return l.sort((a, b) => {
      const fa = fresh.has(a.a.id) ? 1 : 0;
      const fb = fresh.has(b.a.id) ? 1 : 0;
      if (fa !== fb) return fb - fa;
      if (a.done !== b.done) return a.done ? -1 : 1;
      if (!a.done) return b.pct - a.pct;
      return b.a.tier - a.a.tier;
    });
  }, [states, filter, fresh]);
  return (
    <section className="card pg-card">
      <div className="pg-card-head">
        <h3 className="grow">
          {t('Достижения')} <span className="pg-count">{got}/{states.length}</span>
        </h3>
        <div className="segmented">
          <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>
            {t('Все')}
          </button>
          <button className={filter === 'done' ? 'active' : ''} onClick={() => setFilter('done')}>
            {t('Есть')}
          </button>
          <button className={filter === 'todo' ? 'active' : ''} onClick={() => setFilter('todo')}>
            {t('Впереди')}
          </button>
        </div>
      </div>
      <div className="pg-xpbar thin">
        <span style={{ width: `${(got / Math.max(1, states.length)) * 100}%` }} />
      </div>
      {list.length === 0 ? (
        <div className="faint small pg-ach-empty">{filter === 'done' ? t('Пока ни одного — первое совсем близко!') : t('Все достижения получены. Вы легенда!')}</div>
      ) : (
        <div className="pg-achs">
          {list.map((s) => (
            <AchTile key={s.a.id} s={s} isNew={fresh.has(s.a.id)} />
          ))}
        </div>
      )}
    </section>
  );
}

function AchTile({ s, isNew }: { s: AchievementState; isNew: boolean }) {
  const { a } = s;
  const Icon = a.icon;
  return (
    <div className={`pg-ach${s.done ? ' done' : ''} tier-${a.tier}${isNew ? ' new' : ''}`} style={{ '--c': achievementColor(a) } as CSSProperties} title={TIER_LABEL[a.tier]}>
      {isNew && <span className="pg-ach-new">{t('Новое')}</span>}
      <span className="pg-ach-ic">
        <Icon size={26} weight={s.done ? 'fill' : 'regular'} />
        {!s.done && (
          <span className="pg-ach-lock">
            <LockSimple size={10} weight="fill" />
          </span>
        )}
      </span>
      <span className="pg-ach-title">{a.title}</span>
      <span className="pg-ach-desc">{a.desc}</span>
      {s.done ? (
        <span className="pg-ach-got">{'★'.repeat(a.tier)} {TIER_LABEL[a.tier]}</span>
      ) : (
        <span className="pg-ach-prog">
          <span className="pg-ach-track">
            <span style={{ width: `${s.pct * 100}%` }} />
          </span>
          <span className="pg-ach-n">
            {fmt(Math.min(s.value, a.target))}/{fmt(a.target)}
            {a.unit ?? ''}
          </span>
        </span>
      )}
    </div>
  );
}

// ================= Как получать опыт =================

const RULES: { area: AreaId; items: [string, string][] }[] = [
  {
    area: 'tasks',
    items: [
      [t('Выполненная задача'), `+${XP.task}`],
      [t('Высокий / средний приоритет'), `+${XP.taskHigh} / +${XP.taskMedium}`],
      [t('Пункт чек-листа'), `+${XP.checkItem}`],
    ],
  },
  { area: 'habits', items: [[t('Отметка привычки'), `+${XP.habit}`]] },
  {
    area: 'journal',
    items: [
      [t('Запись в дневнике'), `+${XP.journal}`],
      [t('Длинная запись (от {n} знаков)', { n: XP.journalLongChars }), `+${XP.journalLong}`],
      [t('Отмеченное настроение'), `+${XP.mood}`],
    ],
  },
  { area: 'focus', items: [[t('Минута фокуса'), `+${XP.focusPerMin}`], [t('Максимум за день'), `${XP.focusDayCap}`]] },
  {
    area: 'goals',
    items: [
      [t('Новая цель'), `+${XP.goalCreated}`],
      [t('Выполненный шаг'), `+${XP.step}`],
      [t('Завершённый этап'), `+${XP.stage}`],
      [t('Цель достигнута'), `+${XP.goalDone}`],
      [t('Обновление прогресса (раз в день)'), `+${XP.goalUpdate}`],
      [t('Оценка колеса баланса'), `+${XP.wheel}`],
    ],
  },
  {
    area: 'finance',
    items: [
      [t('День с учётом операций'), `+${XP.financeDay}`],
      [t('За каждую операцию (до {n} в день)', { n: XP.financeTxCap }), `+${XP.financeTx}`],
      [t('Месяц в рамках бюджета'), `+${XP.budgetMonth}`],
      [t('Закрытый долг'), `+${XP.debtClosed}`],
    ],
  },
  {
    area: 'knowledge',
    items: [
      [t('Новая заметка (до {n} в день)', { n: XP.notesDayCap }), `+${XP.note}`],
      [t('Новая интеллект-карта (до {n} в день)', { n: XP.mapsDayCap }), `+${XP.map}`],
    ],
  },
];

function HowTo({ level }: { level: number }) {
  return (
    <section className="card pg-card pg-howto">
      <h3>{t('Как получать опыт')}</h3>
      <div className="pg-howto-body">
        <p className="small muted">
          {t('Опыт считается сам — из ваших задач, привычек, дневника, фокуса, целей, финансов и заметок. Он одинаков на всех устройствах: если отменить выполнение, опыт тоже вернётся назад.')}
        </p>
        <div className="pg-rules">
          {RULES.map((g) => {
            const m = AREAS[g.area];
            return (
              <div key={g.area} className="pg-rule-group" style={{ '--c': m.color } as CSSProperties}>
                <div className="pg-rule-title">
                  <span className="pg-area-ic sm">
                    <m.icon size={14} weight="fill" />
                  </span>
                  {m.label}
                </div>
                {g.items.map(([what, xp]) => (
                  <div key={what} className="pg-rule">
                    <span className="grow">{what}</span>
                    <b>{xp}</b>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        <h4 className="pg-ladder-title">{t('Звания')}</h4>
        <div className="pg-ladder">
          {LEVEL_TITLES.map(([from, name], i) => {
            const to = LEVEL_TITLES[i + 1]?.[0];
            const cur = level >= from && (to === undefined || level < to);
            return (
              <div key={name} className={`pg-rung${cur ? ' cur' : ''}${level >= from ? ' reached' : ''}`}>
                <span className="pg-rung-lvl">{from}</span>
                <span className="grow">{name}</span>
                <span className="tiny faint">{fmt(xpForLevel(from))} XP</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
