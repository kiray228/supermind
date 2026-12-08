import { test } from 'node:test';
import assert from 'node:assert/strict';

test('голос: пауза после последнего слова заканчивает фразу, новые слова откладывают конец', async () => {
  const { silenceTimer } = await import('../src/voice/silence.ts');
  let fired = 0;
  const q = silenceTimer(40, () => fired++);
  q.bump();
  await new Promise((r) => setTimeout(r, 25));
  q.bump();
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(fired, 0);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(fired, 1);
  q.bump();
  q.clear();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(fired, 1);
});
