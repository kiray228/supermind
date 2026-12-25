/** «Задать вопрос» — не чат с ИИ: подсказка и кнопка «Открыть Ассистент», текст переходит в поле Ассистента */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './fixtures/appHooks.ts';

const { openAssistant, takeAssistantDraft, useAssistantDraft } = await import('../src/assistant/draft.ts');
const { useApp } = await import('../src/store/appStore.ts');
const src = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

describe('заготовка для Ассистента', () => {
  test('открывает раздел «Ассистент» и отдаёт текст один раз', () => {
    useApp.getState().go('settings');
    openAssistant('  Структуруй мені будь ласка цілі на рік \n');
    assert.equal(useApp.getState().view, 'assistant');
    assert.equal(useAssistantDraft.getState().text, 'Структуруй мені будь ласка цілі на рік');
    assert.equal(takeAssistantDraft(), 'Структуруй мені будь ласка цілі на рік');
    assert.equal(takeAssistantDraft(), '', 'при следующем открытии поле пустое');
  });

  test('без текста — просто открыть; очень длинный текст обрезается', () => {
    useApp.getState().go('more');
    openAssistant();
    assert.equal(useApp.getState().view, 'assistant');
    assert.equal(takeAssistantDraft(), '');
    openAssistant('а'.repeat(10_000));
    assert.equal(takeAssistantDraft().length, 4000);
  });

  test('Ассистент берёт заготовку в поле ввода и сам не отправляет', () => {
    const a = src('src/views/Assistant.tsx');
    assert.match(a, /useState\(\(\) => useAssistantDraft\.getState\(\)\.text\)/);
    assert.match(a, /useAssistantDraft\.subscribe\(/);
    assert.match(a, /setInput\(takeAssistantDraft\(\)\)/);
    assert.doesNotMatch(a, /send\(takeAssistantDraft/);
  });
});

describe('форма «Задать вопрос»', () => {
  const s = src('src/ui/Support.tsx');
  test('подсказка с кнопкой — только у вопроса, кнопка уносит набранный текст', () => {
    assert.match(s, /kind === 'question' && \(\s*<div className="sp-ai-hint">/);
    assert.match(s, /onClick=\{\(\) => toAssistant\(text\)\}/);
    assert.match(s, /t\('Открыть Ассистент'\)/);
  });

  test('сервер узнаёт язык интерфейса; на просьбу к ИИ — кнопка «Спросить Ассистента» с тем же вопросом', () => {
    assert.match(s, /body: JSON\.stringify\(\{ kind, text: text\.trim\(\), .*, lang \}\)/);
    assert.match(s, /sent\.assistant \?/);
    assert.match(s, /toAssistant\(sent\.question\)/);
  });

  test('в списке помощи «Задать вопрос» — о приложении, а не «ИИ ответит сразу»', () => {
    // «Ещё» → «Помощь и идеи» открывает то же окно сразу на вопросе
    assert.match(src('src/views/More.tsx'), /title=\{t\('Помощь и идеи'\)\} chevron onClick=\{\(\) => openSupport\('question'\)\}/);
    for (const f of ['src/settings/AboutPage.tsx']) {
      const v = src(f);
      assert.match(v, /title=\{t\('Задать вопрос'\)\} subtitle=\{t\('Как пользоваться приложением'\)\}/, f);
      assert.doesNotMatch(v, /На частые вопросы ИИ ответит сразу/, f);
    }
  });
});
