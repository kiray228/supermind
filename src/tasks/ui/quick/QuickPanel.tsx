/**
 * Новая задача (design-final §5): ручка → поле 1–4 строки + «⋯» → строка следующего шага → док → поле под доком
 * (клавиатура или страница: Дата, Время, Важно, Куда, Теги, полки «Повтор» и «Напомнить»). Верх панели не двигается.
 * Что покажут чипы и что сохранится, решает quickResolve.ts: ручной выбор главнее текста, текст главнее места «+»,
 * день экрана — только подсказка. По умолчанию — без даты.
 * «Отправить» работает сразу, название не обязательно: без него задача называется сама (autoTitle), поправить — «Открыть».
 * «Будильник» — отдельный чип с самого начала: день и время к нему выбирать заранее не нужно.
 * После отправки поле пустое, «когда» снова без даты, список и теги остаются; квитанция «Завтра · Работа · Открыть».
 * Черновик (текст и выбранное) живёт до отправки или «Очистить»: закрыли окно — при следующем открытии он на месте.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Alarm, Briefcase, CalendarBlank, CalendarCheck, CalendarDots, Clock, DotsThree, Flag, FlagPennant, Hash, Microphone, Rows, Sparkle, Stack, Trash, Tray } from '@phosphor-icons/react';
import { fmtDate } from '../../../i18n/dates';
import { t, nw } from '../../../i18n/index';
import { haptic, hapticSuccess } from '../../../ui/haptics';
import { Chip, ChipRow } from '../../../ui/kit/Chip';
import { DatePresets } from '../../../ui/kit/date/DatePresets';
import { dockDate } from '../../../ui/kit/date/label';
import { Dock, type DockItem } from '../../../ui/kit/dock/Dock';
import { FieldArea } from '../../../ui/kit/dock/FieldArea';
import { Instrument } from '../../../ui/kit/dock/Instrument';
import { Receipt } from '../../../ui/kit/dock/Receipt';
import { focusKeyboard } from '../../../ui/kit/dock/kbMemory';
import { busyOf, firstFreeTime, hm } from '../../../ui/kit/time/tape';
import { Menu, MenuItem } from '../../../ui/menu/Menu';
import { motionLevel, track } from '../../../ui/motion/motion';
import { openLayer, nextOrder } from '../../../ui/overlay/stack';
import { registerQuickInput } from '../../../ui/keyboard';
import { dayLabel, INBOX, isEvent, type Priority, type TaskItem } from '../../model';
import { deadlineLabel } from '../../deadline';
import { afterAdd, applyWhen, clearDeadline, clearQuick, emptyQuick, keepWhenWords, nextPreset, quickDraft, resolveQuick, saidWhen, setQuickDate, setQuickTags, typeQuick, type QuickPreset, type QuickResult, type QuickState } from '../../quickResolve';
import { sectionOf } from '../../sections';
import { addTask, openTask, tasksData, useTasks } from '../../store';
import { toast } from '../../../store/appStore';
import { openShifts } from '../../../shifts/ui/state';
import { askAlarmPermissions, askNotifyIfNeeded } from '../../sync';
import { autoTitle } from '../../autoTitle';
import { alarmNow, busyIntervals, draftWhen, quickDates, setAlarm, setTime, toggleReminder, whenCtx, whenSummary, type WhenDraft } from '../../when';
import { DatePage } from '../when/DatePage';
import { ReminderShelf } from '../when/ReminderShelf';
import { RepeatShelf } from '../when/RepeatShelf';
import { TimePage } from '../when/TimePage';
import { ListPage } from '../pages/ListPage';
import { MapLine, MapPage } from '../pages/MapPage';
import { placeInMap } from '../../mapLink';
import type { MapTarget } from '../../mapLinkCore';
import { PriorityPage } from '../pages/PriorityPage';
import { TagsPage } from '../pages/TagsPage';
import { priorityColor, priorityName, priorityShort } from '../pages/pageCore';
import { addAiSteps } from './aiSteps';
import { clearDraft, loadDraft, plainMode, rememberKind, saveDraft, setPlainMode, takeHanded } from './draft';
import { QuickText } from './QuickText';
import { useQuickVoice } from './useQuickVoice';
import './quick.css';

type Page = 'kb' | 'date' | 'time' | 'prio' | 'list' | 'tag' | 'rep' | 'rem' | 'map';
/** Страницы-полки «Повтор» и «Напомнить» относятся к кнопке «Время», «В карту» — к «Куда» */
const dockOf = (p: Page) => (p === 'kb' ? undefined : p === 'rep' || p === 'rem' ? 'time' : p === 'map' ? 'list' : p);
/** Без длительности дело занимает полчаса: столько ищем свободного для «Указать время» */
const POINT = 30;

