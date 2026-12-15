# Тексты магазинов на испанском (с 1.61)

Испанский интерфейс появился в коммите 9dcb221 (15 декабря), в магазины он попадёт с 1.61. Основа текстов:
- App Store — английский текст из `aso-1.59.md`;
- Google Play — английский текст из `play-listing-1.60.md`;
- в оба добавлены функции 1.60.

Стиль — нейтральный латиноамериканский испанский на «tú», кавычки “ ”. Названия экранов взяты из словаря `src/i18n/es`: Hoy, Planear el día, Cerrar el día, Año en píxeles, Sistemas listos, Fuerza del hábito, Posponer.

**Когда выкладывать.** Испанскую страницу включать только вместе со сборкой, в которой есть испанский интерфейс, то есть с 1.61. Иначе испаноязычные пользователи прочитают про «Interfaz en español», а увидят английский.
- **App Store.** Испанскую локализацию можно добавить только к версии, которая готовится к отправке. Поэтому — вместе с 1.61.
- **Google Play.** Страницу можно менять в любой момент, но включать её стоит после выхода 1.61 в Play.

**Куда ставить.**
- **App Store Connect.** Язык «Spanish (Mexico)» (es-MX). Эту локализацию App Store показывает в Мексике и в остальной Латинской Америке, а в США её ключевые слова тоже участвуют в поиске. Для Испании — тот же текст в «Spanish (Spain)» (es-ES).
- **Google Play Console.** «Испанский (Латинская Америка)» (es-419). Тот же текст можно поставить в «Испанский (США)» (es-US) и «Испанский (Испания)» (es-ES).

**Правила.** В App Store не упоминать Android (правило 2.3.10), в Google Play не упоминать iPhone.

**Что проверено по коду** (15 декабря):
- **Быстрый ввод.** С тех же правок, что и песо, понимает испанские слова: «hoy», «mañana», «pasado mañana», «el viernes», «vie», «a las 18:30», «a las 5 de la tarde», «por la mañana», «esta noche», «25 de diciembre», «cada día», «todos los lunes», «de lunes a viernes», «por 1,5 horas». Пример в тексте проверен тестом `tests/parseEs.test.ts`.
- **Голос.** Голосовые команды разбираются по-русски. Как и в английском тексте, это сказано в последней строке. «Трата голосом» не упоминается.
- **Валюты.** Добавлены песо Мексики, Аргентины, Колумбии, Чили, Уругвая и Доминиканы, соль, боливиано, гуарани, кетсаль и колон. Основная валюта по умолчанию у испанского интерфейса — валюта страны из языка системы (es-MX → песо). Без страны (es-419) — доллар.
- **Календарь телефона на iPhone** («Agrega tareas al calendario del iPhone…») — функция 1.61. Если она не войдёт в 1.61, строку убрать.

**Скриншоты.** Испанских скриншотов нет. Без них магазин покажет скриншоты языка по умолчанию (в Play — русские). Пока испанских нет, лучше загрузить в испанскую страницу английские из `store/screenshots-1.60/en`. Испанские можно снять тем же `scripts/store-shots` с `sm-lang=es`.

---

## App Store — Spanish (Mexico), es-MX

**Nombre** (≤30):
```
SuperMind: Agenda y mapas
```
Запасной вариант с ключевым словом «mapa mental» в названии (ровно 30): `SuperMind: Agenda, mapa mental`.

**Subtítulo** (≤30):
```
Mapa mental, tareas y hábitos
```

**Palabras clave** (≤100, без пробелов, без слов из названия и подзаголовка):
```
mindmap,lluvia,ideas,esquema,xmind,pendientes,planificador,organizador,pomodoro,gastos,diario,metas
```

**Texto promocional** (≤170, меняется без проверки):
```
Mapas mentales, tareas con recordatorios, hábitos, notas, Pomodoro y control de gastos en una sola app gratis. Sin anuncios ni suscripciones. Funciona sin conexión.
```

