// Английский словарь: «Что нового» в 1.60
const d: Record<string, string> = {
  'Ритуал дня и привычки «бросить»': 'Daily ritual and habits to quit',
  '«Спланировать день» и «Закрыть день»': '“Plan the day” and “Close the day”',
  'Утром на «Сегодня» — 2 минуты: хвосты с прошлых дней, помещается ли день и настрой. Вечером — итоги, несделанное на завтра, привычки и настроение. Выключается в настройках: «Ритуал дня».':
    'In the morning on Today — 2 minutes: leftovers from past days, whether the day fits, and your intention. In the evening — results, unfinished tasks moved to tomorrow, habits and mood. Turn it off in Settings → Daily ritual.',
  'День, который не помещается': 'A day that doesn’t fit',
  'Если дел больше, чем времени до конца дня, «Сегодня» предупредит и подскажет, что перенести на завтра.':
    'If you have more to do than time left in the day, Today warns you and suggests what to move to tomorrow.',
  'Три главных результата к воскресенью — на «Сегодня» и в итогах недели.': 'Three key results by Sunday — on Today and in the weekly review.',
  'Шаблоны целей и готовые системы': 'Goal templates and ready-made systems',
  '12 шаблонов целей с этапами. «Готовые системы» — учёба, спорт, свой бизнес, финансы, сон — создают цель, привычки, задачи и карту одним касанием.':
    '12 goal templates with stages. Ready-made systems — study, sport, your own business, money, sleep — create a goal, habits, tasks and a map in one tap.',
  'Привычки «бросить»': 'Habits to quit',
  'Не курить, без сахара, меньше соцсетей: счётчик дней без срыва, рекорд, вехи и сколько удалось сэкономить. Срыв отмечается одним касанием.':
    'No smoking, no sugar, less social media: a count of days without a slip, your record, milestones and how much you’ve saved. Mark a slip with one tap.',
  'Сила привычки и карта за год': 'Habit strength and a year map',
  'Один пропуск больше не перечёркивает месяц: сила растёт с каждой отметкой и падает плавно. В карточке привычки — карта за год и процент по месяцам.':
    'One miss no longer wipes out a month: strength grows with every check-in and drops gently. The habit card shows a year map and a percentage per month.',
  '«В этот день» и год в пикселях': '“On this day” and Year in Pixels',
  'Записи, настроение и дела того же дня год назад. Весь год одной картинкой по цвету настроения — можно поделиться. Под дневником — вопросы для записи и «3 благодарности».':
    'Entries, mood and tasks from the same day a year ago. Your whole year in one picture, colored by mood — ready to share. Below the journal — writing prompts and “3 things I’m grateful for”.',
  'Фокус: метки, оценка и расписание': 'Focus: labels, score and schedule',
  'Отмечайте, на что ушло время, и смотрите отчёт за неделю или месяц. Оценка фокуса за день, расписание с напоминанием «Начать» и минута дыхания на перерыве.':
    'Label where your time goes and see a weekly or monthly report. A daily focus score, a schedule with a “Start” reminder, and a one-minute breathing break.',
  'Бюджет и подписки': 'Budget and subscriptions',
  'При 80% бюджета придёт предупреждение с остатком на день, а регулярные траты подскажут: «Похоже на подписку».':
    'At 80% of your budget you get a warning with what’s left per day, and recurring spending is flagged: “Looks like a subscription”.',
  // 1.62
  "Тетради, свой порядок задач и деньги на «Сегодня»":
    "Notebooks, your own task order and money on “Today”",
  "Тетради в заметках":
    "Notebooks in Notes",
  "Любую папку можно сделать тетрадью, как в OneNote: вложенные папки — разделы-вкладки, заметки — страницы рядом с открытой страницей. Меню папки → «Сделать тетрадью».":
    "Turn any folder into a notebook, like in OneNote: subfolders become section tabs and notes become pages next to the open page. Folder menu → “Make a notebook”.",
  "Папки внутри папок":
    "Folders inside folders",
  "Вложенные папки на любую глубину: «Новая папка внутри», путь к папке сверху и перенос папки в другую.":
    "Nest folders as deep as you like: “New subfolder”, the folder path on top, and moving a folder into another one.",
  "Пишите как в документе":
    "Write like in a document",
  "На компьютере и планшете над заметкой — панель оформления: стиль абзаца, жирный, курсив, списки, выделение цветом и ссылки. Горячие клавиши и «Вид листа».":
    "On a computer or tablet, a formatting bar sits above the note: paragraph style, bold, italic, lists, highlight and links. Keyboard shortcuts and “Page view”.",
  "Узкая боковая панель":
    "Slim sidebar",
  "На компьютере и планшете панель слева сворачивается до значков — больше места для работы. Кнопка вверху панели или Ctrl+\\.":
    "On a computer or tablet the left sidebar collapses to icons, leaving more room to work. Use the button at the top of the sidebar or Ctrl+\\.",
  "Деньги на «Сегодня»":
    "Money on “Today”",
  "Сколько денег доступно, доходы и расходы за месяц и остаток бюджета на день — прямо на главном экране.":
    "How much money you have available, this month’s income and expenses, and what’s left of your budget per day — right on the main screen.",
  "Доходы и расходы вместе":
    "Income and expenses together",
  "В аналитике «По категориям» — круг «Оба»: доходы и расходы разными цветами, в центре итог со знаком.":
    "In “By category” analytics there is a “Both” ring: income and expenses in different colours, with the signed net in the centre.",
  "Свой порядок задач":
    "Your own task order",
  "Сортировка «Вручную»: перетаскивайте задачи мышью или пальцем, а в меню задачи — «Выше» и «Ниже».":
    "“Manual” sorting: drag tasks with the mouse or your finger, or use “Move up” and “Move down” in the task menu.",
  "Описание привычки":
    "Habit description",
  "Упражнения, подходы, дозировка — в поле «Описание». Первая строка видна в списке, полностью — в карточке привычки и на «Сегодня».":
    "Exercises, sets, doses — put them in the “Description” field. The first line shows in the list, the full text in the habit card and on “Today”.",
  "Исправления":
    "Fixes",
  "Привычки на «Сегодня» видны, даже пока их нет, — с кнопкой «Завести привычку». Голосовая сфера больше не тормозит, а окно не дёргается во время речи.":
    "Habits now show on “Today” even before you have any, with a “Start a habit” button. The voice orb no longer lags and the window no longer shakes while you speak.",
  // 1.61
  "Испанский язык и календарь iPhone":
    "Spanish and the iPhone calendar",
  "Календарь на iPhone и iPad":
    "Calendar on iPhone and iPad",
  "Задачи с датой попадают в приложение «Календарь», а события календаря видны в SuperMind. Включается в настройках: «Календарь телефона».":
    "Tasks with a date go to the Calendar app, and calendar events show up in SuperMind. Turn it on in Settings: “Phone calendar”.",
  "Испанский язык":
    "Spanish",
  "Интерфейс на испанском: настройки → «Оформление» → «Язык». Включается сам, если в системе испанский стоит выше английского. Быстрый ввод понимает «mañana a las 15:00», «el viernes» и «cada lunes».":
    "The interface in Spanish: Settings → “Appearance” → “Language”. It turns on by itself if Spanish comes before English in your system languages. Quick add understands “mañana a las 15:00”, “el viernes” and “cada lunes”.",
  "Песо и валюты Латинской Америки":
    "Pesos and Latin American currencies",
  "В «Финансах» — песо Мексики, Аргентины, Колумбии, Чили, Уругвая и Доминиканы, перуанский соль, боливиано, гуарани, кетсаль и колон, с курсами для пересчёта.":
    "Finance now has the pesos of Mexico, Argentina, Colombia, Chile, Uruguay and the Dominican Republic, plus the Peruvian sol, boliviano, guaraní, quetzal and colón, with exchange rates.",
  "Подключение данных о здоровье больше не зависает. В редакторе карты «⋯ → Экспорт…» и «Уровни…» снова открывают своё меню.":
    "Connecting health data no longer hangs. In the map editor, “⋯ → Export…” and “Levels…” open their menus again.",
  // 1.63
  "Приложение на 20 языках":
    "The app in 20 languages",
  "20 языков":
    "20 languages",
  "Добавились китайский, японский, корейский, немецкий, французский, португальский и ещё десять языков. Настройки → «Оформление» → «Язык».":
    "Chinese, Japanese, Korean, German, French, Portuguese and ten more languages have been added. Settings → “Appearance” → “Language”.",
  "Быстрый ввод на вашем языке":
    "Quick add in your language",
  "Дата, время и повтор понимаются на языке приложения: «спортзал каждый понедельник в 19».":
    "Dates, times and repeats are understood in the app’s language: “gym every Monday at 7pm”.",
  "Числа и валюты":
    "Numbers and currencies",
  "Суммы пишутся по правилам вашего языка. Новые валюты: иена, вона, реал, рупия, донг, злотый и другие.":
    "Amounts follow the rules of your language. New currencies: yen, won, real, rupee, dong, zloty and more.",
};
export default d;
