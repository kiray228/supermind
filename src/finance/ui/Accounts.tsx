import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Plus } from '@phosphor-icons/react';
import { uid } from '../../utils/tree';
import { toast } from '../../store/appStore';
import { confirmDialog } from '../../ui/dialogs';
import { balances, COLORS, fmtMoney, parseMoneyInput, r2, sortedAccounts, sortedCategories, type Account, type Category, type CatKind, type FinanceData, fmtInputNum } from '../model';
import { categorize, deleteAccount, deleteCategory, financeData, moveAccount, moveCategory, saveAccount, saveCategory, setCategoryWords, undoable } from '../store';
import { looseFor, parseWords, takenWords, wordsOf } from '../words';
import { CatIcon, ColorDots, CurrencySelect, DangerLine, EmojiPicker, Money, MoneyField, Sheet, SwitchLine } from './common';
import { Field } from '../../ui/kit/Field';
import { Segmented } from '../../ui/kit/Segmented';
import { showOps } from './state';
import { ensureGoals, useGoals } from '../../goals/store';
import { savingsByAccount } from '../../goals/savings';
import { quoted, t, tn } from '../../i18n/index';

// ================= Счета =================

export function AccountsSection({ data }: { data: FinanceData }) {
  const [edit, setEdit] = useState<Account | 'new' | null>(null);
  const bal = useMemo(() => balances(data), [data]);
  const list = sortedAccounts(data, true);
  // счета-копилки целей
  const goals = useGoals((s) => s.data);
  useEffect(() => void ensureGoals().catch(() => undefined), []);
  const piggy = useMemo(() => savingsByAccount(goals, data), [goals, data]);
  return (
    <div className="fn-stack">
      <div className="card fn-list">
        {list.map((a, i) => (
          <div key={a.id} className={'fn-item' + (a.archived ? ' is-archived' : '')}>
            <button className="fn-item-main" onClick={() => setEdit(a)}>
              <CatIcon emoji={a.emoji} color={a.color} />
              <span className="grow fn-tx-main">
                <span className="fn-tx-title ellipsis">{a.name}</span>
                <span className="fn-tx-sub">
                  {a.currency}
                  {a.archived ? t(' · в архиве') : ''}
                  {piggy.has(a.id) ? t(' · цель «{title}»: {pct}%', { title: piggy.get(a.id)!.title, pct: piggy.get(a.id)!.pct }) : ''}
                </span>
              </span>
              <Money v={bal.get(a.id) ?? 0} cur={a.currency} className={(bal.get(a.id) ?? 0) < 0 ? 'is-neg' : ''} />
            </button>
            <div className="fn-reorder">
              <button className="icon-btn" disabled={i === 0} onClick={() => moveAccount(a.id, -1)} aria-label={t('Выше')}>
                <ArrowUp />
              </button>
              <button className="icon-btn" disabled={i === list.length - 1} onClick={() => moveAccount(a.id, 1)} aria-label={t('Ниже')}>
                <ArrowDown />
              </button>
            </div>
          </div>
        ))}
        {!list.length && <p className="muted small fn-pad">{t('Счетов пока нет.')}</p>}
      </div>
      <button className="btn btn-primary fn-self-start" onClick={() => setEdit('new')}>
        <Plus size={16} /> {t('Новый счёт')}
      </button>
      {edit && <AccountSheet data={data} acc={edit === 'new' ? null : edit} balance={edit === 'new' ? 0 : (bal.get(edit.id) ?? 0)} onClose={() => setEdit(null)} />}
    </div>
  );
}

