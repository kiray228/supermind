/** Единое окно: жест и его решения, смена высоты, клавиатура, реестр открытых слоёв, сквозные нажатия */
import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './tsResolve.ts';

const read = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

// ---------- подставной DOM для реестра: только то, о чём он спрашивает ----------

class El {
  style = { zIndex: '' };
  clicks = 0;
  z: number;
  at: number;
  /** у старых слоёв — чем они отвечают на поиск в DOM */
  old: '.modal-backdrop' | '.menu-layer' | null;
  constructor(z = 100, at = 0, old: El['old'] = null) {
    [this.z, this.at, this.old] = [z, at, old];
  }
  matches(sel: string) {
    return sel === this.old;
  }
  compareDocumentPosition(other: El) {
    return other.at > this.at ? 4 : 2;
  }
  dispatchEvent() {
    this.clicks++;
    page = page.filter((x) => x !== this);
    return true;
  }
}
let page: El[] = [];
Object.assign(globalThis, {
  document: { querySelectorAll: () => page },
  getComputedStyle: (el: El) => ({ zIndex: el.style.zIndex || String(el.z) }),
  Node: { DOCUMENT_POSITION_FOLLOWING: 4 },
  PointerEvent: class {},
});

const gesture = await import('../src/ui/sheet/gesture.ts');
const { keyboardArea } = await import('../src/ui/keyboard.ts');
const { pressMemory } = await import('../src/ui/overlay/press.ts');
const stack = await import('../src/ui/overlay/stack.ts');

describe('лист: чей это жест', () => {
  const { dragIntent, claims } = gesture;
  test('дрожание пальца — ещё не жест', () => {
    assert.equal(dragIntent(0, 0, true), 'wait');
    assert.equal(dragIntent(5, 7, true), 'wait');
  });
  test('вниз — лист, вбок и по диагонали — не лист', () => {
    assert.equal(dragIntent(0, 8, false), 'drag');
    assert.equal(dragIntent(10, 30, false), 'drag');
    assert.equal(dragIntent(20, 3, true), 'skip');
    assert.equal(dragIntent(20, 20, true), 'skip');
  });
  test('вверх — лист, только если под пальцем нечего прокручивать', () => {
    assert.equal(dragIntent(0, -12, true), 'drag');
    assert.equal(dragIntent(0, -12, false), 'skip');
  });
  test('первое движение забираем у прокрутки сразу: потом браузер его не отдаст', () => {
    assert.equal(claims(0, 1, false), true);
    assert.equal(claims(0, -1, false), false);
    assert.equal(claims(0, -1, true), true);
    assert.equal(claims(3, 1, true), false);
  });
});

describe('лист: палец и сдвиг', () => {
  const { fingerToSheet, sheetToFinger, STRETCH_HELD, STRETCH_UP } = gesture;
  test('вниз — 1:1, вверх — «резинка» не дальше предела', () => {
    assert.equal(fingerToSheet(120, false), 120);
    assert.ok(fingerToSheet(-50, false) > -50);
    assert.ok(fingerToSheet(-5000, false) > -STRETCH_UP);
  });
  test('закрыть нельзя — «резинка» и вниз', () => {
    assert.ok(fingerToSheet(120, true) < 120);
    assert.ok(fingerToSheet(5000, true) < STRETCH_HELD);
  });
  test('поймали на полпути — палец продолжает оттуда же, без скачка', () => {
    for (const locked of [false, true]) {
      for (const y of [-60, -8, 0, 40, 150]) {
        assert.ok(Math.abs(fingerToSheet(sheetToFinger(y, locked), locked) - y) < 1e-6, `${y} ${locked}`);
      }
    }
  });
});

