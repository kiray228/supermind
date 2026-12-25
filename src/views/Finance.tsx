import { t } from '../i18n/index';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { ChartLineUp, DotsThree, Plus } from '@phosphor-icons/react';
import { ensureFinance, refreshRates, useFinance } from '../finance/store';
import { usedCurrencies } from '../finance/rates';
import { Overview } from '../finance/ui/Overview';
import { Operations } from '../finance/ui/Operations';
import { BudgetTab } from '../finance/ui/BudgetTab';
import { Analytics } from '../finance/ui/Analytics';
import { More } from '../finance/ui/More';
import { TxSheet } from '../finance/ui/TxSheet';
import { DebtSheets, DebtsTab } from '../finance/ui/Debts';
import { enterFinance, openDebt, openTxSheet, setFinTab, useFinUi, type FinTab } from '../finance/ui/state';
import { toast } from '../store/appStore';
import './finance.css';
import { IconTile } from '../ui/icons';
import { Skeleton } from '../ui/Skeleton';
import { onBack } from '../ui/dialogs';
import { FINANCE_NAV, type FinanceNav } from '../nav/catalog';
import { useSectionNav } from '../nav/store';

/** Сегменты в шапке; «Аналитика» и «Ещё» — круглые кнопки справа, как в приложениях Apple */
const TABS: [FinTab, string][] = [
  ['overview', t('Обзор')],
  ['ops', t('Операции')],
  ['budget', t('Бюджет')],
  ['debts', t('Долги')],
];

/** Вкладка панели, внутри которой открыта страница */
const navOf = (tab: FinTab): FinanceNav => (tab === 'analytics' ? 'overview' : tab === 'debts' ? 'more' : tab);

/** Раздел «Финансы»: счета, операции, бюджеты, долги, подписки, аналитика */
export default function Finance() {
  const data = useFinance((s) => s.data);
  const tab = useFinUi((s) => s.tab);
  const moreSection = useFinUi((s) => s.more);

  // каждый заход — с «Обзора», где кольцо трат
  useLayoutEffect(() => enterFinance(), []);
  useEffect(() => {
    ensureFinance().catch(() => toast(t('Не удалось загрузить финансы')));
  }, []);
  // курсы валют — раз в день автоматически (и сразу, если у новой валюты нет курса)
  const ratesKey = data ? usedCurrencies(data).join(',') + '|' + data.prefs.mainCurrency : '';
  useEffect(() => {
    if (ratesKey) void refreshRates();
  }, [ratesKey]);

  // подписи длиннее шапки (казахский, испанский…) — ряд прокручивается, выбранная вкладка на виду
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = tabs.current;
    if (!el) return;
    const show = () => {
      const a = el.querySelector('.active')?.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      if (a && el.scrollWidth > el.clientWidth) el.scrollLeft += a.left - b.left - (b.width - a.width) / 2;
    };
    show();
    const ro = new ResizeObserver(show);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tab]);

  const add = () => (tab === 'debts' ? openDebt({ kind: 'lent' }) : openTxSheet());
  const addLabel = tab === 'debts' ? t('Новый долг') : t('Новая операция');
  useSectionNav<FinanceNav>('finance', { tabs: FINANCE_NAV, active: navOf(tab), deep: navOf(tab) !== tab || !!moreSection, onSelect: setFinTab, action: data ? { label: addLabel, run: add } : undefined });
  // «Назад» со вложенной страницы — к её вкладке, а не из раздела
  useEffect(() => {
    if (navOf(tab) === tab) return;
    return onBack(() => {
      setFinTab(navOf(tab));
      return true;
    });
  }, [tab]);

  return (
    <div className="page fn-page">
      <div className="page-header fn-header">
        <IconTile section="finance" size="sm" className="ph-tile" />
        <h1>{t('Финансы')}</h1>
        <div className="grow" />
        <div className="segmented fn-tabs nav-dup" role="tablist" ref={tabs}>
          {TABS.map(([t, l]) => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} onClick={() => setFinTab(t)}>
              {l}
            </button>
          ))}
        </div>
        <button className={'icon-btn' + (tab === 'analytics' ? ' active' : '')} onClick={() => setFinTab(tab === 'analytics' ? 'overview' : 'analytics')} aria-pressed={tab === 'analytics'} aria-label={t('Аналитика')} title={t('Аналитика')}>
          <ChartLineUp weight="bold" />
        </button>
        <button className={'icon-btn nav-dup' + (tab === 'more' ? ' active' : '')} onClick={() => setFinTab('more')} aria-label={t('Ещё: счета, категории, подписки')} title={t('Счета, категории, подписки')}>
          <DotsThree weight="bold" />
        </button>
      </div>
      <div className="page-body fn-body">
        {!data ? (
          <Skeleton kind="cards" />
        ) : (
          <div className="fn-wrap-page" key={tab}>
            {(tab === 'analytics' || (tab === 'more' && !moreSection)) && <h2 className="fn-page-title">{tab === 'analytics' ? t('Аналитика') : t('Счета')}</h2>}
            {tab === 'overview' && <Overview data={data} />}
            {tab === 'ops' && <Operations data={data} />}
            {tab === 'budget' && <BudgetTab data={data} />}
            {tab === 'debts' && <DebtsTab data={data} />}
            {tab === 'analytics' && <Analytics data={data} />}
            {tab === 'more' && <More data={data} />}
          </div>
        )}
      </div>
      {data && (
        <button className="fn-fab" onClick={add} aria-label={addLabel} title={addLabel}>
          <Plus size={26} weight="bold" />
        </button>
      )}
      {data && <TxSheet data={data} />}
      {data && <DebtSheets data={data} />}
    </div>
  );
}
