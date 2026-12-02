// Виджеты: подписи и сообщения
const widgets: Record<string, string> = {
  'Позвонить': 'Make a call',
  'Купить продукты': 'Buy groceries',
  'Ответить на письма': 'Reply to emails',
  'Оплатить счета': 'Pay bills',
  'Перенесено на {date}: {n}': 'Moved to {date}: {n}',
  'Траты из виджета ещё не записаны ({n}): нет счёта в валюте {cur}. Добавьте такой счёт — они запишутся сами': 'Expenses from the widget not saved yet ({n}): there is no {cur} account. Add one and they will be saved automatically',
  'Не всё из виджета удалось сохранить — попробуем ещё раз при следующем открытии': 'Some widget changes were not saved — we will try again next time you open the app',
};
export default widgets;
