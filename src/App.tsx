import { lazy, Suspense, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { isPhoneTab, phoneTab, useApp, type PhoneTab, type View } from './store/appStore';
import { TAB_INFO } from './store/phoneNav';
import { tabIcon } from './ui/tabIcons';
import { listDocs, loadSettings, saveDoc } from './store/db';
import { get as idbGet, set as idbSet } from './store/kv';
import { welcomeDoc } from './templates';
import { DialogHost, closeTopOverlay } from './ui/dialogs';
import { installFocusManager } from './ui/focusManager';
import { AuthGate } from './ui/AuthGate';
import Home from './views/Home';
import { flushSave } from './store/docStore';
import { ensureTasks, flushTasks, openTask, useTasks } from './tasks/store';
import { UpdatePrompt } from './ui/UpdateDialog';
import { initAppUpdates } from './ui/appUpdate';
import { isActive } from './tasks/model';
import { todayYmd } from './utils/mapTasks';
import { SearchHost, SearchNavButton } from './search/SearchHost';
import { closeSearch } from './search/state';
import { applyAppearance } from './ui/appearance';
import { initMotion, motionLite } from './ui/motionMode';
import { Skeleton } from './ui/Skeleton';
import { initLargeTitles } from './ui/navbar';
import { VoiceFab, VoiceNavButton } from './voice/VoiceButton';
import { SyncDot, SyncNavButton } from './ui/SyncBadge';
import { closeVoice, useVoice } from './voice/state';
import { SectionIcon, type SectionId } from './ui/icons';
import { SidebarSimple, type Icon } from '@phosphor-icons/react';
import { CaretLeft } from './ui/dirIcons';
import './ui/appearance.css';
import './app.css';
import './ui/devices.css';
import './ui/kit/press.css';
import './ui/rtl.css';
import { installTapFeedback } from './ui/kit/tapFeedback';
import { Toast } from './ui/Toast';
import { mark, whenIdle } from './perf';
import { initLock } from './ui/lock';
import { LockScreen } from './ui/LockScreen';
import { ViewBoundary } from './ui/ViewBoundary';
import { t } from './i18n/index';
import { initPlace } from './store/place';
import { preload } from './ui/chunkGuard';
import { HostBoundary } from './ui/HostBoundary';

// код-пароль — до первой отрисовки: содержимое не мелькнёт перед экраном блокировки
initLock();
// и лёгкий режим движения: тяжёлый фон и размытие не мелькнут
initMotion();

const Today = lazy(() => import('./views/Today'));
const More = lazy(() => import('./views/More'));
const Editor = lazy(() => import('./editor/Editor'));
const Board = lazy(() => import('./views/Board'));
const Planner = lazy(() => import('./views/Planner'));
const Habits = lazy(() => import('./views/Habits'));
const Settings = lazy(() => import('./views/Settings'));
const Tasks = lazy(() => import('./views/Tasks'));
const Calendar = lazy(() => import('./views/Calendar'));
const Focus = lazy(() => import('./views/Focus'));
const Notes = lazy(() => import('./views/Notes'));
const Goals = lazy(() => import('./views/Goals'));
const Finance = lazy(() => import('./views/Finance'));
const Assistant = lazy(() => import('./views/Assistant'));
const Progress = lazy(() => import('./views/Progress'));
const Health = lazy(() => import('./views/Health'));
const VoiceHost = lazy(() => import('./voice/VoiceSheet'));
const OnboardingHost = lazy(() => import('./onboarding/OnboardingHost'));
// поздравления с уровнем, достижениями и серией — в любом разделе
const ProgressWatcher = lazy(() => import('./progress/ProgressWatcher'));
// окна задач и напоминаний — отдельными модулями: при запуске не нужны
const TaskDetailHost = lazy(() => import('./tasks/ui/TaskDetail').then((m) => ({ default: m.TaskDetailHost })));
const QuickAddHost = lazy(() => import('./tasks/ui/QuickAdd').then((m) => ({ default: m.QuickAddHost })));
// полноэкранный фокус; посреди строгой сессии нужен сразу, не дожидаясь отложенного запуска
const FocusHost = lazy(() => import('./focus/FocusHost'));
const strictOnStart = (() => {
  try {
    return !!localStorage.getItem('sm-focus')?.includes('"strict":true');
  } catch {
    return false;
  }
})();
// сам экран — сразу, а не после FocusHost: иначе на медленном телефоне долго видна заглушка
if (strictOnStart) void import('./focus/FocusLayer').catch(() => {});
const SupportHost = lazy(() => import('./ui/Support').then((m) => ({ default: m.SupportHost })));
const ReminderStack = lazy(() => import('./tasks/ui/Reminders').then((m) => ({ default: m.ReminderStack })));

/** Широкий экран (боковая панель видна целиком) */
const WIDE = '(min-width: 761px)';
const subscribeWide = (cb: () => void) => {
  const mq = window.matchMedia(WIDE);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};
const isWide = () => window.matchMedia(WIDE).matches;

/** Боковая панель компьютера: все разделы */
const NAV: { id: Extract<View, SectionId>; label: string }[] = [
  { id: 'today', label: t('Сегодня') },
  { id: 'home', label: t('Карты') },
  { id: 'tasks', label: t('Задачи') },
  { id: 'calendar', label: t('Календарь') },
  { id: 'habits', label: t('Привычки') },
  { id: 'health', label: t('Здоровье') },
  { id: 'assistant', label: t('Ассистент') },
  { id: 'notes', label: t('Заметки') },
  { id: 'goals', label: t('Цели') },
  { id: 'finance', label: t('Финансы') },
  { id: 'progress', label: t('Прогресс') },
  { id: 'focus', label: t('Фокус') },
  { id: 'board', label: t('Доска') },
  { id: 'settings', label: t('Настройки') },
];


/** Разделы из карточек: у остальных заготовка на время загрузки — список */
const CARD_VIEWS = new Set<View>(['today', 'home', 'board', 'habits', 'focus', 'goals', 'finance', 'progress', 'health']);

let welcomeStarted = false;
/** Второстепенное (напоминания, виджеты, push, таймер фокуса, окна задач) уже запущено — после первой отрисовки */
let deferredStarted = false;

export default function App() {
  const view = useApp((s) => s.view);
  const go = useApp((s) => s.go);
  const voiceOpen = useVoice((s) => s.open);
  const theme = useApp((s) => s.settings.theme);
  const accent = useApp((s) => s.settings.accent);
  const glass = useApp((s) => s.settings.glass);
  const backdrop = useApp((s) => s.settings.backdrop);
  useEffect(() => applyAppearance({ accent, glass, backdrop }), [accent, glass, backdrop]);
  const [deferred, setDeferred] = useState(deferredStarted);
  // боковая панель свёрнута до значков (компьютер и планшет); читаем сразу — без вспышки полной панели
  const [mini, setMini] = useState(() => {
    try {
      return localStorage.getItem('sm-side-mini') === '1';
    } catch {
      return false;
    }
  });
  const miniLabel = mini ? t('Развернуть панель') : t('Свернуть панель');
  const wide = useSyncExternalStore(subscribeWide, isWide);
  const taskOpen = useTasks((s) => !!s.openTaskId);
  // нужен только до отложенного запуска (потом окно быстрого ввода и так в DOM): иначе каждое его открытие перерисовывало бы весь экран
  const quickAdd = useTasks((s) => !deferred && !!s.quickAdd);
  const backTab = useApp((s) => s.backTab);
  const tabs = useApp((s) => s.tabs);
  const tab = backTab ?? phoneTab(view, tabs);
  // панель телефона: три раздела на выбор · (микрофон после второго) · «Ещё»
  const phoneTabs: PhoneTab[] = [...tabs, 'more'];
  const todayCount = useTasks((s) => {
    const t = todayYmd();
    return s.data ? s.data.tasks.filter((x) => isActive(x) && !!x.date && x.date <= t).length : 0;
  });

  useEffect(() => {
    mark('app-mounted');
    // приложение закрыла система или страницу перезагрузили — вернуться на то же место
    initPlace();
    installFocusManager();
    initLargeTitles();
    installTapFeedback();
    loadSettings()
      .then((s) => useApp.setState({ settings: s }))
      // общие настройки с других устройств (тема, цвет, модель ИИ…)
      .then(() => import('./store/sharedPrefs'))
      .then((m) => m.initSharedPrefs())
      .catch(() => {});
    // задачи (счётчик на вкладке «Задачи»)
    void ensureTasks();
    // аккаунт и синхронизация между устройствами (экран входа ждёт только чтения аккаунта)
    void import('./store/cloudWire').then((m) => m.setupCloud()).catch(() => {});
    // приложение открыли ссылкой: карта из мессенджера или возврат после входа через Google/Apple
    void import('./native/deepLinks').then((m) => m.initDeepLinks()).catch(() => {});
    // остальное — когда первый экран уже отрисован: не мешает запуску
    whenIdle(() => {
      if (deferredStarted) return;
      deferredStarted = true;
      mark('deferred');
      setDeferred(true);
      // напоминания, календарь телефона; push-напоминания (iPhone/веб); таймер фокуса; виджеты и «Поделиться»
      void ensureTasks()
        .then(() => import('./tasks/sync'))
        .then((m) => m.initTaskSync())
        .catch(() => {});
      void import('./store/push').then((m) => m.ensurePush()).catch(() => {});
      void import('./tasks/focusTimer').then((m) => m.initFocusTimer()).catch(() => {});
      void import('./native/widget').then((m) => m.initWidget()).catch(() => {});
      // карта по ссылке (#map=…) и обновление открытой чужой карты
      void import('./share/open').then((m) => m.initShare()).catch(() => {});
      // шаги и сон из «Здоровья» (если подключено) — отметить привычки
      void import('./health/connect').then((m) => m.syncHealthOnStart()).catch(() => {});
      // приложение на Android упало в прошлый раз — отправить причину в отчёт об ошибках
      void import('./native/crashLog').then((m) => m.reportLastCrash()).catch(() => {});
      // работа ИИ, отложенная без связи (пересказ статьи, разбор голосовой мысли)
      void import('./notes/aiQueue').then((m) => m.initAiQueue()).catch(() => {});
    }, 1500);
    // первая карта-подсказка при первом запуске
    if (!welcomeStarted) {
      welcomeStarted = true;
      void (async () => {
        if (await idbGet('welcomed')) return;
        // отметка — только после сохранения карты: прерванный первый запуск не оставит пустой список
        if (!(await listDocs()).length) {
          await saveDoc(welcomeDoc());
          useApp.setState({ docsVersion: Date.now() });
        }
        await idbSet('welcomed', true);
      })();
    }
    // заранее подгружаем редактор и разделы, чтобы карта открывалась мгновенно (после запуска)
    const early = setTimeout(() => {
      // быстрый ввод и окно задачи с месяцем и лентой времени: первое раскрытие не ждёт загрузки модулей
      preload(() => import('./tasks/ui/QuickAdd'));
      preload(() => import('./tasks/ui/TaskDetail'));
      // слабому телефону память дороже: разделы загрузятся, когда их откроют
      if (motionLite()) return;
      preload(() => import('./editor/Editor'));
      preload(() => import('./views/Board'));
      preload(() => import('./views/Tasks'));
      preload(() => import('./views/Calendar'));
      preload(() => import('./views/Habits'));
    }, 2500);
    // новая версия: окно «Доступно обновление» (сайт, APK, Google Play, App Store)
    initAppUpdates();
    // Escape — верхнему окну или меню: шаг назад внутри него, а если некуда — закрыть. Слушаем всплытие, а не захват:
    // то, что внутри окна, успевает забрать Escape себе (preventDefault) — набор цифр, подсказки в поле.
    // На document — раньше слушателей window: разделам под окном (выбор задач, карта) этот Escape уже не достаётся
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
      if (closeTopOverlay()) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    document.addEventListener('keydown', onEsc);
    const save = () => {
      void flushSave();
      void flushTasks();
      void import('./finance/store').then((m) => m.flushFinance()).catch(() => {});
      void import('./goals/store').then((m) => m.flushGoals()).catch(() => {});
    };
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', save);
    return () => {
      clearTimeout(early);
      document.removeEventListener('keydown', onEsc);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', save);
    };
  }, []);

  useEffect(() => {
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      // для следующего запуска: index.html ставит тему до загрузки приложения (без вспышки другой темы)
      try {
        localStorage.setItem('sm-theme', theme);
      } catch {
        /* хранилище недоступно */
      }
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#000000' : '#f2f2f7');
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  // Ctrl/Cmd+\ — свернуть или развернуть боковую панель (не во время набора текста)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '\\' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.isComposing) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      setMini((m) => !m);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem('sm-side-mini', mini ? '1' : '0');
    } catch {
      /* хранилище недоступно */
    }
  }, [mini]);

  // кнопка «назад» на Android
  useEffect(() => {
    history.replaceState({ view }, '');
  }, [view]);

  return (
    <div className="app">
      {view !== 'editor' && (
        <nav className={`sidebar ${mini ? 'mini' : ''}`}>
          <div className="brand">
            <img src="./icon.svg" alt="" width={30} height={30} />
            <span>SuperMind</span>
            <button className="side-toggle" onClick={() => setMini(!mini)} title={miniLabel} aria-label={miniLabel} aria-expanded={!mini}>
              <SidebarSimple size={20} />
            </button>
          </div>
          <SearchNavButton />
          <VoiceNavButton />
          {/* неотправленные в облако изменения — только когда есть повод */}
          <SyncNavButton />
          {NAV.map((n) => (
            <button key={n.id} className={`nav-item ${view === n.id ? 'active' : ''}`} onClick={() => go(n.id)} title={n.label} aria-label={n.label} aria-current={view === n.id ? 'page' : undefined}>
              <span className="nav-ico">
                <SectionIcon section={n.id} size={24} weight={view === n.id ? 'fill' : 'regular'} />
                {n.id === 'tasks' && todayCount > 0 && <i className="nav-badge">{todayCount > 99 ? '99+' : todayCount}</i>}
              </span>
              <span>{n.label}</span>
            </button>
          ))}
        </nav>
      )}
      {view !== 'editor' && !wide && (
        <nav className="tabbar" aria-label={t('Разделы')}>
          {phoneTabs.map((id, i) => (
            <PhoneTabButton
              key={id}
              label={TAB_INFO[id].label}
              icon={tabIcon(id)}
              active={tab === id}
              badge={id === 'today' || (id === 'tasks' && !tabs.includes('today')) ? todayCount : 0}
              sync={id === 'more'}
              onClick={() => go(id)}
              after={i === 1 ? <VoiceFab /> : null}
            />
          ))}
        </nav>
      )}
      {/* раздел внутри вкладки (задачи, финансы, цели…) — назад к вкладке */}
      {view !== 'editor' && !wide && !isPhoneTab(view, tabs) && (
        <button className="phone-back" onClick={() => go(tab)}>
          <CaretLeft size={17} weight="bold" />
          {TAB_INFO[tab].title}
        </button>
      )}
      <main className="app-main">
        <ViewBoundary key={view}>
        {/* карта открывается сразу холстом — ей заготовка не подходит */}
        <Suspense fallback={view === 'editor' ? <div className="loading"><div className="spinner" /></div> : <Skeleton page kind={CARD_VIEWS.has(view) ? 'cards' : 'list'} />}>
          {view === 'today' && <Today />}
          {view === 'more' && <More />}
          {view === 'home' && <Home />}
          {view === 'editor' && <Editor />}
          {view === 'board' && <Board />}
          {view === 'planner' && <Planner />}
          {view === 'habits' && <Habits />}
          {view === 'settings' && <Settings />}
          {view === 'tasks' && <Tasks />}
          {view === 'calendar' && <Calendar />}
          {view === 'focus' && <Focus />}
          {view === 'notes' && <Notes />}
          {view === 'goals' && <Goals />}
          {view === 'finance' && <Finance />}
          {view === 'assistant' && <Assistant />}
          {view === 'progress' && <Progress />}
          {view === 'health' && <Health />}
        </Suspense>
        </ViewBoundary>
      </main>
      {taskOpen && (
        <HostBoundary onFail={() => openTask(null)}>
          <TaskDetailHost />
        </HostBoundary>
      )}
      {/* окно быстрого добавления всегда в DOM (фокус на iPhone) — но после первой отрисовки */}
      {(deferred || quickAdd) && (
        <HostBoundary onFail={() => useTasks.setState({ quickAdd: null })}>
          <QuickAddHost />
        </HostBoundary>
      )}
      {deferred && (
        <HostBoundary>
          <ReminderStack />
        </HostBoundary>
      )}
      {deferred && (
        <HostBoundary>
          <SupportHost />
        </HostBoundary>
      )}
      <HostBoundary onFail={closeSearch}>
        <SearchHost />
      </HostBoundary>
      {voiceOpen && (
        <HostBoundary onFail={closeVoice}>
          <VoiceHost />
        </HostBoundary>
      )}
      <AuthGate />
      <DialogHost />
      {(deferred || strictOnStart) && (
        <HostBoundary>
          <FocusHost />
        </HostBoundary>
      )}
      <LockScreen />
      {deferred && (
        <HostBoundary>
          <OnboardingHost />
        </HostBoundary>
      )}
      {deferred && (
        <HostBoundary>
          <ProgressWatcher />
        </HostBoundary>
      )}
      {/* «Доступно обновление»: всплывает при заходе; в редакторе, фокусе, при входе и т. п. ждёт */}
      <UpdatePrompt />
      <Toast />
    </div>
  );
}

function PhoneTabButton({ label, icon: I, active, badge, sync, onClick, after }: { label: string; icon: Icon; active: boolean; badge: number; sync: boolean; onClick: () => void; after: ReactNode }) {
  return (
    <>
      <button className={`tab-item${active ? ' active' : ''}`} onClick={onClick} aria-current={active ? 'page' : undefined}>
        <span className="nav-ico">
          <I size={26} weight={active ? 'fill' : 'regular'} />
          {badge > 0 && <i className="nav-badge">{badge > 99 ? '99+' : badge}</i>}
          {sync && <SyncDot />}
        </span>
        <span>{label}</span>
      </button>
      {after}
    </>
  );
}
