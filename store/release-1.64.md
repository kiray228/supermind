# 1.64 — общие списки, семейный бюджет, график смен, своя планета: «Что нового» для магазинов

Версия 1.63 в магазины не выходила: 1.64 выпускается сразу после 1.62, поэтому в текстах есть и 20 языков из 1.63.

## Порядок выпуска

1. `package.json` — `1.64.0`, `android/app/build.gradle` — `versionCode 67`, `versionName "1.64"` (уже стоят).
2. **App Store.** Черновик 1.63.0 переименовать в 1.64.0, затем `node scripts/appstore.mjs check 1.64.0`, `prepare`, `shots`, сборка «Build iOS app» с галочкой upload, `submit 1.64.0 <номер сборки>`.
   Отправлено на проверку 29.12.2026, сборка 1085. Записка для проверяющих обновлена: общие списки, семейный бюджет, AlarmKit, новые пути в настройках.
3. **Google Play.** Отправлено на проверку 29.12.2026: сборка 67 и страницы на 22 языках (16 новых). «Что нового» — ниже и `news` в `store/listings/<язык>.json`.
   Раздел «Безопасность данных» менять не пришлось: общие списки и семейный бюджет видят участники, которых пригласил сам пользователь. Это действие пользователя, а не передача третьим лицам.
4. **Сайт.** `APPS_HAVE_LANGS = true` в `build.mjs`; через несколько недель после выхода добавить `/join` в `apple-app-site-association`, чтобы приглашения открывались сразу в приложении на iPhone.
5. «План на 2027» убирается из приглашений сам после 15 февраля.

## App Store — ru (≤4000)
```
• Общие списки: поделитесь списком по ссылке и ведите дела вместе. Видно, кто что делает и кто отметил
• Семейный бюджет: общие траты и лимиты семьи на одном экране. Какие операции показать, каждый решает сам
• График смен: 2/2, 3/3, сутки через трое, вахта или свой цикл. Смены в календаре и на «Сегодня», напоминание перед сменой и часы за месяц
• План на 2027: до трёх целей, первый шаг к каждой и слово года. В конце — картинка для сторис
• Своя планета: растёт от выполненных дел, привычек и фокуса
• У каждого раздела своя нижняя панель, а «Ещё» и настройки стали короче, с поиском
• Быстрые кнопки разделов на «Сегодня» и подсказки «Как пользоваться»
• Цели: темп, прогноз и шаги на «Сегодня»
• Заметки: быстрая запись, напоминания, замок, сохранение в PDF и Word
• Задачи: крайний срок, разделы в списках, день по времени. Календарь телефона — в обе стороны
• Режим сна, утро с таймером, прогноз денег до зарплаты
• Приложение теперь на 20 языках
• Карты по папкам, поиск внутри карт, большие карты работают быстрее
• iPhone: ближайшие напоминания больше не теряются, когда их много
```

## App Store — en-US
```
• Shared lists: share a list by link and get things done together. See who does what and who checked it off
• Family budget: shared spending and limits on one screen. Everyone decides which transactions to show
• Shift schedule: 2/2, 3/3, 24 on and 72 off, rotations or your own cycle. Shifts in the calendar and on Today, a reminder before each one and hours for the month
• Plan for 2027: up to three goals, a first step for each and a word of the year, plus a picture for your story
• Your own planet: it grows from finished tasks, habits and focus
• Every section has its own bottom bar; “More” and settings are shorter, with search
• Quick section buttons on Today and “How to use it” tips
• Goals: pace, forecast and steps on Today
• Notes: quick capture, reminders, lock, export to PDF and Word
• Tasks: deadlines, sections in lists, planning the day by time. Two-way phone calendar
• Sleep mode, a timed morning routine, a forecast until payday
• The app now speaks 20 languages
• Mind maps in folders, search inside maps, faster large maps
• iPhone: upcoming reminders no longer get lost when you have many of them
```

## App Store — es-MX и es-ES
```
• Listas compartidas: comparte una lista con un enlace y hagan las cosas juntos. Se ve quién hace qué y quién marcó
• Presupuesto familiar: gastos y límites de la familia en una pantalla. Cada quien decide qué movimientos mostrar
• Turnos de trabajo: 2/2, 3/3, 24 h de trabajo y 72 libres, rotación o tu propio ciclo. Los turnos en el calendario y en Hoy, aviso antes de cada uno y horas del mes
• Plan para 2027: hasta tres metas, un primer paso para cada una y la palabra del año, con una imagen para tu historia
• Tu propio planeta: crece con tareas hechas, hábitos y enfoque
• Cada sección tiene su propia barra inferior; «Más» y la configuración son más cortas, con búsqueda
• Botones rápidos en Hoy y consejos de uso
• Metas: ritmo, pronóstico y pasos en Hoy
• Notas: captura rápida, recordatorios, bloqueo, PDF y Word
• Tareas: fecha límite, secciones en las listas, el día por horas. Calendario del teléfono en ambos sentidos
• Modo sueño, rutina de mañana con temporizador, pronóstico hasta el día de pago
• La app ahora habla 20 idiomas
• Mapas en carpetas, búsqueda dentro de los mapas y mapas grandes más rápidos
• iPhone: los recordatorios más próximos ya no se pierden cuando hay muchos
```

## Google Play — ru-RU, en-US, kk, es (≤500)
```
<ru-RU>
• Общие списки: дела вместе, по ссылке
• Семейный бюджет: общие траты и лимиты на одном экране
• График смен: 2/2, 3/3, сутки через трое, вахта или свой цикл
• План на 2027: три цели, первый шаг и картинка для сторис
• Своя планета растёт от ваших дел
• У каждого раздела своя нижняя панель, настройки короче и с поиском
• Цели: темп и прогноз. Заметки: замок, PDF и Word
• Крайний срок, день по времени, режим сна
• Приложение теперь на 20 языках
</ru-RU>
<en-US>
• Shared lists: get things done together by link
• Family budget: shared spending and limits on one screen
• Shift schedule: 2/2, 3/3, 24 on 72 off, rotations or your own cycle
• Plan for 2027: three goals, first steps and a story picture
• Your own planet grows from what you do
• Every section has its own bottom bar, settings are shorter with search
• Goals: pace and forecast. Notes: lock, PDF and Word
• Deadlines, day by time, sleep mode
• Now in 20 languages
</en-US>
<kk>
• Ортақ тізімдер: сілтеме арқылы істерді бірге жасаңыз
• Отбасылық бюджет: ортақ шығындар мен лимиттер бір экранда
• Ауысым кестесі: 2/2, 3/3, вахта немесе өз цикліңіз
• 2027 жоспары: үш мақсат, алғашқы қадам және сторис суреті
• Өз планетаңыз істеріңізден өседі
• Әр бөлімнің өз төменгі панелі бар, баптаулар қысқа әрі іздеуі бар
• Мақсаттар: қарқын мен болжам. Жазбалар: құлып, PDF, Word
• Қолданба енді 20 тілде
</kk>
<es-419>
• Listas compartidas: hagan las cosas juntos con un enlace
• Presupuesto familiar: gastos y límites en una pantalla
• Turnos: 2/2, 3/3, 24 h y 72 libres, rotación o tu propio ciclo
• Plan para 2027: tres metas, primeros pasos y una imagen para tu historia
• Tu propio planeta crece con lo que haces
• Cada sección tiene su barra inferior; ajustes más cortos, con búsqueda
• Metas: ritmo y pronóstico. Notas: bloqueo, PDF y Word
• La app ahora habla 20 idiomas
</es-419>
```
Для `<es-ES>` и `<es-US>` — тот же испанский текст.
