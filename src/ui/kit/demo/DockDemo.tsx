/**
 * Песочница инструмента (только DEV, /?qa&kitdemo#dock): новая задача целиком — поле текста, строка шага из чипов,
 * док, поле со страницами (Дата и Время — настоящие страницы, если они уже есть), квитанция после отправки.
 * Открывается касанием «Новая задача» (курсор ставится прямо в касании) или сам при #dock. Состояние — в [data-kd].
 */
import { Component, Suspense, lazy, useEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CalendarBlank, Clock, DotsThree, Flag, Hash, Plus, Tray } from '@phosphor-icons/react';
import { t, tn } from '../../../i18n/index';
import { fmtDate } from '../../../i18n/dates';
import { primeKeyboard } from '../../keyboard';
import { hapticSelection, hapticSuccess } from '../../haptics';
import { clearDate, clearTime, draftOf, quickDates, setDate, setTime, whenCtx, whenSummary, type WhenCtx, type WhenDraft } from '../../../tasks/when';
import { Chip, ChipRow } from '../Chip';
import { Tiles } from '../Tiles';
import { DatePresets } from '../date/DatePresets';
import { addDays, type Ymd } from '../date/grid';
import { dockDate } from '../date/label';
import { Dock, type DockItem } from '../dock/Dock';
import { FieldArea } from '../dock/FieldArea';
import { Instrument } from '../dock/Instrument';
import { Receipt } from '../dock/Receipt';
import { focusKeyboard } from '../dock/kbMemory';
import './dockDemo.css';

/* ---------- страницы времени и даты из соседних частей: файла может ещё не быть ---------- */
interface PageProps {
  draft: WhenDraft;
  ctx: WhenCtx;
  onChange(d: WhenDraft): void;
}
type Busy = { start: number; end: number; title: string; color?: string };
type AnyPage = ComponentType<PageProps & { busy: Busy[]; load?: (d: Ymd) => number }>;
type PageMod = Record<string, AnyPage | undefined>;
const NoPage: AnyPage = () => null;
const PAGES = import.meta.glob<PageMod>(['../../../tasks/ui/when/DatePage.tsx', '../../../tasks/ui/when/TimePage.tsx']);
function page(name: 'DatePage' | 'TimePage') {
  const load = PAGES[`../../../tasks/ui/when/${name}.tsx`];
  return load ? lazy(async () => ({ default: (await load())[name] ?? NoPage })) : null;
}
const DatePageLazy = page('DatePage');
const TimePageLazy = page('TimePage');

/** Соседняя страница упала (её ещё делают) — вместо неё заглушка, песочница живёт */
class PageGuard extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

const LISTS = [
  { id: 'in', label: 'Входящие', count: 4, color: '#8a909d' },
  { id: 'work', label: 'Работа', count: 12, color: '#f08a24' },
  { id: 'qadam', label: 'Qadam', count: 23, color: '#8e5cf0' },
  { id: 'me', label: 'Личное', count: 7, color: '#2fae57' },
  { id: 'fam', label: 'Семья', count: 3, color: '#e2478c' },
  { id: 'kz', label: 'Учёба', count: 5, color: '#12a5b8' },
];
const TAGS = ['qadam', 'работа', 'инвесторы', 'семья', 'звонок', 'дом', 'здоровье', 'читать'];
const PRIO_C = ['#8a909d', '#4d8ff7', '#e0a100', '#f05b60'];
/** Занятость дня для ленты времени */
const BUSY: Busy[] = [
  { start: 600, end: 645, title: 'Созвон с командой Qadam', color: '#8e5cf0' },
  { start: 780, end: 840, title: 'Обед с Айгерим', color: '#2fae57' },
  { start: 900, end: 1020, title: 'Подготовить питч для инвесторов', color: '#f08a24' },
  { start: 1140, end: 1200, title: 'Тренировка в зале', color: '#2fae57' },
];
const DEMO_LOAD = [0, 1, 2, 3, 4, 5, 6, 0, 2, 0, 1, 7, 0, 3];