describe('лист: закрыть или вернуть', () => {
  const { closeDistance, releaseSheet } = gesture;
  test('сколько тянуть: 30% высоты, но не меньше 72 и не больше 220 px', () => {
    assert.equal(closeDistance(600), 180);
    assert.equal(closeDistance(120), 72);
    assert.equal(closeDistance(1000), 220);
  });
  test('не дотянул — возвращается, дотянул — закрывается', () => {
    assert.equal(releaseSheet(170, 170, 0, 600), 'back');
    assert.equal(releaseSheet(190, 190, 0, 600), 'close');
  });
  test('короткий рывок вниз закрывает, случайное касание — нет', () => {
    assert.equal(releaseSheet(30, 30, 900, 600), 'close');
    assert.equal(releaseSheet(10, 10, 4000, 600), 'back');
    assert.equal(releaseSheet(30, 30, 200, 600), 'back');
  });
  test('повёл обратно вверх — передумал, даже если утянул далеко', () => {
    assert.equal(releaseSheet(400, 400, -600, 600), 'back');
  });
  test('поймал въезжающий лист и не потянул вниз — лист открывается, а не закрывается', () => {
    assert.equal(releaseSheet(300, 0, 0, 600), 'back');
    assert.equal(releaseSheet(300, -40, 0, 600), 'back');
    assert.equal(releaseSheet(300, 60, 0, 600), 'close');
  });
});

describe('лист: смена высоты без рывка', () => {
  const { flipShift } = gesture;
  test('содержимое выросло: верх остаётся где был, кнопки не двигаются', () => {
    const was = { top: 500, bottom: 844, buttons: 806 };
    const now = { top: 240, bottom: 844, buttons: 806 };
    const { y, f } = flipShift(was, now);
    assert.equal(now.top + y, was.top);
    assert.equal(now.buttons + y - f, was.buttons);
  });
  test('вышла клавиатура и пропал запас под полоску «домой»: кнопки начинают со своего места', () => {
    const was = { top: 69, bottom: 844, buttons: 806 };
    const now = { top: 69, bottom: 508, buttons: 496 };
    const { y, f } = flipShift(was, now);
    assert.equal(y, 0);
    assert.equal(now.buttons + y - f, 806);
  });
});

describe('клавиатура: что видно над ней', () => {
  const phone = { inner: 844, full: 844, height: 844, top: 0, scale: 1, typing: true };
  test('нет клавиатуры', () => {
    assert.deepEqual(keyboardArea(phone), { kb: 0, vvh: 844, vvt: 0, open: false });
  });
  test('iPhone: страница прежняя, закрыто снизу 336', () => {
    assert.deepEqual(keyboardArea({ ...phone, height: 508 }), { kb: 336, vvh: 508, vvt: 0, open: true });
  });
  test('iPhone сдвинул страницу к полю: видимая часть ниже, закрыто снизу меньше', () => {
    assert.deepEqual(keyboardArea({ ...phone, height: 508, top: 100 }), { kb: 236, vvh: 508, vvt: 100, open: true });
  });
  test('iOS 26 оставляет 24 px после скрытия — это не клавиатура', () => {
    assert.deepEqual(keyboardArea({ ...phone, height: 820, top: 24, typing: false }), { kb: 0, vvh: 844, vvt: 0, open: false });
  });
  test('Android: страница сама стала короче — поверх неё ничего нет, но клавиатура на экране', () => {
    assert.deepEqual(keyboardArea({ ...phone, inner: 544, height: 544 }), { kb: 0, vvh: 544, vvt: 0, open: true });
    // страница короче, но ничего не вводят: свернули окно или повернули экран
    assert.equal(keyboardArea({ ...phone, inner: 544, height: 544, typing: false }).open, false);
  });
  test('клавиатура на экране, а фокус уже ушёл: место ещё занято', () => {
    assert.equal(keyboardArea({ ...phone, height: 508, typing: false }).kb, 336);
  });
  test('увеличение щипком — не клавиатура', () => {
    const { kb, vvt, open } = keyboardArea({ ...phone, height: 422, top: 200, scale: 2, typing: false });
    assert.deepEqual([kb, vvt, open], [0, 0, false]);
  });
});

