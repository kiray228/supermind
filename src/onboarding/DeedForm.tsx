/** Второй экран знакомства: первое настоящее дело. У каждого выбора своя короткая форма с готовыми примерами */
import { useEffect, useImperativeHandle, useMemo, useState, type ReactNode, type Ref } from 'react';
import { useFinance, ensureFinance } from '../finance/store';
import { CURRENCIES, curSymbol, parseMoneyInput } from '../finance/model';
import { AmountInput } from '../finance/ui/common';
import { HABIT_LIBRARY, type HabitPreset } from '../habits/library';
import { t } from '../i18n/index';
import { parseTask } from '../tasks/parse';
import { whenLabel } from '../tasks/model';
import { Chip } from '../ui/kit/Chip';
import { ChoiceSheet } from '../ui/kit/Choice';
import { Field } from '../ui/kit/Field';
import { branchesOf, sameWhen, whenChoices, whenFromText, type When } from './deed';
import type { Interest } from './picks';
import { saveExpense, saveGoal, saveHabit, saveMap, saveNote, saveTask, type Deed } from './saveDeed';

export interface DeedHandle {
  save(): Promise<Deed | null>;
}

interface FormProps {
  ref: Ref<DeedHandle>;
  /** всё ли заполнено — включить главную кнопку */
  onReady: (ok: boolean) => void;
  /** Enter в последнем поле */
  onEnter: () => void;
}

export const DEED_TITLE: Record<Interest, string> = {
  tasks: t('Что нужно сделать?'),
  finance: t('Сколько потратили сегодня?'),
  habits: t('Какую привычку заведём?'),
  goals: t('К какой цели идём?'),
  home: t('О чём будет карта?'),
  notes: t('О чём думаете сейчас?'),
};

/** На компьютере курсор сразу в поле; на телефоне клавиатура закрыла бы примеры */
const autoFocus = () => window.matchMedia('(pointer: fine)').matches;

/** Сообщить низу экрана о готовности и отдать ему сохранение */
function useForm({ ref, onReady }: FormProps, ok: boolean, save: () => Promise<Deed | null>) {
  useImperativeHandle(ref, () => ({ save }));
  useEffect(() => onReady(ok), [ok, onReady]);
}
const enter = (fn: () => void) => (e: { key: string; nativeEvent: { isComposing: boolean }; preventDefault(): void }) => {
  if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
  e.preventDefault();
  fn();
};

function Group({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="ob-group">
      {label && <span className="kt-field-label">{label}</span>}
      <div className="ob-chips" role="group" aria-label={label ?? t('Примеры')}>
        {children}
      </div>
    </div>
  );
}

const NODATE: When = {};
/** Когда напомнить: готовые варианты, день из текста и «без» */
function WhenChips({ label, value, extra, none, onChange }: { label: string; value: When; extra?: When; none: string; onChange: (w: When) => void }) {
  const [ready] = useState(() => whenChoices(new Date()));
  const list = extra && !ready.some((w) => sameWhen(w, extra)) ? [extra, ...ready] : ready;
  return (
    <Group label={label}>
      {list.map((w) => (
        <Chip key={`${w.date} ${w.time}`} selected={sameWhen(value, w)} onClick={() => onChange(w)}>
          {whenLabel(w) || w.time}
        </Chip>
      ))}
      <Chip selected={sameWhen(value, NODATE)} onClick={() => onChange(NODATE)}>
        {none}
      </Chip>
    </Group>
  );
}
const lastChoice = () => whenChoices(new Date()).at(-1)!;

const TASKS = [t('Позвонить маме'), t('Оплатить интернет'), t('Записаться к врачу'), t('Купить продукты')];
function TaskForm(p: FormProps) {
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<When | null>(null);
  const parsed = useMemo(() => parseTask(text), [text]);
  // день словами («завтра в 15») действует, пока его не выбрали кнопкой
  const said = whenFromText(parsed);
  const when = picked ?? said ?? lastChoice();
  useForm(p, !!parsed.title.trim(), () => saveTask(parsed, when));
  return (
    <>
      <Field value={text} aria-label={DEED_TITLE.tasks} placeholder={t('Например, позвонить маме')} maxLength={300} enterKeyHint="done" autoFocus={autoFocus()} onChange={setText} onKeyDown={enter(p.onEnter)} />
      <Group>
        {TASKS.map((x) => (
          <Chip key={x} selected={text === x} onClick={() => setText(x)}>
            {x}
          </Chip>
        ))}
      </Group>
      <WhenChips label={t('Когда напомнить?')} value={when} extra={said} none={t('Без даты')} onChange={setPicked} />
    </>
  );
}

