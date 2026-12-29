export type ID = string;

/** Структура (раскладка) карты — как в Xmind */
export type StructureType =
  | 'map' // классическая карта: ветви в обе стороны
  | 'logic-right' // логическая схема вправо
  | 'logic-left' // логическая схема влево
  | 'org' // орг-структура вниз
  | 'tree' // дерево (отступами)
  | 'timeline' // горизонтальная временная шкала
  | 'fishbone' // диаграмма Исикавы
  | 'brace'; // скобочная схема

export type ShapeType =
  | 'rounded'
  | 'rect'
  | 'pill'
  | 'ellipse'
  | 'diamond'
  | 'hexagon'
  | 'underline'
  | 'none';

export type LineStyle = 'curve' | 'straight' | 'elbow' | 'rounded-elbow' | 'taper';

export interface TopicStyle {
  fill?: string;
  textColor?: string;
  borderColor?: string;
  borderWidth?: number;
  shape?: ShapeType;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  lineColor?: string;
  lineStyle?: LineStyle;
  lineWidth?: number;
}

export type TaskStatus = 'todo' | 'doing' | 'done';

export interface TaskInfo {
  status: TaskStatus;
  /** 0 — нет, 1 — высокий, 2 — средний, 3 — низкий */
  priority?: number;
  /** YYYY-MM-DD */
  start?: string;
  /** YYYY-MM-DD */
  due?: string;
  assignee?: string;
  /** 0..100 */
  progress?: number;
}

export interface TopicImage {
  src: string; // data URL
  w: number;
  h: number;
}

/**
 * Место ветки, выбранное вручную (полусвободная раскладка): с какой стороны родителя, зазор между блоками
 * и сдвиг центра поперёк — в точках при плотности 1. Это пожелание: раскладка сама не даёт веткам наложиться.
 * Направления — «как если бы родитель рос вправо (вниз)»: перенесли ветвь на другую сторону карты — место отразится.
 */
export interface TopicPos {
  dir: 'left' | 'right' | 'up' | 'down';
  gap: number;
  off: number;
}

export interface Topic {
  id: ID;
  text: string;
  /** сторона для основных тем в «Интеллект-карте» */
  side?: 'left' | 'right';
  /** место, выбранное вручную; нет — тема стоит автоматически */
  pos?: TopicPos;
  children: Topic[];
  collapsed?: boolean;
  style?: TopicStyle;
  /** id маркеров из markers.ts */
  markers?: string[];
  labels?: string[];
  note?: string;
  link?: string;
  image?: TopicImage;
  task?: TaskInfo;
}

export interface FloatingTopic extends Topic {
  /** смещение относительно центра центральной темы */
  x: number;
  y: number;
}

export interface Relationship {
  id: ID;
  from: ID;
  to: ID;
  label?: string;
  color?: string;
  dashed?: boolean;
  /** изгиб (смещение контрольной точки от середины) */
  bend?: number;
}

export interface Boundary {
  id: ID;
  /** тема, поддерево которой обводится */
  topicId: ID;
  label?: string;
  color?: string;
}

export interface Summary {
  id: ID;
  /** тема, поддерево которой подытоживается */
  topicId: ID;
  text: string;
  color?: string;
}

export interface Sheet {
  id: ID;
  title: string;
  root: Topic;
  floating: FloatingTopic[];
  relationships: Relationship[];
  boundaries: Boundary[];
  summaries: Summary[];
  structure: StructureType;
  themeId: string;
  /** Радужные ветви */
  rainbow?: boolean;
  lineStyle?: LineStyle;
  /** Формы по умолчанию для уровней (перекрывают тему оформления) */
  shapes?: { main?: ShapeType; sub?: ShapeType };
  /** Плотность: расстояния между темами */
  spacing?: number;
  background?: string;
}

