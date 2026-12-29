import { LOCALE, nw, t } from '../i18n/index';
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import {
  Ban,
  CalendarDays,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  Columns3,
  Filter,
  Grid2x2,
  Hash,
  Inbox,
  LayoutList,
  ListTodo,
  MoreHorizontal,
  Network,
  Pencil,
  Plus,
  Search,
  Sun,
  Sunrise,
  Trash2,
  X,
  CalendarRange,
  CalendarX2,
  Layers,
  SquareCheck as CheckSquare,
  LayoutTemplate,
  Rows3,
  Users,
} from 'lucide-react';
import { toast, useApp } from '../store/appStore';
import { TASKS_SEL_EVENT, type TasksSel } from './tasksNav';
import { loadAllDocs } from '../store/db';
import { addDaysYmd, collectMapTasks, fromYmd, todayYmd, updateMapTask, PRIORITY_META, type MapTask } from '../utils/mapTasks';
import { uid } from '../utils/tree';
import { openDoc } from '../actions';
import { askText, confirmDialog } from '../ui/dialogs';
import { Menu, MenuItem } from '../ui/menu/Menu';
import { Sheet } from '../ui/sheet/Sheet';
import { Segmented } from '../ui/kit/Segmented';
import { Field } from '../ui/kit/Field';
import { Chip } from '../ui/kit/Chip';
import { Choice } from '../ui/kit/Choice';
import { primeKeyboard } from '../ui/keyboard';
import {
  compareTasks,
  dayLabel,
  durationLabel,
  forMe,
  isActive,
  isEvent,
  LIST_COLORS,
  longDate,
  QUADRANTS,
  quadrantOf,
  type GroupBy,
  type Priority,
  type SmartId,
  type TaskFilter,
  type TaskItem,
  type TaskList,
  type TaskPrefs,
  type TaskSection,
  type TasksData,
  whenLabel,
  type WhenFilter,
} from '../tasks/model';
import { applyFilter, DAYS_MAX, filterPreset, nextPick, oldWhen, pickOf } from '../tasks/filter';
import {
  addList,
  allTags,
  deleteFilter,
  deleteList,
  deleteTag,
  emptyTrash,
  ensureTasks,
  openQuickAdd,
  openTask,
  renameTag,
  rescheduleTasks,
  reorderTask,
  restoreFilter,
  saveFilter,
  seedManual,
  placeSection,
  setFilterView,
  setListView,
  setPrefs,
  setSortBy,
  updateList,
  updateTask,
  useTasks,
} from '../tasks/store';
import { exportTasksIcs } from '../tasks/sync';
import { TaskCheck, TaskRow, type Reorder } from '../tasks/ui/TaskRow';
import { stepTarget, type Place } from '../tasks/order';
import { bySection, sectionsOf } from '../tasks/sections';
import { playDoneSound } from '../tasks/doneSound';
import { BulkBar } from '../tasks/ui/BulkBar';
import { AddSection, askSection, SectionHead, useShut } from '../tasks/ui/Sections';
import { TaskTemplatesSheet } from '../tasks/ui/TaskTemplatesSheet';
import { endSelect, startSelect, useBulk } from '../tasks/bulk';
import { registerDropZone } from '../tasks/ui/touchDrag';
import { ListMotion } from '../ui/motion/ListMotion';
import { moveAround } from '../ui/motion/listMove';
import { SmartInput } from '../tasks/ui/QuickAdd';
import { useTogether, useWatch } from '../together/sync';
import { PeopleButton } from '../together/ui/people';
import { ShareSheet } from '../together/ui/ShareSheet';
import { leaveList } from '../together/ui/leave';
import '../tasks/ui/tasks.css';
import './tasksSheets.css';
import { IconTile } from '../ui/icons';
import { useToday } from '../ui/useToday';
import { useLongPress } from '../ui/gestures';
import { Stepper } from '../ui/kit/Stepper';
import { Switch } from '../ui/kit/Switch';
import { onBack } from '../ui/dialogs';
import { CaretLeft } from '../ui/dirIcons';
import { TASKS_NAV, type TasksNav } from '../nav/catalog';
import { useSectionNav } from '../nav/store';
import { useWide } from '../nav/useWide';

type Sel = TasksSel;

/** Вкладка панели раздела, внутри которой открыт список */
const navOf = (sel: Sel): TasksNav => (sel.k === 'matrix' ? 'matrix' : sel.k === 'smart' && (sel.id === 'today' || sel.id === 'week') ? sel.id : 'lists');

const SMART: { id: SmartId; name: string; icon: typeof Sun; color: string }[] = [
  { id: 'today', name: t('Сегодня'), icon: Sun, color: '#f59e0b' },
  { id: 'tomorrow', name: t('Завтра'), icon: Sunrise, color: '#f97316' },
  { id: 'week', name: t('Следующие 7 дней'), icon: CalendarRange, color: '#8b5cf6' },
  { id: 'inbox', name: t('Входящие'), icon: Inbox, color: '#3b82f6' },
  { id: 'all', name: t('Все задачи'), icon: ListTodo, color: '#14b8a6' },
  { id: 'nodate', name: t('Без даты'), icon: CalendarX2, color: '#64748b' },
  { id: 'maps', name: t('Из карт'), icon: Network, color: '#ec4899' },
];

function readLS<T>(key: string, def: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : def;
  } catch {
    return def;
  }
}
function writeLS(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* хранилище недоступно */
  }
}

/** Задачи выбранного раздела: base — все подходящие (включая выполненные) */
/** dateless — «Сегодня» показывает ещё и задачи без даты (в счётчик раздела они не входят) */
function inSelection(d: TasksData, sel: Sel, t: TaskItem, today: string, dateless = false): boolean {
  if (sel.k === 'smart' && sel.id === 'trash') return !!t.deleted;
  if (t.deleted) return false;
  // события (№13) живут в календаре и на «Сегодня»; здесь — только в поиске и корзине
  if (isEvent(t)) return false;
  switch (sel.k) {
    case 'list':
      return t.listId === sel.id;
    case 'tag':
      return t.tags.includes(sel.id);
    case 'filter': {
      const f = d.filters.find((x) => x.id === sel.id);
      return !!f && applyFilter(t, f, today);
    }
    case 'matrix':
      return true;
    case 'smart':
      // что делает другой человек, видно в самом общем списке и во «Всех задачах», а не среди своих дел
      if ((sel.id === 'today' || sel.id === 'tomorrow' || sel.id === 'week' || sel.id === 'nodate') && !forMe(t)) return false;
      switch (sel.id) {
        case 'today':
          if (!t.date) {
            if (!dateless) return false;
            if (!t.done && !t.wontDo) return true;
            // выполненные без даты — только сегодняшние
            const from = fromYmd(today).getTime();
            return !!t.completedAt && t.completedAt >= from && t.completedAt < from + 86400000;
          }
          return t.done ? t.date === today : t.date <= today;
        case 'tomorrow':
          return t.date === addDaysYmd(today, 1);
        case 'week':
          return !!t.date && t.date <= addDaysYmd(today, 6) && (!t.done || t.date >= today);
        case 'inbox':
          return t.listId === 'inbox';
        case 'nodate':
          return !t.date;
        case 'completed':
          return t.done || !!t.wontDo;
        case 'maps':
          return !!t.source;
        default:
          return true;
      }
  }
}

interface Group {
  key: string;
  title: string;
  color?: string;
  tasks: TaskItem[];
  /** что поменять у задачи, перетащенной в эту группу */
  drop?: Partial<TaskItem>;
  /** раздел списка: своя шапка с меню, виден и пустым */
  section?: TaskSection;
}

