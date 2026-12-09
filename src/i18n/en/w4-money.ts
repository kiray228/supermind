// Английский словарь: предупреждение «потрачено 80% бюджета» и подсказка «Похоже на подписку»
const d: Record<string, string> = {
  '{name}: потрачено {pct}% бюджета — осталось {left}': '{name}: {pct}% of budget spent — {left} left',
  '{name}: потрачено {pct}% бюджета — осталось {left} на {n} {days} (≈{perDay} в день)': '{name}: {pct}% of budget spent — {left} left for {n} {days} (≈{perDay} a day)',
  'день|дня|дней': 'day|days',
  'Похоже на подписку': 'Looks like a subscription',
  'Добавлено в регулярные платежи: {name}': 'Added to recurring payments: {name}',
  'в год': 'per year',
  'в месяц': 'per month',
  '{n} {times}': '{n} {times}',
  'платёж|платежа|платежей': 'payment|payments',
  'Не подписка': 'Not a subscription',
  'ещё {n}': '{n} more',
};
export default d;
