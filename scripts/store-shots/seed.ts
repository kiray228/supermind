/**
 * Демо-данные для скриншотов магазинов и сайта (scripts/store-shots/shots.mjs).
 * Загружается в странице dev-сервера (VITE_SELFTEST=1, ?qa): `await import('/scripts/store-shots/seed.ts')`.
 * Все люди, суммы и проекты выдуманы. Даты — от «сегодня» страницы (часы подменяет shots.mjs).
 */
import { saveDoc, loadPlanner, savePlanner } from '../../src/store/db';
import { ensureTasks, addTask, addList, updateList, useTasks, flushTasks, mutateTasks } from '../../src/tasks/store';
import { ensureNotes, createNote, addFolder, saveNoteBody, flushNotes } from '../../src/notes/store';
import { newBlock } from '../../src/notes/model';
import { ensureFinance, mutateFinance, flushFinance } from '../../src/finance/store';
import { uid } from '../../src/utils/tree';
import type { Habit, MindDoc, Sheet, Topic } from '../../src/types';
import type { Block, BlockType } from '../../src/notes/model';

/** тексты этих языков — в этом файле, остальных — в lang/<код>.json (цвета, значки и метки берутся из EN) */
type Own = 'ru' | 'en' | 'kk' | 'es';

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const day = (off: number) => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + off);
  return ymd(d);
};

// ---------- тексты ----------
type Branch = [string, string[], { prio?: number; prog?: number }?];
interface Txt {
  map: { title: string; root: string; branches: Branch[] };
  map2: string[];
  lists: [string, string, string][];
  tags: { cafe: string; sport: string; home: string; shop: string };
  tasks: {
    call: string; deck: string; deckSteps: string[]; lunch: string; rent: string; mail: string; gym: string; groceries: string; run: string;
    designer: string; flowers: string; interview: string; insurance: string; dentist: string; photos: string; course: string; taxes: string; plan: string;
  };
  habits: [string, string, string?][];
  /** привычки «бросить» (1.60): без сахара — со срывом и «сэкономлено», соцсети — без */
  quit: [string, string][];
  /** план недели (1.60): три результата, второй — уже получилось */
  week: string[];
  /** «В этот день» (1.60): запись ровно год назад */
  yearAgo: string;
  unit: string;
  fin: {
    /** k — во сколько раз суммы меньше тенге; whole — без копеек (песо); step — шаг округления */
    cur: string; k: number; whole?: boolean; step?: number; accounts: [string, string, string, number][];
    notes: Record<string, string>; subs: [string, number][]; debt: string;
  };
  notes: {
    folders: [string, string][];
    idea: { title: string; blocks: [BlockType, string, boolean?][] };
    plan: { title: string; blocks: [BlockType, string, boolean?][] };
    suppliers: { title: string; blocks: [BlockType, string, boolean?][] };
    books: { title: string; blocks: [BlockType, string, boolean?][] };
    recipe: { title: string; blocks: [BlockType, string, boolean?][] };
    trip: { title: string; blocks: [BlockType, string, boolean?][] };
  };
}

