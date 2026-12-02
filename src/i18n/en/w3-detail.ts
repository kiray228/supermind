// Английский словарь: окно задачи (src/tasks/ui/TaskDetail, src/tasks/ui/detail) и окно «Когда» (src/tasks/ui/when/WhenSheet)
const d: Record<string, string> = {
  // ── окно «Когда»: док (≤ 7 знаков) и табло
  'Напомн.': 'Remind',
  'Повтор@@dock': 'Repeat',
  'Повтор': 'Repeat',
  'Ежедн.': 'Daily',
  'Еженед.': 'Weekly',
  'Ежемес.': 'Monthly',
  'Ежегод.': 'Yearly',
  'Вовремя': 'On time',
  '{n} дн.': '{n} d',
  'Выберите день или оставьте без даты': 'Pick a day or leave it without a date',
  // ── окно задачи
  'Свойства задачи': 'Task properties',
  'Подзадачи': 'Subtasks',
  '{n} из {m}': '{n} of {m}',
  'выбрать день': 'pick a day',
  'указать время': 'set a time',
  'без напоминания': 'no reminder',
  'Убрать дату, время и повтор': 'Remove date, time and repeat',
  'Название задачи': 'Task title',
  'Действия с задачей': 'Task actions',
  'Черновик по вашим заметкам': 'A draft from your notes',
  // ── несколько задач в окне «Когда»
  'Разные дни': 'Different days',
  'разное время': 'different times',
  'Время и напоминания у каждой задачи останутся свои': 'Each task keeps its own time and reminders',
  'День у каждой задачи останется свой': 'Each task keeps its own day',
  // ── «Сделать с ИИ»
  'Пожелания': 'Wishes',
};
export default d;
