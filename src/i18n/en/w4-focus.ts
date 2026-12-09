// Английский словарь: фокус волны 1 (метки и «Куда ушло время», оценка дня, расписание, дыхание на перерыве)
const d: Record<string, string> = {
  // ── дыхание
  'Вдох': 'Inhale',
  'Задержка': 'Hold',
  'Выдох': 'Exhale',
  'Подышать 1 мин': 'Breathe for 1 min',
  'Дыхание 1 мин': 'Breathe for 1 min',
  'Ритм дыхания': 'Breathing rhythm',
  'Квадрат 4-4-4-4': 'Box 4-4-4-4',
  'Минута прошла. Можно возвращаться.': 'That was a minute. You can get back to it.',
  'Ритм {steps} · осталось {time}': 'Rhythm {steps} · {time} left',
  'Успокоиться и собраться': 'Calm down and collect yourself',
  // ── метки
  'Учёба': 'Study',
  'Творчество': 'Creative',
  'Без метки': 'No label',
  'Метка': 'Label',
  'для отчёта «Куда ушло время»': 'for the “Where the time went” report',
  'Своя метка': 'Your label',
  'Своя': 'Custom',
  // ── куда ушло время
  'Куда ушло время': 'Where the time went',
  'За {n} {days} фокуса не было. Поставьте метку или выберите задачу — и здесь появится разбивка.': 'No focus in the last {n} {days}. Add a label or pick a task and the breakdown will appear here.',
  'всего за {n} {days}': 'total in {n} {days}',
  'Сессия с задачей считается за её список, без задачи — за метку.': 'A session with a task counts toward its list, one without a task toward its label.',
  // ── оценка дня
  'Оценка фокуса за день: {n} из 100': 'Focus score for the day: {n} out of 100',
  'Оценка дня': 'Day score',
  'Фокус {time}, завершено сессий: {n}': 'Focus {time}, finished sessions: {n}',
  'Пока без фокуса — оценка 0': 'No focus yet — score 0',
  'рассыпалось: {n}': 'broken: {n}',
  'Оценка за 14 дней': 'Score for 14 days',
  'Как считается: минуты к цели дня ({goal}) — до {base} баллов, +{plus} за каждую завершённую сессию от {min} мин (до +{cap}), −{minus} за рассыпавшуюся.': 'How it works: minutes toward the day goal ({goal}) give up to {base} points, +{plus} for each finished session of {min} min or more (up to +{cap}), −{minus} for each broken one.',
  // ── расписание
  'по будням': 'on weekdays',
  'Расписание фокуса': 'Focus schedule',
  'Напомним начать в нужное время': 'We’ll remind you to start on time',
  'Выберите хотя бы один день': 'Pick at least one day',
  'В это время придёт «Время фокуса» с кнопкой «Начать»: она запустит таймер. Если таймер уже идёт, напоминания не будет.': 'At this time you’ll get “Focus time” with a Start button that launches the timer. If the timer is already running, there’s no reminder.',
  'Включено': 'On',
  'Удалить запись расписания': 'Delete schedule entry',
  'Добавить время': 'Add a time',
  'Время фокуса · {n} мин': 'Focus time · {n} min',
  'Откройте таймер и начните — планета вырастет сама': 'Open the timer and start — the planet will grow by itself',
};
export default d;