const RU: Txt = {
  map: {
    title: 'Открытие кофейни',
    root: 'Открытие кофейни',
    branches: [
      ['Концепция', ['Меню и цены', 'Интерьер-лофт', 'Логотип'], { prog: 4 }],
      ['Помещение', ['Аренда 60 м²', 'Ремонт 3 недели', 'Мебель'], { prio: 1 }],
      ['Команда', ['Два бариста', 'Администратор', 'Обучение'], { prog: 2 }],
      ['Маркетинг', ['Соцсети', 'Дегустация', 'Карта лояльности'], { prio: 2 }],
      ['Финансы', ['Бюджет 8 млн ₸', 'Кредит', 'Окупаемость 14 мес.'], { prog: 1 }],
      ['Поставщики', ['Зерно', 'Молоко', 'Выпечка'], { prio: 3 }],
    ],
  },
  map2: ['Отпуск в горах', 'Цели на 2027 год', 'Курсовая по маркетингу'],
  lists: [['Работа', '#3b82f6', '💼'], ['Личное', '#22c55e', '🏠'], ['Кофейня', '#f97316', '☕']],
  tags: { cafe: 'кофейня', sport: 'спорт', home: 'дом', shop: 'покупки' },
  tasks: {
    call: 'Созвон с поставщиком зерна',
    deck: 'Презентация для банка',
    deckSteps: ['Цифры за квартал', 'План открытия', 'Слайды с меню', 'Отправить Данияру'],
    lunch: 'Обед с Айгерим',
    rent: 'Оплатить аренду',
    mail: 'Ответить на письма',
    gym: 'Тренировка в зале',
    groceries: 'Купить продукты на неделю',
    run: 'Утренняя пробежка',
    designer: 'Встреча с дизайнером интерьера',
    flowers: 'Цветы маме на день рождения',
    interview: 'Собеседование с бариста',
    insurance: 'Продлить страховку машины',
    dentist: 'Записаться к стоматологу',
    photos: 'Разобрать фото за год',
    course: 'Пройти курс по финансам',
    taxes: 'Подать налоговую декларацию',
    plan: 'Составить план на неделю',
  },
  habits: [['Выпить 8 стаканов воды', '💧'], ['Зарядка', '🤸'], ['Медитация', '🧘'], ['Читать 20 минут', '📖'], ['10 000 шагов', '👟']],
  quit: [['Без сахара', '🍬'], ['Меньше соцсетей', '📵']],
  week: ['Отправить презентацию в банк', 'Три тренировки', 'Нанять бариста'],
  yearAgo: 'Первый день на курсах бариста. Мечта — своя кофейня с большим столом у окна.',
  unit: 'стакан',
  fin: {
    cur: 'KZT',
    k: 1,
    accounts: [['Карта', '💳', '#3b82f6', 412000], ['Наличные', '💵', '#22c55e', 38000], ['Накопления', '🏦', '#8b5cf6', 1250000]],
    notes: { coffee: 'Кофе с собой', taxi: 'Такси', lunch: 'Обед с коллегами', market: 'Супермаркет', bazaar: 'Овощи на базаре', utilities: 'Коммунальные услуги', mobile: 'Мобильная связь', pharmacy: 'Аптека', cinema: 'Кино', salary: 'Зарплата', side: 'Фриланс: логотип', book: 'Книги', gift: 'Подарок другу', clothes: 'Куртка' },
    subs: [['Музыка', 1990], ['Облачное хранилище', 990], ['Спортзал', 15000]],
    debt: 'Ерлан',
  },
  notes: {
    folders: [['Работа', '💼'], ['Личное', '🏠'], ['Идеи', '💡']],
    idea: {
      title: 'Идеи для кофейни',
      blocks: [
        ['p', 'Всё, что пришло в голову для [[Бизнес-план кофейни]]. Поставщиков собираю в [[Список поставщиков]].'],
        ['h2', 'Меню'],
        ['bullet', 'Раф с халвой и солёной карамелью'],
        ['bullet', 'Матча на кокосовом молоке'],
        ['bullet', 'Баурсаки к кофе по выходным'],
        ['h2', 'Атмосфера'],
        ['bullet', 'Большой стол для ноутбуков у окна'],
        ['bullet', 'Полка с книгами — обмен «принёс — взял»'],
        ['h2', 'Сделать'],
        ['todo', 'Сравнить три кофемашины', true],
        ['todo', 'Дегустация зерна с бариста', true],
        ['todo', 'Макет меню на доске', false],
        ['quote', 'Хороший кофе — это 30% зерно, 30% вода и 40% бариста.'],
      ],
    },
    plan: { title: 'Бизнес-план кофейни', blocks: [['h2', 'Цифры'], ['bullet', 'Средний чек — 1 800 ₸'], ['bullet', '120 гостей в день к третьему месяцу'], ['p', 'Идеи по меню — в [[Идеи для кофейни]].']] },
    suppliers: { title: 'Список поставщиков', blocks: [['bullet', 'Зерно — обжарщик в Алматы'], ['bullet', 'Молоко — местная ферма'], ['bullet', 'Выпечка — пекарня по соседству']] },
    books: { title: 'Книги на зиму', blocks: [['todo', 'Абай — «Слова назидания»', true], ['todo', 'Книга про привычки', false], ['todo', 'Что-то лёгкое на выходные', false]] },
    recipe: { title: 'Плов как у бабушки', blocks: [['bullet', 'Рис девзира — 1 кг'], ['bullet', 'Морковь — 1 кг, баранина — 1 кг'], ['p', 'Зира, барбарис и головка чеснока в центр.']] },
    trip: { title: 'Поездка на Кольсай', blocks: [['todo', 'Палатка и спальники', true], ['todo', 'Забронировать гостевой дом', false], ['p', 'Выезд в пятницу в 7:00.']] },
  },
};