const at = (d: Ymd) => new Date(`${d}T12:00:00`);
const tagsLabel = (n: number) => `${n} ${tn(n, 'тег', 'тега', 'тегов')}`;

function DockStage({ onClose, focusNow }: { onClose(): void; focusNow: boolean }) {
  const ctx = useMemo(() => whenCtx(), []);
  const today = ctx.today;
  const load = useMemo(() => {
    const m = new Map<Ymd, number>();
    for (let k = -10; k < 70; k++) m.set(addDays(today, k), DEMO_LOAD[(k + 140) % DEMO_LOAD.length]);
    return (d: Ymd) => m.get(d) ?? 0;
  }, [today]);
  const text = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState('');
  const [draft, setDraft] = useState<WhenDraft>(() => draftOf({}));
  const [prio, setPrio] = useState(0);
  const [list, setList] = useState('in');
  const [tags, setTags] = useState<string[]>([]);
  const [pg, setPg] = useState<string>('kb');
  const [receipt, setReceipt] = useState<{ text: string; n: number } | null>(null);
  const [sent, setSent] = useState(0);

  // курсор уже стоит в заглушке (поставлен в касании) — забрать его в поле, клавиатура не мигнёт
  useEffect(() => {
    if (focusNow) text.current?.focus({ preventScroll: true });
  }, [focusNow]);

  // поле 1–4 строки
  useEffect(() => {
    const el = text.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [value]);

  const back = () => {
    focusKeyboard(text.current);
    setPg('kb');
  };
  // повторное нажатие активной кнопки — назад к клавиатуре: фокус прямо в касании
  const pick = (id: string) => (id === pg ? back() : setPg(id));
  const has = !!value.trim();
  const PRIO = [t('Нет'), t('Низкая'), t('Средняя'), t('Высокая')];
  const PRIO_DOCK = ['', t('Низк.'), t('Сред.'), t('Выс.')];
  const weekend = quickDates(today).find((q) => q.id === 'weekend')?.date ?? addDays(today, 3);
  const listItem = LISTS.find((x) => x.id === list) ?? LISTS[0];

  const send = () => {
    const s = value.trim();
    if (!s) return;
    hapticSuccess();
    const where = list === 'in' ? t('Входящие') : listItem.label;
    setReceipt({ text: `${whenSummary(draft, today)} · ${where}`, n: sent + 1 });
    setSent(sent + 1);
    setValue('');
    // дата, время, напоминания и повтор — к «без даты»; список и теги остаются
    setDraft(draftOf({}));
    setPrio(0);
    // клавиатура остаётся
    back();
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (pg !== 'kb') setPg('kb');
      else onClose();
    }
  };

  const items: DockItem[] = [
    {
      id: 'date',
      icon: <CalendarBlank weight={draft.date ? 'fill' : 'regular'} />,
      label: t('Дата@@dock'),
      value: draft.date ? dockDate(draft.date, today) : undefined,
      set: !!draft.date,
      aria: `${t('Дата')}: ${draft.date ? fmtDate(at(draft.date), { weekday: 'long', day: 'numeric', month: 'long' }) : t('Без даты')}`,
    },
    {
      id: 'time',
      icon: <Clock weight={draft.time ? 'fill' : 'regular'} />,
      label: t('Время@@dock'),
      value: draft.time,
      set: !!draft.time,
      aria: `${t('Время')}: ${draft.time ?? t('Весь день')}`,
    },
    {
      id: 'prio',
      icon: <Flag weight={prio ? 'fill' : 'regular'} color={prio ? PRIO_C[prio] : undefined} />,
      label: t('Важно@@dock'),
      value: prio ? PRIO_DOCK[prio] : undefined,
      set: prio > 0,
      aria: `${t('Важность')}: ${PRIO[prio]}`,
    },
    {
      id: 'list',
      icon: <Tray weight={list !== 'in' ? 'fill' : 'regular'} />,
      label: t('Куда@@dock'),
      value: list !== 'in' ? listItem.label : undefined,
      set: list !== 'in',
      aria: `${t('Список')}: ${list === 'in' ? t('Входящие') : listItem.label}`,
    },
    {
      id: 'tag',
      icon: <Hash weight={tags.length ? 'bold' : 'regular'} />,
      label: t('Теги@@dock'),
      value: tags.length === 1 ? `#${tags[0]}` : tags.length ? tagsLabel(tags.length) : undefined,
      set: tags.length > 0,
      aria: `${t('Теги')}: ${tags.length ? tags.map((x) => '#' + x).join(' ') : t('нет')}`,
    },
  ];

  // строка следующего шага
  const dateStep = pg === 'date';
  const step = dateStep ? (
    <DatePresets value={draft.date} today={today} onChange={(d) => setDraft(d ? setDate(draft, d, ctx) : clearDate(draft))} />
  ) : !draft.date ? (
    <ChipRow label={t('Дата')}>
      <Chip onClick={() => setDraft(setDate(draft, today, ctx))}>{t('Сегодня')}</Chip>
      <Chip onClick={() => setDraft(setDate(draft, addDays(today, 1), ctx))}>{t('Завтра')}</Chip>
      <Chip onClick={() => setDraft(setDate(draft, weekend, ctx))}>{t('Выходные')}</Chip>
      <Chip onClick={() => setPg('date')}>{t('Дата…')}</Chip>
    </ChipRow>
  ) : (
    <ChipRow label={t('Дата')}>
      <Chip kind="value" onClick={() => setPg('date')} onClear={() => setDraft(clearDate(draft))} clearLabel={t('Убрать дату')}>
        {whenSummary(draft, today)}
      </Chip>
      {!draft.time ? (
        <Chip onClick={() => (setDraft(setTime(draft, '18:00', ctx)), setPg('time'))}>{t('Время…')}</Chip>
      ) : (
        <Chip onClick={() => setDraft(clearTime(draft, ctx))}>{t('Весь день')}</Chip>
      )}
    </ChipRow>
  );

  const stub = (name: string) => <p className="kt-dk-stub">{name}</p>;
  const pages = {
    date: DatePageLazy ? (
      <PageGuard fallback={stub(t('Дата'))}>
        <Suspense fallback={stub('…')}>
          <DatePageLazy draft={draft} ctx={ctx} onChange={setDraft} load={load} busy={BUSY} />
        </Suspense>
      </PageGuard>
    ) : (
      stub(t('Дата'))
    ),
    time: TimePageLazy ? (
      <PageGuard fallback={<TimeStub draft={draft} ctx={ctx} onChange={setDraft} />}>
        <Suspense fallback={stub('…')}>
          <TimePageLazy draft={draft} ctx={ctx} onChange={setDraft} busy={BUSY} />
        </Suspense>
      </PageGuard>
    ) : (
      <TimeStub draft={draft} ctx={ctx} onChange={setDraft} />
    ),
    prio: (
      <div className="kt-dk-lvl" role="radiogroup" aria-label={t('Важность')}>
        {PRIO.map((p, i) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={prio === i}
            className={prio === i ? 'is-on' : undefined}
            style={{ '--c': PRIO_C[i] } as CSSProperties}
            onClick={() => (hapticSelection(), setPrio(i))}
          >
            <span className="kt-dk-bars">
              <i style={{ height: `${[6, 34, 67, 100][i]}%` }} />
            </span>
            {p}
          </button>
        ))}
      </div>
    ),
    list: (
      <Tiles
        label={t('Список')}
        items={LISTS.map((x) => ({ ...x, label: x.id === 'in' ? t('Входящие') : x.label }))}
        value={list}
        // выбрал — вернулся к тексту (фокус прямо в касании)
        onChange={(id) => (setList(id), back())}
        onAdd={() => {}}
        addLabel={t('Новый список')}
      />
    ),
    tag: (
      <div className="kt-dk-tags">
        {TAGS.map((x) => (
          <Chip key={x} selected={tags.includes(x)} onClick={() => setTags(tags.includes(x) ? tags.filter((y) => y !== x) : [...tags, x])}>
            #{x}
          </Chip>
        ))}
        <Chip icon={<Plus />} onClick={() => {}}>
          {t('Новый тег')}
        </Chip>
      </div>
    ),
  };

  return createPortal(
    <div className="kt-dk-root">
      <div className="kt-dk-dim" onClick={onClose} />
      <div className="kt-dk-host">
        <Instrument
          grip
          label={t('Новая задача')}
          over={receipt && <Receipt key={receipt.n} text={receipt.text} action={{ label: t('Открыть'), onClick: () => setReceipt(null) }} onDone={() => setReceipt(null)} />}
          board={
            <div className="kt-dk-board">
              <textarea
                ref={text}
                className="kt-dk-text"
                rows={1}
                value={value}
                placeholder={t('Что нужно сделать?')}
                aria-label={t('Что нужно сделать?')}
                enterKeyHint="send"
                onChange={(e) => setValue(e.target.value)}
                onFocus={() => pg !== 'kb' && setPg('kb')}
                onClick={() => pg !== 'kb' && setPg('kb')}
                onKeyDown={onKey}
              />
              <button type="button" className="kt-dk-more" aria-label={t('Ещё')} onMouseDown={(e) => e.preventDefault()}>
                <DotsThree size={24} weight="bold" />
              </button>
            </div>
          }
          step={<div className="kt-dk-step">{step}</div>}
          dock={
            <Dock
              items={items}
              active={pg === 'kb' ? undefined : pg}
              onPick={pick}
              action={has ? { kind: 'send', label: t('Добавить'), onClick: send } : { kind: 'voice', label: t('Сказать голосом'), onClick: () => {} }}
            />
          }
          area={<FieldArea page={pg} pages={pages} onBack={back} />}
        />
      </div>
      <output className="kt-dk-out" data-kd="dock">
        {[pg, draft.date ?? '-', draft.time ?? '-', prio, list, tags.join('+') || '-', sent].join('|')}
      </output>
    </div>,
    document.body,
  );
}