function AccountSheet({ data, acc, balance, onClose }: { data: FinanceData; acc: Account | null; balance: number; onClose: () => void }) {
  const [name, setName] = useState(acc?.name ?? '');
  const [emoji, setEmoji] = useState(acc?.emoji ?? '💳');
  const [color, setColor] = useState(acc?.color ?? COLORS[data.accounts.length % COLORS.length]);
  const [currency, setCurrency] = useState(acc?.currency ?? data.prefs.mainCurrency);
  // пользователь вводит текущий остаток, начальный пересчитывается
  const [bal, setBal] = useState(fmtInputNum(acc ? balance : 0));
  const [archived, setArchived] = useState(!!acc?.archived);
  const count = acc ? data.transactions.filter((t) => t.accountId === acc.id || t.toAccountId === acc.id).length : 0;
  const form = JSON.stringify([name, emoji, color, currency, bal, archived]);
  const [first] = useState(form);
  const dirty = form !== first;
  const goals = useGoals((s) => s.data);
  const goalFor = (id: string) => savingsByAccount(goals, data).get(id)?.title;

  const save = () => {
    if (!name.trim()) return toast(t('Введите название счёта'));
    const b = parseMoneyInput(bal || '0');
    if (!Number.isFinite(b)) return toast(t('Проверьте остаток'));
    const initial = r2((acc?.initial ?? 0) + (b - balance));
    saveAccount({ id: acc?.id ?? uid(), name: name.trim(), emoji: emoji || '💳', color, currency, initial, archived: archived || undefined });
    onClose();
  };

  const remove = async () => {
    if (!acc) return;
    const piggyGoal = goalFor(acc.id);
    // как deleteAccount: переводы с живыми счетами остаются у них доходом/расходом, остальное по счёту удаляется вместе с регулярными платежами
    const others = new Set(data.accounts.filter((a) => a.id !== acc.id).map((a) => a.id));
    const mine = data.transactions.filter((x) => x.accountId === acc.id || x.toAccountId === acc.id);
    const moved = mine.filter((x) => x.type === 'transfer' && x.accountId !== x.toAccountId && others.has(x.accountId === acc.id ? (x.toAccountId ?? '') : x.accountId)).length;
    const lost = mine.length - moved;
    const subs = data.subscriptions.filter((s) => s.accountId === acc.id).length;
    const ok = await confirmDialog(t('Удалить счёт «{name}»?', { name: acc.name }), count ? t('Чтобы сохранить историю, лучше переместите счёт в архив.') : undefined, {
      okText: t('Удалить'),
      cancelText: t('Оставить'),
      danger: true,
      tree: {
        root: { icon: <span className="fn-ask-emo">{acc.emoji}</span>, title: acc.name, sub: fmtMoney(balance, acc.currency) },
        lose: [
          lost ? t('{n} {ops} по счёту', { n: lost, ops: tn(lost, 'операция', 'операции', 'операций') }) : t('Счёт и его остаток'),
          ...(subs ? [t('Регулярные платежи по счёту: {n}', { n: subs })] : []),
        ],
        keep: [
          ...(moved ? [t('Переводы с другими счетами: {n} — останутся у них доходом или расходом', { n: moved })] : []),
          t('Категории и бюджеты'),
          ...(piggyGoal ? [t('Цель «{title}» — без копилки', { title: piggyGoal })] : []),
        ],
      },
    });
    if (!ok) return;
    const undo = undoable(() => deleteAccount(acc.id));
    onClose();
    toast(t('Счёт удалён'), { label: t('Вернуть'), run: undo });
  };

  return (
    <Sheet
      title={acc ? t('Счёт') : t('Новый счёт')}
      onClose={onClose}
      held={dirty}
      onSave={save}
      primary={{ label: acc ? t('Сохранить') : t('Добавить'), onClick: save, disabled: !name.trim() }}
    >
      <div className="fn-form-stack">
        <Field label={t('Название')} value={name} onChange={setName} placeholder={t('Например: Kaspi Gold')} autoFocus={!acc} />
        <div className="fn-grid2">
          <CurrencySelect value={currency} onChange={setCurrency} />
          <MoneyField label={t('Текущий остаток')} value={bal} onChange={setBal} onEnter={save} />
        </div>
        {acc && count > 0 && <p className="fn-muted-p">{t('Операций по счёту: {count}. Изменение остатка поправит начальный баланс ({initial}).', { count, initial: fmtMoney(acc.initial, acc.currency) })}</p>}
        <div className="kt-field">
          <span className="kt-field-label">{t('Значок')}</span>
          <EmojiPicker value={emoji} onChange={setEmoji} />
        </div>
        <div className="kt-field">
          <span className="kt-field-label">{t('Цвет')}</span>
          <ColorDots value={color} onChange={setColor} />
        </div>
        {acc && <SwitchLine title={t('В архиве')} sub={t('Не учитывается в общем балансе')} checked={archived} onChange={setArchived} />}
        {acc && count > 0 && (
          <button
            type="button"
            className="fn-link fn-link-44"
            onClick={() => {
              onClose();
              showOps({ accountId: acc.id });
            }}
          >
            {t('Показать операции по счёту')}
          </button>
        )}
        {acc && <DangerLine onClick={() => void remove()}>{t('Удалить счёт')}</DangerLine>}
      </div>
    </Sheet>
  );
}