const EN: Txt = {
  map: {
    title: 'Coffee shop launch',
    root: 'Coffee shop launch',
    branches: [
      ['Concept', ['Menu and prices', 'Loft interior', 'Logo'], { prog: 4 }],
      ['Premises', ['Lease: 650 sq ft', 'Renovation', 'Furniture'], { prio: 1 }],
      ['Team', ['Two baristas', 'Shift manager', 'Training'], { prog: 2 }],
      ['Marketing', ['Social media', 'Tasting day', 'Loyalty card'], { prio: 2 }],
      ['Finance', ['Budget: $16,000', 'Equipment loan', 'Payback: 14 mo'], { prog: 1 }],
      ['Suppliers', ['Coffee beans', 'Milk', 'Pastries'], { prio: 3 }],
    ],
  },
  map2: ['Mountain trip', 'Goals for 2027', 'Marketing coursework'],
  lists: [['Work', '#3b82f6', '💼'], ['Personal', '#22c55e', '🏠'], ['Coffee shop', '#f97316', '☕']],
  tags: { cafe: 'cafe', sport: 'sport', home: 'home', shop: 'shopping' },
  tasks: {
    call: 'Call the coffee bean supplier',
    deck: 'Pitch deck for the bank',
    deckSteps: ['Quarterly numbers', 'Opening plan', 'Menu slides', 'Send to Daniyar'],
    lunch: 'Lunch with Aigerim',
    rent: 'Pay the rent',
    mail: 'Reply to emails',
    gym: 'Gym workout',
    groceries: 'Groceries for the week',
    run: 'Morning run',
    designer: 'Meet the interior designer',
    flowers: 'Flowers for Mom’s birthday',
    interview: 'Interview a barista',
    insurance: 'Renew car insurance',
    dentist: 'Book a dentist appointment',
    photos: 'Sort this year’s photos',
    course: 'Take a personal finance course',
    taxes: 'File the tax return',
    plan: 'Plan the week',
  },
  habits: [['Drink 8 glasses of water', '💧'], ['Morning exercise', '🤸'], ['Meditate', '🧘'], ['Read for 20 minutes', '📖'], ['10,000 steps', '👟']],
  quit: [['No sugar', '🍬'], ['Less social media', '📵']],
  week: ['Send the pitch deck to the bank', 'Three workouts', 'Hire a barista'],
  yearAgo: 'First day of the barista course. The dream: my own coffee shop with a big table by the window.',
  unit: 'glass',
  fin: {
    cur: 'USD',
    k: 1 / 480,
    accounts: [['Card', '💳', '#3b82f6', 860], ['Cash', '💵', '#22c55e', 80], ['Savings', '🏦', '#8b5cf6', 2600]],
    notes: { coffee: 'Coffee to go', taxi: 'Taxi', lunch: 'Lunch with coworkers', market: 'Supermarket', bazaar: 'Farmers market', utilities: 'Utilities', mobile: 'Phone plan', pharmacy: 'Pharmacy', cinema: 'Movies', salary: 'Salary', side: 'Freelance: logo design', book: 'Books', gift: 'Gift for a friend', clothes: 'Winter jacket' },
    subs: [['Music', 4.99], ['Cloud storage', 1.99], ['Gym', 30]],
    debt: 'Yerlan',
  },
  notes: {
    folders: [['Work', '💼'], ['Personal', '🏠'], ['Ideas', '💡']],
    idea: {
      title: 'Coffee shop ideas',
      blocks: [
        ['p', 'Everything for the [[Coffee shop business plan]]. Suppliers go to [[Supplier list]].'],
        ['h2', 'Menu'],
        ['bullet', 'Halva raf with salted caramel'],
        ['bullet', 'Matcha with coconut milk'],
        ['bullet', 'Baursaks with coffee on weekends'],
        ['h2', 'Atmosphere'],
        ['bullet', 'A long laptop table by the window'],
        ['bullet', 'Book swap shelf — bring one, take one'],
        ['h2', 'To do'],
        ['todo', 'Compare three espresso machines', true],
        ['todo', 'Bean tasting with the baristas', true],
        ['todo', 'Chalkboard menu mockup', false],
        ['quote', 'Good coffee is 30% beans, 30% water and 40% barista.'],
      ],
    },
    plan: { title: 'Coffee shop business plan', blocks: [['h2', 'Numbers'], ['bullet', 'Average check — $4'], ['bullet', '120 guests a day by month three'], ['p', 'Menu ideas live in [[Coffee shop ideas]].']] },
    suppliers: { title: 'Supplier list', blocks: [['bullet', 'Beans — a local roaster'], ['bullet', 'Milk — a family farm'], ['bullet', 'Pastries — the bakery next door']] },
    books: { title: 'Winter reading list', blocks: [['todo', 'Abai — “Book of Words”', true], ['todo', 'A book about habits', false], ['todo', 'Something light for the weekend', false]] },
    recipe: { title: 'Grandma’s plov', blocks: [['bullet', 'Rice — 2 lb'], ['bullet', 'Carrots — 2 lb, lamb — 2 lb'], ['p', 'Cumin, barberries and a whole garlic bulb in the middle.']] },
    trip: { title: 'Trip to the lakes', blocks: [['todo', 'Tent and sleeping bags', true], ['todo', 'Book the guesthouse', false], ['p', 'Leave on Friday at 7:00.']] },
  },
};