**Descripción** (≤4000):
```
SuperMind es una app gratis todo en uno: mapas mentales, planificador de tareas con calendario, seguimiento de hábitos, notas, temporizador Pomodoro y finanzas personales. Sin anuncios, sin suscripciones y sin planes de pago. Funciona sin conexión. Interfaz completa en español.

MAPAS MENTALES
• 8 estructuras: mapa mental, esquema lógico, organigrama, árbol, línea de tiempo, espina de pescado y llaves
• Relaciones, límites, resúmenes, marcadores, imágenes y notas en los temas
• Vistas de esquema y Gantt, modo presentación, mapas con contraseña e historial de versiones
• Importa Xmind (incluso XMind 8), FreeMind, Markdown y OPML; exporta a PDF, PNG, Word, Excel, PowerPoint y Xmind
• Mapas con IA: describe un tema y recibe un mapa listo
• Comparte un mapa con un enlace, para ver o para editar

PLANIFICA TU DÍA Y TU SEMANA
• “Planear el día” en 2 minutos: pendientes de días anteriores, la carga del día, el plan semanal y tu intención
• “Cerrar el día” por la noche: resultados, lo que quedó pendiente pasa a mañana, tu ánimo y unas líneas en el diario
• Si tienes más cosas que tiempo, Hoy te avisa y te ayuda a aligerar el día
• Plan semanal: tres resultados clave para el domingo

LISTA DE TAREAS, AGENDA Y CALENDARIO
• Entrada rápida: “llamar a mamá mañana a las 18:30 #familia”: la fecha, la hora y la etiqueta se reconocen solas
• Repeticiones de todo tipo, subtareas, etiquetas, prioridades y plantillas
• Recordatorios con “Hecho” y “Posponer”, y recordatorios tipo alarma
• Tablero Kanban, matriz de Eisenhower y calendario de mes, semana, 3 días y día
• Agrega tareas al calendario del iPhone y ve tus eventos en SuperMind
• Pantalla Hoy: tu plan, tus hábitos y tus gastos en un solo lugar

HÁBITOS Y METAS
• Hábitos diarios, semanales o N veces por semana, con contador (por ejemplo, 8 vasos de agua)
• Hábitos para dejar: días sin recaídas, tu récord y cuánto dinero ahorraste
• Rachas y fuerza del hábito: un día perdido no borra tu progreso; pausa sin perder la racha
• Los pasos y el sueño de la app Salud marcan tus hábitos automáticamente
• Metas con etapas, 12 plantillas de metas y sistemas listos (estudio, deporte, finanzas, sueño) con un toque

DIARIO
• Cómo te fue hoy: ánimo, preguntas para escribir y 3 cosas que agradeces
• Hace un año: lo que escribiste ese mismo día; Año en píxeles según tu ánimo

ENFOQUE Y POMODORO
• Pomodoro y cronómetro vinculados a tus tareas, etiquetas de sesión y el informe “Adónde se fue el tiempo”
• 13 sonidos de fondo: lluvia, tormenta, olas, arroyo, fogata, bosque con pájaros, cafetería, ritmo alfa, ruido blanco, rosa y marrón
• Horario de enfoque, meta diaria, un minuto de respiración en el descanso; la pantalla no se apaga mientras corre el temporizador
• Temporizador en la pantalla de bloqueo y en la Dynamic Island

FINANZAS PERSONALES
• Registro de gastos e ingresos, cuentas, presupuestos, deudas y suscripciones
• Aviso al llegar al 80% del presupuesto; detecta gastos que parecen una suscripción
• Varias monedas con tipos de cambio (pesos, dólares, euros y más) e importación de estados de cuenta en CSV

NOTAS
• Carpetas, plantillas, [[enlaces wiki]] y nota del día
• Texto desde una foto, artículos desde un enlace e importación desde Obsidian

ASISTENTE DE IA GRATIS
• Un mapa a partir de una idea, una tarea dividida en pasos, el plan de tu día y un análisis de tus gastos
• La app te pide permiso antes de enviar datos por primera vez

HECHA PARA IPHONE Y IPAD
• Widgets en la pantalla de inicio y en la pantalla de bloqueo, Siri y Atajos, Spotlight
• Face ID, código y sincronización con tu computadora y el navegador

TUS DATOS SON TUYOS
• Todo se guarda en tu dispositivo y funciona sin conexión, con copias en la nube cada hora
• Sin anuncios ni rastreadores

Interfaz en español, inglés, ruso y kazajo. Por ahora, los comandos de voz entienden ruso. Desarrollador: JARVIS SOFT, Kazajistán. Sitio web: supermind.kz
```

---

## Google Play — Español (Latinoamérica), es-419

**Título** (≤30):
```
SuperMind: Agenda y mapas
```

**Descripción breve** (≤80):
```
Mapas mentales, lista de tareas, hábitos, Pomodoro y gastos. Sin anuncios
```

