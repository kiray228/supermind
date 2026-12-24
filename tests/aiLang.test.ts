/**
 * Язык ответа ИИ = язык интерфейса (обращение №20: при английском интерфейсе «ИИ-план на день» пришёл по-русски).
 * Проверяется сборка подсказок: правило языка (src/ai/lang.ts), план на день (src/assistant/briefing.ts),
 * Ассистент (src/assistant/context.ts).
 */
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const ai = await import('./fixtures/aiStub.ts');
const { answerLangRule, inLang, LANG_NAME, LANG_RU } = await import('../src/ai/lang.ts');
const { aiBrief, aiBriefPrompt, briefingAsText, cachedAiBrief } = await import('../src/assistant/briefing.ts');
const { systemPrompt } = await import('../src/assistant/context.ts');
type BriefingData = import('../src/assistant/briefing.ts').BriefingData;
type TaskItem = import('../src/tasks/model.ts').TaskItem;

const CYR = /[а-яёәғқңөұүһі]/i;
const NOW = new Date(2026, 11, 21, 8, 30);

const task = (title: string, extra: Partial<TaskItem> = {}) => ({ id: title, title, order: 0, ...extra }) as TaskItem;

/** День англоязычного пользователя: все данные латиницей, чтобы кириллица в тексте могла прийти только из подписей */
function brief(): BriefingData {
  const todayTasks = [task('Call the bank', { time: '10:00', priority: 1 }), task('Write report', { priority: 2 }), task('Buy milk')];
  return {
    today: '2026-12-21',
    greeting: 'Good morning',
    name: 'Samar',
    dateLabel: 'Monday, December 21',
    overdue: [task('Pay rent', { date: '2026-12-19' })],
    todayTasks,
    top: todayTasks,
    scheduled: [todayTasks[0]],
    doneToday: 0,
    habits: [
      { id: 'h1', name: 'Run', color: '#22c55e', done: true },
      { id: 'h2', name: 'Read', color: '#22c55e', done: false },
    ],
    goals: [{ goalId: 'g1', title: 'Marathon', date: '2026-12-24' } as BriefingData['goals'][number]],
    payments: [],
    yesterday: { count: 2, titles: ['Gym', 'Email Anna'] },
    moods: [{ date: '2026-12-20', mood: '🙂' }],
  };
}

describe('правило языка ответа (src/ai/lang.ts)', () => {
  test('русский интерфейс — правила нет', () => {
    assert.equal(answerLangRule('ru'), '');
  });

  for (const l of ['en', 'kk', 'es', 'de', 'ja', 'ar', 'hi', 'uk'] as const) {
    test(`${l}: язык назван, правило главнее русских «по-русски», формат не трогается`, () => {
      const r = answerLangRule(l);
      assert.ok(r.startsWith('\n\n'), 'дописывается к подсказке отдельным абзацем');
      assert.match(r, new RegExp(`ANSWER LANGUAGE: ${LANG_NAME[l]}\\.`));
      assert.match(r, /overrides any instruction above that asks for Russian/);
      assert.match(r, /«по-русски», «на русском», «по умолчанию русский»/);
      assert.match(r, /labels inside the provided data are added by the app automatically/);
      assert.match(r, /JSON keys, field names, line prefixes and markers must stay character-for-character/);
      // старое правило уступало русским данным: «unless the user explicitly writes in another language»
      assert.doesNotMatch(r, /unless the user explicitly writes/);
    });
  }

  test('названия языков', () => {
    assert.equal(LANG_NAME.ru, 'Russian');
    assert.equal(LANG_NAME.en, 'English');
    assert.equal(LANG_NAME.kk, 'Kazakh');
    assert.equal(LANG_NAME.es, 'Spanish');
    // остальные шестнадцать — английские названия из i18n/more.ts
    assert.equal(LANG_NAME.de, 'German');
    assert.equal(LANG_NAME.zh, 'Simplified Chinese');
    assert.equal(Object.keys(LANG_NAME).length, 20);
    assert.ok(Object.values(LANG_NAME).every((v) => typeof v === 'string' && v.length > 2));
    assert.equal(inLang('ru'), 'на русском языке');
    assert.equal(inLang('en'), 'на английском языке');
    assert.equal(inLang('kk'), 'на казахском языке');
    assert.equal(inLang('es'), 'на испанском языке');
    assert.equal(inLang('de'), 'на немецком языке');
    assert.equal(inLang('hi'), 'на языке хинди');
    assert.equal(LANG_RU.uk, 'украинский');
    // под Node язык интерфейса — русский
    assert.equal(inLang(), 'на русском языке');
  });
});