function groupTasks(tasks: TaskItem[], by: GroupBy, d: TasksData, today: string, perDay: boolean, list?: TaskList): Group[] {
  if (by === 'section')
    return bySection(tasks, list).map(({ section, tasks }) => ({ key: section?.id ?? 'nosection', title: section?.name ?? t('Без раздела'), tasks, drop: { sectionId: section?.id }, section }));
  if (by === 'none') return [{ key: 'all', title: t('Задачи'), tasks }];
  if (by === 'priority') {
    return ([1, 2, 3, 0] as Priority[]).map((p) => ({
      key: 'p' + p,
      title: p ? t('{level} приоритет', { level: PRIORITY_META[p].label }) : t('Без приоритета'),
      color: p ? PRIORITY_META[p].color : undefined,
      tasks: tasks.filter((t) => t.priority === p),
      drop: { priority: p },
    }));
  }
  if (by === 'list') {
    return [...d.lists]
      .sort((a, b) => a.order - b.order)
      .map((l) => ({ key: l.id, title: (l.emoji ? l.emoji + ' ' : '') + l.name, color: l.color, tasks: tasks.filter((t) => t.listId === l.id), drop: { listId: l.id } }));
  }
  const g: Group[] = [
    { key: 'overdue', title: t('Просрочено'), color: 'var(--danger)', tasks: [] },
    { key: 'today', title: t('Сегодня'), color: '#3b82f6', tasks: [], drop: { date: today } },
    { key: 'tomorrow', title: t('Завтра'), tasks: [], drop: { date: addDaysYmd(today, 1) } },
  ];
  if (perDay) for (let i = 2; i < 7; i++) g.push({ key: 'd' + i, title: `${dayLabel(addDaysYmd(today, i), today)} · ${longDate(addDaysYmd(today, i)).split(', ')[1]}`, tasks: [], drop: { date: addDaysYmd(today, i) } });
  else g.push({ key: 'week', title: t('Следующие 7 дней'), tasks: [], drop: { date: addDaysYmd(today, 2) } });
  g.push({ key: 'later', title: t('Позже'), tasks: [] }, { key: 'nodate', title: t('Без даты'), tasks: [], drop: { date: undefined } });
  const at = (k: string) => g.find((x) => x.key === k)!;
  for (const t of tasks) {
    if (!t.date) at('nodate').tasks.push(t);
    else if (t.date < today) at('overdue').tasks.push(t);
    else if (t.date === today) at('today').tasks.push(t);
    else if (t.date === addDaysYmd(today, 1)) at('tomorrow').tasks.push(t);
    else if (t.date <= addDaysYmd(today, 6)) at(perDay ? 'd' + Math.round((fromYmd(t.date).getTime() - fromYmd(today).getTime()) / 86400000) : 'week').tasks.push(t);
    else at('later').tasks.push(t);
  }
  return g;
}