const KK: Txt = {
  map: {
    title: 'Кофехана ашу',
    root: 'Кофехана ашу',
    branches: [
      ['Тұжырымдама', ['Мәзір мен бағалар', 'Лофт интерьер', 'Логотип'], { prog: 4 }],
      ['Орын-жай', ['Жалға алу 60 м²', 'Жөндеу 3 апта', 'Жиһаз'], { prio: 1 }],
      ['Команда', ['Екі бариста', 'Әкімші', 'Оқыту'], { prog: 2 }],
      ['Маркетинг', ['Әлеуметтік желі', 'Дәм тату', 'Адалдық картасы'], { prio: 2 }],
      ['Қаржы', ['Бюджет 8 млн ₸', 'Несие', 'Өтелуі 14 ай'], { prog: 1 }],
      ['Жеткізушілер', ['Кофе дәні', 'Сүт', 'Тоқаштар'], { prio: 3 }],
    ],
  },
  map2: ['Таудағы демалыс', '2027 жылғы мақсаттар', 'Маркетинг бойынша курстық жұмыс'],
  lists: [['Жұмыс', '#3b82f6', '💼'], ['Жеке', '#22c55e', '🏠'], ['Кофехана', '#f97316', '☕']],
  tags: { cafe: 'кофехана', sport: 'спорт', home: 'үй', shop: 'сауда' },
  tasks: {
    call: 'Кофе жеткізушісімен сөйлесу',
    deck: 'Банкке презентация',
    deckSteps: ['Тоқсан қорытындысы', 'Ашылу жоспары', 'Мәзір слайдтары', 'Даниярға жіберу'],
    lunch: 'Айгеріммен түскі ас',
    rent: 'Жалдау ақысын төлеу',
    mail: 'Хаттарға жауап беру',
    gym: 'Залда жаттығу',
    groceries: 'Аптаға азық-түлік алу',
    run: 'Таңғы жүгіру',
    designer: 'Интерьер дизайнерімен кездесу',
    flowers: 'Анамның туған күніне гүл',
    interview: 'Баристамен сұхбат',
    insurance: 'Көлік сақтандыруын ұзарту',
    dentist: 'Тіс дәрігеріне жазылу',
    photos: 'Жылдың суреттерін реттеу',
    course: 'Қаржы курсынан өту',
    taxes: 'Салық декларациясын тапсыру',
    plan: 'Аптаның жоспарын құру',
  },
  habits: [['8 стақан су ішу', '💧'], ['Жаттығу', '🤸'], ['Медитация', '🧘'], ['20 минут кітап оқу', '📖'], ['10 000 қадам', '👟']],
  quit: [['Қантсыз', '🍬'], ['Әлеуметтік желі аз', '📵']],
  week: ['Банкке презентацияны жіберу', 'Үш жаттығу', 'Бариста жалдау'],
  yearAgo: 'Бариста курсының алғашқы күні. Арманым — терезе жанында үлкен үстелі бар өз кофеханам.',
  unit: 'стақан',
  fin: {
    cur: 'KZT',
    k: 1,
    accounts: [['Карта', '💳', '#3b82f6', 412000], ['Қолма-қол', '💵', '#22c55e', 38000], ['Жинақ', '🏦', '#8b5cf6', 1250000]],
    notes: { coffee: 'Кофе', taxi: 'Такси', lunch: 'Әріптестермен түскі ас', market: 'Супермаркет', bazaar: 'Базардан көкөніс', utilities: 'Коммуналдық қызметтер', mobile: 'Ұялы байланыс', pharmacy: 'Дәріхана', cinema: 'Кино', salary: 'Жалақы', side: 'Фриланс: логотип', book: 'Кітаптар', gift: 'Досқа сыйлық', clothes: 'Күртеше' },
    subs: [['Музыка', 1990], ['Бұлттық қойма', 990], ['Спортзал', 15000]],
    debt: 'Ерлан',
  },
  notes: {
    folders: [['Жұмыс', '💼'], ['Жеке', '🏠'], ['Идеялар', '💡']],
    idea: {
      title: 'Кофехана идеялары',
      blocks: [
        ['p', '[[Кофехананың бизнес-жоспары]] үшін ойға келгеннің бәрі. Жеткізушілер — [[Жеткізушілер тізімі]] жазбасында.'],
        ['h2', 'Мәзір'],
        ['bullet', 'Халва мен тұзды карамель қосылған раф'],
        ['bullet', 'Кокос сүтіндегі матча'],
        ['bullet', 'Демалыс күндері кофеге бауырсақ'],
        ['h2', 'Атмосфера'],
        ['bullet', 'Терезе жанында ноутбукқа арналған үлкен үстел'],
        ['bullet', 'Кітап алмасу сөресі'],
        ['h2', 'Істеу керек'],
        ['todo', 'Үш кофе машинасын салыстыру', true],
        ['todo', 'Баристалармен дән дәмін тату', true],
        ['todo', 'Тақтадағы мәзір макеті', false],
        ['quote', 'Жақсы кофе — 30% дән, 30% су және 40% бариста.'],
      ],
    },
    plan: { title: 'Кофехананың бизнес-жоспары', blocks: [['h2', 'Сандар'], ['bullet', 'Орташа чек — 1 800 ₸'], ['bullet', 'Үшінші айда күніне 120 қонақ'], ['p', 'Мәзір идеялары — [[Кофехана идеялары]].']] },
    suppliers: { title: 'Жеткізушілер тізімі', blocks: [['bullet', 'Дән — Алматыдағы қуырушы'], ['bullet', 'Сүт — жергілікті ферма'], ['bullet', 'Тоқаштар — көршілес наубайхана']] },
    books: { title: 'Қысқы кітаптар', blocks: [['todo', 'Абай — «Қара сөздер»', true], ['todo', 'Әдеттер туралы кітап', false], ['todo', 'Демалысқа жеңіл кітап', false]] },
    recipe: { title: 'Әжемнің палауы', blocks: [['bullet', 'Девзира күріші — 1 кг'], ['bullet', 'Сәбіз — 1 кг, қой еті — 1 кг'], ['p', 'Зере, бөріқарақат және ортасына бір бас сарымсақ.']] },
    trip: { title: 'Көлсайға сапар', blocks: [['todo', 'Шатыр мен ұйқы қаптары', true], ['todo', 'Қонақ үй брондау', false], ['p', 'Жұма күні сағат 7:00-де шығамыз.']] },
  },
};

