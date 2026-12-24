import { useEffect, useMemo, useState } from 'react';
import { Plus, Repeat } from '@phosphor-icons/react';
import { uid } from '../../utils/tree';
import { fromYmd, todayYmd } from '../../utils/mapTasks';
import { toast } from '../../store/appStore';
import { confirmDialog } from '../../ui/dialogs';
import {
  accountMap,
  categoryMap,
  curSymbol,
  dateShort,
  fmtMoney,
  parseMoneyInput,
  periodText,
  r2,
  sortedAccounts,
  sortedCategories,
  subMonthly,
  toMain,
  type FinanceData,
  type SubPeriod,
  type Subscription,
  fmtInputNum
} from '../model';
import { addDetectedSubscription, deleteSubscription, dismissDetectedSubscription, paySubscription, saveSubscription, skipSubscription } from '../store';
import { detectSubscriptions, lastSalary } from '../subsDetect';
import { CatIcon, CurTotals, DangerLine, Money, MoneyField, Sheet, SwitchLine, useToday } from './common';
import { Choice } from '../../ui/kit/Choice';
import { DateField } from '../../ui/kit/date/DateField';
import { Field } from '../../ui/kit/Field';
import { Segmented } from '../../ui/kit/Segmented';
import { Stepper } from '../../ui/kit/Stepper';
import { useFinUi } from './state';
import { LOCALE, t, tn } from '../../i18n/index';

// ================= Подписки и регулярные платежи =================

export function SubscriptionsSection({ data }: { data: FinanceData }) {
  const today = useToday();
  // «Добавить зарплату» из прогноза: сразу окно нового дохода
  const [ask] = useState(() => useFinUi.getState().sub);
  useEffect(() => void (ask && useFinUi.setState({ sub: null })), [ask]);
  const [edit, setEdit] = useState<Subscription | 'new' | null>(ask ? 'new' : null);
  const accs = useMemo(() => accountMap(data), [data]);
  const cats = useMemo(() => categoryMap(data), [data]);
  const list = [...data.subscriptions].sort((a, b) => Number(b.active) - Number(a.active) || (a.nextDate ?? '').localeCompare(b.nextDate ?? '') || a.name.localeCompare(b.name, LOCALE));
  const main = data.prefs.mainCurrency;

  // стоимость в месяц: по валютам и общий итог (доходы — отдельно)
  const monthly: Record<string, number> = {};
  const incomeMonthly: Record<string, number> = {};
  for (const s of data.subscriptions) {
    if (!s.active) continue;
    if (s.income) {
      const c = accs.get(s.accountId)?.currency ?? main;
      incomeMonthly[c] = r2((incomeMonthly[c] ?? 0) + subMonthly(s));
      continue;
    }
    const c = accs.get(s.accountId)?.currency ?? main;
    monthly[c] = r2((monthly[c] ?? 0) + subMonthly(s));
  }
  let total = 0;
  let missing = false;
  for (const [c, v] of Object.entries(monthly)) {
    const m = toMain(v, c, data.prefs);
    if (m === null) missing = true;
    else total += m;
  }

  return (
    <div className="fn-stack">
      <div className="card fn-panel">
        <span className="tiny faint">{t('Регулярные платежи в месяц')}</span>
        <div className="fn-budget-big">{Object.keys(monthly).length > 1 && !missing ? <Money v={total} cur={main} /> : <CurTotals totals={monthly} />}</div>
        {Object.keys(monthly).length > 1 && !missing && <CurTotals totals={monthly} className="small muted" />}
        {/* в год: одна валюта — в ней же; несколько — только если все курсы известны */}
        {(Object.keys(monthly).length <= 1 || !missing) && (
          <span className="tiny faint">
            {t('≈ {amount} в год', {
              amount: Object.keys(monthly).length === 1 ? fmtMoney(Object.values(monthly)[0] * 12, Object.keys(monthly)[0], { compact: true }) : fmtMoney(total * 12, main, { compact: true }),
            })}
          </span>
        )}
        {Object.keys(incomeMonthly).length > 0 && (
          <span className="small fn-pos">
            {t('Регулярные доходы в месяц:')} <CurTotals totals={incomeMonthly} className="fn-inline" />
          </span>
        )}
      </div>
      <DetectedSubs data={data} today={today} />
      <div className="card fn-list">
        {list.map((s) => {
          const a = accs.get(s.accountId);
          const c = s.categoryId ? cats.get(s.categoryId) : undefined;
          const overdue = s.active && s.nextDate < today;
          return (
            <div key={s.id} className={'fn-item' + (s.active ? '' : ' is-archived')}>
              <button className="fn-item-main" onClick={() => setEdit(s)}>
                <CatIcon emoji={c?.emoji ?? (s.income ? '💰' : '🔁')} color={c?.color ?? (s.income ? '#22c55e' : '#6366f1')} />
                <span className="grow fn-tx-main">
                  <span className="fn-tx-title ellipsis">{s.name}</span>
                  <span className={'fn-tx-sub ellipsis' + (overdue ? ' fn-neg' : '')}>
                    {s.active ? (overdue ? t('просрочен: {date}', { date: dateShort(s.nextDate) }) : t('след. {date}', { date: dateShort(s.nextDate) })) : t('приостановлен')} · {periodText(s)}
                  </span>
                </span>
                <Money v={s.amount} cur={a?.currency ?? main} className={'small' + (s.income ? ' fn-pos' : '')} />
              </button>
              {s.active && (
                <button className="btn btn-sm fn-pay-btn" onClick={() => paySubscription(s.id)}>
                  {s.income ? t('Получено') : t('Оплачено')}
                </button>
              )}
            </div>
          );
        })}
        {!list.length && (
          <p className="muted small fn-pad">
            {t('Добавьте подписки, аренду, кредит, связь — и зарплату: приложение напомнит о платеже или поступлении и посчитает, сколько уходит и приходит в месяц.')}
          </p>
        )}
      </div>
      <button className="btn btn-primary fn-self-start" onClick={() => setEdit('new')}>
        <Plus size={16} /> {t('Новый платёж')}
      </button>
      {edit && <SubSheet data={data} sub={edit === 'new' ? null : edit} kind={ask ?? undefined} onClose={() => setEdit(null)} />}
    </div>
  );
}