describe('реестр слоёв', () => {
  const closed: string[] = [];
  const open = (name: string, order = stack.nextOrder(), kind: 'window' | 'menu' = 'window', el = new El()) => {
    const drop: () => void = stack.openLayer({ el: el as unknown as HTMLElement, kind, order, close: () => (closed.push(name), drop()) });
    return { el, drop };
  };
  beforeEach(() => {
    page = [];
    closed.length = 0;
    assert.equal(stack.hasLayers(), false, 'после прошлой проверки ничего не осталось');
  });

  test('окно в окне, открытые вместе: сверху внутреннее, хотя записалось первым', () => {
    const [outer, inner] = [stack.nextOrder(), stack.nextOrder()];
    const b = open('внутреннее', inner);
    const a = open('внешнее', outer);
    assert.ok(stack.isTopLayer(b.el as unknown as Element));
    assert.ok(Number(getComputedStyle(b.el as unknown as Element).zIndex) >= Number(getComputedStyle(a.el as unknown as Element).zIndex));
    b.drop();
    a.drop();
  });

  test('Escape и «назад» закрывают ровно одно верхнее; нечего закрывать — false', () => {
    open('первое');
    open('второе');
    assert.equal(stack.closeTopLayer(), true);
    assert.deepEqual(closed, ['второе']);
    assert.equal(stack.closeTopLayer(), true);
    assert.deepEqual(closed, ['второе', 'первое']);
    assert.equal(stack.closeTopLayer(), false);
  });

  test('шаг назад внутри окна раньше его закрытия; последний включённый — первый; чужой шаг не мешает', () => {
    const inner = { isConnected: true };
    const deeper = { isConnected: true };
    const box = Object.assign(new El(), { contains: (x: unknown) => x === inner || x === deeper });
    const steps: string[] = [];
    let folded = false;
    const drop = stack.openLayer({
      el: box as unknown as HTMLElement,
      kind: 'window',
      order: stack.nextOrder(),
      close: () => steps.push('закрыть'),
      back: () => (folded ? false : ((folded = true), steps.push('свернуть'), true)),
    });
    const offPage = stack.addBackStep(inner as unknown as Element, () => steps.push('страница'));
    const offKeys = stack.addBackStep(deeper as unknown as Element, () => steps.push('цифры'));
    // шаг окна, которое сейчас не сверху, — не его
    const offOther = stack.addBackStep({ isConnected: true } as unknown as Element, () => steps.push('чужое'));
    assert.equal(stack.closeTopLayer(), true);
    offKeys();
    assert.equal(stack.closeTopLayer(), true);
    offPage();
    assert.equal(stack.closeTopLayer(), true);
    assert.equal(stack.closeTopLayer(), true);
    assert.deepEqual(steps, ['цифры', 'страница', 'свернуть', 'закрыть']);
    offOther();
    drop();
  });

  test('окно спросило про несохранённое и осталось — «назад» всё равно отработано', () => {
    const drop = stack.openLayer({ el: new El() as unknown as HTMLElement, kind: 'window', order: stack.nextOrder(), close: () => {} });
    assert.equal(stack.closeTopLayer(), true);
    assert.equal(stack.hasLayers(), true);
    drop();
  });

  test('старое окно поверх нового и новое поверх старого: позже открытое — выше', () => {
    const a = open('новое', undefined, 'window', new El(100, 5));
    // старое живёт внутри раздела — в DOM раньше
    const old = new El(100, 1, '.modal-backdrop');
    page = [old];
    assert.equal(stack.topLayer()?.el, old as unknown as HTMLElement);
    assert.equal(old.style.zIndex, '101');
    const top = open('новое поверх', undefined, 'window', new El(100, 6));
    assert.equal(top.el.style.zIndex, '101', 'в DOM позже — хватает того же числа');
    assert.equal(stack.closeTopLayer(), true);
    assert.deepEqual(closed, ['новое поверх']);
    assert.equal(stack.closeTopLayer(), true);
    assert.equal(old.clicks, 1, 'старое закрылось как нажатием по фону');
    assert.ok(stack.isTopLayer(a.el as unknown as Element));
    a.drop();
  });

  test('о закрытии узнают один раз, даже если «закрылся» позвали дважды', () => {
    const seen: string[] = [];
    const off = stack.watchLayers((event) => seen.push(event));
    const a = open('окно');
    a.drop();
    a.drop();
    off();
    open('без наблюдателя').drop();
    assert.deepEqual(seen, ['open', 'close']);
  });

  test('старое окно исчезло само — из реестра тоже', () => {
    page = [new El(100, 1, '.modal-backdrop')];
    assert.equal(stack.hasLayers(), true);
    page = [];
    assert.equal(stack.hasLayers(), false);
  });

  test('меню — верхний слой, но фокус живёт в окне под ним', () => {
    const win = open('окно');
    const menu = open('меню', undefined, 'menu');
    assert.ok(stack.isTopLayer(menu.el as unknown as Element));
    assert.equal(stack.topWindow(), win.el as unknown as HTMLElement);
    menu.drop();
    win.drop();
  });
});

