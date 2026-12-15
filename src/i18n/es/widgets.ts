// Испанский словарь: ключ — русский текст из кода, значение — перевод (см. src/i18n/en/widgets.ts)
const widgets: Record<string, string> = {
  'Позвонить': 'Hacer una llamada',
  'Купить продукты': 'Comprar víveres',
  'Ответить на письма': 'Responder correos',
  'Оплатить счета': 'Pagar facturas',
  'Перенесено на {date}: {n}': 'Movida al {date}: {n}',
  'Траты из виджета ещё не записаны ({n}): нет счёта в валюте {cur}. Добавьте такой счёт — они запишутся сами': 'Los gastos del widget aún no se guardan ({n}): no hay una cuenta en {cur}. Agrega una y se guardarán solos',
  'Не всё из виджета удалось сохранить — попробуем ещё раз при следующем открытии': 'No todo lo del widget se pudo guardar. Lo intentaremos de nuevo la próxima vez que abras la app',
};
export default widgets;
