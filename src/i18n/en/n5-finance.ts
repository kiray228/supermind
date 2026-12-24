// 1.64: finance
const d: Record<string, string> = {
  // прогноз «хватит ли до зарплаты»
  'Прогноз «хватит ли до зарплаты» появится через {days}: нужно две недели записей о тратах.': 'The “will it last until payday” forecast will appear in {days}: it needs two weeks of recorded expenses.',
  'Хватит ли до зарплаты?': 'Will it last until payday?',
  'Нужен курс {cur}, чтобы посчитать остаток': 'The {cur} rate is needed to work out what’s left',
  'Укажите, сколько денег сейчас на счетах, — и мы посчитаем': 'Enter how much money is in your accounts now and we’ll work it out',
  'Не хватит до зарплаты {date}': 'Short before payday on {date}',
  'Не хватит до {date}': 'Short before {date}',
  'К зарплате {date} останется': 'Left by payday on {date}',
  'К {date} останется': 'Left by {date}',
  'деньги закончатся {date}': 'money runs out on {date}',
  'оценка по вашим тратам': 'estimate based on your spending',
  'добавьте зарплату — посчитаем до неё': 'add your salary and we’ll count up to payday',
  'Остаток по дням: сегодня ≈ {from}, {date} ≈ {to}': 'Balance by day: today ≈ {from}, {date} ≈ {to}',
  'Сейчас {start}, обычные траты ≈ {perDay} в день. Это оценка: сколько вы тратите в обычную неделю, без регулярных платежей.': 'Now {start}, usual spending ≈ {perDay} a day. This is an estimate: what you spend in a typical week, without recurring payments.',
  'Не учтено: «{name}» от {date}. Если деньги пришли, нажмите «Получено» ниже.': 'Not counted: “{name}” due {date}. If the money has arrived, tap “Received” below.',
  'Добавить зарплату': 'Add salary',
  // перенос остатка бюджета
  '{limit} + {amount} остаток прошлых месяцев': '{limit} + {amount} left from past months',
  '{limit} − {amount} перерасход прошлых месяцев': '{limit} − {amount} overspent in past months',
  'Переносить остаток': 'Roll over what’s left',
  'Не потратили — прибавится к следующему месяцу, перерасход вычтется': 'Unspent money is added to next month, overspending is taken off',
  // деньги на счетах по месяцам и привычные операции
  '{amount} за {months}': '{amount} over {months}',
  'Всего на счетах по месяцам: {list}': 'Total in accounts by month: {list}',
  'Другие валюты — по нынешнему курсу': 'Other currencies at today’s rate',
  'Привычные доходы': 'Usual income',
  'Привычные траты': 'Usual expenses',
  // короткие суммы и отмена удаления
  '{n} млрд': '{n}B',
  'Категория удалена': 'Category deleted',
  'Регулярный платёж удалён': 'Recurring payment deleted',
  'Регулярный доход удалён': 'Recurring income deleted',
  'Возврат удалён': 'Repayment deleted',
};
export default d;
