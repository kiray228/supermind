/**
 * «Бюджет» → «Семейный»: общие расходы месяца, лимиты, кто сколько потратил. Сюда попадает только то, что человек
 * сам отметил «В семейный бюджет»; счета, доходы и остальные операции никто не видит.
 */
import { useEffect, useMemo, useState } from 'react';
import { LockSimple, PencilSimple, Plus, ShoppingCartSimple, Target, UsersThree } from '@phosphor-icons/react';
import { toast, useApp } from '../../store/appStore';
import { useCloud } from '../../store/cloud';
import { t } from '../../i18n/index';
import { askText } from '../../ui/dialogs';
import { Button } from '../../ui/kit/Button';
import { Chip, ChipRow } from '../../ui/kit/Chip';
import { Tiles } from '../../ui/kit/Tiles';
import { addMonthsYmd, budgetLevel, curSymbol, fmtInputNum, fmtMoney, fmtPerDay, monthKey, monthStart, monthTitle, parseMoneyInput, perDayLeft, sortedCategories, type FinanceData } from '../../finance/model';
import { CatIcon, DangerLine, dayTitle, Money, MoneyField, Progress, Sheet, Stepper, useToday } from '../../finance/ui/common';
import { openTxSheet, useFinUi } from '../../finance/ui/state';
import type { Space } from '../core';
import { budgetCur, budgetName, catKey, familyMonth, TX, type FamilyCat, type FamilyTx } from '../budget';
import { createBudget, personName, renameBudget, setFamilyLimit, spacesOf, syncTogether, useTogether, useWatch } from '../sync';
import { errText } from '../errors';
import { Avatar, PeopleButton, realName } from './people';
import { ShareSheet } from './ShareSheet';
import './together.css';

export function FamilyTab({ data }: { data: FinanceData }) {
  const all = useTogether((s) => s.spaces);
  const open = useFinUi((s) => s.family);
  const budgets = useMemo(() => spacesOf('budget', all), [all]);
  const [share, setShare] = useState<string | null>(null);
  const cur = budgets.find((b) => b.id === open) ?? budgets[0];
  useWatch(cur?.id);
  // бюджет могли открыть на другом устройстве: в фоне об этом почти не спрашиваем, поэтому спросим здесь
  const none = !cur;
  useEffect(() => {
    if (none) void syncTogether('now');
  }, [none]);

  const create = async () => {
    if (!useCloud.getState().account) return useApp.getState().go('settings');
    const name = (await askText(t('Семейный бюджет'), { value: t('Наша семья'), message: t('Название увидят все участники'), okText: t('Создать') }))?.trim();
    if (!name) return;
    try {
      const id = await createBudget(name.slice(0, 60));
      useFinUi.setState({ family: id });
      setShare(id);
    } catch (e) {
      toast(errText(e));
    }
  };

  return (
    <>
      {budgets.length > 1 && (
        <ChipRow label={t('Семейный бюджет')}>
          {budgets.map((b) => (
            <Chip key={b.id} selected={b.id === cur?.id} onClick={() => useFinUi.setState({ family: b.id })}>
              {budgetName(b)}
            </Chip>
          ))}
        </ChipRow>
      )}
      {cur ? <Family key={cur.id} space={cur} data={data} onPeople={() => setShare(cur.id)} /> : <Start onCreate={() => void create()} />}
      {share && <ShareSheet spaceId={share} onClose={() => setShare(null)} />}
    </>
  );
}

function Start({ onCreate }: { onCreate: () => void }) {
  return (
    <section className="card fn-panel tg-start">
      <h3>{t('Общий бюджет с близкими')}</h3>
      <ul className="tg-points">
        <li>
          <ShoppingCartSimple size={22} aria-hidden="true" />
          <span>{t('Каждый отмечает общие траты — продукты, аренду, детей — и все видят, сколько ушло за месяц и кто сколько потратил')}</span>
        </li>
        <li>
          <Target size={22} aria-hidden="true" />
          <span>{t('Лимиты одни на всех: на месяц и по категориям')}</span>
        </li>
        <li>
          <LockSimple size={22} aria-hidden="true" />
          <span>{t('Ваши счета, доходы и остальные операции никто не увидит')}</span>
        </li>
      </ul>
      <Button kind="primary" wide onClick={onCreate}>
        {t('Создать семейный бюджет')}
      </Button>
      <p className="tiny faint fn-m0">{t('Вас уже пригласили? Просто откройте присланную ссылку.')}</p>
    </section>
  );
}