const DETECT_SHOWN = 3;

/** «Похоже на подписку»: повторяющиеся расходы, которых ещё нет в регулярных платежах */
function DetectedSubs({ data, today }: { data: FinanceData; today: string }) {
  const [all, setAll] = useState(false);
  const found = useMemo(() => detectSubscriptions(data, today), [data, today]);
  if (!found.length) return null;
  const shown = all ? found : found.slice(0, DETECT_SHOWN);
  return (
    <div className="card fn-panel fn-detect">
      <div className="fn-panel-head">
        <h3>
          <Repeat size={16} /> {t('Похоже на подписку')}
        </h3>
      </div>
      {shown.map((c) => (
        <div key={c.key} className="fn-detect-item">
          <span className="fn-detect-text">
            <span className="fn-tx-title ellipsis">{c.name}</span>
            <span className="fn-tx-sub fn-detect-sub">
              {fmtMoney(c.amount, c.currency)} {c.period === 'year' ? t('в год') : t('в месяц')} · {t('{n} {times}', { n: c.count, times: tn(c.count, 'платёж', 'платежа', 'платежей') })}
            </span>
          </span>
          <span className="fn-detect-actions">
            <button className="btn btn-sm btn-primary" onClick={() => addDetectedSubscription(c)}>
              {t('Добавить')}
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => dismissDetectedSubscription(c.key)}>
              {t('Не подписка')}
            </button>
          </span>
        </div>
      ))}
      {!all && found.length > DETECT_SHOWN && (
        <button className="btn btn-sm btn-ghost fn-self-start" onClick={() => setAll(true)}>
          {t('ещё {n}', { n: found.length - DETECT_SHOWN })}
        </button>
      )}
    </div>
  );
}