describe('нажатие, закрывшее слой, больше ничего не нажимает', () => {
  const guard = () => {
    const shown = new Set(['окно']);
    return { shown, press: pressMemory<string>((x) => shown.has(x)) };
  };
  test('старое окно закрылось по pointerdown: всё, что пришло следом, проглочено, следующее нажатие — нет', () => {
    const { shown, press } = guard();
    assert.equal(press.down(0, 50, 50, ['окно']), false);
    shown.clear();
    press.closed(5);
    press.up(80);
    for (const type of ['mousedown', 'mouseup', 'contextmenu', 'click']) assert.equal(press.eats(type, 90), true, type);
    assert.equal(press.down(900, 50, 50, []), false);
    press.up(950);
    assert.equal(press.eats('click', 955), false);
  });
  test('обычное нажатие — внутри окна и без окон — доходит', () => {
    const { press } = guard();
    press.down(0, 50, 50, ['окно']);
    press.up(60);
    assert.equal(press.eats('click', 70), false);
    press.down(500, 50, 50, []);
    press.up(560);
    assert.equal(press.eats('click', 570), false);
  });
  test('двойное нажатие: первое закрыло окно — второе не считается, а поодаль или позже — считается', () => {
    const { press } = guard();
    const first = () => {
      press.down(0, 350, 100, []);
      press.up(10);
      press.eats('click', 12);
      press.closed(13);
    };
    first();
    assert.equal(press.down(150, 352, 101, []), true);
    assert.equal(press.eats('click', 170), true);
    first();
    assert.equal(press.down(150, 200, 400, []), false);
    first();
    assert.equal(press.down(400, 350, 100, []), false);
  });
  test('закрыли Escape или «назад» — следующее нажатие обычное', () => {
    const { press } = guard();
    press.down(0, 350, 100, []);
    press.up(10);
    press.closed(5000);
    assert.equal(press.down(5050, 350, 100, []), false);
    assert.equal(press.eats('click', 5060), false);
  });
  test('касание стало прокруткой — глотать нечего', () => {
    const { shown, press } = guard();
    press.down(0, 50, 50, ['окно']);
    press.cancel();
    shown.clear();
    assert.equal(press.eats('click', 40), false);
  });
});

describe('окно: то, что легко сломать', () => {
  const css = read('ui/sheet/sheet.css').replace(/\/\*[\s\S]*?\*\//g, '');
  test('высота — от видимой области, а не от vh; запас под полоску «домой» и клавиатура учтены', () => {
    assert.doesNotMatch(css, /\d(vh|dvh|svh|lvh)\b/);
    for (const name of ['--kb', '--vvt', '--safe-top', '--safe-bottom', '--safe-left', '--safe-right']) assert.ok(css.includes(`var(${name}`), name);
  });
  test('затемнение — отдельный слой: у окна и у затемнения нет своих CSS-анимаций', () => {
    assert.doesNotMatch(css, /@keyframes|transition:[^;]*(transform|opacity) var\(--(spring|ease)/);
    assert.match(css, /\.sh-root \{[^}]*background: none;[^}]*animation: none/s);
  });
  test('нажатия мимо окон ловим один раз при запуске', () => {
    assert.match(read('platform.ts'), /installPressGuard\(\)/);
  });
  test('запас под уезжающим низом — полем последнего элемента, а не блоком: в окне с gap блок добавлял зазор и окно тряслось', () => {
    assert.match(css, /\.sh-panel\[data-tail\] > \.sh-body > \.sh-end \{ margin-bottom: var\(--sh-tail, 0px\); \}/);
    assert.doesNotMatch(css, /\.sh-body::after[^}]*--sh-tail/);
    assert.match(read('ui/sheet/Sheet.tsx'), /\{children\}\s*<i className="sh-end" aria-hidden="true" \/>\s*<\/div>/, 'метка конца — последняя в содержимом');
  });
});