describe('ИИ-план на день: подсказка на языке интерфейса', () => {
  test('en: английская подсказка без «по-русски», язык ответа назван', () => {
    const p = aiBriefPrompt(brief(), 'en', NOW);
    assert.match(p.system, /Write in English\b/);
    assert.match(p.system, /\(name: Samar\)/);
    assert.match(p.system, /At most 110 words/);
    assert.match(p.system, /«- \*\*time or part of the day\*\* — what to do»/);
    assert.ok(!CYR.test(p.system), 'в подсказке нет кириллицы');
    assert.ok(!CYR.test(p.user), `в данных нет русских подписей:\n${p.user}`);
  });

  test('en: данные дня английскими подписями', () => {
    const s = briefingAsText(brief(), 'en', NOW);
    assert.match(s, /^Today: Monday, December 21 \(2026-12-21\)\. Current time: 08:30\./);
    assert.match(s, /Tasks for today \(3\):\n- 10:00 Call the bank \(priority high\)\n- Write report \(priority medium\)\n- Buy milk/);
    assert.match(s, /Overdue \(1\):\n- Pay rent \(due 2026-12-19\)/);
    assert.match(s, /Habits for today \(✓ = done\): Run ✓, Read/);
    assert.match(s, /Goal deadlines this week: Marathon — 2026-12-24/);
    assert.match(s, /Tasks completed yesterday: 2 \(Gym, Email Anna\)\./);
    assert.match(s, /Mood over the last days: 🙂/);
  });

  test('kk и es: язык ответа — казахский и испанский', () => {
    const kk = aiBriefPrompt(brief(), 'kk', NOW);
    assert.match(kk.system, /Write in Kazakh\b/);
    assert.ok(!/по-русски/.test(kk.system));
    const es = aiBriefPrompt(brief(), 'es', NOW);
    assert.match(es.system, /Write in Spanish\b/);
    assert.ok(!/по-русски/.test(es.system));
    // данные для всех не-русских языков — английскими подписями
    assert.equal(kk.user, es.user);
    assert.equal(kk.user, briefingAsText(brief(), 'en', NOW));
  });

  test('ru: русская подсказка и русские подписи — как раньше', () => {
    const p = aiBriefPrompt(brief(), 'ru', NOW);
    assert.match(p.system, /Пиши по-русски/);
    assert.match(p.system, /\(имя: Samar\)/);
    assert.match(p.user, /^Сегодня: Monday, December 21\. Сейчас 08:30\./);
    assert.match(p.user, /Задачи на сегодня \(3\):\n- 10:00 Call the bank \(приоритет высокий\)/);
    assert.match(p.user, /Просрочено \(1\):\n- Pay rent \(срок 2026-12-19\)/);
    assert.match(p.user, /Вчера выполнено задач: 2/);
  });

  test('без задач и без имени', () => {
    const b = { ...brief(), name: '', todayTasks: [], top: [], scheduled: [], overdue: [] };
    const p = aiBriefPrompt(b, 'en', NOW);
    assert.ok(!p.system.includes('(name:'));
    assert.match(p.user, /No tasks for today\./);
    assert.ok(!p.user.includes('Overdue'));
  });
});

describe('ИИ-план на день: запрос и кэш', () => {
  beforeEach(() => {
    localStorage.clear();
    ai.aiRequests.length = 0;
    ai.aiAnswers.length = 0;
  });

  test('aiBrief отправляет подсказку aiBriefPrompt и кэширует ответ вместе с языком', async () => {
    const b = brief();
    ai.aiAnswers.push('  - **10:00** — Call the bank  ');
    const text = await aiBrief(b);
    assert.equal(text, '- **10:00** — Call the bank');
    const req = ai.aiRequests[0];
    const p = aiBriefPrompt(b); // язык интерфейса под Node — русский
    assert.equal(req.system, p.system);
    assert.equal(req.messages.length, 1);
    assert.equal(req.messages[0].role, 'user');
    assert.equal(req.messages[0].content.replace(/\d\d:\d\d\./, 'HH:MM.'), p.user.replace(/\d\d:\d\d\./, 'HH:MM.'));
    assert.deepEqual(JSON.parse(localStorage.getItem('sm-assistant-brief')!), { date: b.today, text, lang: 'ru' });
    assert.equal(cachedAiBrief(b.today, 'ru'), text);
    // сменили язык интерфейса — старый план не показываем, просим новый
    assert.equal(cachedAiBrief(b.today, 'en'), null);
    assert.equal(cachedAiBrief('2026-12-22', 'ru'), null);
  });

  test('кэш из старых версий (без языка) считается русским', () => {
    localStorage.setItem('sm-assistant-brief', JSON.stringify({ date: '2026-12-21', text: 'План' }));
    assert.equal(cachedAiBrief('2026-12-21', 'ru'), 'План');
    assert.equal(cachedAiBrief('2026-12-21', 'en'), null);
  });
});

describe('Ассистент: язык ответа в системной подсказке', () => {
  test('en/kk/es — язык интерфейса вместо «по-русски»', () => {
    assert.match(systemPrompt('DATA', 'en'), /Стиль: на английском языке \(а если пользователь сам пишет на другом языке — на его языке\)/);
    assert.match(systemPrompt('DATA', 'kk'), /Стиль: на казахском языке/);
    assert.match(systemPrompt('DATA', 'es'), /Стиль: на испанском языке/);
    for (const l of ['en', 'kk', 'es'] as const) assert.ok(!systemPrompt('DATA', l).includes('по-русски'));
  });
  test('ru — по-русски, формат действий и данные на месте', () => {
    const s = systemPrompt('DATA', 'ru');
    assert.match(s, /Стиль: на русском языке/);
    assert.match(s, /```actions/);
    assert.ok(s.endsWith('## Данные пользователя\nDATA'));
  });
});
