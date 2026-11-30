// Английский словарь: «Сегодня», уровни. Русский текст из кода → перевод.
const d: Record<string, string> = {
  'Новый уровень {n} — «{title}»': 'New level {n} — “{title}”',
  'Новый уровень': 'New level',
  'Свернуть месяц': 'Collapse month',
  'Показать месяц': 'Show month',
  'На этот день задач нет': 'No tasks for this day',
  'Смахните вправо — готово, влево — удалить': 'Swipe right to complete, left to delete',
  'Смахните вправо — готово, влево — пропустить': 'Swipe right to complete, left to skip',
  'Понятно': 'Got it',
  'Перенесено на завтра: {n}': 'Moved to tomorrow: {n}',
  'Дата убрана: {n}': 'Date removed: {n}',
  'Оставлены как есть, вы их уже изменили: {n}': 'Left as is because you already changed them: {n}',
  'Разобрать…': 'Sort out…',
  'Разобрать просроченные': 'Sort out overdue tasks',
  'У повторяющихся переносится только этот повтор, остальные — по расписанию. «Без даты» для них недоступно: от даты считаются повторы.': 'For repeating tasks, only this occurrence moves; the rest stay on schedule. “No date” isn’t available for them because repeats are counted from the date.',
  'Показать шаги': 'Show steps',
  'На сегодня задач нет. С чего начнём?': 'No tasks for today. Where shall we start?',
  'Добавить задачу': 'Add a task',
  'Завести привычку': 'Start a habit',
  'Сказать голосом': 'Use your voice',
};
export default d;
