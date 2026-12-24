import { useMemo, useState } from 'react';
import { CaretDown, Plus } from '@phosphor-icons/react';
import { approx, forecast, type Forecast, type ForecastEvent } from '../forecast';
import { curSymbol, dateLong, dateShort, fmtMoney, type FinanceData } from '../model';
import { nw, t } from '../../i18n/index';
import { dayTitle, Money } from './common';
import { LineChart, type LinePoint } from './LineChart';
import { openMore, openSub } from './state';

/** сколько платежей показывать сразу */
const SHOWN = 5;

/** «Хватит ли до зарплаты»: одна строка под счетами, касание открывает остаток по дням */
export function ForecastCard({ data, today, skip }: { data: FinanceData; today: string; skip: ReadonlySet<string> }) {
  const f = useMemo(() => forecast(data, today, skip), [data, today, skip]);
  const [open, setOpen] = useState(false);
  if (!data.transactions.length) return null;

  if (!f.ok) {
    if (f.need === 'days')
      return (
        <section className="card fn-panel fn-fc">
          <p className="small muted fn-m0">{t('Прогноз «хватит ли до зарплаты» появится через {days}: нужно две недели записей о тратах.', { days: nw(f.days, 'день', 'дня', 'дней') })}</p>
        </section>
      );
    return (
      <section className="card fn-panel fn-fc">
        <button className="fn-fc-row" onClick={() => openMore(f.need === 'rates' ? 'settings' : 'accounts')}>
          <span className="fn-fc-l">
            <span className="fn-fc-t">{t('Хватит ли до зарплаты?')}</span>
            <small>
              {f.need === 'rates'
                ? t('Нужен курс {cur}, чтобы посчитать остаток', { cur: f.cur.map(curSymbol).join(', ') })
                : t('Укажите, сколько денег сейчас на счетах, — и мы посчитаем')}
            </small>
          </span>
          <CaretDown size={16} weight="bold" className="fn-fc-go" />
        </button>
      </section>
    );
  }

  const main = data.prefs.mainCurrency;
  const till = f.income?.date ?? f.to;
  const date = dateLong(till);
  const title = f.gap
    ? f.income?.salary
      ? t('Не хватит до зарплаты {date}', { date })
      : t('Не хватит до {date}', { date })
    : f.income?.salary
      ? t('К зарплате {date} останется', { date })
      : t('К {date} останется', { date });
  const sub = f.gap ? t('деньги закончатся {date}', { date: dateLong(f.gap.date) }) : f.income ? t('оценка по вашим тратам') : t('добавьте зарплату — посчитаем до неё');
  return (
    <section className="card fn-panel fn-fc">
      <button className="fn-fc-row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="fn-fc-l">
          <span className="fn-fc-t">{title}</span>
          <small className={f.gap ? 'fn-neg' : undefined}>{sub}</small>
        </span>
        <span className="fn-fc-r">
          <b className={'fn-fc-v' + (f.gap ? ' fn-neg' : '')}>≈ {fmtMoney(approx(f.gap ? f.gap.amount : f.left), main)}</b>
          <CaretDown size={16} weight="bold" className={open ? 'is-up' : ''} />
        </span>
      </button>
      {open && <Details f={f} main={main} today={today} />}
    </section>
  );
}

function Details({ f, main, today }: { f: Forecast; main: string; today: string }) {
  const [sel, setSel] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const pts = useMemo<LinePoint[]>(() => {
    const sum = new Map<string, number>();
    for (const e of f.events) sum.set(e.date, (sum.get(e.date) ?? 0) + e.amount);
    return f.points.map((p) => ({ id: p.date, v: p.v, ...(sum.get(p.date) ? { dot: sum.get(p.date)! > 0 ? ('in' as const) : ('out' as const) } : {}) }));
  }, [f]);
  // отметили платёж «Оплачено» — дней могло стать меньше, чем выбранный
  const p = f.points[sel ?? f.points.length - 1] ?? f.points[f.points.length - 1];
  const events = all ? f.events : f.events.slice(0, SHOWN);
  const name = (e: ForecastEvent) => (e.kind === 'debt' ? t('Долг: {name}', { name: e.title }) : e.title || t('Операция'));
  return (
    <div className="fn-fc-body">
      <div className="fn-fc-read" aria-live="polite">
        <span>{dayTitle(p.date)}</span>
        <b className={p.v < 0 ? 'fn-neg' : undefined}>≈ {fmtMoney(approx(p.v), main)}</b>
      </div>
      <LineChart
        points={pts}
        sel={sel}
        onSel={setSel}
        zero
        height={148}
        axis={[{ i: 0, text: t('сегодня') }, ...(pts.length > 1 ? [{ i: pts.length - 1, text: dateShort(f.to) }] : [])]}
        label={t('Остаток по дням: сегодня ≈ {from}, {date} ≈ {to}', { from: fmtMoney(approx(f.points[0].v), main), date: dateLong(f.to), to: fmtMoney(approx(f.left), main) })}
      />
      <p className="tiny faint fn-m0">
        {t('Сейчас {start}, обычные траты ≈ {perDay} в день. Это оценка: сколько вы тратите в обычную неделю, без регулярных платежей.', { start: fmtMoney(f.start, main), perDay: fmtMoney(approx(f.perDay), main) })}
      </p>
      {events.length > 0 && (
        <div className="fn-fc-list">
          {events.map((e) => (
            <div key={e.id} className="fn-fc-ev">
              <span className="fn-fc-ev-d">{e.date === today ? t('сегодня') : dateShort(e.date)}</span>
              <span className="grow ellipsis">{name(e)}</span>
              <Money v={e.amount} cur={main} sign className={e.amount > 0 ? 'fn-pos' : ''} />
            </div>
          ))}
          {f.events.length > events.length && (
            <button className="fn-link small fn-link-44" onClick={() => setAll(true)}>
              {t('ещё {n}', { n: f.events.length - events.length })}
            </button>
          )}
        </div>
      )}
      {f.late.map((e) => (
        <p key={e.id} className="tiny fn-warn-text fn-m0">
          {t('Не учтено: «{name}» от {date}. Если деньги пришли, нажмите «Получено» ниже.', { name: e.title, date: dateShort(e.date) })}
        </p>
      ))}
      {!f.income && (
        <button className="btn btn-sm btn-tinted fn-self-start" onClick={() => openSub('income')}>
          <Plus size={15} weight="bold" /> {t('Добавить зарплату')}
        </button>
      )}
    </div>
  );
}
