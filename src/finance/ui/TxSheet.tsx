/**
 * Трата (design-final §7): сегменты Расход · Доход · Перевод → сумма 58 с кареткой → «За что» → шкала бюджета →
 * док Сумма · Категория · Счёт · Дата · За что → поле: калькулятор money с «Записать 4 850 ₸», плитки категорий и
 * счетов, месяц. Окна друг над другом не открываются — меняется только поле, верх стоит.
 * Окно — общий Sheet (жест, «назад», фокус, вопрос о несохранённом). Клавиатура телефона: поле под доком занимает её
 * место, поэтому лист к ней не поднимается (--kb у слоя — 0): «За что» ↔ калькулятор не двигает верх.
 * Компьютер: цифры и + − * / , с клавиатуры, Backspace, Enter — записать.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  ArrowsIn,
  CalendarBlank,
  Check,
  Clock,
  CopySimple,
  CreditCard,
  CurrencyCircleDollar,
  DotsThree,
  Hash,
  Scissors,
  Sparkle,
  SquaresFour,
  TextAlignLeft,
  Trash,
  UsersThree,
  X,
} from '@phosphor-icons/react';
import { uid } from '../../utils/tree';
import { addDaysYmd, todayYmd } from '../../utils/mapTasks';
import { toast, useApp } from '../../store/appStore';
import { lowerDate, t, tn } from '../../i18n/index';
import { askText } from '../../ui/dialogs';
import { isTextField, primeKeyboard } from '../../ui/keyboard';
import { hapticSelection, hapticSuccess, hapticWarn } from '../../ui/haptics';
import { topLayer } from '../../ui/overlay/stack';
import { Sheet } from '../../ui/sheet/Sheet';
import { budgetName, familyDefault } from '../../together/budget';
import { spacesOf, useTogether } from '../../together/sync';
import '../../together/ui/together.css';
import { Menu, MenuItem, MenuSep } from '../../ui/menu/Menu';
import { Button } from '../../ui/kit/Button';
import { Segmented } from '../../ui/kit/Segmented';
import { Chip, ChipRow } from '../../ui/kit/Chip';
import { Tiles } from '../../ui/kit/Tiles';
import { Dock, type DockItem } from '../../ui/kit/dock/Dock';
import { FieldArea } from '../../ui/kit/dock/FieldArea';
import { focusKeyboard, kbState, releaseKeyboard, subscribeKb } from '../../ui/kit/dock/kbMemory';
import { DateGrid } from '../../ui/kit/date/DateGrid';
import { dockDate } from '../../ui/kit/date/label';
import { Keypad } from '../../ui/kit/time/Keypad';
import { keyOf, moneyKey, moneyValue } from '../../ui/kit/time/keypadCore';
import {
  balances,
  COLORS,
  convertAmount,
  CURRENCIES,
  curSymbol,
  fmtMoney,
  fmtNum,
  monthDayOf,
  monthLabel,
  MONTHS,
  r2,
  rateText,
  sortedAccounts,
  sortedCategories,
  toMainLoose,
  type Account,
  type CatKind,
  type FinanceData,
  type Transaction,
  type TxType,
} from '../model';
import {
  addTransaction,
  categorize,
  deleteTransaction,
  financeData,
  mergeSplit,
  refreshRates,
  saveCategory,
  setCategoryWords,
  splitParts,
  splitTransaction,
  undoable,
  updateTransaction,
  type TxDraft,
} from '../store';
import { autoRatesOn } from '../rates';
import { historyIndex } from '../csv';
import { suggest, type Suggested } from '../suggest';
import { looseFor, wordsCategory, wordsOf, wordToRemember } from '../words';
import { frequentTx, type Frequent } from '../frequent';
import { duplicateTx, Sheet as FinSheet } from './common';
import { closeTxSheet, openMore, useFinUi } from './state';
import { balanceAfter, exprOf, exprShown, gaugeOf, hasOp } from './txMath';
import { editedToast, removeTx } from './txUndo';
import { SplitSheet, TimeSheet, type SplitPart } from './TxExtras';

type Page = 'sum' | 'cat' | 'acc' | 'to' | 'date' | 'kb';
/** Выбрали день — дать увидеть выбор и вернуться к сумме, мс */
const BACK_MS = 240;
/** Крупные цифры суммы: сколько уменьшать, пока строка не поместится, px */
const SIZES = [58, 50, 42, 36, 30];

const desk = () => matchMedia('(min-width: 700px)').matches;

/** Быстрое добавление / правка операции */
export function TxSheet({ data }: { data: FinanceData }) {
  const sheet = useFinUi((s) => s.sheet);
  if (!sheet) return null;
  return <TxForm key={sheet.tx?.id ?? 'new'} data={data} />;
}

function TxForm({ data }: { data: FinanceData }) {
  const sheet = useFinUi((s) => s.sheet)!;
  const init = { ...(sheet.preset ?? {}), ...(sheet.tx ?? {}) };
  const accounts = sortedAccounts(data, true).filter((a) => !a.archived || a.id === init.accountId || a.id === init.toAccountId);
  if (!accounts.length) return <NoAccounts />;
  return <Money data={data} edit={sheet.tx} preset={sheet.preset} accounts={accounts} />;
}

