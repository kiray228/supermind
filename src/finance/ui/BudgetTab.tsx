import { useMemo, useState } from 'react';
import { PencilSimple, Plus, Target } from '@phosphor-icons/react';
import { toast } from '../../store/appStore';
import { t } from '../../i18n/index';
import {
  budgetLevel,
  budgetLimits,
  categoryMap,
  curSymbol,
  daysLeft,
  fmtInputNum,
  fmtMoney,
  fmtPerDay,
  monthDayOf,
  monthEnd,
  monthLabel,
  monthStart,
  parseMoneyInput,
  perDayLeft,
  shiftMonth,
  sortedCategories,
  summarize,
  totalBudget,
  type BudgetMonth,
  type FinanceData,
} from '../model';
import { removeBudget, setBudget } from '../store';
import { CatIcon, DangerLine, Money, MoneyField, Progress, Sheet, Stepper, SwitchLine, useToday } from './common';
import { MonthDaySheet, monthDayText } from './MonthDay';
import { RowValue } from '../../ui/kit/Field';
import { Tiles } from '../../ui/kit/Tiles';
import { Segmented } from '../../ui/kit/Segmented';
import { FamilyTab } from '../../together/ui/FamilyTab';
import { spacesOf } from '../../together/sync';
import { showOps, useFinUi } from './state';
import { RateWarning } from './RateWarning';

/** Из чего сложился лимит с переносом: «50 000 ₸ + 8 000 ₸ остаток прошлых месяцев»; переноса нет — пусто */
export function carryText(b: BudgetMonth, cur: string): string {
  if (!b.carry) return '';
  const p = { limit: fmtMoney(b.base, cur), amount: fmtMoney(Math.abs(b.carry), cur) };
  return b.carry > 0 ? t('{limit} + {amount} остаток прошлых месяцев', p) : t('{limit} − {amount} перерасход прошлых месяцев', p);
}

interface Edit {
  categoryId?: string;
  pick?: boolean;
}

/** «Мой» — свои лимиты и расходы, «Семейный» — общие с близкими (src/together/ui/FamilyTab.tsx) */
export function BudgetTab({ data }: { data: FinanceData }) {
  const family = useFinUi((s) => s.family);
  return (
    <div className="fn-stack">
      <Segmented
        className="tg-seg"
        label={t('Чей бюджет')}
        value={family ? 'family' : 'own'}
        onChange={(v) => useFinUi.setState({ family: v === 'own' ? '' : (spacesOf('budget')[0]?.id ?? 'new') })}
        options={[
          { value: 'own', label: t('Мой') },
          { value: 'family', label: t('Семейный') },
        ]}
      />
      {family ? <FamilyTab data={data} /> : <OwnBudget data={data} />}
    </div>
  );
}