export interface MindDoc {
  id: ID;
  title: string;
  sheets: Sheet[];
  activeSheet: ID;
  createdAt: number;
  updatedAt: number;
  /** когда пароль сняли (явно, на этом или другом устройстве): только тогда открытая версия заменяет зашифрованную */
  unlockedAt?: number;
}

/** Мета-информация для списка документов (хранится отдельно) */
export interface DocMeta {
  id: ID;
  title: string;
  createdAt: number;
  updatedAt: number;
  starred?: boolean;
  locked?: boolean;
  /** имя папки в списке карт; пусто — без папки */
  folder?: string;
  topicCount?: number;
  /** цвет карточки (из темы) */
  accent?: string;
  trashed?: boolean;
  /** когда меняли звёздочку/корзину (для синхронизации) */
  metaAt?: number;
  /** миниатюра для списка карт: центральная тема и основные ветви первого листа */
  preview?: DocPreview;
}

/** Миниатюра карты (короткие тексты — чтобы индекс карт оставался маленьким) */
export interface DocPreview {
  /** центральная тема */
  r: string;
  /** структура листа */
  s: StructureType;
  /** основные ветви: текст, цвет, сторона (1 — слева), есть ли подтемы */
  k: { t: string; c: string; l?: 1; d?: 1 }[];
  /** сколько ветвей не поместилось */
  more?: number;
}

/** Зашифрованный документ */
export interface LockedDoc {
  id: ID;
  locked: true;
  salt: string;
  iv: string;
  data: string;
  /** когда менялась карта (для синхронизации: свежая версия побеждает) */
  updatedAt?: number;
}

// ---------- Ежедневник и доска задач ----------

export interface PlannerTask {
  id: ID;
  text: string;
  done: boolean;
  /** HH:MM, необязательно */
  time?: string;
  priority?: number;
}

export interface PlannerDay {
  journal: string;
  mood?: string;
  tasks: PlannerTask[];
  /** id привычек, выполненных в этот день */
  habits?: ID[];
  /** счётчики привычек с целью на день (id → сколько раз), напр. «стакан воды ×8» */
  habitCounts?: Record<ID, number>;
  /** id привычек, пропущенных в этот день по уважительной причине (серия не рвётся) */
  skipped?: ID[];
  /** ритуал дня пройден: утром «спланировать», вечером «закрыть день» (когда, мс) */
  ritual?: { am?: number; pm?: number };
  /** только у понедельника: план недели — до 3 главных результатов */
  week?: WeekGoal[];
  /** id привычек «бросить», по которым в этот день был срыв (старые версии поле не знают и не ломаются) */
  slips?: ID[];
  /** запись к отметке привычки: id → «3 × 15, 40 кг»; пустая строка — запись стёрли (для слияния) */
  habitNotes?: Record<ID, string>;
  /** что повлияло на настроение: готовые метки — кодом ('f:sport'), свои — текстом; пустой список — сняли все */
  factors?: string[];
  /** ночь, которая кончилась в этот день: когда легли и когда встали, мс (0 — отметку сняли) */
  sleep?: { bed?: number; up?: number };
  /** когда день меняли (для синхронизации: свежая версия дня побеждает) */
  updatedAt?: number;
}

/** Главный результат недели (план недели): текст и отметка «получилось» */
export interface WeekGoal {
  id: ID;
  text: string;
  done?: boolean;
  /** результат взят из шага цели: отметка закрывает этот шаг (старые версии поля не знают) */
  goalId?: ID;
  /** шаг, этап без шагов или задача цели */
  stepId?: ID;
  /** отмечено вместе с шагом: сняли отметку с шага — снимется и здесь */
  viaStep?: boolean;
}

/** Часть дня, в которой показывается привычка */
export type HabitPart = 'morning' | 'day' | 'evening' | 'any';

/** Как часто: каждый день, по дням недели, N раз в неделю или раз в N дней */
export type HabitFreq = 'daily' | 'weekdays' | 'weekly' | 'every';

/** Пауза привычки: дни с from по to включительно */
export interface HabitPause {
  from: string;
  to: string;
}