function NoAccounts() {
  return (
    <FinSheet
      title={t('Нет счетов')}
      onClose={closeTxSheet}
      primary={{
        label: t('Добавить счёт'),
        onClick: () => {
          closeTxSheet();
          // окно открывают и из «Сегодня» — счета живут в разделе «Финансы»
          openMore('accounts');
          if (useApp.getState().view !== 'finance') useApp.getState().go('finance');
        },
      }}
    >
      <p className="fn-muted-p">{t('Сначала добавьте счёт — наличные, карту или вклад.')}</p>
    </FinSheet>
  );
}

/** Шаблон перевода с выделенными частями: «останется {left} из {limit}» → [«останется », <b>…</b>, …] */
function rich(template: string, parts: Record<string, ReactNode>): ReactNode[] {
  return template.split(/(\{\w+\})/g).map((s, i) => {
    const m = s.match(/^\{(\w+)\}$/);
    return m && m[1] in parts ? <b key={i}>{parts[m[1]]}</b> : s;
  });
}

/** «декабрь», а если месяц со дня зарплаты — «25 дек — 24 янв» */
const monthWord = (ymd: string, day: number) => (day > 1 ? monthLabel(ymd, day) : lowerDate(MONTHS[Number(ymd.slice(5, 7)) - 1] ?? ''));

