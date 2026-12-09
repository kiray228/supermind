import { useEffect, useMemo, useState } from 'react';
import { LOCALE, t, tn } from '../i18n/index';
import { ChevronLeft, ChevronRight, Lightbulb, Network } from 'lucide-react';
import { toast } from '../store/appStore';
import { ensureTasks, addTask, useTasks } from '../tasks/store';
import { ensureFinance, useFinance } from '../finance/store';
import { fmtMoney } from '../finance/model';
import { useProgress, useProgressExtra, refreshProgressSources } from '../progress/hooks';
import { createAndOpen } from '../actions';
import { docFromMarkdown } from '../templates';
import { addDaysYmd, fromYmd, todayYmd } from '../utils/mapTasks';
import { mondayOf } from '../habits/model';
import { computeWeek, dayShort, journalText, lines, minutesLabel, moodForScore, reviewMarkdown, WD_SHORT, type ReviewAnswers, type WeeklyStats } from './weekly';
import { appendJournal, markSaved, readDraft, savedWeek, writeDraft } from './state';
import { Sheet } from '../ui/sheet/Sheet';
import { Field } from '../ui/kit/Field';
import { WeekPlanReview } from '../ritual/WeekPlan';
import './weekly.css';

const fmt = (n: number) => Math.round(n).toLocaleString(LOCALE);

/** «+3», «−2», '' */
const delta = (cur: number, prev: number) => (cur === prev || prev === 0 ? '' : cur > prev ? `+${fmt(cur - prev)}` : `−${fmt(prev - cur)}`);

/** Итоги недели — лист на весь экран; ответы пишутся в черновик сразу, «Сохранить» — внизу всегда под рукой */
export function WeeklyReview({ monday: start, onClose }: { monday: string; onClose: () => void }) {
  const [monday, setMonday] = useState(start);
  const [a, setA] = useState<ReviewAnswers>(() => readDraft(start));
  const [saved, setSaved] = useState(() => !!savedWeek(start)?.text);
  const [busy, setBusy] = useState(false);
  const tasks = useTasks((s) => s.data);
  const finance = useFinance((s) => s.data);
  const planner = useProgressExtra((s) => s.planner);
  const progress = useProgress();

  useEffect(() => {
    void ensureTasks().catch(() => undefined);
    void ensureFinance().catch(() => undefined);
    void refreshProgressSources().catch(() => undefined);
  }, []);

  const dayXp = progress?.dayTotal ?? null;
  const s = useMemo(() => computeWeek({ tasks, planner, finance, dayXp }, monday), [tasks, planner, finance, dayXp, monday]);
  const thisMonday = mondayOf(todayYmd());
  const ready = planner !== null && tasks !== null;
  const empty = !a.good.trim() && !a.bad.trim() && !a.next.trim();
  const textMoney = (v: number) => fmtMoney(v, s.currency);

  const go = (m: string) => {
    setMonday(m);
    setA(readDraft(m));
    setSaved(!!savedWeek(m)?.text);
  };
  const change = (k: keyof ReviewAnswers, v: string) => {
    const next = { ...a, [k]: v };
    setA(next);
    setSaved(false);
    writeDraft(monday, next);
  };

  const save = async () => {
    if (busy) return;
    if (empty) return toast(t('Напишите хотя бы пару строк'));
    setBusy(true);
    try {
      const prev = savedWeek(s.monday);
      const text = journalText(s, a, textMoney);
      await appendJournal(s.sunday, text, prev?.text);
      // задачи на следующий понедельник — только новые строки (повторное сохранение не дублирует)
      let created = 0;
      const done = new Set(prev?.tasks ?? []);
      const plans = lines(a.next);
      if (plans.some((l) => !done.has(l))) {
        await ensureTasks();
        const nextMon = addDaysYmd(s.monday, 7);
        for (const l of plans) {
          if (done.has(l)) continue;
          if (addTask({ title: l, date: nextMon })) {
            done.add(l);
            created++;
          }
        }
      }
      markSaved(s.monday, { text, tasks: [...done] });
      setSaved(true);
      toast(created ? t('Итоги в дневнике · {n} {tasks} на понедельник', { n: created, tasks: tn(created, 'задача', 'задачи', 'задач') }) : t('Итоги сохранены в дневник воскресенья'));
    } catch {
      toast(t('Не удалось сохранить итоги'));
    } finally {
      setBusy(false);
    }
  };

  const saveMap = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const doc = docFromMarkdown(reviewMarkdown(s, a, textMoney), t('Неделя {label}', { label: s.label }), 'map');
      onClose();
      await createAndOpen(doc);
    } catch {
      toast(t('Не удалось создать карту'));
      setBusy(false);
    }
  };

  return (
    <Sheet
      title={t('Итоги недели')}
      size="full"
      width={600}
      className="wr-sheet"
      onClose={onClose}
      locked={busy}
      secondary={ready ? { label: <><Network size={18} aria-hidden="true" /> {t('Сохранить как карту')}</>, onClick: () => void saveMap(), disabled: busy } : undefined}
      primary={ready ? { label: saved ? t('Сохранено ✓') : t('Сохранить'), onClick: () => void save(), busy, disabled: empty } : undefined}
    >
      <div className="wr-switch">
        <button type="button" className="icon-btn" onClick={() => go(addDaysYmd(monday, -7))} aria-label={t('Предыдущая неделя')}>
          <ChevronLeft />
        </button>
        <div className="wr-switch-mid">
          <b>{s.label}</b>
          <span>{monday === thisMonday ? t('Эта неделя') : monday === addDaysYmd(thisMonday, -7) ? t('Прошлая неделя') : t('Неделя с {day}', { day: dayShort(monday) })}</span>
        </div>
        <button type="button" className="icon-btn" onClick={() => go(addDaysYmd(monday, 7))} disabled={monday >= thisMonday} aria-label={t('Следующая неделя')}>
          <ChevronRight />
        </button>
      </div>

      {!ready ? (
        <div className="empty">{t('Считаем итоги…')}</div>
      ) : (
        <>
          <Stats s={s} />
          {!s.future && <WeekPlanReview planner={planner} monday={monday} />}
          <ReviewForm s={s} a={a} onChange={change} />
        </>
      )}
    </Sheet>
  );
}

