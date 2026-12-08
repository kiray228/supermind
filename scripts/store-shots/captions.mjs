// Подписи к скриншотам магазинов (по текстам store/aso-1.59.md).

/** Порядок снимков в магазинах: номер файла NN-scene.png */
export const ORDER = ['map', 'today', 'tasks', 'matrix', 'habits', 'focus', 'finance', 'notes', 'calendar'];
export const ACCENT = {
  map: '#8b5cf6',
  today: '#3b82f6',
  tasks: '#ef4444',
  matrix: '#f97316',
  habits: '#f59e0b',
  focus: '#6366f1',
  finance: '#22c55e',
  notes: '#eab308',
  calendar: '#06b6d4',
};

/** экраны с тёмным фоном: строка состояния и полоска «домой» — белые */
export const DARK = new Set(['focus']);

export const CAPTIONS = {
  ru: {
    map: ['Интеллект-карты бесплатно', '8 структур, импорт и экспорт Xmind'],
    today: ['Задачи, привычки и бюджет в одном приложении', 'Весь день на одном экране'],
    tasks: ['Задачи с приоритетами', 'Напоминания, повторы и подзадачи'],
    matrix: ['Матрица Эйзенхауэра', 'Срочное и важное — в четырёх квадрантах'],
    habits: ['Трекер привычек', 'Серии, счётчики и пауза без потери серии'],
    focus: ['Помодоро со звуками', 'Дождь, лес, океан, камин и кафе'],
    finance: ['Учёт расходов и бюджеты', 'Счета, валюты, подписки и долги'],
    notes: ['Заметки со ссылками', 'Папки, шаблоны и [[связи]] как в Obsidian'],
    calendar: ['Календарь и ежедневник', 'Месяц, неделя, 3 дня и день'],
  },
  en: {
    map: ['Free mind maps', '8 layouts, opens and saves Xmind'],
    today: ['Tasks, habits & budget in one app', 'Your whole day on one screen'],
    tasks: ['To-do list with priorities', 'Reminders, repeats and subtasks'],
    matrix: ['Eisenhower matrix', 'Urgent and important in four quadrants'],
    habits: ['Habit tracker', 'Streaks, counters and pauses that keep them'],
    focus: ['Pomodoro with sounds', 'Rain, forest, ocean, fireplace and café'],
    finance: ['Expense tracker & budgets', 'Accounts, currencies, subscriptions, debts'],
    notes: ['Notes with links', 'Folders, templates and [[wiki links]]'],
    calendar: ['Calendar & planner', 'Month, week, 3-day and day views'],
  },
  kk: {
    map: ['Тегін ой карталары', '8 құрылым, Xmind импорты мен экспорты'],
    today: ['Тапсырмалар, әдеттер және бюджет бір қолданбада', 'Бүкіл күн бір экранда'],
    tasks: ['Басымдығы бар тапсырмалар', 'Еске салғыштар, қайталаулар, ішкі тапсырмалар'],
    matrix: ['Эйзенхауэр матрицасы', 'Шұғыл әрі маңызды — төрт бөлікте'],
    habits: ['Әдет трекері', 'Сериялар, санауыштар және серияны үзбейтін үзіліс'],
    focus: ['Дыбыстары бар помодоро', 'Жаңбыр, орман, мұхит, от және кафе'],
    finance: ['Шығындар есебі және бюджет', 'Шоттар, валюталар, жазылымдар, қарыздар'],
    notes: ['Сілтемелері бар жазбалар', 'Бумалар, үлгілер және [[сілтемелер]]'],
    calendar: ['Күнтізбе және күнделік', 'Ай, апта, 3 күн және күн'],
  },
};