function OwnBudget({ data }: { data: FinanceData }) {
  const today = useToday();
  // месяц — со дня зарплаты, если он выбран; храним любой день месяца, чтобы смена этого дня не сбила листание
  const md = monthDayOf(data);
  const [at, setAt] = useState(today);
  const month = monthStart(at, md);
  const end = monthEnd(month, md);
  const [edit, setEdit] = useState<Edit | null>(null);
  const main = data.prefs.mainCurrency;
  const s = useMemo(() => summarize(data, { from: month, to: end }), [data, month, end]);
  const cats = useMemo(() => categoryMap(data), [data]);
  const tb = totalBudget(data);
  const isCur = month === monthStart(today, md);
  const isPast = end < today;

  // лимиты месяца — с переносом остатка (budgetLimits), одни и те же во всём приложении
  const limits = useMemo(() => budgetLimits(data, today), [data, today]);
  const total = tb ? limits(tb, month) : null;
  const totalLimit = total?.limit ?? 0;
  const share = (spent: number, limit: number) => (limit > 0 ? spent / limit : spent > 0 ? Infinity : 0);
  const catBudgets = data.budgets
    .filter((b) => b.categoryId && cats.has(b.categoryId))
    .map((b) => ({ b, m: limits(b, month), c: cats.get(b.categoryId!)!, spent: s.byCat.get(b.categoryId!) ?? 0 }))
    .map((x) => ({ ...x, limit: x.m.limit, part: share(x.spent, x.m.limit) }))
    .sort((x, y) => (x.part === y.part ? x.c.order - y.c.order : y.part - x.part));
  // «больше общего» — про сами лимиты, без остатков прошлых месяцев
  const sumLimits = catBudgets.reduce((a, x) => a + x.m.base, 0);
  const noLimit = sortedCategories(data, 'expense')
    .filter((c) => !catBudgets.some((x) => x.c.id === c.id) && (s.byCat.get(c.id) ?? 0) > 0)
    .sort((a, b) => (s.byCat.get(b.id) ?? 0) - (s.byCat.get(a.id) ?? 0));

  const perDay = tb ? perDayLeft(totalLimit, s.expense, today, month, md) : null;
  const leftDays = isCur ? daysLeft(today, md) : 0;

  return (
    <>
      <Stepper label={monthLabel(month, md)} onPrev={() => setAt(shiftMonth(month, -1, md))} onNext={() => setAt(shiftMonth(month, 1, md))} onLabel={isCur ? undefined : () => setAt(today)} />
      <RateWarning data={data} range={{ from: month, to: end }} />

      <section className="card fn-panel fn-budget-total">
        <div className="fn-panel-head">
          <h3>
            <Target size={16} /> {t('Бюджет на месяц')}
          </h3>
          <button className="btn btn-sm btn-ghost" onClick={() => setEdit({})}>
            <PencilSimple size={14} /> {tb ? t('Изменить') : t('Задать')}
          </button>
        </div>
        {tb ? (
          <>
            <div className="fn-budget-big">
              <Money v={s.expense} cur={main} />
              <span className="faint"> {t('из {amount}', { amount: fmtMoney(totalLimit, main) })}</span>
            </div>
            {total && total.carry !== 0 && <p className="tiny faint fn-m0 fn-carry">{carryText(total, main)}</p>}
            <Progress spent={s.expense} limit={totalLimit} />
            <div className="fn-budget-stats">
              <div>
                <span className="tiny faint">{totalLimit >= s.expense ? t('Осталось') : t('Перерасход')}</span>
                <b className={totalLimit < s.expense ? 'fn-neg' : budgetLevel(s.expense, totalLimit) === 'warn' ? 'fn-warn-text' : ''}>{fmtMoney(Math.abs(totalLimit - s.expense), main)}</b>
              </div>
              {isCur && totalLimit > s.expense && (
                <div>
                  <span className="tiny faint">{t('Осталось на день')}</span>
                  <b>{fmtPerDay(perDay ?? 0, main)}</b>
                </div>
              )}
              {isCur && (
                <div>
                  <span className="tiny faint">{t('Дней до конца месяца')}</span>
                  <b>{leftDays}</b>
                </div>
              )}
              {isPast && (
                <div>
                  <span className="tiny faint">{t('Итог месяца')}</span>
                  <b className={budgetLevel(s.expense, totalLimit) === 'over' ? 'fn-neg' : 'fn-pos'}>{budgetLevel(s.expense, totalLimit) === 'over' ? t('Бюджет превышен') : t('Уложились')}</b>
                </div>
              )}
            </div>
          </>
        ) : (
          <p className="small muted fn-m0">
            {t('Общий лимит расходов на месяц. Потрачено в этом месяце:')} <b>{fmtMoney(s.expense, main)}</b>
          </p>
        )}
      </section>

      <section className="card fn-panel">
        <div className="fn-panel-head">
          <h3>{t('Лимиты по категориям')}</h3>
          <button className="btn btn-sm btn-ghost" onClick={() => setEdit({ pick: true })}>
            <Plus size={14} /> {t('Добавить')}
          </button>
        </div>
        {catBudgets.length === 0 && <p className="small muted fn-m0">{t('Ограничьте траты, например, на кафе или такси — полоса покраснеет при превышении.')}</p>}
        {catBudgets.map(({ b, c, m, limit, spent }) => (
          <button key={b.id} className="fn-cat-budget" onClick={() => setEdit({ categoryId: c.id })}>
            <CatIcon emoji={c.emoji} color={c.color} size={34} />
            <span className="grow fn-cat-budget-main">
              <span className="row">
                <span className="grow ellipsis fn-tx-title">{c.name}</span>
                <span className="small">
                  <b className={spent > limit ? 'fn-neg' : budgetLevel(spent, limit) === 'warn' ? 'fn-warn-text' : ''}>{fmtMoney(spent, main)}</b>
                  <span className="faint"> / {fmtMoney(limit, main)}</span>
                </span>
              </span>
              <Progress spent={spent} limit={limit} thin />
              <span className="tiny faint">
                {spent > limit ? t('Перерасход {amount}', { amount: fmtMoney(spent - limit, main) }) : t('Осталось {amount}', { amount: fmtMoney(limit - spent, main) })}
                {isCur && spent < limit ? t(' · {amount} в день', { amount: fmtPerDay(perDayLeft(limit, spent, today, month, md) ?? 0, main) }) : ''}
              </span>
              {m.carry !== 0 && <span className="tiny faint">{carryText(m, main)}</span>}
            </span>
          </button>
        ))}
        {tb && sumLimits > (total?.base ?? 0) && <p className="tiny fn-warn-text fn-m0">{t('Сумма лимитов по категориям ({amount}) больше общего бюджета.', { amount: fmtMoney(sumLimits, main) })}</p>}
      </section>

      {noLimit.length > 0 && (
        <section className="card fn-panel">
          <div className="fn-panel-head">
            <h3>{t('Без лимита')}</h3>
          </div>
          {noLimit.map((c) => (
            <div key={c.id} className="fn-nolimit">
              <span>{c.emoji}</span>
              <button className="grow ellipsis fn-link-plain" onClick={() => showOps({ categoryId: c.id, period: isCur ? 'month' : 'custom', from: month, to: end })}>
                {c.name}
              </button>
              <Money v={s.byCat.get(c.id) ?? 0} cur={main} className="small" />
              <button className="btn btn-sm btn-ghost" onClick={() => setEdit({ categoryId: c.id })}>
                {t('Лимит')}
              </button>
            </div>
          ))}
        </section>
      )}

      {edit && <BudgetSheet data={data} edit={edit} spentByCat={s.byCat} onClose={() => setEdit(null)} />}
    </>
  );
}