export interface Habit {
  id: ID;
  name: string;
  color: string;
  /** вид: нет — обычная «завести»; 'quit' — «бросить» (счётчик дней без срыва, срывы — в PlannerDay.slips) */
  kind?: 'quit';
  /** для kind = 'quit': с какого дня не делаю (YYYY-MM-DD); нет — с дня создания */
  quitFrom?: string;
  /** для kind = 'quit': сколько тратили в день, в основной валюте финансов (для «сэкономлено ≈ …») */
  quitCost?: number;
  /** эмодзи */
  icon?: string;
  /** время напоминания HH:MM (если не задано — напоминание во время привычки `time`) */
  remind?: string;
  /** не напоминать, даже если указано время привычки */
  remindOff?: boolean;
  /** частота; нет — каждый день */
  freq?: HabitFreq;
  /** для freq = 'weekdays': дни недели 0..6 (0 — воскресенье) */
  days?: number[];
  /** для freq = 'weekly': сколько раз в неделю */
  perWeek?: number;
  /** для freq = 'every': раз в столько дней (2–30) */
  everyDays?: number;
  /** для freq = 'every': с какого дня отсчёт (YYYY-MM-DD) */
  everyFrom?: string;
  /** порядок, заданный вручную (меньше — выше); у привычек со временем порядок по времени */
  order?: number;
  /** время привычки HH:MM */
  time?: string;
  /**
   * несколько раз в день («таблетки утром и вечером»): времена HH:MM по порядку, от 2.
   * Хранится и как счётчик: target = times.length, time = times[0] — старые версии видят счётчик.
   */
  times?: string[];
  /** длительность, минут */
  duration?: number;
  /** часть дня; нет — по времени или «любое время» */
  part?: HabitPart;
  /** цель на день (раз), для привычек-счётчиков; нет или 1 — простая отметка */
  target?: number;
  /** единица счёта, напр. «стакан» */
  unit?: string;
  /** паузы (больничный, отпуск): дни с from по to включительно (YYYY-MM-DD) — не по плану и серию не рвут */
  pauses?: HabitPause[];
  /** описание, свободный текст в несколько строк («3 подхода по 15 приседаний…»); у обычной и у «бросить» */
  note?: string;
  /** в архиве: не показывается, история сохранена */
  archived?: boolean;
  /** удалена (отметка для синхронизации, чтобы привычка не вернулась с другого устройства) */
  deleted?: boolean;
  createdAt?: number;
  /** время изменения — при синхронизации побеждает свежее */
  updatedAt?: number;
}

export interface PlannerData {
  days: Record<string, PlannerDay>;
  habits: Habit[];
}

export interface BoardColumn {
  id: ID;
  title: string;
  /** колонки todo/doing/done связаны со статусами задач в картах */
  status?: TaskStatus;
  color?: string;
  updatedAt?: number;
}

export interface BoardCard {
  id: ID;
  columnId: ID;
  title: string;
  description?: string;
  priority?: number;
  due?: string;
  labels?: string[];
  checklist?: { id: ID; text: string; done: boolean }[];
  order: number;
  createdAt: number;
  updatedAt?: number;
}

export interface BoardData {
  columns: BoardColumn[];
  cards: BoardCard[];
  /** удалённые карточки и колонки (id → когда) — синхронизация не вернёт их */
  gone?: Record<string, number>;
}

export interface Settings {
  theme: 'system' | 'light' | 'dark';
  language: 'ru';
  /** цвет акцента (ACCENTS в ui/appearance.ts) */
  accent?: string;
  /** версия цвета по умолчанию: 2 — «Стандарт» (синий Apple) вместо прежнего изумрудного */
  accentV?: number;
  /** «soft» — лёгкое стекло, «liquid» — Liquid Glass */
  glass?: 'soft' | 'liquid';
  /** фон приложения */
  backdrop?: 'gradient' | 'aurora' | 'plain';
}
