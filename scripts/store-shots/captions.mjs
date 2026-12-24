// Подписи к скриншотам магазинов (по текстам store/aso-1.59.md и «Что нового» 1.60).

/** Порядок снимков в магазинах: номер файла NN-scene.png */
export const ORDER = ['map', 'ritual', 'today', 'habits', 'tasks', 'focus', 'finance', 'notes', 'matrix', 'calendar'];
export const ACCENT = {
  map: '#8b5cf6',
  ritual: '#f59e0b',
  today: '#3b82f6',
  tasks: '#ef4444',
  matrix: '#f97316',
  habits: '#ec4899',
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
    ritual: ['Спланируйте день за 2 минуты', 'Хвосты, загрузка дня и план недели'],
    today: ['Задачи, привычки и бюджет в одном приложении', 'Весь день на одном экране'],
    tasks: ['Задачи с приоритетами', 'Напоминания, повторы и подзадачи'],
    matrix: ['Матрица Эйзенхауэра', 'Срочное и важное — в четырёх квадрантах'],
    habits: ['Трекер привычек', 'Серии, счётчики и «бросить» вредное'],
    focus: ['Помодоро со звуками', '13 звуков: дождь, лес, прибой, кафе'],
    finance: ['Учёт расходов и бюджеты', 'Счета, валюты, подписки и долги'],
    notes: ['Заметки со ссылками', 'Папки, шаблоны и [[связи]] как в Obsidian'],
    calendar: ['Календарь и ежедневник', 'Месяц, неделя, 3 дня и день'],
  },
  en: {
    map: ['Free mind maps', '8 layouts, opens and saves Xmind'],
    ritual: ['Plan your day in 2 minutes', 'Leftovers, day load and a weekly plan'],
    today: ['Tasks, habits & budget in one app', 'Your whole day on one screen'],
    tasks: ['To-do list with priorities', 'Reminders, repeats and subtasks'],
    matrix: ['Eisenhower matrix', 'Urgent and important in four quadrants'],
    habits: ['Habit tracker', 'Streaks, counters and habits to quit'],
    focus: ['Pomodoro with sounds', '13 sounds: rain, forest, surf, café'],
    finance: ['Expense tracker & budgets', 'Accounts, currencies, subscriptions, debts'],
    notes: ['Notes with links', 'Folders, templates and [[wiki links]]'],
    calendar: ['Calendar & planner', 'Month, week, 3-day and day views'],
  },
  kk: {
    map: ['Тегін ой карталары', '8 құрылым, Xmind импорты мен экспорты'],
    ritual: ['Күнді 2 минутта жоспарлаңыз', 'Қалған істер, күн жүктемесі, апта жоспары'],
    today: ['Тапсырмалар, әдеттер және бюджет бір қолданбада', 'Бүкіл күн бір экранда'],
    tasks: ['Басымдығы бар тапсырмалар', 'Еске салғыштар, қайталаулар, ішкі тапсырмалар'],
    matrix: ['Эйзенхауэр матрицасы', 'Шұғыл әрі маңызды — төрт бөлікте'],
    habits: ['Әдет трекері', 'Сериялар, санауыштар және «тастау» әдеттері'],
    focus: ['Дыбыстары бар помодоро', '13 дыбыс: жаңбыр, орман, толқын, кафе'],
    finance: ['Шығындар есебі және бюджет', 'Шоттар, валюталар, жазылымдар, қарыздар'],
    notes: ['Сілтемелері бар жазбалар', 'Бумалар, үлгілер және [[сілтемелер]]'],
    calendar: ['Күнтізбе және күнделік', 'Ай, апта, 3 күн және күн'],
  },
  es: {
    map: ['Mapas mentales gratis', '8 estructuras, abre y guarda Xmind'],
    ritual: ['Planea tu día en 2 minutos', 'Pendientes, carga del día y plan semanal'],
    today: ['Tareas, hábitos y gastos en una sola app', 'Todo tu día en una pantalla'],
    tasks: ['Lista de tareas con prioridades', 'Recordatorios, repeticiones y subtareas'],
    matrix: ['Matriz de Eisenhower', 'Lo urgente y lo importante en cuatro cuadrantes'],
    habits: ['Seguimiento de hábitos', 'Rachas, contadores y hábitos para dejar'],
    focus: ['Pomodoro con sonidos', '13 sonidos: lluvia, bosque, olas, cafetería'],
    finance: ['Control de gastos y presupuestos', 'Cuentas, monedas, suscripciones y deudas'],
    notes: ['Notas con enlaces', 'Carpetas, plantillas y [[enlaces wiki]]'],
    calendar: ['Calendario y agenda', 'Mes, semana, 3 días y día'],
  },
};

// остальные языки — из lang/<код>.json (там же демо-данные для seed.ts)
const { readdirSync, readFileSync } = await import('node:fs');
const LANG_DIR = new URL('./lang/', import.meta.url);
for (const f of readdirSync(LANG_DIR).filter((x) => x.endsWith('.json'))) CAPTIONS[f.slice(0, -5)] = JSON.parse(readFileSync(new URL(f, LANG_DIR), 'utf8')).captions;
