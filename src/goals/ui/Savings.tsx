import { useEffect, useMemo, useState } from 'react';
import { CheckCircle, Plus, Warning } from '@phosphor-icons/react';
import { toast } from '../../store/appStore';
import { todayYmd } from '../../utils/mapTasks';
import { CURRENCIES, curSymbol, dateShort, fmtInputNum, fmtMoney, fmtNum, groupDigits, parseMoneyInput, r2, sortedAccounts, sortTx, toMain } from '../../finance/model';
import { ensureFinance, useFinance } from '../../finance/store';
import {
  accountBalance,
  convertCur,
  defaultSavingsName,
  NEW_SAVINGS_ACCOUNT,
  savingsBase,
  savingsHint,
  savingsInfo,
  savingsLine,
  savingsPace30,
  type SavingsDraft,
  type SavingsInfo,
} from '../savings';
import type { Goal, GoalSavings } from '../model';
import { depositToSavings, setGoalStatus } from '../store';
import { Sheet } from './parts';
import { t } from '../../i18n/index';
import { Chip } from '../../ui/kit/Chip';
import { Choice } from '../../ui/kit/Choice';
import { Field } from '../../ui/kit/Field';
import { Tiles } from '../../ui/kit/Tiles';
import { FormLabel, SwitchLine } from '../../habits/sheetParts';

// ================= Карточка цели: блок копилки =================

export function SavingsBlock({ goal, onEdit }: { goal: Goal; onEdit: () => void }) {
  const fin = useFinance((s) => s.data);
  const [deposit, setDeposit] = useState(false);
  useEffect(() => void ensureFinance().catch(() => undefined), []);
  const today = todayYmd();
  const s = savingsInfo(goal, fin);
  const pace = goal.savings && !s.missing ? savingsPace30(fin, goal.savings.accountId, s.currency, today) : 0;
  const hint = savingsHint(s, goal.deadline, pace, today);
  const recent = useMemo(() => {
    const id = goal.savings?.accountId;
    if (!fin || !id) return [];
    return fin.transactions
      .filter((t) => t.accountId === id || t.toAccountId === id)
      .sort(sortTx)
      .slice(0, 5);
  }, [fin, goal.savings?.accountId]);

  if (s.loading) return <div className="small muted">{t('Загрузка финансов…')}</div>;
  if (s.missing)
    return (
      <div className="gl-sv-missing">
        <Warning size={18} />
        <div className="grow">
          <b>{goal.savings ? t('Счёт удалён') : t('Счёт не выбран')}</b>
          <div className="tiny muted">
            {goal.savings ? t('Накопить нужно {amount} — выберите другой счёт-копилку', { amount: fmtMoney(s.amount, s.currency) }) : t('Выберите счёт, на котором копятся деньги')}
          </div>
        </div>
        <button className="btn btn-sm" onClick={onEdit}>
          {t('Выбрать')}
        </button>
      </div>
    );

  const acc = s.account!;
  const base = goal.savings?.base ?? 0;
  return (
    <div className="gl-sv">
      <div className="gl-sv-val">
        <b>{fmtNum(s.saved)}</b>
        <span className="muted"> / {fmtMoney(s.amount, s.currency)}</span>
      </div>
      <div className="tiny faint gl-sv-acc">
        {acc.emoji} {acc.name} · {t('на счёте {amount}', { amount: fmtMoney(s.balance, s.currency) })}
        {base > 0 ? ' ' + t('({amount} лежали до цели и не считаются)', { amount: fmtMoney(base, s.currency) }) : ''}
        {acc.archived ? t(' · счёт в архиве') : ''}
      </div>
      <SavingsHintBox hint={hint} />
      <div className="gl-sv-actions">
        {goal.status === 'active' && s.reached ? (
          <button className="btn btn-primary" onClick={() => setGoalStatus(goal.id, 'done')}>
            <CheckCircle size={17} /> {t('Завершить цель')}
          </button>
        ) : (
          <button className="btn btn-primary" onClick={() => setDeposit(true)} disabled={goal.status !== 'active'}>
            <Plus size={16} weight="bold" /> {t('Пополнить')}
          </button>
        )}
        {!s.reached && <span className="tiny faint">{t('Осталось {amount}', { amount: fmtMoney(s.left, s.currency) })}</span>}
      </div>
      {recent.length > 0 && (
        <div className="gl-sv-ops">
          {recent.map((x) => {
            const into = x.toAccountId === acc.id || (x.type === 'income' && x.accountId === acc.id);
            const v = x.toAccountId === acc.id ? (x.toAmount ?? x.amount) : x.amount;
            return (
              <div key={x.id} className="gl-sv-op">
                <span className="grow ellipsis small">{x.note || (x.type === 'transfer' ? t('Перевод') : x.type === 'income' ? t('Доход') : t('Расход'))}</span>
                <span className="tiny faint">{dateShort(x.date)}</span>
                <span className={'gl-sv-op-v ' + (into ? 'is-up' : 'is-down')}>{(into ? '+' : '−') + fmtMoney(v, acc.currency)}</span>
              </div>
            );
          })}
        </div>
      )}
      {deposit && <DepositSheet goal={goal} onClose={() => setDeposit(false)} />}
    </div>
  );
}