const ES: Txt = {
  map: {
    title: 'Abrir mi cafetería',
    root: 'Abrir mi cafetería',
    branches: [
      ['Concepto', ['Menú y precios', 'Estilo loft', 'Logotipo'], { prog: 4 }],
      ['Local', ['Renta: 60 m²', 'Remodelación', 'Muebles'], { prio: 1 }],
      ['Equipo', ['Dos baristas', 'Gerente', 'Capacitación'], { prog: 2 }],
      ['Marketing', ['Redes sociales', 'Degustación', 'Tarjeta de lealtad'], { prio: 2 }],
      ['Finanzas', ['Presupuesto: $320 mil', 'Crédito', 'Retorno: 14 meses'], { prog: 1 }],
      ['Proveedores', ['Café en grano', 'Leche', 'Pan dulce'], { prio: 3 }],
    ],
  },
  map2: ['Viaje a la montaña', 'Metas para 2027', 'Trabajo de marketing'],
  lists: [['Trabajo', '#3b82f6', '💼'], ['Personal', '#22c55e', '🏠'], ['Cafetería', '#f97316', '☕']],
  tags: { cafe: 'cafetería', sport: 'deporte', home: 'casa', shop: 'compras' },
  tasks: {
    call: 'Llamar al proveedor de café',
    deck: 'Presentación para el banco',
    deckSteps: ['Números del trimestre', 'Plan de apertura', 'Láminas del menú', 'Enviar a Daniel'],
    lunch: 'Comida con Lucía',
    rent: 'Pagar la renta',
    mail: 'Responder correos',
    gym: 'Entrenar en el gimnasio',
    groceries: 'Súper de la semana',
    run: 'Correr por la mañana',
    designer: 'Reunión con la diseñadora',
    flowers: 'Flores para el cumpleaños de mamá',
    interview: 'Entrevista con un barista',
    insurance: 'Renovar el seguro del auto',
    dentist: 'Hacer cita con el dentista',
    photos: 'Ordenar las fotos del año',
    course: 'Tomar un curso de finanzas',
    taxes: 'Presentar la declaración de impuestos',
    plan: 'Planear la semana',
  },
  habits: [['Tomar 8 vasos de agua', '💧'], ['Ejercicio matutino', '🤸'], ['Meditar', '🧘'], ['Leer 20 minutos', '📖'], ['10,000 pasos', '👟']],
  quit: [['Sin azúcar', '🍬'], ['Menos redes sociales', '📵']],
  week: ['Enviar la presentación al banco', 'Tres entrenamientos', 'Contratar a un barista'],
  yearAgo: 'Primer día del curso de barista. Mi sueño: una cafetería propia con una mesa grande junto a la ventana.',
  unit: 'vasos',
  fin: {
    cur: 'MXN',
    k: 1 / 25,
    whole: true,
    accounts: [['Tarjeta', '💳', '#3b82f6', 16500], ['Efectivo', '💵', '#22c55e', 1500], ['Ahorros', '🏦', '#8b5cf6', 50000]],
    notes: { coffee: 'Café para llevar', taxi: 'Taxi', lunch: 'Comida con colegas', market: 'Supermercado', bazaar: 'Verduras del mercado', utilities: 'Luz, agua y gas', mobile: 'Plan de celular', pharmacy: 'Farmacia', cinema: 'Cine', salary: 'Sueldo', side: 'Freelance: logotipo', book: 'Libros', gift: 'Regalo para un amigo', clothes: 'Chamarra' },
    subs: [['Música', 129], ['Nube', 49], ['Gimnasio', 599]],
    debt: 'Carlos',
  },
  notes: {
    folders: [['Trabajo', '💼'], ['Personal', '🏠'], ['Ideas', '💡']],
    idea: {
      title: 'Ideas para la cafetería',
      blocks: [
        ['p', 'Todo para el [[Plan de negocio de la cafetería]]. Los proveedores van en la [[Lista de proveedores]].'],
        ['h2', 'Menú'],
        ['bullet', 'Café de olla con canela'],
        ['bullet', 'Matcha con leche de coco'],
        ['bullet', 'Conchas con café los fines de semana'],
        ['h2', 'Ambiente'],
        ['bullet', 'Una mesa larga para laptops junto a la ventana'],
        ['bullet', 'Estante de libros: deja uno, llévate otro'],
        ['h2', 'Por hacer'],
        ['todo', 'Comparar tres cafeteras', true],
        ['todo', 'Cata de café con los baristas', true],
        ['todo', 'Boceto del menú en pizarra', false],
        ['quote', 'Un buen café es 30% grano, 30% agua y 40% barista.'],
      ],
    },
    plan: { title: 'Plan de negocio de la cafetería', blocks: [['h2', 'Números'], ['bullet', 'Cuenta promedio: $95'], ['bullet', '120 clientes al día en el tercer mes'], ['p', 'Las ideas del menú están en [[Ideas para la cafetería]].']] },
    suppliers: { title: 'Lista de proveedores', blocks: [['bullet', 'Café: un tostador local'], ['bullet', 'Leche: una granja familiar'], ['bullet', 'Pan dulce: la panadería de al lado']] },
    books: { title: 'Libros para el invierno', blocks: [['todo', 'Una novela de Juan Rulfo', true], ['todo', 'Un libro sobre hábitos', false], ['todo', 'Algo ligero para el fin de semana', false]] },
    recipe: { title: 'Pozole de la abuela', blocks: [['bullet', 'Maíz pozolero: 1 kg'], ['bullet', 'Carne de cerdo: 1 kg'], ['p', 'Al final, lechuga, rábano, orégano y limón.']] },
    trip: { title: 'Viaje al lago', blocks: [['todo', 'Tienda y bolsas de dormir', true], ['todo', 'Reservar la cabaña', false], ['p', 'Salimos el viernes a las 7:00.']] },
  },
};

const TXT: Record<Own, Txt> = { ru: RU, en: EN, kk: KK, es: ES };

// ---------- остальные языки ----------
/** валюта, во сколько раз сумма меньше тенге, шаг округления (без шага — с копейками) */
const MONEY: Record<string, [cur: string, k: number, step?: number]> = {
  zh: ['CNY', 0.02, 1], ja: ['JPY', 0.5, 10], ko: ['KRW', 5, 100], de: ['EUR', 0.004], fr: ['EUR', 0.004], it: ['EUR', 0.004], nl: ['EUR', 0.004],
  pt: ['BRL', 0.01], tr: ['TRY', 0.1, 5], ar: ['SAR', 0.015, 1], hi: ['INR', 0.1, 10], id: ['IDR', 20, 500], vi: ['VND', 40, 1000], th: ['THB', 0.05, 5],
  pl: ['PLN', 0.012], uk: ['UAH', 0.06, 5],
};
const round = (n: number, step?: number) => (step ? Math.max(step, Math.round(n / step) * step) : Math.max(1, Math.round(n * 100) / 100));