// ================= Категории =================

export function CategoriesSection({ data }: { data: FinanceData }) {
  const [kind, setKind] = useState<CatKind>('expense');
  const [edit, setEdit] = useState<Category | 'new' | null>(null);
  const list = sortedCategories(data, kind);
  const usage = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of data.transactions) if (t.categoryId) m.set(t.categoryId, (m.get(t.categoryId) ?? 0) + 1);
    return m;
  }, [data.transactions]);
  return (
    <div className="fn-stack">
      <Segmented
        label={t('Категории')}
        value={kind}
        onChange={setKind}
        options={[
          { value: 'expense', label: t('Расходы') },
          { value: 'income', label: t('Доходы') },
        ]}
      />
      <div className="card fn-list">
        {list.map((c, i) => (
          <div key={c.id} className="fn-item">
            <button className="fn-item-main" onClick={() => setEdit(c)}>
              <CatIcon emoji={c.emoji} color={c.color} size={32} />
              <span className="fn-tx-main">
                <span className="fn-tx-title ellipsis">{c.name}</span>
                {wordsOf(data.prefs.catWords, c.id).length > 0 && <span className="fn-tx-sub ellipsis">{wordsOf(data.prefs.catWords, c.id).join(', ')}</span>}
              </span>
              <span className="tiny faint">{usage.get(c.id) ?? 0}</span>
            </button>
            <div className="fn-reorder">
              <button className="icon-btn" disabled={i === 0} onClick={() => moveCategory(c.id, -1)} aria-label={t('Выше')}>
                <ArrowUp />
              </button>
              <button className="icon-btn" disabled={i === list.length - 1} onClick={() => moveCategory(c.id, 1)} aria-label={t('Ниже')}>
                <ArrowDown />
              </button>
            </div>
          </div>
        ))}
        {!list.length && <p className="muted small fn-pad">{t('Категорий нет.')}</p>}
      </div>
      <button className="btn btn-primary fn-self-start" onClick={() => setEdit('new')}>
        <Plus size={16} /> {t('Новая категория')}
      </button>
      {edit && <CategorySheet data={data} kind={kind} cat={edit === 'new' ? null : edit} used={edit === 'new' ? 0 : (usage.get(edit.id) ?? 0)} onClose={() => setEdit(null)} />}
    </div>
  );
}