const at = (d: string) => new Date(`${d}T12:00:00`);
const sameWhen = (a: WhenDraft, b: QuickResult['when']) => JSON.stringify(draftWhen(a)) === JSON.stringify(draftWhen({ ...b, reminders: [...b.reminders] }));

export interface QuickPanelProps {
  preset: QuickPreset;
  /** окно открыто (панель всегда в DOM ради фокуса на iPhone) */
  open: boolean;
  /** закрыть окно (черновик уже сохранён) */
  onClose(): void;
  /** «Шаблон» в «⋯»: выбрать шаблон с этим местом */
  onTemplates(preset: Partial<TaskItem>): void;
}

export function QuickPanel({ preset, open, onClose, onTemplates }: QuickPanelProps) {
  const data = useTasks((s) => s.data);
  const [st, setSt] = useState<QuickState>(() => loadDraft() ?? emptyQuick());
  const [kept, setKept] = useState<WhenDraft | null>(null);
  const [page, setPage] = useState<Page>('kb');
  const [sent, setSent] = useState(false);
  const [plain, setPlain] = useState(plainMode);
  const [many, setMany] = useState(false);
  const [menu, setMenu] = useState(false);
  const [receipt, setReceipt] = useState<{ n: number; text: string; action?: { label: string; onClick(): void } } | null>(null);
  const text = useRef<HTMLTextAreaElement | null>(null);
  const more = useRef<HTMLButtonElement>(null);
  const step = useRef<HTMLDivElement>(null);

  // ---------- что сейчас выходит ----------
  const place = useMemo(() => (sent ? nextPreset(preset) : preset), [sent, preset]);
  const prefs = data?.prefs;
  const lists = data?.lists;
  const r = useMemo(
    () => resolveQuick(st.text, { rejected: st.rejected, manual: st.manual, preset: place, lists, prefs, plain }),
    [st, place, lists, prefs, plain],
  );
  const ctx = useMemo(() => whenCtx(prefs), [prefs]);
  const today = ctx.today;
  // черновик страниц: свой, пока он совпадает с итогом (в нём живёт «время до весь день», выбор напоминаний и т. п.)
  // тот же «когда» — тот же черновик: страницы поля не перерисовываются от каждой буквы
  const whenKey = `${JSON.stringify(r.when)}|${r.dateFrom ?? ''}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const auto = useMemo(() => quickDraft(r), [whenKey]);
  const draft = kept && sameWhen(kept, r.when) ? kept : auto;
  const busy = useMemo(() => {
    if (!data) return [];
    const day = draft.date ?? today;
    const color = new Map(data.tasks.map((x) => [x.id, data.lists.find((l) => l.id === x.listId)?.color]));
    return busyOf(busyIntervals(data.tasks, day, { today, shifts: data }), (b) => color.get(b.id) ?? b.color);
  }, [data, draft.date, today]);

  // черновик не теряется: каждый шаг сразу записан (пустой текст — черновика нет)
  useEffect(() => saveDraft(st), [st]);

  // ---------- действия ----------
  const back = () => {
    // фокус прямо в касании — иначе iPhone не поднимет клавиатуру
    focusKeyboard(text.current);
    setPage('kb');
  };
  const setWhen = (next: WhenDraft) => {
    setKept(next);
    setSt(applyWhen(st, r, next, prefs));
  };
  const setDay = (d: string | undefined) => {
    setKept(null);
    setSt(d ? setQuickDate(st, r, d) : clearQuick(st, r, 'date'));
  };
  const setManual = (patch: Partial<QuickState['manual']>) => setSt({ ...st, manual: { ...st.manual, ...patch } });
  /** «Оставить словами»: распознанное «когда» — просто слова названия */
  const keepWords = () => {
    setKept(null);
    setSt(keepWhenWords(st, r));
  };
  /** «Указать время»: ближайшее свободное (кратное 5, не в прошлом) и лента */
  const pickTime = () => {
    if (!draft.time) {
      const free = firstFreeTime(busy, draft.duration || POINT, (draft.date ?? today) === today, ctx.now);
      setWhen(setTime(draft, hm(free), ctx));
    }
    setPage('time');
  };
  const pick = (id: string) => {
    const p = id as Page;
    if (dockOf(page) === p) return back();
    if (p === 'time') return pickTime();
    setPage(p);
  };
  const setTags = (next: string[]) => setSt(setQuickTags(st, r, next, place.tags));
  /** «Задача / Событие» (№13): событие — без отметки выполнения; в календаре выбор запоминается */
  const ev = r.event;
  const toggleKind = () => {
    setKept(null);
    setManual({ kind: ev ? 'task' : 'event' });
    if (place.kindMemo) rememberKind(place.kindMemo, !ev);
  };
  const kindChip = (
    <Chip key="kind" selected={ev} icon={<CalendarDots weight={ev ? 'fill' : 'regular'} aria-hidden="true" />} onClick={toggleKind}>
      {t('Событие')}
    </Chip>
  );

  /** «Будильник»: одним касанием, без «сначала время, потом напоминание»; ближайшее время встаёт само — и сразу лента */
  const alarmOn = !!draft.alarm;
  const toggleAlarm = () => {
    if (alarmOn) return setWhen(setAlarm(draft, false, ctx));
    setWhen(alarmNow(draft, ctx));
    void askAlarmPermissions();
    setPage('time');
  };
  const alarmChip = (
    <Chip key="alarm" selected={alarmOn} icon={<Alarm weight={alarmOn ? 'fill' : 'regular'} aria-hidden="true" />} onClick={toggleAlarm}>
      {t('Будильник')}
    </Chip>
  );

  // «Входящие» — на языке интерфейса, как в списке разделов (имя в данных — на языке, на котором их создали)
  const sectionName = (id = INBOX, sec?: string) => sectionOf({ sectionId: sec }, data?.lists.find((l) => l.id === id))?.name;
  /** «Ремонт › Кухня» */
  const placeName = (id?: string, sec?: string) => [listName(id), sectionName(id, sec)].filter(Boolean).join(' › ');
  const listName = (id = INBOX) => (id === INBOX ? t('Входящие') : (data?.lists.find((l) => l.id === id)?.name ?? t('Входящие')));

  const send = () => {
    voice.stop();
    const typed = many ? st.text.split('\n').filter((s) => s.trim()) : [st.text];
    // названия нет — задача всё равно добавится (назовём сами)
    const lines = typed.length ? typed : [''];
    const made: TaskItem[] = [];
    for (const line of lines) {
      const one = many ? resolveQuick(line, { manual: st.manual, preset: place, lists, prefs, plain }) : r;
      const title = one.title.trim() || autoTitle({ event: one.event, alarm: !!one.when.alarm });
      const task = addTask({ ...one.task, title });
      if (task) made.push(task);
    }
    if (!made.length) return;
    hapticSuccess();
    const first = made[0];
    if (made.some((x) => x.date && x.reminders.length)) void askNotifyIfNeeded();
    const map = st.manual.map;
    if (map) void toMap(made, map);
    const where = placeName(first.listId, first.sectionId) + (map ? ` · ${map.docTitle}` : '');
    setReceipt({
      n: (receipt?.n ?? 0) + 1,
      text: made.length > 1 ? `${t('Добавлено: {n}', { n: made.length })} · ${where}` : `${isEvent(first) ? t('Событие') + ' · ' : ''}${[whenSummary(first, today), first.deadline && deadlineLabel(first.deadline, today)].filter(Boolean).join(' · ')} · ${where}`,
      action: made.length > 1 ? undefined : { label: t('Открыть'), onClick: () => (onClose(), openTask(first.id)) },
    });
    setSt(afterAdd(st));
    setKept(null);
    setSent(true);
    setMany(false);
    clearDraft();
    // клавиатура остаётся: следующая задача
    back();
  };

  // голос дописывает к тому, что уже набрано
  const before = useRef('');
  const voice = useQuickVoice((s) => setSt((x) => typeQuick(x, [before.current, s].filter(Boolean).join(' '))));
  const talk = () => {
    if (voice.on) return voice.stop();
    before.current = st.text.trim();
    if (page !== 'kb') setPage('kb');
    voice.start(text.current);
  };

  // постоянные обработчики для страниц поля (сами действия — свежие, из последней отрисовки)
  const act = useRef({ setWhen, setManual, back, setTags });
  useLayoutEffect(() => {
    act.current = { setWhen, setManual, back, setTags };
  });
  const on = useMemo(
    () => ({
      when: (v: WhenDraft) => act.current.setWhen(v),
      prio: (p: Priority) => act.current.setManual({ priority: p }),
      // выбрал список — назад к тексту (фокус прямо в касании)
      // (у списка есть разделы — страница остаётся: выбрать раздел)
      list: (id: string) => {
        act.current.setManual({ listId: id, sectionId: undefined });
        if (!tasksData()?.lists.find((l) => l.id === id)?.sections?.length) act.current.back();
      },
      section: (id: string | null) => (act.current.setManual({ sectionId: id }), act.current.back()),
      map: (m: MapTarget | null) => (act.current.setManual({ map: m }), act.current.back()),
      openMap: () => setPage('map'),
      clearMap: () => act.current.setManual({ map: null }),
      tags: (g: string[]) => act.current.setTags(g),
    }),
    [],
  );

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    // Shift+Enter — новая строка; в «Несколько сразу» строка — Enter, отправить — Ctrl/⌘+Enter
    if (e.shiftKey || (many && !e.ctrlKey && !e.metaKey)) return;
    e.preventDefault();
    // Enter в пустом поле — случайный: без названия отправляет только кнопка
    if (st.text.trim()) send();
  };

  /** «Очистить»: сразу, а вернуть можно из квитанции */
  const clear = () => {
    const was = st;
    setSt(emptyQuick());
    setKept(null);
    setPage('kb');
    clearDraft();
    haptic('warn');
    setReceipt({ n: (receipt?.n ?? 0) + 1, text: t('Поле очищено'), action: { label: t('Вернуть'), onClick: () => (setSt(was), setReceipt(null), focusKeyboard(text.current)) } });
  };

  const aiSplit = () => {
    if (!r.title.trim()) return;
    const task = addTask(r.task);
    if (!task) return;
    if (st.manual.map) void toMap([task], st.manual.map);
    setSt(afterAdd(st));
    setKept(null);
    setSent(true);
    clearDraft();
    void addAiSteps(task);
  };

  // ---------- окно: Escape и «назад» — сначала к клавиатуре, потом закрыть ----------
  const live = useRef({ page, onClose });
  useLayoutEffect(() => {
    live.current = { page, onClose };
  });
  const root = useRef<HTMLElement | null>(null);
  // откуда пришёл фокус (кнопка «+»): после закрытия он вернётся туда — для клавиатуры и диктора
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    const el = root.current?.closest<HTMLElement>('[data-qa-root]');
    if (!open || !el) return;
    return openLayer({
      el,
      kind: 'window',
      order: nextOrder(),
      opener: opener.current,
      close: () => (live.current.page !== 'kb' ? (setPage('kb'), focusKeyboard(text.current)) : live.current.onClose()),
    });
  }, [open]);
  // закрыто: поле остаётся (фокус на iPhone), а чипы, док, страницы и «⋯» не достаются Tab'ом и диктором
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    for (const part of el.querySelectorAll<HTMLElement>('.kt-qa-more, .kt-ins-step, .kt-ins-dock, .kt-fa')) part.inert = !open;
  }, [open]);
  // открыли из строки ввода списка («Подробнее…») — её текст и выбранное приходят сюда, до первой отрисовки
  useLayoutEffect(() => {
    const got = open ? takeHanded() : null;
    if (got) setSt(got);
  }, [open]);
  // закрыли — к клавиатуре и без меню (следующее открытие начинается с текста)
  useEffect(() => {
    if (open) return;
    setPage('kb');
    setMenu(false);
    voice.stop();
    // voice.stop стабилен
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // строка шага сменила смысл — новые чипы поднимаются (pop), а не подменяются
  const stepKind = stepKey(page, r);
  const lastKind = useRef(stepKind);
  useLayoutEffect(() => {
    const el = step.current;
    if (!el || lastKind.current === stepKind) return;
    lastKind.current = stepKind;
    if (motionLevel() === 'reduced') return;
    const tr = track({ y: 10, o: 0 }, [{ el, css: (v) => ({ transform: v.y ? `translate3d(0, ${v.y}px, 0)` : 'none', opacity: String(Math.min(1, Math.max(0, v.o))) }) }]);
    tr.set({ y: 10, o: 0 });
    void tr.go({ y: 0, o: 1 }, 'pop');
  }, [stepKind]);

  // ---------- док ----------
  const has = !!r.title.trim() && !!st.text.trim();
  const tagN = r.tags.length;
  const listId = r.listId ?? INBOX;
  const mapTo = st.manual.map ?? undefined;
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
      icon: <Flag weight={r.priority ? 'fill' : 'regular'} color={priorityColor(r.priority)} />,
      label: t('Важно@@dock'),
      value: r.priority ? priorityShort(r.priority) : undefined,
      set: r.priority > 0,
      aria: `${t('Важность')}: ${priorityName(r.priority)}`,
    },
    {
      id: 'list',
      icon: <Tray weight={listId !== INBOX || mapTo ? 'fill' : 'regular'} />,
      label: t('Куда@@dock'),
      value: sectionName(listId, r.sectionId) ?? (listId !== INBOX ? listName(listId) : mapTo?.docTitle),
      set: listId !== INBOX || !!r.sectionId || !!mapTo,
      aria: `${t('Список')}: ${placeName(listId, r.sectionId)}` + (mapTo ? ` · ${t('Карта')}: ${mapTo.docTitle} › ${mapTo.branch}` : ''),
    },
    {
      id: 'tag',
      icon: <Hash weight={tagN ? 'bold' : 'regular'} />,
      label: t('Теги@@dock'),
      value: tagN === 1 ? `#${r.tags[0]}` : tagN ? `${nw(tagN, 'тег', 'тега', 'тегов')}` : undefined,
      set: tagN > 0,
      aria: `${t('Теги')}: ${tagN ? r.tags.map((x) => '#' + x).join(' ') : t('Нет')}`,
    },
  ];
  const action = voice.on
    ? { kind: 'voice' as const, label: t('Остановить'), onClick: voice.stop }
    : { kind: 'send' as const, label: many ? t('Добавить все') : t('Добавить'), onClick: send };

  // ---------- строка следующего шага ----------
  const said = saidWhen(r);
  // у события дата есть всегда: «×» у даты нет
  const valueChip = (
    <Chip kind="value" mark={said} onClick={() => setPage('date')} onClear={ev ? undefined : () => setDay(undefined)} clearLabel={t('Убрать дату')}>
      {whenSummary(r.when, today)}
    </Chip>
  );
  // крайний срок узнан из слов: «×» оставляет их в названии
  const dueChip = r.deadline && (
    <Chip key="due" kind="value" mark icon={<FlagPennant weight="fill" aria-hidden="true" />} onClear={() => setSt(clearDeadline(st, r))} clearLabel={t('Убрать срок')}>
      {deadlineLabel(r.deadline, today)}
    </Chip>
  );
  // «+» календаря: пока ничего не написано, отсюда же заводят график смен
  const shiftChip = place.kindMemo && !has && (
    <Chip key="shifts" icon={<Briefcase aria-hidden="true" />} onClick={() => (onClose(), openShifts())}>
      {t('График смен')}
    </Chip>
  );
  let row: ReactNode;
  if (page === 'date') row = <DatePresets value={draft.date} today={today} onChange={setDay} />;
  else if (page === 'time' || page === 'rep' || page === 'rem')
    row = (
      <ChipRow label={t('Дата')}>
        {alarmChip}
        {draft.date && valueChip}
        <Chip onClick={() => setPage('date')}>{draft.date ? t('Другой день') : t('Дата…')}</Chip>
      </ChipRow>
    );
  else if (!draft.date) {
    const quick = quickDates(today).slice(0, 3);
    const hint = r.hint && r.hint >= today ? r.hint : undefined;
    const name = (d: string, id?: string) => (id === 'weekend' ? t('Выходные') : dayLabel(d, today));
    const days = [...(hint && !quick.some((q) => q.date === hint) ? [{ id: 'hint', date: hint }] : []), ...quick].sort((a, b) => (a.date === hint ? -1 : b.date === hint ? 1 : 0));
    row = (
      <ChipRow label={t('Дата')}>
        {dueChip || kindChip}
        {alarmChip}
        {days.map((q) => (
          <Chip key={q.id} onClick={() => setDay(q.date)}>
            {name(q.date, q.id)}
          </Chip>
        ))}
        <Chip onClick={() => setPage('date')}>{t('Дата…')}</Chip>
        {/* «по будням до 30 ноя» — 4 касания и без даты: повтор сам ставит ближайший подходящий день */}
        <Chip onClick={() => setPage('rep')}>{t('Повтор…')}</Chip>
        {shiftChip}
      </ChipRow>
    );
  } else {
    const rem10 = draft.reminders.includes(-10);
    row = (
      <ChipRow label={t('Дата')}>
        {kindChip}
        {alarmChip}
        {valueChip}
        {dueChip}
        {said && <Chip onClick={keepWords}>{t('Оставить словами')}</Chip>}
        {!draft.time && <Chip onClick={pickTime}>{t('Время…')}</Chip>}
        {!!draft.time && (
          <Chip selected={rem10} onClick={() => setWhen(toggleReminder(draft, -10))}>
            {t('За {n} мин', { n: 10 })}
          </Chip>
        )}
        {!draft.repeat && <Chip onClick={() => setPage('rep')}>{t('Повтор…')}</Chip>}
        {shiftChip}
      </ChipRow>
    );
  }

  // Страницы поля лежат в DOM все сразу (переход без задержки), поэтому их элементы постоянны, пока не сменилось
  // их значение: иначе каждая буква и само открытие окна перерисовывали бы месяц, ленту времени и полки
  const prio = r.priority;
  const tagKey = r.tags.join(' ');
  const datePg = useMemo(() => <DatePage draft={draft} ctx={ctx} onChange={on.when} line={false} />, [draft, ctx, on]);
  const timePg = useMemo(() => <TimePage draft={draft} ctx={ctx} onChange={on.when} busy={busy} />, [draft, ctx, on, busy]);
  const prioPg = useMemo(() => <PriorityPage value={prio} onChange={on.prio} />, [prio, on]);
  const mapKey = mapTo ? `${mapTo.docId}|${mapTo.topicId}` : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const listPg = useMemo(() => <ListPage value={listId} onChange={on.list} section={r.sectionId} onSection={on.section} extra={<MapLine value={mapTo} onOpen={on.openMap} onClear={on.clearMap} />} />, [listId, r.sectionId, mapKey, on]);
  // страница карты строится заново при каждом открытии: список карт и веток — свежий
  const mapPg = page === 'map' ? <MapPage value={mapTo} onChange={on.map} /> : null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const tagPg = useMemo(() => <TagsPage value={r.tags} onChange={on.tags} />, [tagKey, on]);
  const repPg = useMemo(() => <RepeatShelf draft={draft} ctx={ctx} onChange={on.when} />, [draft, ctx, on]);
  const remPg = useMemo(() => <ReminderShelf draft={draft} ctx={ctx} onChange={on.when} />, [draft, ctx, on]);
  const pages = { date: datePg, time: timePg, prio: prioPg, list: listPg, tag: tagPg, rep: repPg, rem: remPg, map: mapPg };

  return (
    <div
      ref={(el) => void (root.current = el)}
      className={'kt-qa' + (voice.on ? ' is-listening' : '') + (many ? ' is-many' : '')}
      onFocus={(e) => {
        const from = e.relatedTarget;
        if (!open) opener.current = from && !e.currentTarget.contains(from) ? from : null;
      }}
    >
      <Instrument
        grip
        label={ev ? t('Новое событие') : t('Новая задача')}
        over={receipt && <Receipt key={receipt.n} text={receipt.text} action={receipt.action} onDone={() => setReceipt(null)} />}
        board={
          <div className="kt-qa-board" data-qa-drag="">
            <QuickText
              value={st.text}
              parts={r.parts}
              label={ev ? t('Что за событие?') : t('Что нужно сделать?')}
              placeholder={many ? t('Каждая строка — отдельная задача') : ev ? t('Что за событие?') : t('Что нужно сделать?')}
              hidden={!open}
              inputRef={(el) => {
                text.current = el;
                registerQuickInput(el);
              }}
              onChange={(v) => setSt(typeQuick(st, v))}
              onKeyDown={onKey}
              onTap={() => page !== 'kb' && back()}
            />
            <button
              type="button"
              className={'kt-qa-more kt-qa-mic' + (voice.on ? ' is-on' : '')}
              aria-label={voice.on ? t('Остановить') : t('Сказать голосом')}
              aria-pressed={voice.on}
              onMouseDown={(e) => e.preventDefault()}
              onClick={talk}
            >
              <Microphone size={22} weight={voice.on ? 'fill' : 'bold'} />
            </button>
            <button
              ref={more}
              type="button"
              className="kt-qa-more"
              aria-label={t('Ещё')}
              aria-haspopup="menu"
              aria-expanded={menu}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setMenu(!menu)}
            >
              <DotsThree size={24} weight="bold" />
            </button>
          </div>
        }
        step={
          <div ref={step} className="kt-qa-step" data-qa-drag="">
            {row}
          </div>
        }
        dock={<Dock items={items} active={dockOf(page)} onPick={pick} action={action} label={t('Параметры')} />}
        area={<FieldArea page={page} pages={pages} onBack={back} />}
      />
      {menu && (
        <Menu anchor={more} onClose={() => setMenu(false)} keepFocus label={t('Ещё')}>
          <MenuItem icon={<Sparkle />} disabled={!has} onClick={aiSplit}>
            {t('Разбить на шаги с ИИ')}
          </MenuItem>
          <MenuItem
            icon={<CalendarCheck />}
            checked={!plain}
            keep
            onClick={() => {
              setPlainMode(!plain);
              setPlain(!plain);
            }}
          >
            {t('Узнавать даты')}
          </MenuItem>
          <MenuItem icon={<Rows />} checked={many} keep onClick={() => setMany(!many)}>
            {t('Несколько сразу')}
          </MenuItem>
          <MenuItem icon={<Stack />} onClick={() => onTemplates(r.task)}>
            {t('Шаблон')}
          </MenuItem>
          <MenuItem icon={<Trash />} danger disabled={!st.text && !Object.keys(st.manual).length} onClick={clear}>
            {t('Очистить')}
          </MenuItem>
        </Menu>
      )}
    </div>
  );
}

/** Смысл строки шага: сменился — чипы поднимаются заново */
function stepKey(page: Page, r: QuickResult): string {
  const p = page === 'date' ? 'date' : page === 'time' || page === 'rep' || page === 'rem' ? 'time' : 'kb';
  return `${p}|${r.when.date ? 'd' : '-'}|${saidWhen(r) ? 't' : ''}`;
}

/** Положить новые задачи в выбранную ветку карты; ветки больше нет — сказать */
async function toMap(tasks: TaskItem[], map: MapTarget) {
  let ok = true;
  for (const x of tasks) ok = (await placeInMap(x.id, map)) && ok;
  if (!ok) toast(t('Не получилось положить задачу в карту «{title}»: ветки больше нет', { title: map.docTitle }));
}