/** Самые частые траты: полный список — в «Финансах» */
const CATS = ['c-food', 'c-cafe', 'c-transport', 'c-home', 'c-health', 'c-other'];
function ExpenseForm(p: FormProps) {
  const data = useFinance((s) => s.data);
  const [sum, setSum] = useState('');
  const [cat, setCat] = useState(CATS[0]);
  const [own, setOwn] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  useEffect(() => void ensureFinance().catch(() => undefined), []);
  const cur = own ?? data?.prefs.mainCurrency;
  const amount = parseMoneyInput(sum);
  const cats = CATS.map((id) => data?.categories.find((c) => c.id === id)).filter((c) => !!c);
  // операции уже есть — валюта счёта известна, здесь её не меняем
  const fixed = !!data?.transactions.length;
  useForm(p, amount > 0 && !!cur, () => saveExpense(amount, cats.some((c) => c.id === cat) ? cat : undefined, cur!));
  return (
    <>
      <div className="ob-sum">
        <AmountInput className="ob-amount" aria-label={DEED_TITLE.finance} value={sum} onChange={setSum} autoFocus={autoFocus()} onEnter={p.onEnter} />
        {cur && (
          <button type="button" className="ob-cur" disabled={fixed} onClick={() => setAsking(true)} aria-label={t('Валюта')}>
            {curSymbol(cur)}
          </button>
        )}
      </div>
      <Group label={t('На что?')}>
        {cats.map((c) => (
          <Chip key={c.id} selected={cat === c.id} onClick={() => setCat(c.id)} icon={<span aria-hidden="true">{c.emoji}</span>}>
            {c.name}
          </Chip>
        ))}
      </Group>
      {asking && (
        <ChoiceSheet
          title={t('Валюта')}
          value={cur}
          options={CURRENCIES.map((c) => ({ value: c.code, label: `${c.symbol} ${c.code}`, hint: c.name }))}
          pick={(v) => {
            setOwn(v);
            setAsking(false);
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}

// библиотека может быть переведена — ищем и по русскому названию, и по переводу; все эти привычки — на каждый день
const HABITS = ['Пить воду', 'Зарядка', 'Чтение', 'Прогулка', 'Лечь спать до 23:00', 'Медитация']
  .map((n) => HABIT_LIBRARY.find((x) => x.name === n || x.name === t(n)))
  .filter((x): x is HabitPreset => !!x && !x.freq);
const HOURS = ['08:00', '13:00', '21:00'];
function HabitForm(p: FormProps) {
  const [preset, setPreset] = useState<HabitPreset | null>(null);
  const [name, setName] = useState('');
  /** undefined — как в библиотеке, null — не напоминать */
  const [hour, setHour] = useState<string | null | undefined>(undefined);
  const usual = preset?.time ?? '10:00';
  const time = hour === undefined ? usual : hour;
  const hours = [...new Set([...HOURS, usual])].sort();
  const ok = !!preset || !!name.trim();
  useForm(p, ok, () => saveHabit(preset, name, time ?? undefined));
  return (
    <>
      <div className="ob-habits" role="radiogroup" aria-label={DEED_TITLE.habits}>
        {HABITS.map((x) => (
          <button
            key={x.name}
            type="button"
            role="radio"
            aria-checked={preset === x}
            className={`ob-habit${preset === x ? ' is-on' : ''}`}
            onClick={() => {
              setPreset(preset === x ? null : x);
              setName('');
              setHour(undefined);
            }}
          >
            <span aria-hidden="true">{x.icon}</span>
            <b>{x.name}</b>
          </button>
        ))}
      </div>
      <Field
        value={name}
        aria-label={t('Своя привычка')}
        placeholder={t('Или напишите свою')}
        maxLength={80}
        enterKeyHint="done"
        onChange={(v) => {
          setName(v);
          if (v) setPreset(null);
        }}
        onKeyDown={enter(p.onEnter)}
      />
      <Group label={t('Когда напомнить?')}>
        {hours.map((h) => (
          <Chip key={h} selected={time === h} onClick={() => setHour(h)}>
            {h}
          </Chip>
        ))}
        <Chip selected={time === null} onClick={() => setHour(null)}>
          {t('Не напоминать')}
        </Chip>
      </Group>
    </>
  );
}

const GOALS: [string, string][] = [
  [t('Выучить английский'), t('Позаниматься 15 минут')],
  [t('Пробежать 5 км'), t('Выйти на пробежку на 10 минут')],
  [t('Накопить на отпуск'), t('Посчитать, сколько нужно')],
];
function GoalForm(p: FormProps) {
  const [title, setTitle] = useState('');
  const [step, setStep] = useState('');
  const [when, setWhen] = useState<When>(lastChoice);
  useForm(p, !!title.trim(), () => saveGoal(title, step, when));
  return (
    <>
      <Field value={title} aria-label={DEED_TITLE.goals} placeholder={t('Например, выучить английский')} maxLength={200} enterKeyHint="next" autoFocus={autoFocus()} onChange={setTitle} />
      <Group>
        {GOALS.map(([g, s]) => (
          <Chip
            key={g}
            selected={title === g}
            onClick={() => {
              setTitle(g);
              setStep(s);
            }}
          >
            {g}
          </Chip>
        ))}
      </Group>
      <Field label={t('Первый маленький шаг')} value={step} placeholder={t('Что можно сделать за 15 минут?')} maxLength={200} enterKeyHint="done" onChange={setStep} onKeyDown={enter(p.onEnter)} />
      {!!step.trim() && <WhenChips label={t('Когда напомнить?')} value={when} none={t('Не напоминать')} onChange={setWhen} />}
    </>
  );
}

const MAPS: [string, string][] = [
  [t('Отпуск'), t('Билеты · Жильё · Что взять · Бюджет')],
  [t('Мой проект'), t('Цель · Этапы · Люди · Риски')],
  [t('День рождения'), t('Гости · Место · Меню · Подарки')],
  [t('Ремонт'), t('Комнаты · Материалы · Мастера · Бюджет')],
];
/** цвета веток — как у темы новой карты */
const BRANCH_COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e'];
function MapForm(p: FormProps) {
  const [title, setTitle] = useState('');
  const [branches, setBranches] = useState(['', '', '', '']);
  useForm(p, !!title.trim(), () => saveMap(title, branches));
  return (
    <>
      <Field value={title} aria-label={DEED_TITLE.home} placeholder={t('Например, отпуск')} maxLength={80} enterKeyHint="next" autoFocus={autoFocus()} onChange={setTitle} />
      <Group>
        {MAPS.map(([m, list]) => (
          <Chip
            key={m}
            selected={title === m}
            onClick={() => {
              setTitle(m);
              setBranches([0, 1, 2, 3].map((i) => branchesOf(list)[i] ?? ''));
            }}
          >
            {m}
          </Chip>
        ))}
      </Group>
      <div className="ob-group">
        <span className="kt-field-label">{t('Ветки — главные части темы')}</span>
        <div className="ob-branches">
          {branches.map((b, i) => (
            <label key={i} className="ob-branch" style={{ borderColor: BRANCH_COLORS[i] }}>
              <input
                value={b}
                maxLength={80}
                placeholder={t('Ветка {n}', { n: i + 1 })}
                aria-label={t('Ветка {n}', { n: i + 1 })}
                enterKeyHint={i === 3 ? 'done' : 'next'}
                onChange={(e) => setBranches(branches.map((x, k) => (k === i ? e.target.value : x)))}
                onKeyDown={i === 3 ? enter(p.onEnter) : undefined}
              />
            </label>
          ))}
        </div>
      </div>
    </>
  );
}

const NOTES: [string, string][] = [
  [t('Список покупок'), t('Список покупок\n- молоко\n- хлеб\n- фрукты')],
  [t('Идея на выходные'), t('Идея на выходные\n')],
  [t('Что порадовало сегодня'), t('Что порадовало сегодня\n')],
];
function NoteForm(p: FormProps) {
  const [text, setText] = useState('');
  useForm(p, !!text.trim(), () => saveNote(text));
  return (
    <>
      <Field multiline value={text} aria-label={DEED_TITLE.notes} placeholder={t('Идея, список покупок, мысль перед сном…')} hint={t('Первая строка станет названием, строки с «- » — списком с галочками')} autoFocus={autoFocus()} onChange={setText} />
      <Group>
        {NOTES.map(([name, full]) => (
          <Chip key={name} selected={text === full} onClick={() => setText(full)}>
            {name}
          </Chip>
        ))}
      </Group>
    </>
  );
}

const FORMS: Record<Interest, (p: FormProps) => ReactNode> = { tasks: TaskForm, finance: ExpenseForm, habits: HabitForm, goals: GoalForm, home: MapForm, notes: NoteForm };

export function DeedForm({ id, ...p }: FormProps & { id: Interest }) {
  const Form = FORMS[id];
  return <Form {...p} />;
}