// ---------- Цифры ----------

function Stats({ s }: { s: WeeklyStats }) {
  const money = (v: number) => fmtMoney(v, s.currency, { compact: true });
  const spentPct = s.prevSpent > 0 ? Math.round(((s.spent - s.prevSpent) / s.prevSpent) * 100) : null;
  const today = todayYmd();
  const headline =
    s.tasksDone || s.habitRate != null
      ? [s.tasksDone ? `${s.tasksDone} ${tn(s.tasksDone, 'задача', 'задачи', 'задач')}` : '', s.habitRate != null ? t('привычки {n}%', { n: Math.round(s.habitRate * 100) }) : '']
          .filter(Boolean)
          .join(' · ')
      : t('Неделя без отметок');

  return (
    <div className="wr-stats">
      <section className={`wr-hero${s.habitRate === 1 ? ' full' : ''}`}>
        <div className="wr-hero-big">{headline}</div>
        <div className="wr-hero-sub">
          {s.current ? t('Неделя ещё идёт') : t('Неделя завершена')}
          {s.xp > 0 ? ` · +${fmt(s.xp)} XP` : ''}
        </div>
      </section>

      <div className="wr-tiles">
        <Tile icon="✅" value={fmt(s.tasksDone)} label={tn(s.tasksDone, 'задача', 'задачи', 'задач')} note={delta(s.tasksDone, s.prevTasksDone)} good={s.tasksDone >= s.prevTasksDone} />
        <Tile icon="🔥" value={s.habitRate == null ? '—' : `${Math.round(s.habitRate * 100)}%`} label={s.habitExpected ? t('привычки · {done} из {total}', { done: s.habitDone, total: s.habitExpected }) : t('привычки')} />
        <Tile icon="⏱️" value={minutesLabel(s.focusMin)} label={t('фокус')} note={s.prevFocusMin ? delta(Math.round(s.focusMin), Math.round(s.prevFocusMin)) : ''} good={s.focusMin >= s.prevFocusMin} />
        <Tile icon="✨" value={`+${fmt(s.xp)}`} label={t('опыта (XP)')} note={delta(s.xp, s.prevXp)} good={s.xp >= s.prevXp} />
        {s.hasFinance && (
          <Tile icon="💸" value={money(s.spent)} label={t('расходы')} note={spentPct != null && spentPct !== 0 ? `${spentPct > 0 ? '+' : '−'}${Math.abs(spentPct)}%` : ''} good={spentPct != null && spentPct < 0} />
        )}
        {s.hasFinance && <Tile icon="💰" value={money(s.income)} label={t('доходы')} note={delta(s.income, s.prevIncome)} good={s.income >= s.prevIncome} />}
      </div>

      <section className="wr-card wr-moods" aria-label={t('Настроение за неделю')}>
        <div className="wr-card-title">
          {t('Настроение')}
          {s.moodAvg != null && (
            <span className="wr-card-aside">
              {moodForScore(s.moodAvg)} {t('{n} из 5', { n: s.moodAvg.toLocaleString(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })}
            </span>
          )}
        </div>
        <div className="wr-mood-strip">
          {s.days.map((d) => (
            <div key={d.date} className={`wr-mood-day${d.date === today ? ' today' : ''}${d.date > today ? ' future' : ''}`}>
              <span className="wr-mood-e">{d.mood ?? <i />}</span>
              <span className="wr-mood-wd">{WD_SHORT[fromYmd(d.date).getDay()]}</span>
            </div>
          ))}
        </div>
        {s.moodDays === 0 && <div className="wr-hint">{t('Отмечайте настроение в разделе «Привычки» — здесь появится картина недели.')}</div>}
      </section>

      {(s.bestDay || s.bestStreak) && (
        <section className="wr-card wr-rows">
          {s.bestDay && (
            <div className="wr-row">
              <span className="wr-row-ic">🏆</span>
              <span className="grow">
                <span className="wr-row-t">{t('Лучший день')}</span>
                <span className="wr-row-s">
                  {[`${s.bestDay.tasks} ${tn(s.bestDay.tasks, 'задача', 'задачи', 'задач')}`, s.bestDay.focus ? t('фокус {time}', { time: minutesLabel(s.bestDay.focus) }) : '', s.bestDay.xp ? `${fmt(s.bestDay.xp)} XP` : '']
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <span className="wr-row-v">{dayShort(s.bestDay.date)}</span>
            </div>
          )}
          {s.bestStreak && (
            <div className="wr-row">
              <span className="wr-row-ic">{s.bestStreak.icon ?? '🔥'}</span>
              <span className="grow">
                <span className="wr-row-t">{t('Лучшая серия')}</span>
                <span className="wr-row-s ellipsis">{s.bestStreak.name}</span>
              </span>
              <span className="wr-row-v">{s.bestStreak.text}</span>
            </div>
          )}
        </section>
      )}

      {s.insights.length > 0 && (
        <section className="wr-card wr-insights">
          {s.insights.map((t) => (
            <div key={t} className="wr-insight">
              <Lightbulb size={16} />
              <span>{t}</span>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function Tile({ icon, value, label, note, good }: { icon: string; value: string; label: string; note?: string; good?: boolean }) {
  return (
    <div className="wr-tile">
      <span className="wr-tile-ic" aria-hidden>
        {icon}
      </span>
      <b className="wr-tile-v">{value}</b>
      <span className="wr-tile-l">
        {label}
        {note ? <em className={good ? 'up' : 'down'}>{note}</em> : null}
      </span>
    </div>
  );
}


// ---------- Вопросы и сохранение ----------

const PROMPTS: { k: keyof ReviewAnswers; title: string; ph: string }[] = [
  { k: 'good', title: t('Что получилось'), ph: t('Закрыл проект, 3 тренировки, прочитал книгу…') },
  { k: 'bad', title: t('Что мешало'), ph: t('Поздно ложился, много отвлекался на телефон…') },
  { k: 'next', title: t('Главное на следующую неделю'), ph: t('По одному пункту в строке — станут задачами на понедельник') },
];

function ReviewForm({ s, a, onChange }: { s: WeeklyStats; a: ReviewAnswers; onChange: (k: keyof ReviewAnswers, v: string) => void }) {
  const plans = lines(a.next);
  return (
    <div className="wr-form">
      <div className="wr-form-title">{t('Подведите итоги — 2 минуты')}</div>
      {PROMPTS.map((p) => (
        <Field key={p.k} label={p.title} multiline value={a[p.k]} placeholder={p.ph} onChange={(v) => onChange(p.k, v)} />
      ))}
      {plans.length > 0 && (
        <div className="wr-hint">
          {t('{n} {created} на понедельник, {day}', { n: plans.length, created: tn(plans.length, 'задача будет создана', 'задачи будут созданы', 'задач будут созданы'), day: dayShort(addDaysYmd(s.monday, 7)) })}
        </div>
      )}
      <div className="wr-foot">{t('Итоги допишутся в дневник воскресенья, {day}.', { day: dayShort(s.sunday) })}</div>
    </div>
  );
}
