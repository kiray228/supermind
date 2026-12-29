// «Задать вопрос»: просьба к ИИ вместо вопроса о приложении — ответ, где «Ассистент», на языке интерфейса
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MORE_LANGS } from '../src/langs.ts';
import { ASSISTANT_REPLY, ASSISTANT_WHERE, guessLang, readSupportAnswer, readUiLang, supportPrompt, type UiLang } from '../src/support.ts';

const LANGS: UiLang[] = ['ru', 'kk', 'en', 'es', ...MORE_LANGS];

test('ответ по справке — как раньше; НЕ_ЗНАЮ и пустой — без ответа', () => {
  assert.deepEqual(readSupportAnswer('  Откройте Задачи и нажмите «+».  ', 'ru'), { text: 'Откройте Задачи и нажмите «+».', assistant: false });
  assert.equal(readSupportAnswer('НЕ_ЗНАЮ', 'ru'), undefined);
  assert.equal(readSupportAnswer('НЕ_ЗНАЮ.', 'en'), undefined);
  assert.equal(readSupportAnswer('   ', 'ru'), undefined);
  assert.equal(readSupportAnswer('x'.repeat(5000), 'ru')!.text.length, 4000);
  // ответ о самом ассистенте — обычный ответ, а не переадресация
  assert.equal(readSupportAnswer('Ассистент умеет планировать день: «Ещё» → «Ассистент».', 'ru')!.assistant, false);
});

test('просьба к ИИ: свой текст модели на языке пользователя, метка убирается', () => {
  const uk = 'Цю форму читають розробники SuperMind. Скласти план на рік допоможе ІІ-асистент у застосунку: «Ещё» → «Ассистент».';
  assert.deepEqual(readSupportAnswer(`АССИСТЕНТ\n${uk}`, 'ru'), { text: uk, assistant: true });
  assert.deepEqual(readSupportAnswer(`**АССИСТЕНТ**: ${uk}`, 'ru'), { text: uk, assistant: true });
  const en = 'This form goes to the SuperMind developers. For a yearly plan, open "More" → "Assistant".';
  assert.deepEqual(readSupportAnswer(`АССИСТЕНТ\n\n${en}`, 'en'), { text: en, assistant: true });
  // название как в «Ещё» на телефоне — «ИИ-ассистент», «AI assistant», «ЖИ-көмекші», «Asistente de IA»
  const ru = 'Эту форму читают разработчики SuperMind. С планом поможет ИИ-ассистент: «Ещё» → «ИИ-ассистент».';
  assert.deepEqual(readSupportAnswer(`АССИСТЕНТ\n${ru}`, 'ru'), { text: ru, assistant: true });
  const en2 = 'This form goes to the SuperMind developers. Open "More" → "AI assistant" and ask there.';
  assert.deepEqual(readSupportAnswer(`АССИСТЕНТ\n${en2}`, 'en'), { text: en2, assistant: true });
  const kk = 'Бұл форманы әзірлеушілер оқиды. «Тағы» → «ЖИ-көмекші» ашыңыз.';
  assert.deepEqual(readSupportAnswer(`АССИСТЕНТ\n${kk}`, 'kk'), { text: kk, assistant: true });
  const es = 'Este formulario llega a los desarrolladores. Abre “Más” → “Asistente de IA”.';
  assert.deepEqual(readSupportAnswer(`АССИСТЕНТ\n${es}`, 'es'), { text: es, assistant: true });
});

test('просьба к ИИ: без текста, без названия «Ассистента» как в интерфейсе или слишком длинно — готовый ответ', () => {
  for (const l of LANGS) assert.deepEqual(readSupportAnswer('АССИСТЕНТ', l), { text: ASSISTANT_REPLY[l], assistant: true });
  // перевёл название («Асистент») — в приложении такой кнопки нет
  assert.equal(readSupportAnswer('АССИСТЕНТ\nВідкрийте «Ще» → «Асистент» і напишіть туди.', 'ru')!.text, ASSISTANT_REPLY.ru);
  // интерфейс английский, а модель назвала по-русски
  assert.equal(readSupportAnswer('АССИСТЕНТ\nОткройте «Ещё» → «Ассистент» и напишите туда.', 'en')!.text, ASSISTANT_REPLY.en);
  // всё-таки начала выполнять просьбу
  assert.equal(readSupportAnswer('АССИСТЕНТ\nОткройте «Ассистент». А вот план: ' + 'шаг; '.repeat(300), 'ru')!.text, ASSISTANT_REPLY.ru);
  assert.equal(readSupportAnswer('АССИСТЕНТ\nНЕ_ЗНАЮ «Ассистент» и так далее', 'ru')!.text, ASSISTANT_REPLY.ru);
});

