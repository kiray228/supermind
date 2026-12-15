// Испанский словарь: ключ — русский текст из кода, значение — перевод (см. src/i18n/en/w4-money.ts)
const d: Record<string, string> = {
  '{name}: потрачено {pct}% бюджета — осталось {left}': '{name}: {pct}% del presupuesto gastado; quedan {left}',
  '{name}: потрачено {pct}% бюджета — осталось {left} на {n} {days} (≈{perDay} в день)': '{name}: {pct}% del presupuesto gastado; quedan {left} para {n} {days} (≈{perDay} al día)',
  'день|дня|дней': 'día|días',
  'Похоже на подписку': 'Parece una suscripción',
  'Добавлено в регулярные платежи: {name}': 'Agregado a pagos recurrentes: {name}',
  'в год': 'al año',
  'в месяц': 'al mes',
  '{n} {times}': '{n} {times}',
  'платёж|платежа|платежей': 'pago|pagos',
  'Не подписка': 'No es suscripción',
  'ещё {n}': '{n} más',
};
export default d;