function BudgetSheet({ data, edit, spentByCat, onClose }: { data: FinanceData; edit: Edit; spentByCat: Map<string, number>; onClose: () => void }) {
  const [catId, setCatId] = useState(edit.categoryId ?? '');
  const isTotal = !edit.pick && !edit.categoryId;
  // в режиме выбора категории без выбранной категории — не общий бюджет (иначе «Убрать» удалит его)
  const existing = isTotal ? data.budgets.find((b) => !b.categoryId) : catId ? data.budgets.find((b) => b.categoryId === catId) : undefined;
  const [val, setVal] = useState(existing ? fmtInputNum(existing.limit) : '');
  // без правок сохраняется то, что было; у выбранной в списке категории лимита ещё нет
  const hadCarry = !!existing && !!data.prefs.budgetCarry?.[existing.id];
  const [carry, setCarry] = useState(hadCarry);
  const [start] = useState(JSON.stringify([val, carry]));
  const [monthDay, setMonthDay] = useState(false);
  const main = data.prefs.mainCurrency;
  const free = sortedCategories(data, 'expense').filter((c) => c.id === catId || !data.budgets.some((b) => b.categoryId === c.id));
  const cat = data.categories.find((c) => c.id === catId);

  const save = () => {
    const v = parseMoneyInput(val);
    if (!isTotal && !catId) return toast(t('Выберите категорию'));
    if (!(v > 0)) return toast(t('Введите сумму лимита'));
    setBudget(isTotal ? undefined : catId, v, carry);
    onClose();
  };

  const drop = () => {
    if (!existing) return;
    const undo = removeBudget(existing.id);
    onClose();
    toast(isTotal ? t('Бюджет на месяц убран') : t('Лимит убран'), { label: t('Вернуть'), run: undo });
  };

  return (
    <Sheet
      title={isTotal ? t('Бюджет на месяц') : cat && !edit.pick ? t('Лимит: {name}', { name: cat.name }) : t('Лимит категории')}
      onClose={onClose}
      width={480}
      size={edit.pick ? 'tall' : undefined}
      held={JSON.stringify([val, carry]) !== start || (!!edit.pick && !!catId)}
      onSave={save}
      primary={{ label: t('Сохранить'), onClick: save }}
    >
      <div className="fn-form-stack">
        {edit.pick && (
          <div className="fn-pick">
            <span className="kt-field-label">{t('Категория')}</span>
            <Tiles
              label={t('Категория')}
              items={free.map((c) => ({ id: c.id, label: c.name, color: c.color, icon: <span className="fn-txi-emo">{c.emoji}</span> }))}
              value={catId || undefined}
              onChange={setCatId}
            />
          </div>
        )}
        <MoneyField
          label={t('Лимит в месяц, {cur}', { cur: curSymbol(main) })}
          value={val}
          onChange={setVal}
          autoFocus={!edit.pick}
          onEnter={save}
          hint={
            !isTotal && catId
              ? t('Потрачено в выбранном месяце: {amount}', { amount: fmtMoney(spentByCat.get(catId) ?? 0, main) })
              : isTotal
                ? t('Лимит действует на каждый месяц. Суммы в других валютах пересчитываются по курсам из настроек.')
                : undefined
          }
        />
        <SwitchLine
          title={t('Переносить остаток')}
          sub={t('Не потратили — прибавится к следующему месяцу, перерасход вычтется')}
          checked={carry}
          onChange={setCarry}
        />
        {isTotal && <RowValue label={t('Месяц начинается')} value={monthDayText(monthDayOf(data))} onClick={() => setMonthDay(true)} />}
        {monthDay && <MonthDaySheet data={data} onClose={() => setMonthDay(false)} />}
        {existing && <DangerLine onClick={drop}>{isTotal ? t('Убрать бюджет') : t('Убрать лимит')}</DangerLine>}
      </div>
    </Sheet>
  );
}