function Money({ data, edit, preset, accounts }: { data: FinanceData; edit?: Transaction; preset?: Partial<TxDraft>; accounts: Account[] }) {
  const init = { ...(preset ?? {}), ...(edit ?? {}) };
  const lastAcc = data.prefs.lastAccountId && accounts.some((a) => a.id === data.prefs.lastAccountId) ? data.prefs.lastAccountId : accounts[0]?.id;
  const today = todayYmd();

  const [type, setType] = useState<TxType>(init.type ?? 'expense');
  // введено в другой валюте — правим как вводили
  const [expr, setExpr] = useState(exprOf(init.orig?.amount ?? init.amount));
  const [toExpr, setToExpr] = useState(exprOf(init.toAmount));
  /** куда идут цифры: сумма или «зачислено» у перевода между валютами */
  const [target, setTarget] = useState<'amount' | 'to'>('amount');
  const [accountId, setAccountId] = useState(init.accountId ?? lastAcc ?? '');
  const [firstAcc] = useState(accountId);
  const [toAccountId, setToAccountId] = useState(init.toAccountId ?? accounts.find((a) => a.id !== (init.accountId ?? lastAcc))?.id ?? '');
  const [catByKind, setCatByKind] = useState<Record<CatKind, string>>({
    expense: init.type !== 'income' ? (init.categoryId ?? '') : '',
    income: init.type === 'income' ? (init.categoryId ?? '') : '',
  });
  const [date, setDate] = useState(init.date ?? today);
  const [time, setTime] = useState(init.time ?? '');
  const [note, setNote] = useState(init.note ?? '');
  const [tags, setTags] = useState<string[]>(init.tags ?? []);
  /** части покупки сверх основной категории (её сумма — остаток) */
  const [parts, setParts] = useState<SplitPart[]>([]);
  const [pg, setPg] = useState<Page>('sum');
  const [menu, setMenu] = useState(false);
  const [curAt, setCurAt] = useState<HTMLElement | null>(null);
  const [timeOpen, setTimeOpen] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);
  const group = edit?.splitId ? splitParts(data, edit.splitId) : [];

  const board = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLInputElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const curRef = useRef<HTMLButtonElement>(null);
  const backTimer = useRef(0);
  useEffect(() => () => clearTimeout(backTimer.current), []);

  const kind: CatKind = type === 'income' ? 'income' : 'expense';
  const cats = useMemo(() => sortedCategories(data, kind), [data, kind]);
  const cat = catByKind[kind];
  const catObj = cats.find((c) => c.id === cat);

  // подсказка категории по «За что» из прошлых операций: только в новой операции, пока человек сам не выбрал
  const [sug, setSug] = useState<Record<CatKind, string>>({ expense: '', income: '' });
  const touched = useRef<Record<CatKind, boolean>>({ expense: false, income: false });
  const [sugBy, setSugBy] = useState<Suggested['by']>('past');
  const histRef = useRef<{ tx: unknown; map: Map<string, string> } | null>(null);
  // индекс строится один раз на набор операций, а не на каждую букву
  const guess = (text: string): Suggested | undefined => {
    if (text.trim().length < 3) return undefined;
    if (histRef.current?.tx !== data.transactions) histRef.current = { tx: data.transactions, map: historyIndex(data) };
    return suggest(data, histRef.current.map, text, kind);
  };
  useEffect(() => {
    if (edit || type === 'transfer' || touched.current[kind]) return;
    const cur = catByKind[kind];
    // уже стоит не наша подсказка (выбор человека или заготовка) — не трогаем
    if (cur && cur !== sug[kind]) return;
    const g = guess(note);
    const id = g?.id ?? '';
    if (g) setSugBy(g.by);
    if (id === sug[kind]) return;
    setSug((s) => ({ ...s, [kind]: id }));
    setCatByKind((c) => ({ ...c, [kind]: id }));
  }, [edit, type, kind, note, cats, data, catByKind, sug]); // eslint-disable-line react-hooks/exhaustive-deps

  // выбрали не ту категорию, что подсказало бы приложение, — предложить запомнить слово («Всегда для «magnum»»)
  const [picked, setPicked] = useState(false);
  const [always, setAlways] = useState(false);
  const rule = useMemo(() => {
    if (type === 'transfer' || !picked || !cat || note.trim().length < 3) return undefined;
    if (wordsCategory(data.prefs.catWords, cats, note, kind) === cat) return undefined;
    // новой операции с незнакомым описанием хватит памяти о прошлых: в следующий раз категория встанет сама
    if (!edit && !guess(note)) return undefined;
    return wordToRemember(data, note, kind, cat, edit?.id);
  }, [type, picked, cat, note, data, cats, kind, edit]); // eslint-disable-line react-hooks/exhaustive-deps

  const acc = accounts.find((a) => a.id === accountId);
  const toAcc = accounts.find((a) => a.id === toAccountId);
  /** валюта ввода суммы: по умолчанию — валюта счёта; другая — пересчёт по курсу в валюту счёта */
  const [cur, setCur] = useState(init.orig?.currency ?? acc?.currency ?? data.prefs.mainCurrency);
  const inCur = type === 'transfer' || !acc ? (acc?.currency ?? cur) : cur;
  const foreign = !!acc && inCur !== acc.currency;
  const value = moneyValue(expr);
  const toValue = moneyValue(toExpr);
  const conv = foreign ? convertAmount(value, inCur, acc!.currency, data.prefs) : value;
  const auto = autoRatesOn(data.prefs);
  const crossCur = type === 'transfer' && !!acc && !!toAcc && acc.currency !== toAcc.currency;
  /** «Зачислено»: пока не вписали сами — по курсу; банк зачислил иначе — сумму можно набрать */
  const byRate = crossCur && !toExpr ? r2(convertAmount(value, acc!.currency, toAcc!.currency, data.prefs) ?? 0) : 0;
  const credited = byRate > 0 ? byRate : toValue;
  // выбрали валюту без курса — подгрузить курс (если курсы автоматические)
  useEffect(() => {
    if (foreign && auto && convertAmount(1, inCur, acc!.currency, data.prefs) === null) void refreshRates(true, undefined, [inCur]);
  }, [foreign, inCur, acc, auto, data.prefs]);
  const pickAccount = (id: string) => {
    const next = accounts.find((a) => a.id === id);
    // валюта ввода шла за счётом — идёт и дальше
    if (next && acc && cur === acc.currency) setCur(next.currency);
    setAccountId(id);
    if (type === 'transfer' && id === toAccountId) setToAccountId(accounts.find((a) => a.id !== id)?.id ?? '');
  };
  /** валюты для выбора: счёта, основная, счетов, с курсами, затем остальные */
  const curOptions = useMemo(() => {
    const first = [acc?.currency, data.prefs.mainCurrency, ...accounts.map((a) => a.currency), ...Object.keys(data.prefs.rates)].filter((c): c is string => !!c);
    return [...new Set([...first, ...CURRENCIES.map((c) => c.code)])];
  }, [acc, accounts, data.prefs]);

  // привычные операции: пока ничего не выбрано — одно касание заполняет «За что», категорию, счёт и сумму
  const [filled, setFilled] = useState(false);
  const usual = useMemo(() => (edit || type === 'transfer' ? [] : frequentTx(data, kind, today)), [edit, type, kind, data, today]);
  const showUsual = usual.length > 0 && !filled && !note.trim() && !cat;
  /** сумму подставили — первая цифра с клавиатуры пишет новую, а не дописывает к ней */
  const fresh = useRef(false);
  const applyFrequent = (f: Frequent) => {
    touched.current[kind] = true;
    setFilled(true);
    setNote(f.note ?? '');
    setCatByKind((c) => ({ ...c, [kind]: f.categoryId ?? '' }));
    // сумму уже набрали — она главнее; счёт меняем, только если человек его не выбирал сам
    if (value > 0) return;
    if (accountId === firstAcc) setAccountId(f.accountId);
    setCur(accountId === firstAcc ? f.currency : (acc?.currency ?? f.currency));
    setExpr(exprOf(accountId === firstAcc || f.currency === acc?.currency ? f.amount : undefined));
    fresh.current = true;
  };

  // семейный бюджет: отметка у каждой траты своя; у новой — как у прошлой траты той же категории
  const spaces = useTogether((s) => s.spaces);
  const families = useMemo(() => spacesOf('budget', spaces), [spaces]);
  /** отметку поставили или сняли сами ('' — снята) */
  const [famPick, setFamPick] = useState<string | null>(null);
  const famAuto = useMemo(() => (edit ? edit.family : (preset?.family ?? familyDefault(data, families.map((f) => f.id), cat || undefined))), [edit, preset, data, families, cat]);
  const family = type === 'expense' ? (famPick ?? famAuto ?? '') : '';

  // введённое руками: пока оно не сохранено, окно не закрыть случайно
  const form = JSON.stringify([type, expr, toExpr, accountId, toAccountId, cat, date, time, note, tags, parts, inCur, famPick, always && !!rule]);
  const [firstForm] = useState(form);
  const dirty = form !== firstForm;

  const bal = useMemo(() => balances(data), [data]);
  const sym = curSymbol(inCur);
  const amountMain = foreign ? toMainLoose(value, inCur, data.prefs) : toMainLoose(conv ?? value, acc?.currency ?? inCur, data.prefs);
  const gauge = type === 'expense' ? gaugeOf(data, { type, categoryId: cat || undefined, date, amountMain, editId: edit?.id }) : null;
  const partSum = r2(parts.reduce((a, p) => a + (p.amount || 0), 0));

  // ---------- запись ----------
  const save = () => {
    if (!(value > 0)) {
      hapticWarn();
      toSum('amount');
      return toast(t('Введите сумму'));
    }
    if (!acc) return toast(t('Выберите счёт'));
    if (foreign && conv === null)
      return toast(auto ? t('Нет курса {cur} — нужен интернет, чтобы его получить', { cur: curSymbol(inCur) }) : t('Нет курса {cur} — укажите его: Финансы → Счета → Валюты и курсы', { cur: curSymbol(inCur) }));
    // сумма в валюте счёта (введено в другой — по курсу); части покупки — тем же курсом
    const k = foreign ? conv! / value : 1;
    const v = r2(value * k);
    const orig = foreign && type !== 'transfer' ? { amount: value, currency: inCur } : undefined;
    const split = type === 'transfer' ? [] : parts.map((p) => ({ categoryId: p.cat || undefined, amount: r2(p.amount * k) })).filter((p) => p.amount > 0);
    if (split.length && r2(value - partSum) <= 0) return toast(t('Части больше всей суммы — уменьшите их'));
    const base = { type, amount: v, accountId, date, time: time || undefined, note: note.trim() || undefined, tags, family: family || undefined };
    let patch: Partial<Transaction>;
    if (type === 'transfer') {
      if (!toAcc || toAccountId === accountId) {
        setPg('to');
        return toast(t('Выберите другой счёт зачисления'));
      }
      const tv = crossCur ? credited : v;
      if (!(tv > 0)) {
        toSum('to');
        return toast(t('Введите сумму зачисления'));
      }
      patch = { ...base, toAccountId, toAmount: crossCur ? tv : undefined, categoryId: undefined, orig: undefined };
    } else {
      patch = { ...base, categoryId: cat || undefined, toAccountId: undefined, toAmount: undefined, orig };
    }
    let id = edit?.id;
    const toastBefore = useApp.getState().toast;
    if (always && rule && cat) {
      const word = rule;
      let more = 0;
      const undo = undoable(() => {
        if (edit) updateTransaction(edit.id, patch);
        else id = addTransaction({ ...(patch as TxDraft), subscriptionId: preset?.subscriptionId }, { silent: true })?.id;
        if (id && split.length) splitTransaction(id, split);
        setCategoryWords(cat, kind, [...wordsOf(data.prefs.catWords, cat), word]);
        // такие же операции, которые остались без категории
        const ids = looseFor(financeData()?.transactions ?? [], kind, [word]).filter((x) => x !== id);
        more = ids.length;
        categorize(ids, cat);
      });
      const name = catObj?.name ?? '';
      toast(
        more
          ? t('«{word}» — всегда «{name}». Разложено ещё {n} {ops}', { word, name, n: more, ops: tn(more, 'операция', 'операции', 'операций') })
          : t('«{word}» — всегда «{name}»', { word, name }),
        { label: t('Вернуть'), run: undo },
      );
      hapticSuccess();
      return closeTxSheet();
    }
    if (edit) updateTransaction(edit.id, patch);
    else id = addTransaction({ ...(patch as TxDraft), subscriptionId: preset?.subscriptionId })?.id;
    const made = id && split.length ? splitTransaction(id, split) : null;
    if (edit) {
      if (dirty) editedToast(edit, made?.map((x) => x.id));
    } else if (made) {
      toast(t('Покупка разделена на {n} {parts}', { n: made.length + 1, parts: tn(made.length + 1, 'часть', 'части', 'частей') }));
    } else if (id && useApp.getState().toast === toastBefore) {
      // свой тост, только если запись не предупредила о бюджете
      const added = id;
      toast(t('Записано: {amount}', { amount: fmtMoney(v, acc.currency) }), { label: t('Вернуть'), run: () => deleteTransaction(added, false) });
    }
    hapticSuccess();
    closeTxSheet();
  };

  // ---------- поле и док ----------
  const dockBtn = (id: string) => board.current?.closest('.sh-panel')?.querySelector<HTMLElement>(`.kt-dock-btn[data-id="${id}"]`) ?? null;
  /** курсор был в «За что» — убрать клавиатуру (телефон) или просто выйти из поля (компьютер) */
  const leaveNote = (id: string) => {
    const el = noteRef.current;
    if (!el || document.activeElement !== el) return;
    const panel = board.current?.closest('.sh-panel') ?? null;
    if (desk()) {
      el.blur();
      dockBtn(id)?.focus({ preventScroll: true });
    } else releaseKeyboard(panel, dockBtn(id));
  };
  function toSum(to: 'amount' | 'to' = target) {
    clearTimeout(backTimer.current);
    leaveNote('sum');
    setTarget(to);
    setPg('sum');
  }
  const pick = (id: string) => {
    clearTimeout(backTimer.current);
    if (id === 'note') {
      // повторное касание — назад к сумме; на компьютере поле не меняется: печатают на своей клавиатуре
      if (pg === 'kb') return toSum();
      focusKeyboard(noteRef.current);
      if (!desk()) setPg('kb');
      return;
    }
    if (id === pg && id !== 'sum') return toSum();
    if (id === 'sum') return toSum('amount');
    leaveNote(id);
    setPg(id as Page);
  };
  const back = () => toSum();
  // клавиатуру спрятали, а курсор остался в «За что» (Android «Назад», iPhone «скрыть»): поле под доком
  // пустело бы — возвращаемся к сумме. Только если клавиатура в этот раз была на экране (внешняя клавиатура не выкидывает)
  const kbSeen = useRef(false);
  useEffect(() => {
    kbSeen.current = false;
    if (pg !== 'kb') return;
    return subscribeKb(() => {
      const s = kbState();
      if (s.open) kbSeen.current = true;
      else if (kbSeen.current && !s.expect) {
        kbSeen.current = false;
        noteRef.current?.blur();
        setPg('sum');
      }
    });
  }, [pg]);
  const backSoon = () => {
    clearTimeout(backTimer.current);
    backTimer.current = window.setTimeout(() => toSum(), BACK_MS);
  };

  const changeType = (v: TxType) => {
    setType(v);
    // у перевода нет категорий, у расхода — «куда»
    if (pg === 'cat' || pg === 'to') setPg('sum');
    if (v !== 'transfer') setTarget('amount');
    if (v === 'transfer' && toAccountId === accountId) setToAccountId(accounts.find((a) => a.id !== accountId)?.id ?? '');
  };

  const key = (k: string) => {
    if (target === 'to' && crossCur) return setToExpr((s) => moneyKey(s, k).expr);
    const anew = fresh.current && /^[\d,]/.test(k);
    fresh.current = false;
    setExpr((s) => moneyKey(anew ? '' : s, k).expr);
  };

  // компьютер: цифры и действия с клавиатуры, Enter — записать (пока окно сверху и курсор не в поле ввода)
  const live = useRef({ key, save });
  useLayoutEffect(() => {
    live.current = { key, save };
  });
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const root = board.current?.closest('.sh-root');
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !root || topLayer()?.el !== root) return;
      const a = document.activeElement;
      if (isTextField(a)) return;
      if (e.key === 'Enter') {
        // Enter на кнопке дока, плитке, пункте — нажимает её; на клавише блока и в окне — записать
        if (a instanceof HTMLElement && a.matches('button:not(.kt-kp-k), [role="radio"], a') && root.contains(a)) return;
        e.preventDefault();
        live.current.save();
        return;
      }
      const k = keyOf(e.key);
      if (!k || k === ':') return;
      e.preventDefault();
      live.current.key(k);
    };
    // Escape на странице поля (категория, счёт, дата) возвращает к сумме сам FieldArea — шагом назад окна (useBack)
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, []);

  // ---------- табло: крупные цифры уменьшаются, пока строка не поместится ----------
  const shown = exprShown(expr) || '0';
  // итог выражения — своей строкой под ним: цифры выражения не мельчают из-за «= …»
  const em = sym;
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    for (const s of SIZES) {
      el.style.setProperty('--fn-sum', `${s}px`);
      if (el.scrollWidth <= el.clientWidth + 1) break;
    }
  }, [shown, em]);

  const caretOn = pg === 'sum';
  const curPick = type !== 'transfer' && !!acc;
  const openCur = (at: HTMLElement | null) => curPick && setCurAt(at);

  // строка под суммой: шкала бюджета, иначе остаток на счёте
  const info = (() => {
    if (gauge) {
      const name = gauge.categoryId ? (catObj?.name ?? '') : t('Бюджет');
      const main = data.prefs.mainCurrency;
      return {
        left: (
          <>
            <b>{name}</b> · {monthWord(date, monthDayOf(data))}
          </>
        ),
        right:
          gauge.left >= 0
            ? rich(t('останется {left} из {limit}'), { left: fmtNum(gauge.left), limit: fmtMoney(gauge.limit, main) })
            : rich(t('сверх плана {over} из {limit}'), { over: fmtNum(-gauge.left), limit: fmtMoney(gauge.limit, main) }),
        over: gauge.left < 0,
      };
    }
    if (!acc) return null;
    const next = { type, amount: r2(conv ?? 0), accountId, toAccountId, toAmount: crossCur ? credited : undefined };
    const after = balanceAfter(bal.get(acc.id) ?? 0, acc.id, next, edit);
    return {
      left:
        type === 'transfer' ? (
          <>
            <b>{acc.name}</b> → <b>{toAcc?.name ?? '—'}</b>
          </>
        ) : (
          <b>{acc.name}</b>
        ),
      right: rich(type === 'income' ? t('станет {sum}') : t('останется {sum}'), { sum: fmtMoney(after, acc.currency) }),
      over: after < 0,
    };
  })();

  // ---------- док ----------
  const dateValue = date === addDaysYmd(today, -1) ? t('Вчера') : dockDate(date, today);
  const items: DockItem[] = [
    {
      id: 'sum',
      icon: <span className="fn-txi-dk-cur">{sym}</span>,
      label: t('Сумма@@dock'),
      set: value > 0,
      aria: `${t('Сумма')}: ${value > 0 ? fmtMoney(value, inCur) : t('не задана')}`,
    },
    type === 'transfer'
      ? { id: 'acc', icon: <CreditCard />, label: t('Откуда@@transfer'), value: acc?.name, set: !!acc, aria: `${t('Со счёта')}: ${acc?.name ?? ''}` }
      : {
          id: 'cat',
          icon: catObj ? <span className="fn-txi-dk-emo">{catObj.emoji}</span> : <SquaresFour />,
          label: t('Категория@@dock'),
          value: catObj?.name,
          set: !!catObj,
          aria: `${t('Категория')}: ${catObj?.name ?? t('Без категории')}`,
        },
    type === 'transfer'
      ? { id: 'to', icon: <CreditCard weight="fill" />, label: t('Куда@@transfer'), value: toAcc?.name, set: !!toAcc, aria: `${t('На счёт')}: ${toAcc?.name ?? ''}` }
      : { id: 'acc', icon: <CreditCard />, label: t('Счёт@@dock'), value: acc?.name, set: !!acc, aria: `${t('Счёт')}: ${acc?.name ?? ''}` },
    { id: 'date', icon: <CalendarBlank />, label: t('Дата@@dock'), value: dateValue, set: true, aria: `${t('Дата')}: ${dateValue}` },
    { id: 'note', icon: <TextAlignLeft />, label: t('За что@@dock'), value: note.trim() || undefined, set: !!note.trim(), aria: `${t('За что')}: ${note.trim() || t('нет')}` },
  ];
  const active = pg === 'kb' ? 'note' : pg;

  // ---------- страницы поля ----------
  const month = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of data.transactions) m.set(x.date, (m.get(x.date) ?? 0) + 1);
    return m;
  }, [data.transactions]);
  const accTiles = (exclude?: string) =>
    accounts
      .filter((a) => a.id !== exclude)
      // остаток не пишем: в плитке 2 колонки он съедал название («На… 91 тыс. ₸»); остаток выбранного счёта — на табло
      .map((a) => ({ id: a.id, label: a.name, color: a.color, icon: <span className="fn-txi-emo">{a.emoji}</span> }));
  const newCategory = async () => {
    primeKeyboard();
    const name = (await askText(type === 'income' ? t('Новая категория дохода') : t('Новая категория расхода'), { placeholder: t('Название') }))?.trim();
    if (!name) return;
    const id = uid();
    saveCategory({ id, name, emoji: '📦', color: COLORS[Math.floor(Math.random() * COLORS.length)], kind });
    touched.current[kind] = true;
    setPicked(true);
    setCatByKind((c) => ({ ...c, [kind]: id }));
    toSum();
  };

  const sumText = fmtMoney(value, inCur);
  const saveLabel = value > 0 ? (edit ? t('Сохранить {amount}', { amount: sumText }) : t('Записать {amount}', { amount: sumText })) : edit ? t('Сохранить') : t('Записать');
  const pages: Record<string, ReactNode> = {
    sum: (
      <div className="fn-txi-pad">
        <Keypad layout="money" onKey={key} />
        <Button kind="primary" size="l" wide disabled={!(value > 0)} onClick={save}>
          {saveLabel}
        </Button>
      </div>
    ),
    ...(type === 'transfer'
      ? {
          acc: <Tiles label={t('Со счёта')} items={accTiles()} value={accountId} onChange={(id) => (pickAccount(id), toSum())} />,
          to: <Tiles label={t('На счёт')} items={accTiles(accountId)} value={toAccountId} onChange={(id) => (setToAccountId(id), toSum())} />,
        }
      : {
          cat: (
            <Tiles
              label={t('Категория')}
              items={[
                // без «потрачено за месяц»: сумма в плитке съедала название; сколько осталось — на шкале табло
                ...cats.map((c) => ({ id: c.id, label: c.name, color: c.color, icon: <span className="fn-txi-emo">{c.emoji}</span> })),
                { id: '', label: t('Без категории'), icon: <span className="fn-txi-emo">{type === 'income' ? '💰' : '📦'}</span> },
              ]}
              value={cat}
              onChange={(id) => {
                touched.current[kind] = true;
                setPicked(id !== (edit?.categoryId ?? ''));
                setCatByKind((c) => ({ ...c, [kind]: id }));
                toSum();
              }}
              onAdd={() => void newCategory()}
              addLabel={t('Новая категория')}
            />
          ),
          acc: <Tiles label={t('Счёт')} items={accTiles()} value={accountId} onChange={(id) => (pickAccount(id), toSum())} />,
        }),
    date: (
      <div className="fn-txi-date">
        <DateGrid
          value={date}
          today={today}
          label={t('Дата')}
          load={(d) => month.get(d) ?? 0}
          onChange={(d) => {
            // дата у операции обязательна: повторное касание выбранного дня ничего не снимает
            if (d) setDate(d);
            backSoon();
          }}
        />
      </div>
    ),
  };

  const label = edit ? t('Операция') : t('Новая операция');
  const removeIt = () => {
    if (!edit) return;
    removeTx(edit);
    closeTxSheet();
  };
  const sug1 = !!sug[kind] && cat === sug[kind];
  // подсказка появилась, пока пишут «За что»: на низком экране с клавиатурой она могла уйти под док — докрутить к ней
  const sugRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sugRef.current;
    const body = el?.closest('.sh-body');
    if (!sug1 || !el || !body || document.activeElement !== noteRef.current) return;
    // только прокрутка тела окна: scrollIntoView на iPhone с клавиатурой двигал бы и страницу
    const d = el.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom;
    if (d > 0) body.scrollTop += d + 4;
  }, [sug1]);

  return (
    <Sheet
      label={label}
      head={
        <Segmented
          label={t('Тип операции')}
          value={type}
          onChange={changeType}
          options={[
            { value: 'expense', label: t('Расход') },
            { value: 'income', label: t('Доход') },
            { value: 'transfer', label: t('Перевод') },
          ]}
        />
      }
      trail={
        <button ref={moreRef} type="button" className="icon-btn fn-txi-more" aria-label={t('Ещё')} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(true)}>
          <DotsThree size={24} weight="bold" />
        </button>
      }
      className="fn-txi"
      rootClassName="fn-txi-root"
      width={432}
      dirty={dirty}
      onSave={save}
      onClose={closeTxSheet}
      foot={
        <div className="fn-txi-foot">
          <div className="fn-txi-dock">
            <Dock label={t('Операция')} items={items} active={active} onPick={pick} />
          </div>
          <FieldArea page={pg} pages={pages} onBack={pg === 'sum' ? undefined : back} />
        </div>
      }
    >
      <div ref={board} className={`fn-txi-board is-${type}`}>
        <div ref={row} className="fn-txi-row">
          <button
            type="button"
            className={'fn-txi-sum' + (value > 0 ? '' : ' is-zero')}
            onClick={() => toSum('amount')}
            aria-label={`${t('Сумма')}: ${value > 0 ? fmtMoney(value, inCur) : '0'}`}
          >
            <span className="fn-txi-num">{shown}</span>
            {caretOn && target === 'amount' && <i className="fn-txi-caret" aria-hidden="true" />}
          </button>
          <button
            ref={curRef}
            type="button"
            className={'fn-txi-cur' + (foreign ? ' is-foreign' : '') + (curPick ? ' is-pick' : '')}
            onClick={() => openCur(curRef.current)}
            disabled={!curPick}
            aria-label={curPick ? `${t('Валюта суммы')}: ${inCur}` : undefined}
            tabIndex={curPick ? 0 : -1}
          >
            {em}
          </button>
        </div>
        {hasOp(expr) && (
          <p className="fn-txi-eq" aria-live="polite">
            = {fmtMoney(value, inCur)}
          </p>
        )}
        {crossCur && (
          <button type="button" className={'fn-txi-to' + (target === 'to' ? ' is-on' : '')} onClick={() => toSum('to')}>
            <span className="fn-txi-to-l">{t('Зачислено')}</span>
            <span className="fn-txi-to-v">
              {byRate > 0 ? `≈ ${exprShown(exprOf(byRate))}` : exprShown(toExpr) || '0'}
              {caretOn && target === 'to' && <i className="fn-txi-caret" aria-hidden="true" />}
            </span>
            <span className="fn-txi-to-c">{hasOp(toExpr) ? `= ${fmtNum(toValue)} ` : ''}{curSymbol(toAcc!.currency)}</span>
          </button>
        )}
        {foreign && (
          <p className={'fn-txi-conv' + (conv === null ? ' is-bad' : '')}>
            {conv === null
              ? auto
                ? t('Нет курса {from} → {to} — получаю…', { from: curSymbol(inCur), to: curSymbol(acc!.currency) })
                : t('Нет курса {from} → {to} — укажите его: Финансы → Счета → Валюты и курсы', { from: curSymbol(inCur), to: curSymbol(acc!.currency) })
              : `${type === 'income' ? '+' : '−'}${fmtMoney(r2(conv), acc!.currency)} ${type === 'income' ? t('на счёт «{name}»', { name: acc!.name }) : t('со счёта «{name}»', { name: acc!.name })} · ${rateText(inCur, acc!.currency, data.prefs)}`}
          </p>
        )}
        <input
          ref={noteRef}
          className="fn-txi-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t('За что? Например, обед с коллегами')}
          aria-label={t('За что')}
          enterKeyHint="done"
          onFocus={() => !desk() && pg !== 'kb' && setPg('kb')}
          // ушли из поля (касание по табло, меню): клавиатура уходит — под доком снова калькулятор
          onBlur={() => !desk() && pg === 'kb' && setPg('sum')}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            // на телефоне Enter сначала возвращает к сумме, если её ещё нет
            if (!(value > 0)) toSum('amount');
            else save();
          }}
        />
        {showUsual && (
          <div className="fn-txi-freq">
            <ChipRow label={type === 'income' ? t('Привычные доходы') : t('Привычные траты')}>
              {usual.map((f) => (
                <Chip key={f.key} icon={<span aria-hidden="true">{f.emoji}</span>} onClick={() => applyFrequent(f)}>
                  {f.title.length > 22 ? f.title.slice(0, 21).trimEnd() + '…' : f.title} {!(value > 0) && <b>{fmtMoney(f.amount, f.currency)}</b>}
                </Chip>
              ))}
            </ChipRow>
          </div>
        )}
        {(rule || time || tags.length > 0 || (type === 'expense' && families.length > 0)) && (
          <div className="fn-txi-meta">
            {rule && (
              <button type="button" className={'fn-txi-tag' + (always ? ' is-fam' : '')} aria-pressed={always} onClick={() => (hapticSelection(), setAlways(!always))}>
                {always ? <Check size={15} weight="bold" /> : <Sparkle size={15} weight="fill" />} {t('Всегда для «{word}»', { word: rule })}
              </button>
            )}
            {type === 'expense' &&
              families.map((f) => (
                <button key={f.id} type="button" className={'fn-txi-tag' + (family === f.id ? ' is-fam' : '')} aria-pressed={family === f.id} onClick={() => (hapticSelection(), setFamPick(family === f.id ? '' : f.id))}>
                  {family === f.id ? <Check size={15} weight="bold" /> : <UsersThree size={16} />} {families.length > 1 ? budgetName(f) : t('В семейный бюджет')}
                </button>
              ))}
            {time && (
              <button type="button" className="fn-txi-tag" onClick={() => setTimeOpen(true)}>
                <Clock size={15} weight="bold" /> {time}
              </button>
            )}
            {tags.map((g) => (
              <button key={g} type="button" className="fn-txi-tag" onClick={() => void editTags()}>
                #{g}
              </button>
            ))}
          </div>
        )}
        {sug1 && (
          <div ref={sugRef} className="fn-txi-sug" role="status">
            <Sparkle size={15} weight="fill" aria-hidden="true" />
            <span className="fn-txi-sug-t">{sugBy === 'past' ? t('По прошлым операциям: {cat}', { cat: catObj?.name ?? '' }) : t('Подходит по описанию: {cat}', { cat: catObj?.name ?? '' })}</span>
            <button
              type="button"
              className="fn-txi-sug-x"
              aria-label={t('Убрать')}
              onClick={() => {
                touched.current[kind] = true;
                setSug((s) => ({ ...s, [kind]: '' }));
                setCatByKind((c) => ({ ...c, [kind]: '' }));
              }}
            >
              <X size={16} weight="bold" />
            </button>
          </div>
        )}
        <div className="fn-txi-info">
          {info && (
            <p className="fn-txi-cap">
              <span className="fn-txi-cap-l">{info.left}</span>
              <span className={'fn-txi-cap-r' + (info.over ? ' is-over' : '')}>{info.right}</span>
            </p>
          )}
          <div
            className={'fn-txi-scale' + (gauge ? '' : ' is-off')}
            style={gauge ? ({ '--p1': gauge.p1, '--p2': gauge.p2 } as CSSProperties) : undefined}
            aria-hidden="true"
          >
            <i className="fn-txi-sc-a" />
            <i className="fn-txi-sc-b" />
            <i className="fn-txi-sc-c" />
          </div>
        </div>
      </div>

      {menu && (
        <Menu anchor={moreRef} align="end" label={t('Ещё')} title={label} onClose={() => setMenu(false)}>
          <MenuItem icon={<Clock />} hint={time || undefined} onClick={() => setTimeOpen(true)}>
            {t('Время')}
          </MenuItem>
          <MenuItem icon={<Hash />} hint={tags.length ? tags.map((g) => '#' + g).join(' ') : undefined} onClick={() => void editTags()}>
            {t('Теги')}
          </MenuItem>
          {curPick && (
            <MenuItem icon={<CurrencyCircleDollar />} hint={inCur} onClick={() => openCur(moreRef.current)}>
              {t('Валюта суммы')}
            </MenuItem>
          )}
          {type !== 'transfer' &&
            (group.length > 1 ? (
              <MenuItem
                icon={<ArrowsIn />}
                onClick={() => {
                  const n = mergeSplit(edit!.id);
                  closeTxSheet();
                  if (n) toast(t('Части собраны в одну операцию'));
                }}
              >
                {t('Собрать в одну')}
              </MenuItem>
            ) : (
              <MenuItem icon={<Scissors />} hint={parts.length ? String(parts.length + 1) : undefined} onClick={() => setSplitOpen(true)}>
                {t('Разделить по категориям')}
              </MenuItem>
            ))}
          {edit && (
            <>
              <MenuSep />
              <MenuItem
                icon={<CopySimple />}
                onClick={() => {
                  closeTxSheet();
                  duplicateTx(edit);
                }}
              >
                {t('Дублировать')}
              </MenuItem>
              <MenuItem icon={<Trash />} danger onClick={removeIt}>
                {t('Удалить')}
              </MenuItem>
            </>
          )}
        </Menu>
      )}
      {curAt && (
        <Menu anchor={curAt} align="end" label={t('Валюта суммы')} title={t('Валюта суммы')} onClose={() => setCurAt(null)}>
          {curOptions.map((c) => (
            <MenuItem key={c} checked={c === inCur} hint={c === acc?.currency ? t('валюта счёта') : undefined} onClick={() => setCur(c)}>
              {curSymbol(c)} {c}
            </MenuItem>
          ))}
        </Menu>
      )}
      {timeOpen && <TimeSheet value={time} onChange={setTime} onClose={() => setTimeOpen(false)} />}
      {splitOpen && <SplitSheet cats={cats} main={catObj?.name ?? t('Без категории')} total={value} cur={inCur} parts={parts} onChange={setParts} onClose={() => setSplitOpen(false)} />}
    </Sheet>
  );

  async function editTags() {
    primeKeyboard();
    const s = await askText(t('Теги'), { value: tags.join(', '), placeholder: t('через запятую') });
    if (s === null) return;
    setTags([...new Set(s.split(/[,#]/).map((g) => g.trim()).filter(Boolean))]);
  }
}