function CategorySheet({ data, kind, cat, used, onClose }: { data: FinanceData; kind: CatKind; cat: Category | null; used: number; onClose: () => void }) {
  const [name, setName] = useState(cat?.name ?? '');
  const [emoji, setEmoji] = useState(cat?.emoji ?? '📦');
  const [color, setColor] = useState(() => cat?.color ?? COLORS[Math.floor(Math.random() * COLORS.length)]);
  const [words, setWords] = useState(() => (cat ? wordsOf(data.prefs.catWords, cat.id).join(', ') : ''));
  const form = JSON.stringify([name, emoji, color, words]);
  const [first] = useState(form);
  const dirty = form !== first;
  const [id] = useState(() => cat?.id ?? uid());
  const k = cat?.kind ?? kind;
  const list = useMemo(() => parseWords(words), [words]);
  const taken = useMemo(() => takenWords(data.prefs.catWords, data.categories, k, id, list), [data, k, id, list]);

  const save = () => {
    if (!name.trim()) return toast(t('Введите название'));
    saveCategory({ id, name: name.trim(), emoji: emoji || '📦', color, kind: k });
    const was = wordsOf(data.prefs.catWords, id);
    if (JSON.stringify(list) !== JSON.stringify(was)) {
      setCategoryWords(id, k, list);
      // новые слова — и для прошлых операций, которые остались без категории; сами не раскладываем, предлагаем
      const ids = looseFor(financeData()?.transactions ?? [], k, list.filter((w) => !was.includes(w)));
      if (ids.length)
        toast(t('Без категории подходят ещё {n} {ops}', { n: ids.length, ops: tn(ids.length, 'операция', 'операции', 'операций') }), {
          label: t('Отнести сюда'),
          run: () => {
            const undo = undoable(() => categorize(ids, id));
            toast(t('Готово: {n} {ops} — в «{name}»', { n: ids.length, ops: tn(ids.length, 'операция', 'операции', 'операций'), name: name.trim() }), { label: t('Вернуть'), run: undo });
          },
        });
    }
    onClose();
  };
  const remove = async () => {
    if (!cat) return;
    // спрашиваем, только если категория уже стоит у операций; вернуть можно в обоих случаях
    const ok = !used || await confirmDialog(t('Удалить категорию «{name}»?', { name: cat.name }), undefined, {
      okText: t('Удалить'),
      cancelText: t('Оставить'),
      danger: true,
      tree: {
        root: { icon: <span className="fn-ask-emo">{cat.emoji}</span>, title: cat.name },
        lose: [t('Категория и её лимит в бюджете')],
        keep: [t('{n} {ops} — без категории', { n: used, ops: tn(used, 'операция', 'операции', 'операций') })],
      },
    });
    if (!ok) return;
    const undo = undoable(() => deleteCategory(cat.id));
    onClose();
    toast(t('Категория удалена'), { label: t('Вернуть'), run: undo });
  };

  return (
    <Sheet
      title={cat ? t('Категория') : kind === 'income' ? t('Новая категория дохода') : t('Новая категория расхода')}
      onClose={onClose}
      held={dirty}
      onSave={save}
      primary={{ label: cat ? t('Сохранить') : t('Добавить'), onClick: save, disabled: !name.trim() }}
    >
      <div className="fn-form-stack">
        <div className="fn-cat-preview">
          <CatIcon emoji={emoji || '📦'} color={color} size={52} />
          <Field label={t('Название')} value={name} onChange={setName} placeholder={t('Название')} autoFocus={!cat} onKeyDown={(e) => e.key === 'Enter' && save()} />
        </div>
        <Field
          label={t('Слова')}
          value={words}
          onChange={setWords}
          placeholder={t('Magnum, пекарня, кофе')}
          hint={
            taken.length
              ? t('Сейчас в другой категории: {list}. Перейдут сюда.', { list: taken.map((x) => `${quoted(x.word)} (${x.from.name})`).join(', ') })
              : t('Операции с этими словами сами попадут в эту категорию. Пишите через запятую.')
          }
          autoCapitalize="none"
          onKeyDown={(e) => e.key === 'Enter' && save()}
        />
        <div className="kt-field">
          <span className="kt-field-label">{t('Значок')}</span>
          <EmojiPicker value={emoji} onChange={setEmoji} />
        </div>
        <div className="kt-field">
          <span className="kt-field-label">{t('Цвет')}</span>
          <ColorDots value={color} onChange={setColor} />
        </div>
        {cat && <DangerLine onClick={() => void remove()}>{t('Удалить категорию')}</DangerLine>}
      </div>
    </Sheet>
  );
}