type Note = { title: string; blocks: [BlockType, string, boolean?][] };
interface Json {
  map: { title: string; root: string; branches: [string, string[]][] };
  map2: string[]; lists: string[]; tags: Txt['tags']; tasks: Txt['tasks']; habits: string[]; quit: string[]; week: string[]; yearAgo: string; unit: string;
  fin: { accounts: string[]; notes: Record<string, string>; subs: string[]; debt: string };
  notes: { folders: string[] } & Record<'idea' | 'plan' | 'suppliers' | 'books' | 'recipe' | 'trip', Note>;
}

async function textOf(lang: string): Promise<Txt> {
  if (lang in TXT) return TXT[lang as Own];
  const j = ((await import(`./lang/${lang}.json`)) as { default: { seed: Json } }).default.seed;
  const [cur, k, step] = MONEY[lang];
  return {
    ...j,
    map: { ...j.map, branches: j.map.branches.map(([name, subs], i) => [name, subs, EN.map.branches[i][2]]) },
    lists: j.lists.map((name, i) => [name, EN.lists[i][1], EN.lists[i][2]]),
    habits: j.habits.map((name, i) => [name, EN.habits[i][1]]),
    quit: j.quit.map((name, i) => [name, EN.quit[i][1]]),
    fin: {
      cur, k, step,
      accounts: j.fin.accounts.map((name, i) => [name, RU.fin.accounts[i][1], RU.fin.accounts[i][2], round(RU.fin.accounts[i][3] * k, step)]),
      notes: j.fin.notes,
      subs: j.fin.subs.map((name, i) => [name, round(RU.fin.subs[i][1] * k, step)]),
      debt: j.fin.debt,
    },
    notes: { ...j.notes, folders: j.notes.folders.map((name, i) => [name, EN.notes.folders[i][1]]) },
  };
}

// ---------- карты ----------
function topic(text: string, children: Topic[] = [], extra: Partial<Topic> = {}): Topic {
  return { id: uid(), text, children, ...extra };
}

function sheetOf(title: string, root: Topic, structure: Sheet['structure'] = 'map', themeId = 'classic'): Sheet {
  return { id: uid(), title, root, floating: [], relationships: [], boundaries: [], summaries: [], structure, themeId, rainbow: true };
}

function docOf(title: string, sheet: Sheet, ageMin: number): MindDoc {
  const at = Date.now() - ageMin * 60_000;
  return { id: uid(), title, sheets: [sheet], activeSheet: sheet.id, createdAt: at - 86_400_000 * 3, updatedAt: at };
}

async function seedMaps(x: Txt, oneSide: boolean): Promise<string> {
  const m = x.map;
  const kids = m.branches.map(([name, subs, o]) =>
    topic(
      name,
      subs.map((s) => topic(s)),
      // телефон: все ветви вправо — карта выше, чем шире, и текст читается без масштаба
      { markers: [...(o?.prio ? [`priority-${o.prio}`] : []), ...(o?.prog !== undefined ? [`progress-${o.prog}`] : [])], ...(oneSide ? { side: 'right' as const } : {}) },
    ),
  );
  const main = sheetOf(m.title, topic(m.root, kids));
  // связь «Финансы → Помещение» для наглядности (на широком экране)
  if (!oneSide) main.relationships.push({ id: uid(), from: kids[4].id, to: kids[1].id, label: '' });
  const others = [
    docOf(x.map2[0], sheetOf(x.map2[0], topic(x.map2[0], [topic('1'), topic('2'), topic('3')]), 'logic-right', 'classic'), 60 * 26),
    docOf(x.map2[1], sheetOf(x.map2[1], topic(x.map2[1], [topic('1'), topic('2'), topic('3'), topic('4')]), 'org', 'classic'), 60 * 50),
    docOf(x.map2[2], sheetOf(x.map2[2], topic(x.map2[2], [topic('1'), topic('2'), topic('3'), topic('4'), topic('5')]), 'tree', 'classic'), 60 * 24 * 5),
  ];
  for (const d of others) await saveDoc(d);
  const doc = docOf(m.title, main, 12);
  await saveDoc(doc);
  return doc.id;
}