**Descripción completa** (≤4000):
```
SuperMind es una app gratis todo en uno: mapas mentales, planificador de tareas con calendario, seguimiento de hábitos, notas, temporizador Pomodoro y finanzas personales. Sin anuncios, sin suscripciones y sin planes de pago. Funciona sin conexión. Interfaz completa en español.

MAPAS MENTALES
• 8 estructuras: mapa mental, esquema lógico, organigrama, árbol, línea de tiempo, espina de pescado y llaves
• Relaciones, límites, resúmenes, marcadores, imágenes y notas en los temas
• Vistas de esquema y Gantt, modo presentación, mapas con contraseña e historial de versiones
• Importa Xmind (incluso XMind 8), FreeMind, Markdown y OPML; exporta a PDF, PNG, Word, Excel, PowerPoint y Xmind
• Mapas con IA: describe un tema y recibe un mapa listo
• Comparte un mapa con un enlace, para ver o para editar

PLANIFICA TU DÍA Y TU SEMANA
• “Planear el día” en 2 minutos: pendientes de días anteriores, la carga del día, el plan semanal y tu intención
• “Cerrar el día” por la noche: resultados, lo que quedó pendiente pasa a mañana, tu ánimo y unas líneas en el diario
• Si tienes más cosas que tiempo, Hoy te avisa y te ayuda a aligerar el día
• Plan semanal: tres resultados clave para el domingo

LISTA DE TAREAS, AGENDA Y CALENDARIO
• Entrada rápida: “llamar a mamá mañana a las 18:30 #familia”: la fecha, la hora y la etiqueta se reconocen solas
• Repeticiones de todo tipo, subtareas, etiquetas, prioridades y plantillas
• Recordatorios con “Hecho” y “Posponer”, y recordatorios tipo alarma
• Tablero Kanban, matriz de Eisenhower y calendario de mes, semana, 3 días y día
• Pantalla Hoy: tu plan, tus hábitos y tus gastos en un solo lugar

HÁBITOS Y METAS
• Hábitos diarios, semanales o N veces por semana, con contador (por ejemplo, 8 vasos de agua)
• Hábitos para dejar: días sin recaídas, tu récord y cuánto dinero ahorraste
• Rachas y fuerza del hábito: un día perdido no borra tu progreso; pausa sin perder la racha
• Los pasos y el sueño de Health Connect marcan tus hábitos automáticamente
• Metas con etapas, 12 plantillas de metas y sistemas listos (estudio, deporte, finanzas, sueño) con un toque

DIARIO
• Cómo te fue hoy: ánimo, preguntas para escribir y 3 cosas que agradeces
• Hace un año: lo que escribiste ese mismo día; Año en píxeles según tu ánimo

ENFOQUE Y POMODORO
• Pomodoro y cronómetro vinculados a tus tareas, etiquetas de sesión y el informe “Adónde se fue el tiempo”
• 13 sonidos de fondo: lluvia, tormenta, olas, arroyo, fogata, bosque con pájaros, cafetería, ritmo alfa, ruido blanco, rosa y marrón
• Horario de enfoque, meta diaria, un minuto de respiración en el descanso; la pantalla no se apaga mientras corre el temporizador
• Temporizador en una notificación fija

FINANZAS PERSONALES
• Registro de gastos e ingresos, cuentas, presupuestos, deudas y suscripciones
• Aviso al llegar al 80% del presupuesto; detecta gastos que parecen una suscripción
• Varias monedas con tipos de cambio (pesos, dólares, euros y más) e importación de estados de cuenta en CSV

NOTAS
• Carpetas, plantillas, [[enlaces wiki]] y nota del día
• Texto desde una foto, artículos desde un enlace e importación desde Obsidian

ASISTENTE DE IA GRATIS
• Un mapa a partir de una idea, una tarea dividida en pasos, el plan de tu día y un análisis de tus gastos
• La app te pide permiso antes de enviar datos por primera vez

HECHA PARA ANDROID
• Widgets: Hoy, Calendario, Hábitos, Mapa, Finanzas y Enfoque
• Una alarma de verdad para las tareas importantes: suena aunque la app esté cerrada
• Agrega tareas al calendario del teléfono, desbloqueo con huella digital
• Sincronización con tu computadora y el navegador

TUS DATOS SON TUYOS
• Todo se guarda en tu dispositivo y funciona sin conexión, con copias en la nube cada hora
• Sin anuncios ni rastreadores

Interfaz en español, inglés, ruso y kazajo. Por ahora, los comandos de voz entienden ruso. Desarrollador: JARVIS SOFT, Kazajistán. Sitio web: supermind.kz
```
