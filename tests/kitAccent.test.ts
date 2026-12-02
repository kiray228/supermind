/** Оттенки акцента набора: контраст на всех 9 акцентах в обеих темах (design-final §1) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './tsResolve.ts';

const { accentTokens, parseColor, contrast, KIT_BASE } = await import('../src/ui/kit/accent.ts');
const { ACCENTS } = await import('../src/ui/appearance.ts');

const c = (s: string) => {
  const v = parseColor(s);
  assert.ok(v, `не разобрал цвет ${s}`);
  return v!;
};
const cases = ACCENTS.flatMap((a) => [
  { id: a.id, dark: false, hex: a.color },
  { id: a.id, dark: true, hex: a.dark ?? a.color },
]);

test('все 9 акцентов, обе темы', () => {
  assert.equal(ACCENTS.length, 9);
  assert.equal(cases.length, 18);
});

for (const k of cases) {
  const name = `${k.id} ${k.dark ? 'тёмная' : 'светлая'}`;
  test(`${name}: текст на главной кнопке ≥ 4,5:1, метка ≥ 3:1, текст на оттенке ≥ 4,5:1`, () => {
    const t = accentTokens(k.hex, k.dark);
    const base = k.dark ? KIT_BASE.dark : KIT_BASE.light;
    assert.ok(contrast(c(t['--on-go']), c(t['--go'])) >= 4.5, `--on-go/--go ${t['--on-go']} на ${t['--go']}`);
    assert.ok(contrast(c(t['--mark']), base.panel) >= 3, `--mark на окне ${t['--mark']}`);
    assert.ok(contrast(c(t['--mark']), c(t['--tint'])) >= 3, `--mark на оттенке ${t['--mark']}`);
    assert.ok(contrast(c(t['--mark-dock']), base.dock) >= 3, `--mark-dock на доке ${t['--mark-dock']}`);
    assert.ok(contrast(base.ink, c(t['--tint'])) >= 4.5, `--ink на --tint ${t['--tint']}`);
    assert.ok(contrast(base.ink, c(t['--tint-2'])) >= 4.5, `--ink на --tint-2 ${t['--tint-2']}`);
  });
}

test('#007AFF: главная кнопка rgb(0, 107, 224) с белым текстом', () => {
  const t = accentTokens('#007aff', false);
  assert.equal(t['--go'], 'rgb(0, 107, 224)');
  assert.equal(t['--on-go'], 'rgb(255, 255, 255)');
  assert.equal(t['--mark'], 'rgb(0, 122, 255)');
});

test('светлые акценты в светлой теме: метка — чернилами, на кнопке — тёмный текст', () => {
  const amber = accentTokens('#e08600', false);
  assert.equal(amber['--mark'], 'rgb(11, 13, 18)');
  assert.equal(amber['--on-go'], 'rgb(11, 13, 18)');
  assert.equal(amber['--go'], 'rgb(224, 134, 0)', 'жёлтую кнопку не превращаем в коричневую');
  const yellow = accentTokens('#ffd60a', false);
  assert.equal(yellow['--mark'], 'rgb(11, 13, 18)');
  assert.equal(yellow['--on-go'], 'rgb(11, 13, 18)');
});

test('оттенок: 14 % акцента на окне в светлой, 26 % в тёмной', () => {
  assert.equal(accentTokens('#007aff', false)['--tint'], 'rgb(219, 236, 255)');
  const d = accentTokens('#0a84ff', true)['--tint'];
  const [r, g, b] = c(d);
  const p = 0.26;
  assert.deepEqual([r, g, b], [10, 132, 255].map((v, i) => Math.round(v * p + KIT_BASE.dark.panel[i] * (1 - p))));
});

test('разбор цвета: #rgb, #rrggbb, rgb()', () => {
  assert.deepEqual(parseColor('#fff'), [255, 255, 255]);
  assert.deepEqual(parseColor('#007AFF'), [0, 122, 255]);
  assert.deepEqual(parseColor('rgb(1, 2, 3)'), [1, 2, 3]);
  assert.equal(parseColor('нет'), null);
});