/** Временная страница времени, пока нет TimePage (kit:time) */
function TimeStub({ draft, ctx, onChange }: PageProps) {
  const opts = ['09:00', '13:00', '14:00', '18:00', '19:00'];
  return (
    <div className="kt-dk-time">
      <p className="kt-dk-big">{draft.time ?? t('Весь день')}</p>
      <div className="kt-dk-tags">
        {opts.map((x) => (
          <Chip key={x} selected={draft.time === x} onClick={() => onChange(setTime(draft, x, ctx))}>
            {x}
          </Chip>
        ))}
        <Chip selected={!draft.time} onClick={() => onChange(clearTime(draft, ctx))}>
          {t('Весь день')}
        </Chip>
      </div>
    </div>
  );
}

export default function DockDemo() {
  const [open, setOpen] = useState(() => location.hash === '#dock');
  const [focusNow, setFocusNow] = useState(false);
  return (
    <div className="kt-dk-demo">
      <p className="kt-demo-cap">Табло, строка шага, док, поле под доком и квитанция — как в новой задаче.</p>
      <button
        type="button"
        className="kt-dk-open"
        data-kd-open=""
        onClick={() => {
          // iPhone: клавиатура поднимается только от фокуса прямо в касании — поле ещё не нарисовано, ставим в заглушку
          primeKeyboard();
          setFocusNow(true);
          setOpen(true);
        }}
      >
        {t('Новая задача')}
      </button>
      {open && <DockStage focusNow={focusNow} onClose={() => (setOpen(false), setFocusNow(false))} />}
    </div>
  );
}