function Family({ space, data, onPeople }: { space: Space; data: FinanceData; onPeople: () => void }) {
  const today = useToday();
  const [month, setMonth] = useState(monthStart(today));
  const [limit, setLimit] = useState<FamilyCat | 'total' | 'pick' | null>(null);
  const [rows, setRows] = useState(30);
  const me = useTogether((s) => s.me);
  const cur = budgetCur(space);
  const m = useMemo(() => familyMonth(space, data, monthKey(month)), [space, data, month]);
  const isCur = monthKey(month) === monthKey(today);
  const mine = useMemo(() => new Map(data.transactions.filter((x) => x.family === space.id).map((x) => [TX + x.id, x])), [data.transactions, space.id]);
  const perDay = m.limit ? perDayLeft(m.limit, m.total, today, month) : null;
  const add = () => openTxSheet({ preset: { type: 'expense', family: space.id } });

  const rename = async () => {
    const v = (await askText(t('Название бюджета'), { value: budgetName(space) }))?.trim();
    if (v) renameBudget(space.id, v.slice(0, 60));
  };

  return (
    <>
      <div className="tg-fam-head">
        <button type="button" className="tg-fam-name" onClick={() => void rename()} title={t('Название бюджета')}>
          <b className="ellipsis">{budgetName(space)}</b>
          <PencilSimple size={15} aria-hidden="true" />
        </button>
        <PeopleButton spaceId={space.id} onClick={onPeople} />
      </div>
      <Stepper label={monthTitle(month)} onPrev={() => setMonth(addMonthsYmd(month, -1))} onNext={() => setMonth(addMonthsYmd(month, 1))} onLabel={isCur ? undefined : () => setMonth(monthStart(today))} />

      <section className="card fn-panel fn-budget-total">
        <div className="fn-panel-head">
          <h3>
            <UsersThree size={17} /> {t('Потрачено вместе')}
          </h3>
          <button className="btn btn-sm btn-ghost" onClick={() => setLimit('total')}>
            <PencilSimple size={14} /> {m.limit ? t('Лимит') : t('Задать лимит')}
          </button>
        </div>
        <div className="fn-budget-big">
          <Money v={m.total} cur={cur} />
          {m.limit && <span className="faint"> {t('из {amount}', { amount: fmtMoney(m.limit, cur) })}</span>}
        </div>
        {m.limit && (
          <>
            <Progress spent={m.total} limit={m.limit} />
            <div className="fn-budget-stats">
              <div>
                <span className="tiny faint">{m.limit >= m.total ? t('Осталось') : t('Перерасход')}</span>
                <b className={m.limit < m.total ? 'fn-neg' : budgetLevel(m.total, m.limit) === 'warn' ? 'fn-warn-text' : ''}>{fmtMoney(Math.abs(m.limit - m.total), cur)}</b>
              </div>
              {isCur && m.limit > m.total && (
                <div>
                  <span className="tiny faint">{t('Осталось на день')}</span>
                  <b>{fmtPerDay(perDay ?? 0, cur)}</b>
                </div>
              )}
            </div>
          </>
        )}
        {m.noRate.length > 0 && <p className="tiny fn-warn-text fn-m0">{t('Нет курса для {cur} — эти траты не вошли в сумму', { cur: m.noRate.map(curSymbol).join(', ') })}</p>}
        {m.people.length > 0 && (
          <div className="tg-shares">
            {m.people.map((p) => {
              const share = m.total > 0 ? Math.round((p.sum / m.total) * 100) : 0;
              return (
                <div key={p.id} className="tg-share">
                  <Avatar id={p.id} name={realName(space, p.id) || personName(space, p.id)} size={30} of={space} />
                  <span className="tg-share-main">
                    <span className="row">
                      <span className="grow ellipsis">{personName(space, p.id)}</span>
                      <b>{fmtMoney(p.sum, cur)}</b>
                      <small>{share}%</small>
                    </span>
                    <i aria-hidden="true">
                      <u style={{ width: `${share}%` }} />
                    </i>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="card fn-panel">
        <div className="fn-panel-head">
          <h3>{t('По категориям')}</h3>
          <button className="btn btn-sm btn-ghost" onClick={() => setLimit('pick')}>
            <Plus size={14} /> {t('Лимит')}
          </button>
        </div>
        {m.cats.length === 0 && <p className="small muted fn-m0">{t('За этот месяц общих трат пока нет')}</p>}
        {m.cats.map((c) => (
          <button key={c.key} className="fn-cat-budget" onClick={() => c.key !== 'none' && setLimit(c)}>
            <CatIcon emoji={c.emoji} color={c.color} size={34} />
            <span className="grow fn-cat-budget-main">
              <span className="row">
                <span className="grow ellipsis fn-tx-title">{c.name || t('Без категории')}</span>
                <span className="small">
                  <b className={c.limit && c.sum > c.limit ? 'fn-neg' : ''}>{fmtMoney(c.sum, cur)}</b>
                  {c.limit && <span className="faint"> / {fmtMoney(c.limit, cur)}</span>}
                </span>
              </span>
              {c.limit && <Progress spent={c.sum} limit={c.limit} thin />}
            </span>
          </button>
        ))}
      </section>

      <section className="card fn-panel">
        <div className="fn-panel-head">
          <h3>{t('Общие траты')}</h3>
          <button className="btn btn-sm btn-ghost" onClick={add}>
            <Plus size={14} /> {t('Добавить')}
          </button>
        </div>
        {m.txs.length === 0 && <p className="small muted fn-m0">{t('Записывая расход, нажмите «В семейный бюджет» — он появится здесь у всех. Уже записанный расход можно открыть и отметить.')}</p>}
        {m.txs.length > 0 && (
          <div className="fn-list fn-recent">
            {m.txs.slice(0, rows).map((x) => (
              <FamilyRow key={x.id} x={x} cat={m.cats.find((c) => c.key === x.key)} cur={cur} who={personName(space, x.who)} onClick={x.who === me && mine.has(x.id) ? () => openTxSheet({ tx: mine.get(x.id) }) : undefined} />
            ))}
          </div>
        )}
        {m.txs.length > rows && (
          <button type="button" className="btn btn-ghost" onClick={() => setRows(rows + 100)}>
            {t('Показать ещё')}
          </button>
        )}
      </section>

      {limit && <LimitSheet space={space} data={data} m={m} what={limit} onClose={() => setLimit(null)} />}
    </>
  );
}

function FamilyRow({ x, cat, cur, who, onClick }: { x: FamilyTx; cat?: FamilyCat; cur: string; who: string; onClick?: () => void }) {
  const name = cat?.name || t('Без категории');
  const body = (
    <>
      <CatIcon emoji={cat?.emoji ?? '📦'} color={cat?.color ?? '#64748b'} />
      <span className="fn-tx-main">
        <span className="fn-tx-title ellipsis">{x.note || name}</span>
        <span className="fn-tx-sub ellipsis">{[who, x.note ? name : '', dayTitle(x.date), x.time].filter(Boolean).join(' · ')}</span>
      </span>
      <span className="fn-tx-amt">
        <span className="fn-money">{fmtMoney(x.sum ?? x.amount, x.sum === null ? x.currency : cur)}</span>
        {x.sum !== null && x.currency !== cur && <span className="tiny faint">{fmtMoney(x.amount, x.currency)}</span>}
      </span>
    </>
  );
  return onClick ? (
    <button type="button" className="fn-tx" onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className="fn-tx tg-tx">{body}</div>
  );
}

function LimitSheet({ space, data, m, what, onClose }: { space: Space; data: FinanceData; m: ReturnType<typeof familyMonth>; what: FamilyCat | 'total' | 'pick'; onClose: () => void }) {
  const cur = budgetCur(space);
  const [catId, setCatId] = useState('');
  const free = sortedCategories(data, 'expense').filter((c) => !m.cats.some((x) => x.limit && x.key === catKey(c)));
  const picked = what === 'pick' ? free.find((c) => c.id === catId) : undefined;
  const cat = what === 'total' ? undefined : what === 'pick' ? picked && { key: catKey(picked), id: picked.id, name: picked.name, emoji: picked.emoji, color: picked.color } : { key: what.key, id: what.key.startsWith('c-') ? what.key : '', name: what.name, emoji: what.emoji, color: what.color };
  const was = what === 'total' ? m.limit : what === 'pick' ? undefined : what.limit;
  const [val, setVal] = useState(was ? fmtInputNum(was) : '');
  const [start] = useState(val);
  const save = () => {
    const v = parseMoneyInput(val);
    if (what === 'pick' && !cat) return toast(t('Выберите категорию'));
    if (!(v > 0)) return toast(t('Введите сумму лимита'));
    setFamilyLimit(space.id, v, cat);
    onClose();
  };
  return (
    <Sheet
      title={what === 'total' ? t('Общий лимит на месяц') : what === 'pick' ? t('Лимит категории') : t('Лимит: {name}', { name: what.name })}
      onClose={onClose}
      width={480}
      size={what === 'pick' ? 'tall' : undefined}
      held={val !== start || !!catId}
      onSave={save}
      primary={{ label: t('Сохранить'), onClick: save }}
    >
      <div className="fn-form-stack">
        {what === 'pick' && (
          <div className="fn-pick">
            <span className="kt-field-label">{t('Категория')}</span>
            <Tiles label={t('Категория')} items={free.map((c) => ({ id: c.id, label: c.name, color: c.color, icon: <span className="fn-txi-emo">{c.emoji}</span> }))} value={catId || undefined} onChange={setCatId} />
          </div>
        )}
        <MoneyField label={t('Лимит в месяц, {cur}', { cur: curSymbol(cur) })} value={val} onChange={setVal} autoFocus={what !== 'pick'} onEnter={save} hint={t('Лимит общий: его видят и могут изменить все участники')} />
        {!!was && (
          <DangerLine
            onClick={() => {
              setFamilyLimit(space.id, null, cat);
              onClose();
            }}
          >
            {t('Убрать лимит')}
          </DangerLine>
        )}
      </div>
    </Sheet>
  );
}