test('готовые ответы называют путь к «Ассистенту» как в интерфейсе', () => {
  for (const l of LANGS) assert.ok(ASSISTANT_REPLY[l].includes(ASSISTANT_WHERE[l]), l);
  assert.match(ASSISTANT_WHERE.ru, /«Ещё» → «ИИ-ассистент» \(на компьютере — «Ассистент» в меню слева\)/);
  assert.match(ASSISTANT_WHERE.kk, /«Тағы» → «ЖИ-көмекші»/);
  assert.match(ASSISTANT_WHERE.en, /"More" → "AI assistant"/);
  assert.match(ASSISTANT_WHERE.es, /“Más” → “Asistente de IA”/);
  // русский готовый ответ не уходит в чужие языки
  for (const l of LANGS.filter((x) => x !== 'ru')) assert.doesNotMatch(ASSISTANT_REPLY[l], /разработчики|Ещё/);
});

test('язык интерфейса: из запроса, иначе по тексту вопроса (старые приложения были только на четырёх)', () => {
  assert.equal(readUiLang('kk'), 'kk');
  for (const l of LANGS) assert.equal(readUiLang(l), l);
  assert.equal(LANGS.length, 20);
  assert.equal(readUiLang('be'), undefined);
  assert.equal(readUiLang('toString'), undefined);
  assert.equal(readUiLang(5), undefined);
  // настоящие обращения 15–16 декабря
  assert.equal(guessLang('Структуруй мені будь ласка цілі на рік'), 'ru');
  assert.equal(guessLang('Досягти 85000 грн в місяць'), 'ru');
  assert.equal(guessLang('Як добитися фінансової грамотності'), 'ru');
  assert.equal(guessLang('Ты что делаешь'), 'ru');
  assert.equal(guessLang('Мақсаттарымды жылға жоспарлап бер'), 'kk');
  assert.equal(guessLang('Plan my week please'), 'en');
  assert.equal(guessLang('¿Cómo ahorro dinero?'), 'es');
  assert.equal(guessLang('quiero ahorrar dinero'), 'es');
  assert.equal(guessLang('这个应用怎么用？'), 'en');
  assert.equal(guessLang('85000'), 'ru');
});

test('промпт: метка АССИСТЕНТ, путь к «Ассистенту» по языку интерфейса, справка и НЕ_ЗНАЮ на месте', () => {
  for (const l of LANGS) {
    const p = supportPrompt(l);
    assert.match(p, /ровно одно слово АССИСТЕНТ/);
    assert.match(p, /НЕ_ЗНАЮ/);
    assert.match(p, /СПРАВКА/);
    // «есть ли функция…» и «поменяй язык» — вопросы о приложении (№26, №34)
    assert.match(p, /Есть ли в приложении…\?/);
    assert.match(p, /Change every setting to Dari/);
    assert.ok(p.includes(ASSISTANT_WHERE[l]), l);
    for (const o of LANGS) if (o !== l) assert.ok(!p.includes(ASSISTANT_WHERE[o]), `${l}: без пути на языке ${o}`);
  }
  // названия кнопок — из словарей приложения
  assert.match(supportPrompt('de'), /«Настройки» = «Einstellungen»/);
  assert.match(supportPrompt('ja'), /«Привычки» = «習慣»/);
  assert.doesNotMatch(supportPrompt('ru'), /НАЗВАНИЯ/);
  // язык неизвестен (старое приложение) — модель выбирает путь по языку вопроса
  const p = supportPrompt();
  assert.doesNotMatch(p, /НАЗВАНИЯ/);
  for (const l of ['ru', 'kk', 'en', 'es'] as const) assert.ok(p.includes(ASSISTANT_WHERE[l]), l);
  assert.match(p, /украинский/);
});
