import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countWords } from '../src/utils/words.ts';

test('счёт слов: обычный текст, иероглифы, тайский', () => {
  assert.equal(countWords('  Купить молоко — и хлеб '), 5, 'как раньше: по пробелам');
  assert.equal(countWords(''), 0);
  assert.equal(countWords('全部用于咖啡店。'), 7, 'знаки препинания не считаются');
  assert.equal(countWords('カフェを 3 つ'), 6);
  assert.equal(countWords('커피 원두 주문하기'), 3);
  assert.ok(countWords('ซื้อนมและขนมปัง') >= 3);
});