function SavingsHintBox({ hint }: { hint: ReturnType<typeof savingsHint> }) {
  return (
    <div className={'gl-sv-hint is-' + hint.kind}>
      <div>{hint.text}</div>
      {hint.sub && <div className="tiny muted">{hint.sub}</div>}
    </div>
  );
}

// ================= Строка карточки в списке =================

/** «12 500 / 200 000 ₸» и кнопка «Пополнить» прямо в списке целей */
export function SavingsCardRow({ goal }: { goal: Goal }) {
  const fin = useFinance((s) => s.data);
  const [deposit, setDeposit] = useState(false);
  const s = savingsInfo(goal, fin);
  if (s.loading) return null;
  const text = s.missing ? (goal.savings ? t('Счёт-копилка удалён') : t('Выберите счёт-копилку')) : s.reached ? t('Собрано {amount} 🎉', { amount: fmtMoney(s.saved, s.currency) }) : savingsLine(s);
  const canAdd = !s.missing && !s.reached && goal.status === 'active';
  return (
    <span className={'gl-card-next gl-card-sv' + (s.missing ? ' is-missing' : '')}>
      <span className="ellipsis">{text}</span>
      {canAdd && (
        <button
          type="button"
          className="gl-sv-quick"
          onClick={(e) => {
            e.stopPropagation();
            setDeposit(true);
          }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <Plus size={13} weight="bold" /> {t('Пополнить')}
        </button>
      )}
      {/* окно в портале и не пропускает нажатия к строке: цель под ним не откроется */}
      {deposit && <DepositSheet goal={goal} onClose={() => setDeposit(false)} />}
    </span>
  );
}

/** Окно «Пополнить» поверх всего (меню строки цели в списке) */
export function DepositPortal({ goal, onClose }: { goal: Goal; onClose: () => void }) {
  return <DepositSheet goal={goal} onClose={onClose} />;
}

// ================= Пополнение =================

function DepositSheet({ goal, onClose }: { goal: Goal; onClose: () => void }) {
  const fin = useFinance((s) => s.data);
  const s = savingsInfo(goal, fin);
  const target = s.account;
  const sources = fin && target ? sortedAccounts(fin).filter((a) => a.id !== target.id) : [];
  const last = fin?.prefs.lastAccountId;
  const [fromId, setFromId] = useState(sources.find((a) => a.id === last)?.id ?? sources[0]?.id ?? '');
  const [amount, setAmount] = useState('');
  const [toAmount, setToAmount] = useState('');
  if (!fin || !target) return null;
  const from = sources.find((a) => a.id === fromId);
  const cross = !!from && from.currency !== target.currency;
  const v = parseMoneyInput(amount);
  // примерная сумма зачисления по курсам Финансов (если курсы заданы)
  const ratesKnown = cross && toMain(1, from.currency, fin.prefs) !== null && toMain(1, target.currency, fin.prefs) !== null;
  const est = ratesKnown && v > 0 ? r2(convertCur(v, from.currency, target.currency, fin.prefs)) : 0;
  const pace = savingsPace30(fin, target.id, s.currency, todayYmd());
  const hint = savingsHint(s, goal.deadline, pace);
  // быстрые суммы: «по плану» и «всё, что осталось»
  const quick = [...new Set([hint.suggest ?? 0, s.left].filter((x) => x > 0))];

  const save = () => {
    if (!(v > 0)) return toast(t('Введите сумму'));
    if (!from) return toast(t('Выберите, откуда перевести'));
    let tv: number | undefined;
    if (cross) {
      tv = toAmount.trim() ? parseMoneyInput(toAmount) : est;
      if (!(tv && tv > 0)) return toast(t('Сколько зачислено в {cur}?', { cur: curSymbol(target.currency) }));
    }
    if (depositToSavings(goal.id, from.id, v, tv)) onClose();
  };

  const accTile = (a: (typeof sources)[number]) => ({ id: a.id, label: a.name, count: fmtMoney(accountBalance(fin, a.id), a.currency), color: a.color, icon: <span aria-hidden>{a.emoji}</span> });

  return (
    <Sheet
      onClose={onClose}
      title={t('Пополнить копилку')}
      className="gl-sv-sheet"
      width={480}
      dirty={!!amount.trim()}
      onSave={save}
      primary={{ label: v > 0 && from ? t('Перевести {amount}', { amount: fmtMoney(v, from.currency) }) : t('Пополнить'), onClick: save, disabled: !sources.length || !(v > 0) }}
    >
      <div className="gl-sv-to">
        <span className="gl-sv-to-emoji">{target.emoji}</span>
        <div className="grow">
          <div className="ellipsis">
            <b>{target.name}</b>
          </div>
          <div className="gl-sv-to-sub">
            {goal.emoji} {goal.title} · {savingsLine(s)}
          </div>
        </div>
      </div>

      <div className="gl-sv-amount">
        <Field
          label={t('Сумма, {cur}', { cur: curSymbol(from?.currency ?? target.currency) })}
          inputMode="decimal"
          enterKeyHint="done"
          placeholder={t('4 500 или 4,5к')}
          value={amount}
          autoFocus
          onChange={(x) => setAmount(groupDigits(x))}
          onKeyDown={(e) => e.key === 'Enter' && save()}
        />
        <button type="button" className="gl-sv-000" onClick={() => setAmount((a) => (a.trim() ? a.trim() + '000' : a))} aria-label={t('Добавить три нуля')}>
          000
        </button>
      </div>
      {quick.length > 0 && !cross && (
        <div className="hgf-chips gl-sv-chips">
          {quick.map((x) => (
            <Chip key={x} onClick={() => setAmount(fmtInputNum(x))}>
              {fmtMoney(x, target.currency)}
              {x === s.left ? t(' · всё') : t(' · по плану')}
            </Chip>
          ))}
        </div>
      )}

      <FormLabel>{t('Откуда')}</FormLabel>
      {sources.length === 0 ? (
        <div className="hgf-hint">{t('Нет других счетов — добавьте счёт в разделе «Финансы».')}</div>
      ) : (
        <Tiles label={t('Откуда')} value={fromId} onChange={setFromId} items={sources.map(accTile)} />
      )}

      {cross && (
        <div className="gl-sv-cross">
          <Field
            label={t('Зачислено в копилку, {cur}', { cur: curSymbol(target.currency) })}
            inputMode="decimal"
            placeholder={est ? fmtNum(est) : '0'}
            value={toAmount}
            onChange={(x) => setToAmount(groupDigits(x))}
          />
        </div>
      )}
    </Sheet>
  );
}

// ================= Редактор цели =================

/** Поля режима «Копилка»: счёт, сумма, учёт начального остатка и подсказка по сроку */
export function SavingsFields({ draft, onChange, prev, deadline, title }: { draft: SavingsDraft; onChange: (d: SavingsDraft) => void; prev?: GoalSavings; deadline: string; title: string }) {
  const fin = useFinance((s) => s.data);
  useEffect(() => void ensureFinance().catch(() => undefined), []);
  if (!fin) return <div className="small muted">{t('Загрузка финансов…')}</div>;
  const set = (p: Partial<SavingsDraft>) => onChange({ ...draft, ...p });
  const accounts = sortedAccounts(fin, true).filter((a) => !a.archived || a.id === prev?.accountId);
  const acc = fin.accounts.find((a) => a.id === draft.accountId);
  const isNew = draft.accountId === NEW_SAVINGS_ACCOUNT;
  const cur = acc?.currency ?? (isNew ? draft.newCurrency || fin.prefs.mainCurrency : fin.prefs.mainCurrency);
  const bal = acc ? accountBalance(fin, acc.id) : 0;
  const amount = parseMoneyInput(draft.amount);
  // предпросмотр подсказки
  const base = acc ? savingsBase(draft, prev, bal) : 0;
  const saved = Math.max(0, bal - (base ?? 0));
  const preview: SavingsInfo | null =
    amount > 0 && (acc || isNew)
      ? { loading: false, missing: false, currency: cur, amount, balance: bal, saved, left: Math.max(0, amount - saved), pct: 0, reached: saved >= amount }
      : null;
  const pace = acc ? savingsPace30(fin, acc.id, cur) : 0;
  const hint = preview ? savingsHint(preview, deadline || undefined, pace) : null;

  const NEW = NEW_SAVINGS_ACCOUNT;
  return (
    <div className="gl-sv-fields">
      <FormLabel>{t('Счёт-копилка')}</FormLabel>
      <Tiles
        label={t('Счёт-копилка')}
        value={draft.accountId}
        onChange={(id) => set({ accountId: id })}
        items={[
          ...accounts.map((a) => ({ id: a.id, label: a.name, count: fmtMoney(accountBalance(fin, a.id), a.currency), color: a.color, icon: <span aria-hidden>{a.emoji}</span> })),
          { id: NEW, label: t('Создать новый счёт-копилку'), icon: <span aria-hidden>🐷</span> },
        ]}
      />
      {isNew && (
        <div className="hgf-cells gl-sv-new">
          <Field label={t('Название счёта')} value={draft.newName} placeholder={defaultSavingsName(title)} maxLength={60} onChange={(v) => set({ newName: v })} />
          <Choice
            label={t('Валюта')}
            title={t('Валюта')}
            value={draft.newCurrency || fin.prefs.mainCurrency}
            onChange={(v) => set({ newCurrency: v })}
            options={CURRENCIES.map((c) => ({ value: c.code, label: `${c.symbol} ${c.code}` }))}
          />
        </div>
      )}
      <div className="gl-sv-goal">
        <Field label={t('Сколько накопить, {cur}', { cur: curSymbol(cur) })} inputMode="decimal" placeholder={t('Например, 200 000 или 200к')} value={draft.amount} onChange={(v) => set({ amount: groupDigits(v) })} />
      </div>
      {acc && bal > 0 && (
        <SwitchLine
          label={t('Засчитать то, что уже лежит на счёте ({amount})', { amount: fmtMoney(bal, acc.currency) })}
          sub={!draft.countExisting ? t(' — прогресс начнётся с нуля, считаются только новые пополнения').replace(/^ — /, '') : undefined}
          checked={draft.countExisting}
          onChange={(v) => set({ countExisting: v })}
        />
      )}
      {hint && hint.kind !== 'idle' && <SavingsHintBox hint={hint} />}
      <div className="hgf-hint">{t('Откладывайте переводом на этот счёт в «Финансах» или кнопкой «Пополнить» — прогресс посчитается сам.')}</div>
    </div>
  );
}