// ---------- задачи ----------
async function seedTasks(x: Txt): Promise<string> {
  await ensureTasks();
  // «Личное» и «Работа» есть в приложении сразу: берём их, иначе в боковой панели iPad списки двоятся
  const [work, personal, cafe] = x.lists.map(([name, color, emoji]) => {
    const same = useTasks.getState().data?.lists.find((l) => l.name === name);
    if (!same) return addList(name, color, emoji)!.id;
    updateList(same.id, { color, emoji });
    return same.id;
  });
  const T = x.tasks;
  const g = x.tags;
  const today = day(0);
  const add = (p: Parameters<typeof addTask>[0]) => addTask({ reminders: [], ...p });
  // в обратном порядке: addTask кладёт новые сверху
  add({ title: T.photos, listId: personal, priority: 0, date: day(10) });
  add({ title: T.course, listId: personal, priority: 2, date: day(5) });
  add({ title: T.dentist, listId: personal, priority: 3 });
  add({ title: T.taxes, listId: work, priority: 1, date: day(4) });
  add({ title: T.insurance, listId: personal, priority: 2, date: day(6) });
  add({ title: T.interview, listId: cafe, priority: 2, date: today, time: '14:30', duration: 60, tags: [g.cafe] });
  add({ title: T.flowers, listId: personal, priority: 1, date: day(1), tags: [g.shop] });
  add({ title: T.designer, listId: cafe, priority: 2, date: day(1), time: '10:00', duration: 90, tags: [g.cafe] });
  add({ title: T.plan, listId: work, priority: 3, date: day(3) });
  add({ title: T.groceries, listId: personal, priority: 3, date: today, tags: [g.shop] });
  add({ title: T.gym, listId: personal, priority: 3, date: today, time: '19:00', duration: 60, tags: [g.sport] });
  add({ title: T.mail, listId: work, priority: 3, date: today, time: '15:30', duration: 30 });
  add({ title: T.rent, listId: personal, priority: 1, date: today, tags: [g.home] });
  add({ title: T.lunch, listId: personal, priority: 0, date: today, time: '13:00', duration: 60 });
  const deck = add({
    title: T.deck,
    listId: cafe,
    priority: 1,
    date: today,
    time: '11:00',
    duration: 90,
    tags: [g.cafe],
    checklist: T.deckSteps.map((s, i) => ({ id: uid(), text: s, done: i < 2 })) as never,
  });
  add({ title: T.call, listId: cafe, priority: 2, date: today, time: '09:30', duration: 30, tags: [g.cafe] });
  const run = add({ title: T.run, listId: personal, priority: 0, date: today, time: '07:00', duration: 30, tags: [g.sport] });
  if (run) {
    const at = Date.now() - 2.5 * 3600_000;
    mutateTasks((d) => {
      const t = d.tasks.find((z) => z.id === run.id);
      if (t) Object.assign(t, { done: true, completedAt: at });
      d.log = [...(d.log ?? []), { taskId: run.id, title: run.title, listId: run.listId, at, date: today }];
    });
  }
  // история выполненного: опыт, уровень и серия на «Сегодня»
  mutateTasks((d) => {
    const log = d.log ?? [];
    for (let i = 1; i <= 24; i++) {
      const n = 2 + ((i * 7) % 4);
      for (let k = 0; k < n; k++) {
        const at = new Date();
        at.setDate(at.getDate() - i);
        at.setHours(9 + k * 2, 15, 0, 0);
        log.push({ taskId: `past-${i}-${k}`, title: '…', listId: work, at: at.getTime(), date: ymd(at) });
      }
    }
    d.log = log;
  });
  await flushTasks();
  return deck?.id ?? '';
}

// ---------- привычки ----------
async function seedHabits(x: Txt) {
  const p = await loadPlanner();
  const now = Date.now();
  const [water, gym, med, read, steps] = x.habits.map(([name, icon], i) => ({
    id: `demo-h${i}`,
    name,
    icon,
    color: ['#0ea5e9', '#f97316', '#8b5cf6', '#22c55e', '#ef4444', '#eab308'][i],
    createdAt: now - 60 * 86_400_000,
    updatedAt: now,
  })) as Habit[];
  water.target = 8;
  water.unit = x.unit;
  gym.time = '07:00';
  gym.part = 'morning';
  gym.duration = 15;
  med.part = 'morning';
  read.time = '21:30';
  read.part = 'evening';
  steps.part = 'day';
  // «бросить»: без сахара — 41 день назад, срыв 24 дня назад (сейчас 23 дня, рекорд 23), «сэкономлено» по 1 500 ₸ в день
  const [sugar, social] = x.quit.map(([name, icon], i) => ({
    id: `demo-q${i}`,
    name,
    icon,
    color: ['#ec4899', '#6366f1'][i],
    kind: 'quit' as const,
    quitFrom: day(i === 0 ? -41 : -12),
    ...(i === 0 ? { quitCost: x.fin.k === 1 ? 1500 : round(1500 * x.fin.k, x.fin.step ?? 1) } : {}),
    createdAt: now - (i === 0 ? 41 : 12) * 86_400_000,
    updatedAt: now,
  })) as Habit[];
  const regular = [gym, med, water, steps, read];
  const habits = [...regular, sugar, social];
  const days = { ...(p.days ?? {}) };
  // пропуски выбраны вручную: серии длинные, но не идеальные
  const miss: Record<string, number[]> = { [gym.id]: [24, 38], [med.id]: [12, 29, 41], [water.id]: [7, 21, 33], [steps.id]: [3, 15, 16, 30], [read.id]: [11, 26, 39] };
  for (let i = 1; i <= 45; i++) {
    const key = day(-i);
    const done = regular.filter((h) => !miss[h.id].includes(i)).map((h) => h.id);
    days[key] = { journal: '', tasks: [], habits: done, habitCounts: done.includes(water.id) ? { [water.id]: 8 } : { [water.id]: 5 }, updatedAt: now, mood: i % 5 === 0 ? '🙂' : i % 7 === 0 ? '😐' : '😄', ...(i === 24 ? { slips: [sugar.id] } : {}) };
  }
  days[day(0)] = { journal: '', tasks: [], habits: [gym.id, med.id], habitCounts: { [water.id]: 5 }, updatedAt: now, mood: '😄' };
  // план недели — в дне понедельника
  const mon = new Date();
  mon.setHours(12, 0, 0, 0);
  mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
  const monKey = ymd(mon);
  days[monKey] = { ...(days[monKey] ?? { journal: '', tasks: [], habits: [], updatedAt: now }), week: x.week.map((text, i) => ({ id: `demo-w${i}`, text, ...(i === 1 ? { done: true } : {}) })) };
  // «В этот день»: тот же день год назад
  const ago = new Date();
  ago.setHours(12, 0, 0, 0);
  ago.setFullYear(ago.getFullYear() - 1);
  days[ymd(ago)] = { journal: x.yearAgo, tasks: [], habits: [], updatedAt: now, mood: '🤩' };
  await savePlanner({ ...p, days, habits });
}