export default function Tasks() {
  const data = useTasks((s) => s.data);
  const docsVersion = useApp((s) => s.docsVersion);
  const [sel, setSelState] = useState<Sel>(() => readLS<Sel>('sm-tasks-sel', { k: 'smart', id: 'today' }));
  const [allMode, setModeState] = useState<'list' | 'kanban'>(() => readLS('sm-tasks-mode', 'list'));
  const [allGroup, setGroupByState] = useState<GroupBy>(() => readLS('sm-tasks-group', 'date'));
  // у своего фильтра — свой вид; чего в нём нет, берётся из общего
  const curFilter = sel.k === 'filter' ? data?.filters.find((f) => f.id === sel.id) : undefined;
  const mode = curFilter?.view?.mode ?? allMode;
  // список с разделами показывается по разделам, пока в нём не выбрали другое
  const secList = sel.k === 'list' ? data?.lists.find((l) => l.id === sel.id && l.sections?.length) : undefined;
  const groupBy = secList ? (secList.view?.groupBy ?? 'section') : (curFilter?.view?.groupBy ?? allGroup);
  const sortBy = curFilter?.view?.sortBy ?? data?.prefs.sortBy ?? 'date';
  const [query, setQuery] = useState<string | null>(null);
  // телефон, вкладка «Списки»: сам перечень списков; back — список открыли из него, «назад» вернёт к перечню
  const wide = useWide();
  const [browse, setBrowse] = useState(false);
  const [back, setBack] = useState(false);
  const [menu, setMenu] = useState(false);
  const moreBtn = useRef<HTMLButtonElement>(null);
  /** «Выполненные» раскрыты; не трогали (null) — закрыты, а в поиске открыты, если нашлись только они */
  const [showDone, setShowDone] = useState<boolean | null>(null);
  const [mapTasks, setMapTasks] = useState<MapTask[]>([]);
  const [listDlg, setListDlgState] = useState<{ id?: string } | null>(null);
  // новый список — сразу клавиатура (на iPhone — только из того же касания); правка — без неё: чаще меняют цвет
  const setListDlg = (v: { id?: string } | null) => {
    if (v && !v.id) primeKeyboard();
    setListDlgState(v);
  };
  const [filterDlg, setFilterDlg] = useState<TaskFilter | null>(null);
  /** долгое нажатие на фильтр в разделах: его меню */
  const [held, setHeld] = useState<string | null>(null);
  /** открыто окно «Общий доступ» этого списка */
  const [share, setShare] = useState<string | null>(null);
  const shared = useTogether((s) => s.spaces);
  useWatch(sel.k === 'list' ? data?.lists.find((l) => l.id === sel.id)?.share?.id : undefined);
  const [tplOpen, setTplOpen] = useState(false);
  const [shut, toggleShut] = useShut();
  // в группе сначала столько задач (тысячи строк сразу — долго на телефоне)
  const [rowCap, setRowCap] = useState(300);
  const body = useRef<HTMLDivElement>(null);
  // приложение открыто через полночь — «Сегодня» и «Просрочено» сменяются сами
  const today = useToday();

  useEffect(() => {
    void ensureTasks();
    // ушли из раздела — выбор задач сбрасывается
    return endSelect;
  }, []);
  const bulkOn = useBulk((s) => s.ids !== null);
  useEffect(() => {
    let alive = true;
    loadAllDocs()
      .then((docs) => alive && setMapTasks(collectMapTasks(docs)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [docsVersion]);

  const setSel = (s: Sel) => {
    endSelect();
    setRowCap(300);
    setSelState(s);
    writeLS('sm-tasks-sel', s);
    setBack(browse);
    setBrowse(false);
    setShowDone(null);
  };
  // «Без даты» с экрана «Сегодня» или календаря, когда раздел уже открыт
  useEffect(() => {
    const on = (e: Event) => setSel((e as CustomEvent<Sel>).detail);
    window.addEventListener(TASKS_SEL_EVENT, on);
    return () => window.removeEventListener(TASKS_SEL_EVENT, on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setMode = (m: 'list' | 'kanban') => {
    if (curFilter) return setFilterView(curFilter.id, { mode: m });
    setModeState(m);
    writeLS('sm-tasks-mode', m);
  };
  const setGroupBy = (g: GroupBy) => {
    if (curFilter) return setFilterView(curFilter.id, { groupBy: g });
    if (secList) return setListView(secList.id, { groupBy: g });
    setGroupByState(g);
    writeLS('sm-tasks-group', g);
  };
  const setSort = (by: TaskPrefs['sortBy']) => {
    if (!curFilter) return setSortBy(by);
    if (by === 'manual' && sortBy !== 'manual') seedManual(sortBy);
    setFilterView(curFilter.id, { sortBy: by });
  };

  const browsing = browse && !wide;
  const nid: TasksNav = browsing ? 'lists' : navOf(sel);
  const inList = !browsing && nid === 'lists';
  const toLists = () => {
    endSelect();
    setQuery(null);
    setBack(false);
    setBrowse(true);
  };
  useEffect(() => {
    if (!back || wide) return;
    return onBack(() => {
      setBack(false);
      setBrowse(true);
      return true;
    });
  }, [back, wide]);

  // раздел мог исчезнуть (удалили список/тег/фильтр)
  useEffect(() => {
    if (!data) return;
    if ((sel.k === 'list' && !data.lists.some((l) => l.id === sel.id)) || (sel.k === 'filter' && !data.filters.some((f) => f.id === sel.id)) || (sel.k === 'tag' && !allTags(data).includes(sel.id)))
      setSel({ k: 'smart', id: 'today' });
  }, [data, sel]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    if (!data) return c;
    for (const s of SMART) c['smart:' + s.id] = data.tasks.filter((t) => isActive(t) && inSelection(data, { k: 'smart', id: s.id }, t, today)).length;
    // списки и теги — одним проходом по задачам (а не проход на каждый список и тег)
    for (const l of data.lists) c['list:' + l.id] = 0;
    for (const g of allTags(data)) c['tag:' + g] = 0;
    for (const t of data.tasks) {
      if (!isActive(t)) continue;
      if (c['list:' + t.listId] !== undefined) c['list:' + t.listId]++;
      for (const g of t.tags) if (c['tag:' + g] !== undefined) c['tag:' + g]++;
    }
    for (const f of data.filters) c['filter:' + f.id] = data.tasks.filter((t) => isActive(t) && applyFilter(t, f, today)).length;
    const linkedIds = new Set(data.tasks.filter((t) => t.source && !t.deleted).map((t) => t.source!.topicId));
    c['smart:maps'] += mapTasks.filter((m) => m.task.status !== 'done' && !linkedIds.has(m.topicId)).length;
    return c;
  }, [data, today, mapTasks]);

  // поиск — с отложенным текстом: при тысячах задач ввод не подтормаживает
  const deferredQuery = useDeferredValue(query);
  const listView = useMemo(() => {
    if (!data) return null;
    const q = deferredQuery?.trim().toLowerCase();
    const all = data.tasks.filter((t) => (q ? !t.deleted && (t.title + ' ' + (t.notes ?? '') + ' ' + t.tags.join(' ')).toLowerCase().includes(q) : inSelection(data, sel, t, today, true)));
    const active = all.filter((t) => !t.done && !t.wontDo).sort((a, b) => compareTasks(a, b, sortBy));
    const done = all.filter((t) => t.done || t.wontDo).sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
    let effectiveGroup: GroupBy = sel.k === 'smart' && (sel.id === 'tomorrow' || sel.id === 'nodate') && groupBy === 'date' ? 'none' : groupBy;
    if (q && effectiveGroup === 'section') effectiveGroup = 'none';
    const list = sel.k === 'list' ? data.lists.find((l) => l.id === sel.id) : undefined;
    const groups = groupTasks(active, effectiveGroup, data, today, sel.k === 'smart' && sel.id === 'week', list).filter((g) => g.tasks.length || g.section || (mode === 'kanban' && g.drop && g.key !== 'nosection'));
    const listById = new Map(data.lists.map((l) => [l.id, l]));
    return { q, all, active, done, effectiveGroup, groups, listById };
  }, [data, sel, deferredQuery, today, groupBy, mode, sortBy]);

  const preset: Partial<TaskItem> =
    sel.k === 'list'
      ? { listId: sel.id }
      : sel.k === 'tag'
        ? { tags: [sel.id] }
        : sel.k === 'smart' && sel.id === 'today'
          ? { date: today }
          : sel.k === 'smart' && sel.id === 'tomorrow'
            ? { date: addDaysYmd(today, 1) }
            : sel.k === 'smart' && sel.id === 'week'
              ? { date: today }
              : curFilter
                ? filterPreset(curFilter, today)
                : {};
  // срок новой задачи — подсказкой (hintDate), а не молча: его видно и можно убрать
  const add = () => openQuickAdd(sel.k === 'matrix' || browsing ? {} : { ...preset, date: undefined, hintDate: preset.date });
  useSectionNav<TasksNav>('tasks', {
    tabs: TASKS_NAV,
    active: nid,
    deep: inList || !!query,
    onSelect: (id) => (setQuery(null), id === 'lists' ? toLists() : setSel(id === 'matrix' ? { k: 'matrix' } : { k: 'smart', id })),
    action: { label: t('Новая задача'), run: add },
  });

  if (!data || !listView) {
    return (
      <div className="page">
        <div className="page-header">
          <IconTile section="tasks" size="sm" className="ph-tile" />
          <h1>{t('Задачи')}</h1>
        </div>
        <div className="loading">
          <div className="spinner" />
        </div>
      </div>
    );
  }

  const tagNames = allTags(data);
  const curList = sel.k === 'list' ? data.lists.find((l) => l.id === sel.id) : undefined;
  const curShared = curList?.share ? shared[curList.share.id] : undefined;
  const smart = sel.k === 'smart' ? SMART.find((s) => s.id === sel.id) : undefined;
  const title =
    sel.k === 'matrix'
      ? wide
        ? t('Матрица Эйзенхауэра')
        : t('Матрица')
      : sel.k === 'smart'
        ? sel.id === 'completed'
          ? t('Выполненные')
          : sel.id === 'trash'
            ? t('Корзина')
            : !wide && sel.id === 'week' // на телефоне — как на вкладке: «Следующие 7 дней» в шапку не помещается
              ? t('Ближайшие')
              : smart?.name ?? t('Задачи')
        : sel.k === 'list'
          ? (curList?.emoji ? curList.emoji + ' ' : '') + (curList?.name ?? '')
          : sel.k === 'tag'
            ? '#' + sel.id
            : curFilter?.name ?? t('Фильтр');

  const { q, all, active, done, effectiveGroup, groups, listById } = listView;
  const isTrash = sel.k === 'smart' && sel.id === 'trash';
  const doneOpen = showDone ?? (!!q && !active.length);
  const isCompleted = sel.k === 'smart' && sel.id === 'completed';

  // темы карт, у которых уже есть задача с напоминанием, не дублируются в «Из карт»
  const linkedTopics = new Set(data.tasks.filter((t) => t.source && !t.deleted).map((t) => t.source!.topicId));
  const mapList =
    q || sel.k !== 'smart'
      ? []
      : mapTasks.filter((m) => {
          if (m.task.status === 'done' || linkedTopics.has(m.topicId)) return false;
          if (sel.id === 'maps' || sel.id === 'all') return true;
          if (sel.id === 'today') return !!m.task.due && m.task.due <= today;
          if (sel.id === 'tomorrow') return m.task.due === addDaysYmd(today, 1);
          if (sel.id === 'week') return !!m.task.due && m.task.due <= addDaysYmd(today, 6);
          return false;
        });

  const heldFilter = held ? data.filters.find((f) => f.id === held) : undefined;
  const onDrop = (g: Group, id: string) => g.drop && updateTask(id, g.drop);

  const navItem = (key: string, s: Sel, icon: ReactNode, name: string, color?: string, onHold?: () => void, mark?: ReactNode) => {
    const on = JSON.stringify(s) === JSON.stringify(sel) && !q;
    return (
      <NavItem key={key} on={on} color={color} icon={icon} name={name} count={counts[key]} onClick={() => (setQuery(null), setSel(s))} onHold={onHold} mark={mark} />
    );
  };

  const nav = (
    <div className="tk-nav-inner">
      {SMART.filter((s) => !browsing || (s.id !== 'today' && s.id !== 'week')).map((s) => navItem('smart:' + s.id, { k: 'smart', id: s.id }, <s.icon size={18} />, s.name, s.color))}
      {!browsing && navItem('matrix', { k: 'matrix' }, <Grid2x2 size={18} />, t('Матрица Эйзенхауэра'), '#ef4444')}
      <div className="tk-nav-sec">
        <span>{t('Списки')}</span>
        <button className="icon-btn" onClick={() => setListDlg({})} aria-label={t('Новый список')}>
          <Plus />
        </button>
      </div>
      {[...data.lists]
        .sort((a, b) => a.order - b.order)
        .map((l) => navItem('list:' + l.id, { k: 'list', id: l.id }, l.emoji ? <span className="tk-emoji">{l.emoji}</span> : <i className="tk-dot" style={{ background: l.color }} />, l.name, l.color, undefined, l.share && <Users size={15} className="tk-nav-shared" aria-label={t('Общий список')} />))}
      <div className="tk-nav-sec">
        <span>{t('Фильтры')}</span>
        <button className="icon-btn" onClick={() => setFilterDlg({ id: uid(), name: '', color: LIST_COLORS[data.filters.length % LIST_COLORS.length] })} aria-label={t('Новый фильтр')}>
          <Plus />
        </button>
      </div>
      {data.filters.length === 0 && <div className="tk-nav-hint tiny faint">{t('Свои подборки: по спискам, тегам, приоритету и сроку')}</div>}
      {data.filters.map((f) => navItem('filter:' + f.id, { k: 'filter', id: f.id }, <Filter size={17} />, f.name, f.color, () => setHeld(f.id)))}
      {tagNames.length > 0 && (
        <div className="tk-nav-sec">
          <span>{t('Теги')}</span>
        </div>
      )}
      {tagNames.map((g) => navItem('tag:' + g, { k: 'tag', id: g }, <Hash size={17} />, g, data.tagColors[g]))}
      <div className="tk-nav-sep" />
      {navItem('smart:completed', { k: 'smart', id: 'completed' }, <CheckCircle2 size={18} />, t('Выполненные'), '#22c55e')}
      {navItem('smart:trash', { k: 'smart', id: 'trash' }, <Trash2 size={18} />, t('Корзина'), '#94a3b8')}
    </div>
  );

  const manual = sortBy === 'manual';
  /** «Вручную»: «Выше»/«Ниже» в пределах группы и приём перетаскивания на строку (в другую группу — как при падении на неё) */
  const reorderOf = (g: Group, t: TaskItem): Reorder | undefined => {
    if (!manual || t.done || t.wontDo) return undefined;
    const step = (dir: 'up' | 'down') => {
      const s = stepTarget(g.tasks, t.id, dir);
      return s ? () => reorderTask(t.id, s.targetId, s.place) : undefined;
    };
    return {
      up: step('up'),
      down: step('down'),
      drop: (id, place) => {
        if (id === t.id) return;
        if (g.tasks.some((x) => x.id === id)) reorderTask(id, t.id, place);
        else if (g.drop) reorderTask(id, t.id, place, g.drop);
      },
    };
  };

  const renderRows = (ts: TaskItem[], g: Group) => (
    <>
      {ts.slice(0, rowCap).map((t) => (
        <TaskRow key={t.id} task={t} list={listById.get(t.listId)} showList={sel.k !== 'list'} tagColors={data.tagColors} draggable selectable reorder={reorderOf(g, t)} />
      ))}
      {ts.length > rowCap && (
        <button className="tk-more-rows" onClick={() => setRowCap((n) => n + 300)}>
          {t('Показать ещё {n} из {total}', { n: Math.min(300, ts.length - rowCap), total: ts.length - rowCap })}
        </button>
      )}
    </>
  );

  // ---------- разделы списка ----------
  const sections = sectionsOf(curList);
  /** шапку другого раздела положили перед этим разделом или после него */
  const sectionDrop = (g: Group) => (curList && g.section ? (id: string, place: Place) => placeSection(curList.id, id, g.key, place) : undefined);
  const sectionHead = (g: Group, open?: boolean, onToggle?: () => void) =>
    curList && g.section ? (
      <SectionHead listId={curList.id} section={g.section} all={sections} count={g.tasks.length} open={open} onToggle={onToggle} onAdd={onToggle && (() => openQuickAdd({ ...preset, sectionId: g.key }))} />
    ) : undefined;

  /** Задача ушла в другой день или список, здесь её не видно: сказать, где она */
  const sayWhere = (x: TaskItem) => {
    if (isEvent(x) || (!q && inSelection(data, sel, x, today, true))) return;
    const list = data.lists.find((l) => l.id === x.listId);
    toast(t('Добавлено: {n}', { n: [whenLabel(x, today), list?.name].filter(Boolean).join(' · ') }), { label: t('Открыть'), run: () => openTask(x.id) });
  };

  const content = () => {
    if (sel.k === 'matrix' && !q) return <Matrix data={data} />;
    if (isTrash && !q) {
      return (
        <div className="tk-groups">
          {all.length === 0 ? (
            <Empty icon={<Trash2 />} text={t('Корзина пуста')} />
          ) : (
            <section className="tk-group" data-lm="box">
              {all.map((t) => (
                <TaskRow key={t.id} task={t} list={data.lists.find((l) => l.id === t.listId)} tagColors={data.tagColors} />
              ))}
            </section>
          )}
        </div>
      );
    }
    if (isCompleted && !q) return <CompletedView data={data} />;
    return (
      <>
        {!isTrash && (
          <div className="tk-inline-add">
            <SmartInput key={JSON.stringify(sel)} preset={preset} compact onAdded={sayWhere} />
          </div>
        )}
        {mode === 'kanban' ? (
          <div className="tk-kanban">
            {groups.map((g) => (
              <DropZone key={g.key} className="tk-kcol card" onDrop={(id) => onDrop(g, id)} enabled={!!g.drop} section={sectionDrop(g)} across>
                {g.section ? (
                  sectionHead(g)
                ) : (
                  <header className="tk-group-head" style={g.color ? ({ '--gc': g.color } as CSSProperties) : undefined}>
                    <span className="tk-group-title">{g.title}</span>
                    <span className="tk-group-count">{g.tasks.length}</span>
                  </header>
                )}
                <div className="tk-kcol-body" data-lm="">{renderRows(g.tasks, g)}</div>
                {g.drop && (
                  <button className="tk-kcol-add" onClick={() => openQuickAdd({ ...preset, date: undefined, hintDate: preset.date, ...g.drop })}>
                    <Plus size={15} /> {t('Добавить')}
                  </button>
                )}
              </DropZone>
            ))}
            {curList && effectiveGroup === 'section' && <AddSection listId={curList.id} column />}
          </div>
        ) : (
          <div className="tk-groups" data-lm="">
            {groups.map((g) => (
              <Collapsible
                key={g.key}
                title={g.title}
                color={g.color}
                count={g.tasks.length}
                onDrop={g.drop ? (id) => onDrop(g, id) : undefined}
                hideHead={(groups.length === 1 && effectiveGroup === 'none') || g.key === 'nosection'}
                section={sectionDrop(g)}
                head={g.section && sectionHead(g, !shut.includes(g.key), () => toggleShut(g.key))}
                shut={!!g.section && shut.includes(g.key)}
                action={
                  g.key === 'overdue' ? (
                    <button
                      className="tk-group-act"
                      onClick={(e) => {
                        e.stopPropagation();
                        rescheduleTasks(g.tasks.map((x) => x.id), 'today');
                      }}
                    >
                      {t('Перенести на сегодня')}
                    </button>
                  ) : undefined
                }
              >
                {renderRows(g.tasks, g)}
              </Collapsible>
            ))}
            {mapList.length > 0 && (
              <Collapsible title={t('Из карт')} color="#ec4899" count={mapList.length}>
                {mapList.map((m) => (
                  <MapRow key={m.docId + m.topicId} m={m} onToggle={() => toggleMap(m, setMapTasks)} />
                ))}
              </Collapsible>
            )}
            {active.length === 0 && mapList.length === 0 && !groups.length && !(q && done.length) && (
              <Empty icon={q ? <Search /> : <Check />} text={q ? t('Ничего не найдено') : t('Здесь пока нет задач. Добавьте первую!')} />
            )}
            {done.length > 0 && (q || !data.prefs.hideCompleted) && (
              <section className="tk-group tk-done-group" data-lm="box">
                <button className="tk-group-head tk-toggle" onClick={() => setShowDone(!doneOpen)} aria-expanded={doneOpen}>
                  <ChevronDown size={16} className={`tk-caret${doneOpen ? '' : ' shut'}`} />
                  <span className="tk-group-title">{t('Выполненные')}</span>
                  <span className="tk-group-count">{done.length}</span>
                </button>
                {doneOpen && renderRows(done.slice(0, 100), { key: 'done', title: '', tasks: done })}
              </section>
            )}
            {curList && !q && <AddSection listId={curList.id} />}
          </div>
        )}
      </>
    );
  };

  // выбор нескольких: в обычных списках (не в матрице, корзине и выполненных)
  const canBulk = !(sel.k === 'matrix' && !q) && !isTrash && !isCompleted;
  const shownIds = [...groups.flatMap((g) => g.tasks.map((t) => t.id)), ...(doneOpen && (q || !data.prefs.hideCompleted) ? done.slice(0, 100).map((t) => t.id) : [])];

  const exportCurrent = () => void exportTasksIcs(sel.k === 'matrix' ? data.tasks.filter(isActive) : active);

  return (
    <div className="page tk-page">
      <div className="page-header tk-header">
        <IconTile section="tasks" size="sm" className="ph-tile" />
        <button className="tk-title-btn" onClick={() => inList && !wide && toLists()} aria-label={inList && !wide ? t('{name}: назад, {to}', { name: title, to: t('Списки') }) : undefined}>
          {inList && <CaretLeft size={22} weight="bold" className="tk-title-back" aria-hidden="true" />}
          <h1 className="ellipsis">{q ? t('Поиск') : browsing ? t('Списки') : title}</h1>
        </button>
        <div className="grow" />
        {query !== null ? (
          <div className="tk-search">
            <Search size={16} />
            <input autoFocus value={query} placeholder={t('Поиск задач')} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQuery(null)} />
            <button className="icon-btn" onClick={() => setQuery(null)} aria-label={t('Закрыть поиск')}>
              <X />
            </button>
          </div>
        ) : (
          <button className="icon-btn" onClick={() => setQuery('')} aria-label={t('Поиск')}>
            <Search />
          </button>
        )}
        {curList && curList.id !== 'inbox' && query === null && !browsing && <PeopleButton spaceId={curList.share?.id} onClick={() => setShare(curList.id)} />}
        {sel.k !== 'matrix' && !isTrash && !isCompleted && (
          <Segmented
            className="tk-mode"
            label={t('Вид')}
            value={mode}
            onChange={setMode}
            options={[
              { value: 'list', label: <LayoutList size={18} aria-hidden="true" />, title: t('Список') },
              { value: 'kanban', label: <Columns3 size={18} aria-hidden="true" />, title: t('Канбан') },
            ]}
          />
        )}
        <div className="td-pop-anchor">
          <button ref={moreBtn} className="icon-btn" onClick={() => setMenu(true)} aria-label={t('Ещё')} aria-haspopup="menu" aria-expanded={menu}>
            <MoreHorizontal />
          </button>
          {menu && (
            <Menu anchor={moreBtn} align="end" label={t('Ещё')} className="tk-menu" onClose={() => setMenu(false)}>
            {/* телефон: вид — здесь, а не второй строкой шапки */}
            {sel.k !== 'matrix' && !isTrash && !isCompleted && !browsing && (
              <div className="nav-phone">
                <div className="td-pop-label">{t('Вид')}</div>
                {(
                  [
                    ['list', t('Список')],
                    ['kanban', t('Канбан')],
                  ] as const
                ).map(([k, l]) => (
                  <button key={k} className={mode === k ? 'active' : ''} onClick={() => setMode(k)}>
                    {mode === k ? <Check size={16} /> : <span className="tk-sp" />} {l}
                  </button>
                ))}
              </div>
            )}
            <div className="td-pop-label">{t('Сортировка')}</div>
            {(
              [
                ['date', t('По дате')],
                ['priority', t('По приоритету')],
                ['title', t('По названию')],
                ['created', t('Сначала новые')],
                ['manual', t('Вручную')],
              ] as const
            ).map(([k, l]) => (
              <button key={k} className={sortBy === k ? 'active' : ''} onClick={() => setSort(k)}>
                {sortBy === k ? <Check size={16} /> : <span className="tk-sp" />} {l}
              </button>
            ))}
            <div className="td-pop-label">{t('Группировка')}</div>
            {(
              [
                ...(secList ? [['section', t('По разделам')] as const] : []),
                ['date', t('По дате')],
                ['priority', t('По приоритету')],
                ...(secList ? [] : [['list', t('По спискам')] as const]),
                ['none', t('Без групп')],
              ] as const
            ).map(([k, l]) => (
              <button key={k} className={groupBy === k ? 'active' : ''} onClick={() => setGroupBy(k)}>
                {groupBy === k ? <Check size={16} /> : <span className="tk-sp" />} {l}
              </button>
            ))}
            <div className="sep" />
            <button onClick={() => setTplOpen(true)}>
              <LayoutTemplate size={16} /> {t('Из шаблона…')}
            </button>
            {canBulk && (
              <button onClick={() => startSelect()}>
                <CheckSquare size={16} /> {t('Выбрать задачи')}
              </button>
            )}
            <button onClick={() => setPrefs({ hideCompleted: !data.prefs.hideCompleted })}>
              <Layers size={16} /> {data.prefs.hideCompleted ? t('Показывать выполненные') : t('Скрыть выполненные')}
            </button>
            <button onClick={exportCurrent}>
              <CalendarPlus size={16} /> {t('Экспорт в календарь (.ics)')}
            </button>
            <button onClick={() => useApp.getState().go('calendar')}>
              <CalendarDays size={16} /> {t('Открыть календарь')}
            </button>
            {curList && (
              <>
                <div className="sep" />
                <button onClick={() => void askSection(curList.id)}>
                  <Rows3 size={16} /> {t('Добавить раздел')}
                </button>
                <button onClick={() => setListDlg({ id: curList.id })}>
                  <Pencil size={16} /> {t('Изменить список')}
                </button>
                {curList.id !== 'inbox' && (
                  <button onClick={() => setShare(curList.id)}>
                    <Users size={16} /> {t('Общий доступ')}
                  </button>
                )}
                {curList.id !== 'inbox' && (
                  <button
                    className="danger"
                    onClick={async () => {
                      // у общего списка «удалить» — это выйти или закрыть доступ, а не удалить задачи у всех
                      if (curShared) return void (await leaveList(curShared, curList.name));
                      if (await confirmDialog(t('Удалить список «{name}»?', { name: curList.name }), t('Задачи списка будут перемещены в корзину.'), { danger: true, okText: t('Удалить') })) deleteList(curList.id);
                    }}
                  >
                    <Trash2 size={16} /> {!curShared ? t('Удалить список') : curShared.owner ? t('Закрыть общий доступ') : t('Выйти из списка')}
                  </button>
                )}
              </>
            )}
            {sel.k === 'tag' && (
              <>
                <div className="sep" />
                <button
                  onClick={async () => {
                    const v = await askText(t('Переименовать тег'), { value: sel.id });
                    const n = v?.trim().replace(/^#/, '').replace(/\s+/g, '_');
                    if (n && n !== sel.id) {
                      renameTag(sel.id, n);
                      setSel({ k: 'tag', id: n });
                    }
                  }}
                >
                  <Pencil size={16} /> {t('Переименовать тег')}
                </button>
                <div className="tk-colors">
                  {LIST_COLORS.map((c) => (
                    <button key={c} className="kb-swatch" style={{ backgroundColor: c }} onClick={() => useTasks.getState().data && setTagColor(sel.id, c)} aria-label={c} />
                  ))}
                </div>
                <button
                  className="danger"
                  onClick={async () => {
                    if (await confirmDialog(t('Удалить тег #{tag}?', { tag: sel.id }), t('Тег будет убран из всех задач.'), { danger: true, okText: t('Удалить') })) deleteTag(sel.id);
                  }}
                >
                  <Trash2 size={16} /> {t('Удалить тег')}
                </button>
              </>
            )}
            {curFilter && (
              <>
                <div className="sep" />
                <button onClick={() => saveFilter({ ...curFilter, onToday: !curFilter.onToday })}>
                  {curFilter.onToday ? <Check size={16} /> : <Sun size={16} />} {t('Показывать на «Сегодня»')}
                </button>
                <button onClick={() => setFilterDlg(curFilter)}>
                  <Pencil size={16} /> {t('Изменить фильтр')}
                </button>
                <button className="danger" onClick={() => removeFilter(curFilter)}>
                  <Trash2 size={16} /> {t('Удалить фильтр')}
                </button>
              </>
            )}
            {isTrash && (
              <>
                <div className="sep" />
                <button
                  className="danger"
                  onClick={async () => {
                    if (await confirmDialog(t('Очистить корзину?'), t('Задачи будут удалены навсегда.'), { danger: true, okText: t('Очистить@@trash') })) emptyTrash();
                  }}
                >
                  <Trash2 size={16} /> {t('Очистить корзину')}
                </button>
              </>
            )}
            </Menu>
          )}
        </div>
      </div>

      <div className="tk-layout">
        <aside className="tk-nav">{nav}</aside>
        <div className="page-body tk-main" ref={body}>
          {browsing && !q ? <div className="tk-browse tk-nav-sheet">{nav}</div> : content()}
        </div>
        <ListMotion root={body} scope={JSON.stringify([sel, mode, q, groupBy, browsing])} />
      </div>

      {tplOpen && <TaskTemplatesSheet preset={sel.k === 'matrix' || isTrash || isCompleted ? {} : preset} onClose={() => setTplOpen(false)} />}
      {bulkOn && canBulk ? (
        <BulkBar visible={shownIds} />
      ) : (
        <button className="tk-fab" onClick={add} aria-label={t('Новая задача')}>
          <Plus size={26} />
        </button>
      )}

      {heldFilter && (
        <Menu title={heldFilter.name} label={t('Действия с фильтром')} onClose={() => setHeld(null)}>
          <MenuItem icon={<Sun />} checked={!!heldFilter.onToday} onClick={() => saveFilter({ ...heldFilter, onToday: !heldFilter.onToday })}>
            {t('Показывать на «Сегодня»')}
          </MenuItem>
          <MenuItem icon={<Pencil />} onClick={() => setFilterDlg(heldFilter)}>
            {t('Изменить фильтр')}
          </MenuItem>
          <MenuItem icon={<Trash2 />} danger onClick={() => removeFilter(heldFilter)}>
            {t('Удалить фильтр')}
          </MenuItem>
        </Menu>
      )}
      {share && <ShareSheet listId={share} onClose={() => setShare(null)} />}
      {listDlg && <ListDialog id={listDlg.id} onClose={() => setListDlg(null)} onCreated={(id) => setSel({ k: 'list', id })} />}
      {filterDlg && (
        <FilterDialog
          filter={filterDlg}
          data={data}
          onClose={() => setFilterDlg(null)}
          onSave={(f) => {
            saveFilter(f);
            setFilterDlg(null);
            setSel({ k: 'filter', id: f.id });
          }}
        />
      )}
    </div>
  );
}

/** Удалить фильтр (сами задачи остаются); вернуть — из уведомления */
function removeFilter(f: TaskFilter) {
  deleteFilter(f.id);
  toast(t('Фильтр «{name}» удалён', { name: f.name }), { label: t('Вернуть'), run: () => restoreFilter(f) });
}

/** Строка раздела; у фильтра долгое нажатие или правая кнопка — меню */
function NavItem({ on, color, icon, name, count, onClick, onHold, mark }: { on: boolean; color?: string; icon: ReactNode; name: string; count?: number; onClick: () => void; onHold?: () => void; mark?: ReactNode }) {
  const press = useLongPress(() => onHold?.());
  return (
    <button className={`tk-nav-item${on ? ' active' : ''}`} onClick={onClick} style={color ? ({ '--nc': color } as CSSProperties) : undefined} {...(onHold ? press : {})}>
      <span className="tk-nav-ico">{icon}</span>
      <span className="grow ellipsis">{name}</span>
      {mark}
      {!!count && <span className="tk-nav-count">{count}</span>}
    </button>
  );
}

function setTagColor(tag: string, color: string) {
  import('../tasks/store').then(({ mutateTasks }) => mutateTasks((d) => void (d.tagColors[tag] = color)));
}

async function toggleMap(m: MapTask, set: (fn: (ts: MapTask[]) => MapTask[]) => void) {
  const done = m.task.status !== 'done';
  if (done) playDoneSound();
  const patch = done ? { status: 'done' as const, progress: 100 } : { status: 'todo' as const };
  set((ts) => ts.map((x) => (x.docId === m.docId && x.topicId === m.topicId ? { ...x, task: { ...x.task, ...patch } } : x)));
  await updateMapTask(m.docId, m.topicId, patch).catch(() => undefined);
}

function MapRow({ m, onToggle }: { m: MapTask; onToggle: () => void }) {
  const today = todayYmd();
  return (
    <div className="tk-row-wrap">
      <div className="tk-row" onClick={() => void openDoc(m.docId, m.topicId)}>
        <TaskCheck task={{ done: m.task.status === 'done', priority: (m.task.priority ?? 0) as Priority }} onToggle={onToggle} />
        <div className="tk-body">
          <div className="tk-title">{m.text || t('Без названия')}</div>
          <div className="tk-meta">
            {m.task.due && <span className={`tk-when${m.task.due < today ? ' overdue' : m.task.due === today ? ' today' : ''}`}>{dayLabel(m.task.due, today)}</span>}
            <Network size={12} className="tk-mi" />
            <span className="ellipsis">
              {m.docTitle}
              {m.path.length > 0 && ' › ' + m.path.slice(-2).join(' › ')}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function Collapsible({
  title,
  color,
  count,
  children,
  onDrop,
  hideHead,
  action,
  head,
  shut,
  section,
}: {
  action?: ReactNode;
  /** своя шапка (раздел списка) вместо обычной; свёрнут — shut */
  head?: ReactNode;
  shut?: boolean;
  section?: (id: string, place: Place) => void;
  title: string;
  color?: string;
  count: number;
  children: ReactNode;
  onDrop?: (id: string) => void;
  hideHead?: boolean;
}) {
  const [open, setOpen] = useState(true);
  return (
    <DropZone className="tk-group" onDrop={onDrop} enabled={!!onDrop} section={section}>
      {head}
      {!hideHead && !head && (
        <div className="tk-group-head" style={color ? ({ '--gc': color } as CSSProperties) : undefined}>
          <button className="tk-toggle tk-group-toggle" onClick={(e) => moveAround([e.currentTarget], () => setOpen(!open))} aria-expanded={open}>
            <ChevronDown size={16} className={`tk-caret${open ? '' : ' shut'}`} />
            <span className="tk-group-title">{title}</span>
            <span className="tk-group-count">{count}</span>
          </button>
          {action}
        </div>
      )}
      {(head ? !shut : open) && children}
    </DropZone>
  );
}

/** Приёмник перетаскивания задач: мышью (drag-and-drop) и пальцем (touchDrag) */
function DropZone({ className, children, onDrop, enabled, section, across }: {
  className: string;
  children: ReactNode;
  onDrop?: (id: string) => void;
  enabled: boolean;
  /** раздел списка: на него кладут шапку другого раздела — перед ним или после */
  section?: (id: string, place: Place) => void;
  /** разделы стоят в ряд (канбан), а не друг под другом */
  across?: boolean;
}) {
  const [over, setOver] = useState(false);
  const [side, setSide] = useState<Place | null>(null);
  const ref = useRef<HTMLElement>(null);
  const dropRef = useRef(onDrop);
  useEffect(() => {
    dropRef.current = onDrop;
  });
  useEffect(() => {
    if (!enabled || !ref.current) return;
    return registerDropZone({ el: ref.current, onDrop: (id) => dropRef.current?.(id), setOver });
  }, [enabled]);
  const secRef = useRef(section);
  useEffect(() => {
    secRef.current = section;
  });
  const halfOf = (x: number, y: number): Place => {
    const r = ref.current!.getBoundingClientRect();
    return (across ? x > r.left + r.width / 2 : y > r.top + r.height / 2) ? 'after' : 'before';
  };
  const isSection = !!section;
  useEffect(() => {
    if (!isSection || !ref.current) return;
    return registerDropZone({
      el: ref.current,
      kind: 'section',
      onDrop: (id, pt) => secRef.current?.(id, halfOf(pt?.x ?? 0, pt?.y ?? 0)),
      setOver: (v) => !v && setSide(null),
      hover: (x, y) => setSide(halfOf(x, y)),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSection, across]);
  return (
    <section
      ref={ref}
      data-lm={className === 'tk-group' ? 'box' : undefined}
      className={`${className}${over ? ' drop-over' : ''}${side ? ` sec-${side}${across ? ' across' : ''}` : ''}`}
      onDragOver={(e) => {
        if (section && e.dataTransfer.types.includes('text/sm-section')) {
          e.preventDefault();
          return setSide(halfOf(e.clientX, e.clientY));
        }
        if (!enabled || !e.dataTransfer.types.includes('text/sm-task')) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => (setOver(false), setSide(null))}
      onDrop={(e) => {
        setOver(false);
        setSide(null);
        const sec = e.dataTransfer.getData('text/sm-section');
        if (sec && section) {
          e.preventDefault();
          return section(sec, halfOf(e.clientX, e.clientY));
        }
        // уже принято строкой («Вручную», TaskRow)
        if ((e.nativeEvent as DragEvent & { smRow?: boolean }).smRow) return;
        const id = e.dataTransfer.getData('text/sm-task');
        if (id && onDrop) {
          e.preventDefault();
          onDrop(id);
        }
      }}
    >
      {children}
    </section>
  );
}

function Empty({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <div className="empty tk-empty">
      <div className="tk-empty-ico">{icon}</div>
      <div>{text}</div>
    </div>
  );
}

// ---------- Матрица Эйзенхауэра ----------

function Matrix({ data }: { data: TasksData }) {
  const active = data.tasks.filter(isActive).sort((a, b) => compareTasks(a, b, 'date'));
  return (
    <div className="tk-matrix">
      {QUADRANTS.map((qd) => {
        const ts = active.filter((t) => quadrantOf(t) === qd.q);
        return (
          <DropZone key={qd.q} className="tk-quad card" enabled onDrop={(id) => updateTask(id, { priority: qd.priority })}>
            <header className="tk-quad-head" style={{ '--gc': qd.color } as CSSProperties}>
              <span className="tk-quad-num">{['I', 'II', 'III', 'IV'][qd.q - 1]}</span>
              <div className="grow">
                <div className="tk-quad-title">{qd.title}</div>
                <div className="tiny faint">{qd.hint}</div>
              </div>
              <span className="tk-group-count">{ts.length}</span>
            </header>
            <div className="tk-quad-body" data-lm="">
              {ts.map((t) => (
                <TaskRow key={t.id} task={t} list={data.lists.find((l) => l.id === t.listId)} showList={false} tagColors={data.tagColors} draggable />
              ))}
              {ts.length === 0 && <div className="tiny faint tk-quad-empty">{t('Нет задач')}</div>}
            </div>
            <div className="tk-quad-add">
              <SmartInput preset={{ priority: qd.priority }} compact />
            </div>
          </DropZone>
        );
      })}
    </div>
  );
}

// ---------- Выполненные ----------

function CompletedView({ data }: { data: TasksData }) {
  const today = todayYmd();
  const taskById = new Map(data.tasks.map((x) => [x.id, x]));
  const listById = new Map(data.lists.map((l) => [l.id, l]));
  const entries = [...data.log].sort((a, b) => b.at - a.at).slice(0, 400);
  const byDay = new Map<string, typeof entries>();
  for (const e of entries) {
    const d = new Date(e.at);
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    byDay.set(k, [...(byDay.get(k) ?? []), e]);
  }
  if (!entries.length) return <Empty icon={<CheckCircle2 />} text={t('Выполненных задач пока нет')} />;
  return (
    <div className="tk-groups">
      {[...byDay.entries()].map(([day, es]) => (
        <section key={day} className="tk-group">
          <div className="tk-group-head">
            <span className="tk-group-title">
              {dayLabel(day, today)} · {longDate(day).split(', ')[1]}
            </span>
            <span className="tk-group-count">{es.length}</span>
          </div>
          {es.map((e, i) => {
            const task = taskById.get(e.taskId);
            const list = listById.get(e.listId);
            return (
              <div key={e.taskId + e.at + i} className="tk-row-wrap">
                <div className="tk-row is-done" onClick={() => task && openTask(task.id)}>
                  <span className="tk-check on static">
                    <Check size={13} strokeWidth={3.2} />
                  </span>
                  <div className="tk-body">
                    <div className="tk-title">{e.title}</div>
                    <div className="tk-meta">
                      {new Date(e.at).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' })}
                      {task?.repeat && t(' · повторяющаяся')}
                    </div>
                  </div>
                  {list && (
                    <span className="tk-list-dot">
                      <i style={{ background: list.color }} />
                      <span className="ellipsis">{list.name}</span>
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}

// ---------- Диалоги списков и фильтров ----------

const EMOJIS = ['📥', '🏡', '💼', '🛒', '🎯', '📚', '💪', '✈️', '💡', '🎨', '💰', '❤️', '🎓', '🧘', '🍳', '🚗', '🎮', '🐾'];

/** Ссылка на поле набора по id: Field не отдаёт ref, а окну нужен initialFocus */
function useFieldRef(id: string): RefObject<HTMLElement | null> {
  return useMemo(
    () => ({
      get current() {
        return document.getElementById(id);
      },
    }),
    [id],
  );
}

function ListDialog({ id, onClose, onCreated }: { id?: string; onClose: () => void; onCreated: (id: string) => void }) {
  const data = useTasks((s) => s.data)!;
  const cur = id ? data.lists.find((l) => l.id === id) : undefined;
  const [first] = useState(() => ({ name: cur?.name ?? '', color: cur?.color ?? LIST_COLORS[data.lists.length % LIST_COLORS.length], emoji: cur?.emoji }));
  const [name, setName] = useState(first.name);
  const [color, setColor] = useState(first.color);
  const [emoji, setEmoji] = useState<string | undefined>(first.emoji);
  const fieldId = useId();
  const field = useFieldRef(fieldId);
  const ok = !!name.trim();
  const save = () => {
    const n = name.trim();
    if (!n) return;
    if (cur) updateList(cur.id, { name: n, color, emoji });
    else {
      const l = addList(n, color, emoji);
      if (l) onCreated(l.id);
    }
    onClose();
  };
  return (
    <Sheet
      title={cur ? t('Изменить список') : t('Новый список')}
      width={460}
      className="tk-list-sheet"
      onClose={onClose}
      dirty={name !== first.name || color !== first.color || emoji !== first.emoji}
      onSave={save}
      initialFocus={cur ? undefined : field}
      primary={{ label: cur ? t('Сохранить') : t('Создать'), onClick: save, disabled: !ok }}
    >
      <Field
        id={fieldId}
        label={t('Название')}
        value={name}
        placeholder={t('Напр. «Покупки», «Проект X»')}
        onChange={setName}
        enterKeyHint="done"
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          // иначе Enter после закрытия нажмёт «+», к которому вернулся фокус, — и откроет окно снова
          e.preventDefault();
          save();
        }}
      />
      <div className="tk-sh-label" id={fieldId + '-ico'}>
        {t('Значок')}
      </div>
      <div className="tk-emojis" role="radiogroup" aria-labelledby={fieldId + '-ico'}>
        <button type="button" role="radio" aria-checked={!emoji} aria-label={t('Без значка')} className={`tk-emoji-btn${!emoji ? ' on' : ''}`} onClick={() => setEmoji(undefined)}>
          <i className="tk-dot" style={{ background: color }} />
        </button>
        {EMOJIS.map((e) => (
          <button type="button" role="radio" aria-checked={emoji === e} key={e} className={`tk-emoji-btn${emoji === e ? ' on' : ''}`} onClick={() => setEmoji(e)}>
            {e}
          </button>
        ))}
      </div>
      <div className="tk-sh-label" id={fieldId + '-col'}>
        {t('Цвет')}
      </div>
      <div className="tk-sh-colors" role="radiogroup" aria-labelledby={fieldId + '-col'}>
        {LIST_COLORS.map((c, i) => (
          <button
            type="button"
            role="radio"
            aria-checked={c === color}
            key={c}
            className={`tk-sh-color${c === color ? ' on' : ''}`}
            style={{ '--c': c } as CSSProperties}
            onClick={() => setColor(c)}
            aria-label={t('Цвет {n}', { n: i + 1 })}
          >
            <i aria-hidden="true">{c === color && <Check size={16} strokeWidth={3} />}</i>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

const MAX_MINUTES = [15, 30, 60, 120];

const WHEN_OPTIONS: [WhenFilter | 'next' | 'past', string][] = [
  ['any', t('Любой срок')],
  ['overdue', t('Просроченные')],
  ['today', t('Сегодня и просроченные')],
  ['tomorrow', t('Завтра')],
  ['week', t('Ближайшие 7 дней')],
  ['next', t('Ближайшие дни…')],
  ['past', t('За последние дни…')],
  ['hasdate', t('Есть срок')],
  ['nodate', t('Без срока')],
];

function FilterDialog({ filter, data, onClose, onSave }: { filter: TaskFilter; data: TasksData; onClose: () => void; onSave: (f: TaskFilter) => void }) {
  const [f, setF] = useState<TaskFilter>(filter);
  const tags = allTags(data);
  const setDays = (days: NonNullable<TaskFilter['days']>) => setF({ ...f, days, when: oldWhen(days) });
  const setWhen = (v: WhenFilter | 'next' | 'past') => (v === 'next' || v === 'past' ? setDays({ dir: v, n: f.days?.n ?? 14 }) : setF({ ...f, when: v, days: undefined }));
  const matched = data.tasks.filter((t) => isActive(t) && applyFilter(t, f, todayYmd())).length;
  const fieldId = useId();
  const field = useFieldRef(fieldId);
  const ok = !!f.name.trim();
  const save = () => {
    if (ok) onSave({ ...f, name: f.name.trim() });
  };
  /** Enter в поле — сохранить (preventDefault: фокус вернётся к «+», и Enter не должен открыть окно снова) */
  const enter = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing || !ok) return;
    e.preventDefault();
    save();
  };
  return (
    <Sheet
      title={filter.name ? t('Изменить фильтр') : t('Новый фильтр')}
      width={520}
      size="tall"
      className="tk-filter-sheet"
      onClose={onClose}
      dirty={JSON.stringify(f) !== JSON.stringify(filter)}
      onSave={save}
      initialFocus={filter.name ? undefined : field}
      foot={
        <div className="sh-actions tk-filter-foot">
          <span className="tk-filter-n" aria-live="polite">
            {t('Подходит задач: {n}', { n: matched })}
          </span>
          <button type="button" className="btn sh-btn btn-primary" data-role="primary" disabled={!ok} onClick={save}>
            {t('Сохранить')}
          </button>
        </div>
      }
    >
      <Field id={fieldId} label={t('Название')} value={f.name} placeholder={t('Напр. «Срочное по работе»')} onChange={(name) => setF({ ...f, name })} enterKeyHint="done" onKeyDown={enter} />
      <div className="tk-sh-label">
        {t('Списки')} <small>{t('второе касание — «кроме»')}</small>
      </div>
      <div className="tk-sh-chips">
        {data.lists.map((l) => (
          <PickChip key={l.id} state={pickOf(f.lists, f.notLists, l.id)} onClick={() => setF({ ...f, ...named(nextPick(f.lists, f.notLists, l.id), 'lists', 'notLists') })}>
            {l.emoji ? `${l.emoji} ${l.name}` : l.name}
          </PickChip>
        ))}
      </div>
      {tags.length > 0 && (
        <>
          <div className="tk-sh-label">{t('Теги')}</div>
          <div className="tk-sh-chips">
            {tags.map((g) => (
              <PickChip key={g} state={pickOf(f.tags, f.notTags, g)} onClick={() => setF({ ...f, ...named(nextPick(f.tags, f.notTags, g), 'tags', 'notTags') })}>
                #{g}
              </PickChip>
            ))}
          </div>
        </>
      )}
      <div className="tk-sh-label">{t('Приоритет')}</div>
      <div className="tk-sh-chips">
        {([1, 2, 3, 0] as const).map((p) => (
          <PickChip key={p} state={pickOf<number>(f.priorities, f.notPriorities, p)} onClick={() => setF({ ...f, ...named(nextPick<number>(f.priorities, f.notPriorities, p), 'priorities', 'notPriorities') })}>
            {p ? PRIORITY_META[p].label : t('Без приоритета')}
          </PickChip>
        ))}
      </div>
      <div className="tk-sh-gap" />
      <Choice label={t('Срок')} value={f.days ? f.days.dir : (f.when ?? 'any')} options={WHEN_OPTIONS.map(([value, label]) => ({ value, label }))} onChange={setWhen} inline />
      {f.days && (
        <div className="tk-sh-row">
          <span>{f.days.dir === 'next' ? t('Сколько дней вперёд') : t('Сколько дней назад')}</span>
          <Stepper value={f.days.n} min={1} max={DAYS_MAX} onChange={(n) => setDays({ dir: f.days!.dir, n })} format={(n) => nw(n, 'день', 'дня', 'дней')} label={t('Сколько дней')} />
        </div>
      )}
      <div className="tk-sh-label">{t('Длительность')}</div>
      <div className="tk-sh-chips">
        {MAX_MINUTES.map((m) => (
          <Chip key={m} selected={f.maxMinutes === m} onClick={() => setF({ ...f, maxMinutes: f.maxMinutes === m ? undefined : m })}>
            {t('до {time}', { time: durationLabel(m) })}
          </Chip>
        ))}
      </div>
      <div className="tk-sh-gap" />
      <Field label={t('Содержит текст')} value={f.query ?? ''} placeholder={t('Необязательно')} onChange={(q) => setF({ ...f, query: q || undefined })} enterKeyHint="done" onKeyDown={enter} />
      <div className="tk-sh-row">
        <span>
          {t('Показывать на «Сегодня»')}
          <small>{t('Сколько задач в фильтре — рядом с планом дня')}</small>
        </span>
        <Switch checked={!!f.onToday} onChange={(v) => setF({ ...f, onToday: v || undefined })} label={t('Показывать на «Сегодня»')} />
      </div>
    </Sheet>
  );
}

/** Имена полей для пары «выбрано / кроме» */
const named = <T, A extends string, B extends string>(p: { yes?: T[]; no?: T[] }, a: A, b: B) => ({ [a]: p.yes, [b]: p.no }) as Record<A | B, T[] | undefined>;

/** Чип фильтра на три состояния: нет → выбран → «кроме» (зачёркнут) */
function PickChip({ state, onClick, children }: { state: ReturnType<typeof pickOf>; onClick: () => void; children: ReactNode }) {
  return (
    <Chip selected={!!state} onClick={onClick} icon={state === 'no' ? <Ban size={15} aria-hidden="true" /> : undefined}>
      {state === 'no' ? (
        <>
          <span className="sr-only">{t('кроме')} </span>
          <s>{children}</s>
        </>
      ) : (
        children
      )}
    </Chip>
  );
}
