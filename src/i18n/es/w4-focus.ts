// Испанский словарь: ключ — русский текст из кода, значение — перевод (см. src/i18n/en/w4-focus.ts)
const d: Record<string, string> = {
  // ── дыхание
  'Вдох': 'Inhala',
  'Задержка': 'Sostén',
  'Выдох': 'Exhala',
  'Подышать 1 мин': 'Respirar 1 min',
  'Дыхание 1 мин': 'Respiración 1 min',
  'Ритм дыхания': 'Ritmo de respiración',
  'Квадрат 4-4-4-4': 'Cuadrada 4-4-4-4',
  'Минута прошла. Можно возвращаться.': 'Pasó el minuto. Ya puedes volver.',
  'Ритм {steps} · осталось {time}': 'Ritmo {steps} · quedan {time}',
  'Успокоиться и собраться': 'Calmarte y reunir tus ideas',
  // ── метки
  'Учёба': 'Estudio',
  'Творчество': 'Creatividad',
  'Без метки': 'Sin etiqueta',
  'Метка': 'Etiqueta',
  'для отчёта «Куда ушло время»': 'para el informe “Adónde se fue el tiempo”',
  'Своя метка': 'Etiqueta propia',
  'Своя': 'Propia',
  // ── куда ушло время
  'Куда ушло время': 'Adónde se fue el tiempo',
  'За {n} {days} фокуса не было. Поставьте метку или выберите задачу — и здесь появится разбивка.': 'No hubo enfoque en los últimos {n} {days}. Pon una etiqueta o elige una tarea y aquí aparecerá el desglose.',
  'всего за {n} {days}': 'total en {n} {days}',
  'Сессия с задачей считается за её список, без задачи — за метку.': 'Una sesión con tarea cuenta para su lista; sin tarea, para su etiqueta.',
  // ── оценка дня
  'Оценка фокуса за день: {n} из 100': 'Puntaje de enfoque del día: {n} de 100',
  'Оценка дня': 'Puntaje del día',
  'Фокус {time}, завершено сессий: {n}': 'Enfoque {time}, sesiones terminadas: {n}',
  'Пока без фокуса — оценка 0': 'Aún sin enfoque: puntaje 0',
  'рассыпалось: {n}': 'se desmoronaron: {n}',
  'Оценка за 14 дней': 'Puntaje de 14 días',
  'Как считается: минуты к цели дня ({goal}) — до {base} баллов, +{plus} за каждую завершённую сессию от {min} мин (до +{cap}), −{minus} за рассыпавшуюся.': 'Cómo se calcula: los minutos hacia la meta del día ({goal}) dan hasta {base} puntos, +{plus} por cada sesión terminada de {min} min o más (hasta +{cap}), −{minus} por cada una que se desmoronó.',
  // ── расписание
  'по будням': 'en días hábiles',
  'Расписание фокуса': 'Horario de enfoque',
  'Напомним начать в нужное время': 'Te recordamos empezar a tiempo',
  'Выберите хотя бы один день': 'Elige al menos un día',
  'В это время придёт «Время фокуса» с кнопкой «Начать»: она запустит таймер. Если таймер уже идёт, напоминания не будет.': 'A esa hora recibirás “Hora de enfocarte” con un botón Empezar que inicia el temporizador. Si el temporizador ya está en marcha, no habrá recordatorio.',
  'Включено': 'Activado',
  'Удалить запись расписания': 'Eliminar entrada del horario',
  'Добавить время': 'Agregar hora',
  'Время фокуса · {n} мин': 'Hora de enfocarte · {n} min',
  'Откройте таймер и начните — планета вырастет сама': 'Abre el temporizador y empieza: el planeta crecerá solo',
};
export default d;
