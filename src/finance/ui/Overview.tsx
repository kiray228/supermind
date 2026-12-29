import { useEffect, useMemo, type CSSProperties } from 'react';
import { CalendarBlank, Plus, TrendDown, TrendUp } from '@phosphor-icons/react';
import { CaretRight } from '../../ui/dirIcons';
import { addDaysYmd } from '../../utils/mapTasks';
import {
  accountMap,
  balances,
  budgetLimits,
  categoryMap,
  convertedTotal,
  curSymbol,
  fmtMoney,
  fmtPerDay,
  monthDayOf,
  monthLabel,
  perDayLeft,
  periodRange,
  sortedAccounts,
  sortTx,
  summarize,
  toMain,
  totalBudget,
  totalsByCurrency,
  upcomingPayments,
  type FinanceData,
} from '../model';
import { paySubscription } from '../store';
import { ensureGoals, useGoals } from '../../goals/store';
import { savingsByAccount } from '../../goals/savings';
import { CurTotals, dayTitle, Money, Progress, TxRow, useToday } from './common';
import { DebtSummary } from './Debts';
import { ForecastCard } from './ForecastCard';
import { SpendRing } from './SpendRing';
import { openMore, openTxSheet, setFinTab, showOps } from './state';
import { t } from '../../i18n/index';