// ---------- финансы ----------
async function seedFinance(x: Txt) {
  const f = x.fin;
  await ensureFinance();
  const k = f.k;
  const amt = (n: number) => (k === 1 ? n : round(n * k, f.whole ? 1 : f.step));
  mutateFinance((d) => {
    const now = Date.now();
    d.prefs = { ...d.prefs, mainCurrency: f.cur, autoRates: false, rates: {}, updatedAt: now };
    d.accounts = f.accounts.map(([name, emoji, color, initial], i) => ({ id: ['a-card', 'a-cash', 'a-save'][i], name, emoji, color, currency: f.cur, initial, order: i, updatedAt: now }));
    const txs: [number, string, number, string, string?, string?][] = [
      // [дней назад, категория, сумма в тенге, заметка, счёт, время]
      [0, 'c-cafe', 1500, 'coffee', 'a-card', '08:40'],
      [0, 'c-transport', 1900, 'taxi', 'a-card', '09:05'],
      [1, 'c-food', 12300, 'market', 'a-card'],
      [1, 'c-cafe', 4200, 'lunch', 'a-card'],
      [2, 'c-transport', 2400, 'taxi', 'a-card'],
      [2, 'c-fun', 6000, 'cinema', 'a-card'],
      [3, 'c-food', 5600, 'bazaar', 'a-cash'],
      [3, 'c-health', 7500, 'pharmacy', 'a-card'],
      [4, 'c-home', 28000, 'utilities', 'a-card'],
      [4, 'c-cafe', 2800, 'coffee', 'a-card'],
      [5, 'c-mobile', 5990, 'mobile', 'a-card'],
      [5, 'c-food', 18400, 'market', 'a-card'],
      [6, 'c-edu', 9800, 'book', 'a-card'],
      [7, 'c-gifts', 15000, 'gift', 'a-card'],
      [7, 'c-transport', 1700, 'taxi', 'a-cash'],
      [8, 'c-clothes', 32000, 'clothes', 'a-card'],
      [8, 'c-food', 9300, 'market', 'a-card'],
      [12, 'c-food', 14100, 'market', 'a-card'],
      [15, 'c-cafe', 5200, 'lunch', 'a-card'],
      [20, 'c-food', 11000, 'market', 'a-card'],
      [24, 'c-home', 27000, 'utilities', 'a-card'],
    ];
    const incomes: [number, string, number, string][] = [
      [8, 'i-salary', 650000, 'salary'],
      [3, 'i-side', 120000, 'side'],
      [38, 'i-salary', 650000, 'salary'],
    ];
    const tx = (off: number, type: 'expense' | 'income', categoryId: string, amount: number, note: string, accountId = 'a-card', time?: string) => ({
      id: uid(),
      type,
      amount: amt(amount),
      accountId,
      categoryId,
      date: day(-off),
      ...(time ? { time } : {}),
      note: f.notes[note],
      tags: [],
      createdAt: now - off * 86_400_000,
      updatedAt: now,
    });
    d.transactions = [
      ...txs.map(([off, c, a, n, acc, time]) => tx(off, 'expense', c, a, n, acc, time)),
      ...incomes.map(([off, c, a, n]) => tx(off, 'income', c, a, n)),
    ];
    d.budgets = [
      { id: uid(), limit: amt(400000), createdAt: now, updatedAt: now },
      { id: uid(), categoryId: 'c-food', limit: amt(120000), createdAt: now, updatedAt: now },
      { id: uid(), categoryId: 'c-cafe', limit: amt(40000), createdAt: now, updatedAt: now },
      { id: uid(), categoryId: 'c-transport', limit: amt(25000), createdAt: now, updatedAt: now },
    ];
    d.subscriptions = f.subs.map(([name, amount], i) => ({
      id: uid(),
      name,
      amount: k === 1 ? amount : amount,
      accountId: 'a-card',
      categoryId: i === 2 ? 'c-health' : 'c-subs',
      period: 'month' as const,
      every: 1,
      nextDate: day([3, 11, 17][i]),
      active: true,
      remindDays: 1,
      updatedAt: now,
    }));
    d.debts = [{ id: uid(), kind: 'lent', person: f.debt, amount: amt(20000), currency: f.cur, date: day(-10), dueDate: day(12), payments: [], closed: false, updatedAt: now }];
  });
  await flushFinance();
}

// ---------- заметки ----------
async function seedNotes(x: Txt): Promise<string> {
  await ensureNotes();
  const [work, personal, ideas] = x.notes.folders.map(([n, e]) => addFolder(n, e)!.id);
  const mk = (folderId: string, n: { title: string; blocks: [BlockType, string, boolean?][] }, pinned = false) => {
    const blocks: Block[] = n.blocks.map(([type, text, checked]) => newBlock(type, { text, ...(type === 'todo' ? { checked: !!checked } : {}) }));
    const meta = createNote({ folderId, title: n.title, blocks, pinned })!;
    saveNoteBody(meta.id, { title: n.title, blocks, updatedAt: Date.now() });
    return meta.id;
  };
  mk(personal, x.notes.trip);
  mk(personal, x.notes.recipe);
  mk(personal, x.notes.books);
  mk(work, x.notes.suppliers);
  mk(work, x.notes.plan);
  const idea = mk(ideas, x.notes.idea, true);
  await flushNotes();
  return idea;
}

export async function seed(lang: string, device = 'iphone') {
  const x = await textOf(lang);
  const mapId = await seedMaps(x, device !== 'ipad');
  const deckId = await seedTasks(x);
  await seedHabits(x);
  await seedFinance(x);
  const noteId = await seedNotes(x);
  localStorage.setItem('sm-demo', JSON.stringify({ mapId, noteId, deckId, lang }));
  return { mapId, noteId, deckId };
}
