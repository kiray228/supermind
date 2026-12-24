// 1.64: finance
const d: Record<string, string> = {
  // прогноз «хватит ли до зарплаты»
  'Прогноз «хватит ли до зарплаты» появится через {days}: нужно две недели записей о тратах.': 'El pronóstico «¿alcanza hasta el sueldo?» aparecerá en {days}: hacen falta dos semanas de gastos anotados.',
  'Хватит ли до зарплаты?': '¿Alcanza hasta el sueldo?',
  'Нужен курс {cur}, чтобы посчитать остаток': 'Falta el tipo de cambio de {cur} para calcular lo que queda',
  'Укажите, сколько денег сейчас на счетах, — и мы посчитаем': 'Indica cuánto dinero hay ahora en tus cuentas y lo calculamos',
  'Не хватит до зарплаты {date}': 'No alcanza hasta el sueldo del {date}',
  'Не хватит до {date}': 'No alcanza hasta el {date}',
  'К зарплате {date} останется': 'Quedará para el sueldo del {date}',
  'К {date} останется': 'Quedará para el {date}',
  'деньги закончатся {date}': 'el dinero se acaba el {date}',
  'оценка по вашим тратам': 'estimación según tus gastos',
  'добавьте зарплату — посчитаем до неё': 'agrega tu sueldo y calculamos hasta ese día',
  'Остаток по дням: сегодня ≈ {from}, {date} ≈ {to}': 'Saldo por día: hoy ≈ {from}, {date} ≈ {to}',
  'Сейчас {start}, обычные траты ≈ {perDay} в день. Это оценка: сколько вы тратите в обычную неделю, без регулярных платежей.': 'Ahora {start}, gasto habitual ≈ {perDay} al día. Es una estimación: lo que gastas en una semana normal, sin pagos recurrentes.',
  'Не учтено: «{name}» от {date}. Если деньги пришли, нажмите «Получено» ниже.': 'Sin contar: «{name}» del {date}. Si el dinero ya llegó, pulsa «Recibido» abajo.',
  'Добавить зарплату': 'Agregar sueldo',
  // перенос остатка бюджета
  '{limit} + {amount} остаток прошлых месяцев': '{limit} + {amount} que sobró de meses anteriores',
  '{limit} − {amount} перерасход прошлых месяцев': '{limit} − {amount} de exceso de meses anteriores',
  'Переносить остаток': 'Pasar lo que sobra al mes siguiente',
  'Не потратили — прибавится к следующему месяцу, перерасход вычтется': 'Lo que no gastes se suma al mes siguiente y el exceso se resta',
  // деньги на счетах по месяцам и привычные операции
  '{amount} за {months}': '{amount} en {months}',
  'Всего на счетах по месяцам: {list}': 'Total en cuentas por mes: {list}',
  'Другие валюты — по нынешнему курсу': 'Otras divisas, al cambio actual',
  'Привычные доходы': 'Ingresos habituales',
  'Привычные траты': 'Gastos habituales',
  // короткие суммы и отмена удаления
  '{n} млрд': '{n} mil M',
  'Категория удалена': 'Categoría eliminada',
  'Регулярный платёж удалён': 'Pago recurrente eliminado',
  'Регулярный доход удалён': 'Ingreso recurrente eliminado',
  'Возврат удалён': 'Devolución eliminada',
};
export default d;