export function Overview({ data }: { data: FinanceData }) {
  const today = useToday();
  const main = data.prefs.mainCurrency;
  const bal = useMemo(() => balances(data), [data]);
  const totals = useMemo(() => totalsByCurrency(data, bal), [data, bal]);
  const conv = convertedTotal(totals, data.prefs);
  const multi = Object.keys(totals).length > 1;
  const md = monthDayOf(data);
  const month = useMemo(() => summarize(data, periodRange('month', today, md)), [data, today, md]);
  const accs = useMemo(() => accountMap(data), [data]);
  const cats = useMemo(() => categoryMap(data), [data]);
  // последние 6 — одним проходом (сортировать десятки тысяч ради шести незачем)
  const recent = useMemo(() => {
    const top: typeof data.transactions = [];
    for (const t of data.transactions) {
      if (top.length < 6) {
        top.push(t);
        top.sort(sortTx);
      } else if (sortTx(t, top[5]) < 0) {
        top[5] = t;
        top.sort(sortTx);
      }
    }
    return top;
  }, [data.transactions]);
  // блок «Долги» — только когда есть открытые долги (записать новый можно на вкладке «Долги»)
  const hasDebts = data.debts.some((d) => !d.closed);
  // по одному сроку на платёж — ближайший: «Оплачено» закрывает именно его, а не тот, что в строке ниже
  const upcoming = useMemo(() => {
    const seen = new Set<string>();
    return upcomingPayments(data, '0000-01-01', addDaysYmd(today, 14)).filter((p) => !seen.has(p.subscriptionId) && seen.add(p.subscriptionId)).slice(0, 8);
  }, [data, today]);
  const tb = totalBudget(data);
  // лимиты этого месяца — с переносом остатка, как на вкладке «Бюджет»
  const limits = useMemo(() => budgetLimits(data, today), [data, today]);
  const tbLimit = tb ? limits(tb, today).limit : 0;
  const catBudgets = data.budgets.filter((b) => b.categoryId && cats.has(b.categoryId));
  const accounts = sortedAccounts(data);
  // счета-копилки целей: значок «цель N%»
  const goals = useGoals((s) => s.data);
  useEffect(() => void ensureGoals().catch(() => undefined), []);
  const piggy = useMemo(() => savingsByAccount(goals, data), [goals, data]);
  const piggyIds = useMemo(() => new Set(piggy.keys()), [piggy]);

  return (
    <div className="fn-stack">
      {/* кольцо — самый первый блок: видно сразу при входе в «Финансы» */}
      <SpendRing data={data} />

      <section className="fn-hero">
        <div className="fn-hero-row">
          <div className="fn-hero-label">{t('Всего на счетах')}</div>
          <div className="fn-hero-total">
            {multi && conv.missing.length === 0 ? <Money v={conv.total} cur={main} /> : <CurTotals totals={totals} />}
          </div>
        </div>
        {multi && conv.missing.length === 0 && <CurTotals totals={totals} className="fn-hero-sub" />}
        {multi && conv.missing.length > 0 && (
          <button className="fn-link tiny" onClick={() => openMore('settings')}>
            {t('Укажите курсы валют, чтобы видеть общий итог в {cur}', { cur: curSymbol(main) })}
          </button>
        )}
        <div className="fn-acc-scroll">
          {accounts.map((a) => (
            <button key={a.id} className="fn-acc-card" style={{ '--c': a.color } as CSSProperties} onClick={() => showOps({ accountId: a.id })}>
              <span className="fn-acc-card-top">
                <span className="fn-acc-card-emoji">{a.emoji}</span>
                <span className="ellipsis">{a.name}</span>
                {piggy.has(a.id) && (
                  <span className="fn-acc-goal" title={t('Цель «{title}»', { title: piggy.get(a.id)!.title })}>
                    {t('цель {pct}%', { pct: piggy.get(a.id)!.pct })}
                  </span>
                )}
              </span>
              {/* длинная сумма не помещается в карточку — короче, но целиком */}
              <Money v={bal.get(a.id) ?? 0} cur={a.currency} compact={fmtMoney(bal.get(a.id) ?? 0, a.currency).replace(/\D/g, '').length > 9} />
              {/* счёт в другой валюте — сколько это в основной */}
              {a.currency !== main && toMain(bal.get(a.id) ?? 0, a.currency, data.prefs) !== null && (
                <span className="fn-acc-card-main">≈ {fmtMoney(toMain(bal.get(a.id) ?? 0, a.currency, data.prefs)!, main, { compact: true })}</span>
              )}
            </button>
          ))}
          <button className="fn-acc-card fn-acc-add" onClick={() => openMore('accounts')}>
            <Plus size={20} weight="bold" />
            <span>{t('Счёт')}</span>
          </button>
        </div>
      </section>

      <ForecastCard data={data} today={today} skip={piggyIds} />

      <section className="card fn-panel">
        <div className="fn-panel-head">
          <h3>{monthLabel(today, md)}</h3>
          <button className="fn-link small" onClick={() => setFinTab('analytics')}>
            {t('Аналитика')} <CaretRight size={13} weight="bold" />
          </button>
        </div>
        <div className="fn-month3">
          <div className="fn-kpi is-income">
            <span className="fn-kpi-label">
              <TrendUp size={14} weight="bold" /> {t('Доходы')}
            </span>
            <Money v={month.income} cur={main} compact />
          </div>
          <div className="fn-kpi is-expense">
            <span className="fn-kpi-label">
              <TrendDown size={14} weight="bold" /> {t('Расходы')}
            </span>
            <Money v={month.expense} cur={main} compact />
          </div>
          <div className="fn-kpi">
            <span className="fn-kpi-label">{t('Итого')}</span>
            <Money v={month.income - month.expense} cur={main} sign compact className={month.income < month.expense ? 'is-neg' : month.income > month.expense ? 'is-pos' : ''} />
          </div>
        </div>
      </section>

      <section className="card fn-panel">
        <div className="fn-panel-head">
          <h3>{t('Последние операции')}</h3>
          {recent.length > 0 && (
            <button className="fn-link small" onClick={() => showOps({})}>
              {t('Все')} <CaretRight size={13} weight="bold" />
            </button>
          )}
        </div>
        {recent.length ? (
          <div className="fn-list fn-recent">
            {recent.map((t) => (
              <TxRow key={t.id} tx={t} accs={accs} cats={cats} showDate onClick={() => openTxSheet({ tx: t })} />
            ))}
          </div>
        ) : (
          <div className="fn-empty-inline">
            <p className="muted small fn-m0">{t('Операций пока нет. Нажмите «+», чтобы добавить первый расход или доход.')}</p>
            <button className="btn btn-primary btn-sm" onClick={() => openTxSheet()}>
              <Plus size={15} weight="bold" /> {t('Добавить')}
            </button>
          </div>
        )}
      </section>

      <section className="card fn-panel">
        <div className="fn-panel-head">
          <h3>{t('Бюджет')}</h3>
          <button className="fn-link small" onClick={() => setFinTab('budget')}>
            {tb || catBudgets.length ? t('Подробнее') : t('Настроить')} <CaretRight size={13} weight="bold" />
          </button>
        </div>
        {tb ? (
          <div className="fn-budget-main">
            <div className="row fn-budget-line">
              <span className="grow">
                <Money v={month.expense} cur={main} /> <span className="faint">{t('из {amount}', { amount: fmtMoney(tbLimit, main) })}</span>
              </span>
              <span className={'small ' + (tbLimit - month.expense < 0 ? 'fn-neg' : 'muted')}>
                {tbLimit - month.expense < 0 ? t('Перерасход {amount}', { amount: fmtMoney(month.expense - tbLimit, main) }) : t('Осталось {amount}', { amount: fmtMoney(tbLimit - month.expense, main) })}
              </span>
            </div>
            <Progress spent={month.expense} limit={tbLimit} />
            {tbLimit > month.expense && <div className="small muted">{t('Можно тратить {amount} в день', { amount: fmtPerDay(perDayLeft(tbLimit, month.expense, today, today, md) ?? 0, main) })}</div>}
          </div>
        ) : (
          !catBudgets.length && <p className="small muted fn-m0">{t('Задайте лимит на месяц — приложение подскажет, сколько можно тратить в день.')}</p>
        )}
        {catBudgets.slice(0, 4).map((b) => {
          const c = cats.get(b.categoryId!)!;
          const spent = month.byCat.get(c.id) ?? 0;
          const { limit } = limits(b, today);
          return (
            <div key={b.id} className="fn-mini-budget">
              <div className="row small">
                <span>{c.emoji}</span>
                <span className="grow ellipsis">{c.name}</span>
                <span className="muted">
                  {fmtMoney(spent, main, { compact: true })} / {fmtMoney(limit, main, { compact: true })}
                </span>
              </div>
              <Progress spent={spent} limit={limit} thin />
            </div>
          );
        })}
      </section>

      {upcoming.length > 0 && (
        <section className="card fn-panel">
          <div className="fn-panel-head">
            <h3>{upcoming.some((p) => p.income) ? t('Ближайшие платежи и поступления') : t('Ближайшие платежи')}</h3>
            <button className="fn-link small" onClick={() => openMore('subs')}>
              {t('Все')} <CaretRight size={13} weight="bold" />
            </button>
          </div>
          <div className="fn-list">
            {upcoming.map((p) => (
              <div key={p.id} className="fn-upcoming">
                <CalendarBlank size={20} weight="duotone" className={p.date < today ? 'fn-neg' : 'fn-accent'} />
                <span className="grow fn-tx-main">
                  <span className="ellipsis fn-tx-title">{p.title}</span>
                  <span className={'tiny ' + (p.date < today ? 'fn-neg' : 'faint')}>{p.date < today ? t('просрочен · {date}', { date: dayTitle(p.date) }) : dayTitle(p.date)}</span>
                </span>
                <Money v={p.amount} cur={p.currency} className={'small' + (p.income ? ' fn-pos' : '')} />
                <button className="btn btn-sm" onClick={() => paySubscription(p.subscriptionId)}>
                  {p.income ? t('Получено') : t('Оплачено')}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {hasDebts && (
        <section className="card fn-panel fn-debt-panel">
          <div className="fn-panel-head">
            <h3>{t('Долги')}</h3>
            <button className="fn-link small" onClick={() => setFinTab('debts')}>
              {t('Все')} <CaretRight size={13} weight="bold" />
            </button>
          </div>
          <DebtSummary data={data} onClick={() => setFinTab('debts')} />
        </section>
      )}
    </div>
  );
}
