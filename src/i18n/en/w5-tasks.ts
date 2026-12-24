// Английский словарь: задачи — звук выполнения, проценты подзадач, события (пожелания №13, №19, №24)
const d: Record<string, string> = {
  // ── звук выполнения задачи
  'Звук выполнения': 'Completion sound',
  'Короткий сигнал, когда отмечаете задачу. В беззвучном режиме телефона молчит': 'A short chime when you check off a task. Silent when your phone is on silent',
  // ── проценты подзадач
  'Подзадачи: {n} из {m}': 'Subtasks: {n} of {m}',
  'Готово подзадач': 'Subtasks done',
  'Все подзадачи готовы': 'All subtasks done',
  'Осталось {n} из {m}': '{n} of {m} left',
  // ── события (№13): тип «Событие» рядом с «Задачей»
  'Задача или событие': 'Task or event',
  'Название события': 'Event name',
  'Что за событие?': "What's the event?",
  'Новое событие': 'New event',
  'Новая задача или событие': 'New task or event',
  'Событие напомнит в своё время, отмечать его не нужно': "An event reminds you on time, there's nothing to check off",
  'событий: {n}': 'events: {n}',
  '. Событие: {title} в {time}': '. Event: {title} at {time}',
  '. Событие: {title}': '. Event: {title}',
  'События: {what} и ещё {n}': 'Events: {what} and {n} more',
  'Событие: {what}': 'Event: {what}',
  'Событие добавлено в календарь': 'Event added to the calendar',
};
export default d;