type PeriodOpt = 'week' | 'month' | 'months' | 'year';

function SubSheet({ data, sub, kind, onClose }: { data: FinanceData; sub: Subscription | null; kind?: 'expense' | 'income'; onClose: () => void }) {
  const accounts = sortedAccounts(data, true);
  // «Добавить зарплату»: сумма, счёт и дата — с последней записанной зарплаты, остаётся проверить и сохранить
  const [pay] = useState(() => (!sub && kind === 'income' ? lastSalary(data, todayYmd()) : null));
  const [name, setName] = useState(sub?.name ?? (pay ? pay.name : ''));
  const [income, setIncome] = useState(sub ? !!sub.income : kind === 'income');
  const [amount, setAmount] = useState(sub ? fmtInputNum(sub.amount) : fmtInputNum(pay?.amount));
  const [accountId, setAccountId] = useState(sub?.accountId ?? pay?.accountId ?? data.prefs.lastAccountId ?? accounts[0]?.id ?? '');
  const defCat = kind === 'income' && !sub ? 'i-salary' : 'c-subs';
  const [categoryId, setCategoryId] = useState(sub ? (sub.categoryId ?? '') : data.categories.some((c) => c.id === defCat) ? defCat : '');
  const [period, setPeriod] = useState<PeriodOpt>(sub ? (sub.period === 'month' && sub.every > 1 ? 'months' : sub.period) : 'month');
  const [every, setEvery] = useState(Math.max(2, sub?.every ?? 3));
  const [nextDate, setNextDate] = useState(sub?.nextDate ?? pay?.nextDate ?? todayYmd());
  const [remindDays, setRemindDays] = useState(sub?.remindDays ?? 1);
  const [active, setActive] = useState(sub?.active ?? true);
  const [note, setNote] = useState(sub?.note ?? '');
  const cur = accounts.find((a) => a.id === accountId)?.currency ?? data.prefs.mainCurrency;
  const form = JSON.stringify([name, income, amount, accountId, categoryId, period, every, nextDate, remindDays, active, note]);
  const [start] = useState(form);
  const dirty = form !== start;

  const save = () => {
    const v = parseMoneyInput(amount);
    if (!name.trim()) return toast(t('Введите название'));
    if (!(v > 0)) return toast(t('Введите сумму'));
    if (!accountId) return toast(t('Выберите счёт'));
    if (!nextDate) return toast(t('Укажите дату платежа'));
    const p: SubPeriod = period === 'months' ? 'month' : period;
    const n = period === 'months' ? Math.max(1, Math.round(every)) : 1;
    // день месяца сохраняем, чтобы 31-е не «сползало» после коротких месяцев
    // дата не менялась (например, 28 февраля при платеже 31-го) — прежний день сохраняется
    const keepAnchor = sub && sub.nextDate === nextDate && sub.period !== 'week' && sub.anchorDay;
    const anchorDay = p === 'week' ? undefined : keepAnchor || fromYmd(nextDate).getDate();
    saveSubscription({
      id: sub?.id ?? uid(),
      name: name.trim(),
      ...(income ? { income: true } : {}),
      amount: v,
      accountId,
      categoryId: categoryId || undefined,
      period: p,
      every: n,
      nextDate,
      anchorDay,
      active,
      remindDays,
      note: note.trim() || undefined,
    });
    onClose();
  };

  const remove = async () => {
    if (!sub) return;
    const c = sub.categoryId ? data.categories.find((x) => x.id === sub.categoryId) : undefined;
    const ok = await confirmDialog(t('Удалить «{name}»?', { name: sub.name }), undefined, {
      okText: t('Удалить'),
      cancelText: t('Оставить'),
      danger: true,
      tree: {
        root: { icon: <span className="fn-ask-emo">{c?.emoji ?? (sub.income ? '💰' : '🔁')}</span>, title: sub.name, sub: `${fmtMoney(sub.amount, cur)} · ${periodText(sub)}` },
        lose: [sub.income ? t('Напоминания о поступлении') : t('Напоминания о платеже')],
        keep: [t('Уже записанные платежи останутся в операциях.')],
      },
    });
    if (!ok) return;
    deleteSubscription(sub.id);
    onClose();
  };

  const setKind = (v: 'expense' | 'income') => {
    setIncome(v === 'income');
    if (categoryId && !sortedCategories(data, v).some((c) => c.id === categoryId)) setCategoryId('');
  };

  return (
    <Sheet
      title={sub ? (income ? t('Регулярный доход') : t('Регулярный платёж')) : income ? t('Новый регулярный доход') : t('Новый регулярный платёж')}
      onClose={onClose}
      width={520}
      held={dirty}
      onSave={save}
      primary={{ label: t('Сохранить'), onClick: save }}
    >
      <div className="fn-form-stack">
        <Segmented
          label={t('Платёж или поступление')}
          value={income ? 'income' : 'expense'}
          onChange={setKind}
          options={[
            { value: 'expense', label: t('Расход') },
            { value: 'income', label: t('Доход') },
          ]}
        />
        <Field label={t('Название')} value={name} onChange={setName} placeholder={income ? t('Зарплата, аванс, аренда…') : t('Netflix, аренда, кредит…')} autoFocus={!sub} />
        <div className="fn-grid2">
          <MoneyField label={t('Сумма, {cur}', { cur: curSymbol(cur) })} value={amount} onChange={setAmount} onEnter={save} />
          <DateField label={income ? t('Следующее поступление') : t('Следующий платёж')} value={nextDate} onChange={(v) => v && setNextDate(v)} />
        </div>
        <Choice
          label={t('Периодичность')}
          value={period}
          onChange={setPeriod}
          options={[
            { value: 'week', label: t('Каждую неделю') },
            { value: 'month', label: t('Каждый месяц') },
            { value: 'months', label: t('Раз в N месяцев') },
            { value: 'year', label: t('Каждый год') },
          ]}
        />
        {period === 'months' && (
          <div className="fn-step-line">
            <span>{t('Каждые N месяцев')}</span>
            <Stepper label={t('Каждые N месяцев')} value={every} min={2} max={24} onChange={setEvery} />
          </div>
        )}
        <Choice label={t('Напомнить')} value={String(remindDays)} onChange={(v) => setRemindDays(Number(v))} options={remindOptions()} />
        <div className="fn-grid2">
          <Choice label={t('Счёт')} value={accountId} onChange={setAccountId} options={accounts.map((a) => ({ value: a.id, label: `${a.emoji} ${a.name}`, hint: a.currency }))} />
          <Choice
            label={t('Категория')}
            value={categoryId}
            onChange={setCategoryId}
            options={[{ value: '', label: t('Без категории') }, ...sortedCategories(data, income ? 'income' : 'expense').map((c) => ({ value: c.id, label: `${c.emoji} ${c.name}` }))]}
          />
        </div>
        <Field label={t('Заметка')} value={note} onChange={setNote} />
        <SwitchLine title={t('Активен')} sub={active ? undefined : t('Напоминаний не будет, в итоги месяца не входит')} checked={active} onChange={setActive} />
        {sub?.active && (
          <button
            type="button"
            className="fn-link fn-link-44"
            onClick={() => {
              skipSubscription(sub.id);
              toast(t('Платёж пропущен'));
              onClose();
            }}
          >
            {t('Пропустить ближайший платёж ({date})', { date: dateShort(sub.nextDate) })}
          </button>
        )}
        {sub && <DangerLine onClick={() => void remove()}>{t('Удалить')}</DangerLine>}
      </div>
    </Sheet>
  );
}

/** Когда напомнить о платеже: −1 — не напоминать */
function remindOptions() {
  return [
    { value: '-1', label: t('Не напоминать') },
    { value: '0', label: t('В день платежа') },
    { value: '1', label: t('За 1 день') },
    { value: '2', label: t('За 2 дня') },
    { value: '3', label: t('За 3 дня') },
    { value: '7', label: t('За неделю') },
  ];
}
