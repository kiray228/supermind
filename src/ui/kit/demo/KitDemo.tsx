/**
 * Песочница набора (только DEV): /?qa&kitdemo#раздел. Все детали во всех состояниях, светлая/тёмная, акцент.
 * Параметры: &accent=amber, &theme=dark. Разделы других частей (DateDemo, TimeDemo, DockDemo) подключаются сами,
 * когда их файлы появятся; упавший раздел не роняет страницу. Значения деталей — в [data-kc] (их читает стенд).
 */
import { Component, Suspense, lazy, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { Bell, Briefcase, CalendarBlank, Trash, Note } from '@phosphor-icons/react';
import '../../../index.css';
import '../../appearance.css';
import { ACCENTS, applyAppearance } from '../../appearance';
import { closeTopLayer } from '../../overlay/stack';
import { AskTree } from '../AskTree';
import { Button } from '../Button';
import { Chip, ChipRow } from '../Chip';
import { Choice } from '../Choice';
import { Field, RowValue } from '../Field';
import { Segmented } from '../Segmented';
import { Slider } from '../Slider';
import { Stepper } from '../Stepper';
import { Switch } from '../Switch';
import { Tiles } from '../Tiles';
import './demo.css';

const qs = new URLSearchParams(location.search);
const MAIN_ACCENTS = ['apple', 'amber', 'rose', 'graphite'];

/* ---------- разделы других частей: файла может ещё не быть ---------- */
type Mod = { default?: ComponentType } & Record<string, unknown>;
const LAZY = import.meta.glob<Mod>(['./DateDemo.tsx', './TimeDemo.tsx', './DockDemo.tsx']);
function part(name: string) {
  const load = LAZY[`./${name}.tsx`];
  if (!load) return null;
  return lazy(async () => {
    const m = await load();
    const C = m.default ?? (m[name] as ComponentType | undefined);
    return { default: C ?? (() => <p className="kt-demo-note">{name}: нет компонента</p>) };
  });
}
const PARTS = [
  { id: 'date', title: 'Дата', C: part('DateDemo') },
  { id: 'time', title: 'Время', C: part('TimeDemo') },
  { id: 'dock', title: 'Док', C: part('DockDemo') },
];

class Guard extends Component<{ name: string; children: ReactNode }, { error?: string }> {
  state: { error?: string } = {};
  static getDerivedStateFromError(e: unknown) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  render() {
    return this.state.error ? <p className="kt-demo-note">{this.props.name} упал: {this.state.error}</p> : this.props.children;
  }
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="kt-demo-sec">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
const Out = ({ k, v }: { k: string; v: unknown }) => (
  <output className="kt-demo-out" data-kc={k}>
    {String(v)}
  </output>
);

/* ---------- разделы основы ---------- */
function Buttons() {
  const [busy, setBusy] = useState(false);
  const [n, setN] = useState(0);
  return (
    <Section id="buttons" title="Кнопки">
      <div className="kt-demo-row">
        <Button kind="primary" onClick={() => setN(n + 1)}>
          Готово
        </Button>
        <Button>Отмена</Button>
        <Button kind="danger" icon={<Trash />}>
          Удалить
        </Button>
        <Button kind="quiet">Позже</Button>
      </div>
      <div className="kt-demo-row">
        <Button kind="primary" size="m">
          Сохранить
        </Button>
        <Button size="m">Ещё</Button>
        <Button size="m" icon={<Bell />} label="Напоминание" />
        <Button kind="primary" disabled>
          Неактивна
        </Button>
      </div>
      <Button kind="primary" wide busy={busy} onClick={() => (setBusy(true), setTimeout(() => setBusy(false), 2500))}>
        Записать 4 850 ₸
      </Button>
      <div className="kt-demo-row">
        <Button kind="danger" busy>
          Удаляю
        </Button>
        <Button busy>Жду</Button>
      </div>
      <Out k="btn" v={n} />
    </Section>
  );
}

const DATES = ['Сегодня', 'Завтра', 'Выходные', '+ неделя', 'Через месяц'];
function Chips() {
  const [d, setD] = useState<string | undefined>('Завтра');
  const [rem, setRem] = useState(true);
  const [taps, setTaps] = useState(0);
  return (
    <Section id="chips" title="Чипы">
      <div className="kt-demo-row">
        <Chip onClick={() => {}}>Подсказка</Chip>
        <Chip selected onClick={() => {}}>
          Выбрана
        </Chip>
        <Chip mark onClick={() => {}}>
          Из текста
        </Chip>
        <Chip icon={<Bell />} onClick={() => {}}>
          За 10 мин
        </Chip>
      </div>
      <div className="kt-demo-row">
        <Chip kind="value" onClear={() => {}} clearLabel="Убрать дату">
          Завтра, 18:00
        </Chip>
        {rem ? (
          <Chip kind="value" icon={<Bell />} onClick={() => {}} onClear={() => setRem(false)}>
            За 10 мин
          </Chip>
        ) : (
          <Chip icon={<Bell />} onClick={() => setRem(true)}>
            Напомнить…
          </Chip>
        )}
      </div>
      <p className="kt-demo-cap">Ряд: «Без даты» закреплено справа, выбранное остаётся на месте</p>
      <div className="kt-demo-bleed">
        <ChipRow
          label="Дата"
          pinned={
            <Chip selected={!d} onClick={() => (setD(undefined), setTaps(taps + 1))}>
              Без даты
            </Chip>
          }
        >
          {DATES.map((x) => (
            <Chip key={x} selected={d === x} onClick={() => (setD(d === x ? undefined : x), setTaps(taps + 1))}>
              {x}
            </Chip>
          ))}
        </ChipRow>
      </div>
      <Out k="chiprow" v={`${d ?? 'нет'} · ${taps}`} />
    </Section>
  );
}

function Fields() {
  const [a, setA] = useState('');
  const [b, setB] = useState('Инвесторы');
  const [c, setC] = useState('Работа');
  const [m, setM] = useState('');
  const [cur, setCur] = useState<string | undefined>('25 ноября');
  return (
    <Section id="fields" title="Поля">
      <Field label="Название списка" value={a} onChange={setA} placeholder="Например, Работа" />
      <Field label="Заполнено" value={b} onChange={setB} hint="Подсказка под полем" />
      <Field label="С ошибкой" value={c} onChange={setC} error="Такой список уже есть" />
      <Field label="Заметка" value={m} onChange={setM} placeholder="Несколько строк" multiline />
      <RowValue label="Дата" value={cur} onClick={() => setCur('26 ноября')} onClear={() => setCur(undefined)} placeholder="Без даты" />
      <RowValue label="Счёт" placeholder="Не выбран" onClick={() => {}} />
      <RowValue label="Только чтение" value="Kaspi Gold" />
      <Out k="field" v={`${a}|${cur ?? ''}`} />
    </Section>
  );
}

function Switches() {
  const [a, setA] = useState(true);
  const [b, setB] = useState(false);
  return (
    <Section id="switch" title="Переключатель">
      <label className="kt-demo-line">
        <Switch checked={a} onChange={setA} />
        Как будильник
      </label>
      <label className="kt-demo-line">
        <Switch checked={b} onChange={setB} />
        Узнавать даты в тексте
      </label>
      <label className="kt-demo-line">
        <Switch checked disabled onChange={() => {}} />
        Недоступно (вкл.)
      </label>
      <label className="kt-demo-line">
        <Switch checked={false} disabled onChange={() => {}} />
        Недоступно (выкл.)
      </label>
      <Out k="switch" v={`${a ? 1 : 0}${b ? 1 : 0}`} />
    </Section>
  );
}

function Segments() {
  const [a, setA] = useState<'d' | 'w' | 'm' | 'y'>('w');
  const [b, setB] = useState<'out' | 'in' | 'tr'>('out');
  const [c, setC] = useState<'list' | 'board'>('list');
  return (
    <Section id="seg" title="Сегменты">
      <Segmented
        label="Частота"
        value={a}
        onChange={setA}
        className="kt-demo-wide"
        options={[
          { value: 'd', label: 'День' },
          { value: 'w', label: 'Неделя' },
          { value: 'm', label: 'Месяц' },
          { value: 'y', label: 'Год' },
        ]}
      />
      <Segmented
        label="Тип"
        value={b}
        onChange={setB}
        className="kt-demo-wide"
        options={[
          { value: 'out', label: 'Расход' },
          { value: 'in', label: 'Доход' },
          { value: 'tr', label: 'Перевод', disabled: true },
        ]}
      />
      <Segmented
        label="Вид"
        value={c}
        onChange={setC}
        options={[
          { value: 'list', label: 'Список' },
          { value: 'board', label: 'Доска' },
        ]}
      />
      <Out k="seg" v={`${a}|${b}|${c}`} />
    </Section>
  );
}

function Steppers() {
  const [n, setN] = useState(2);
  const [k, setK] = useState(10);
  const [s, setS] = useState(1.5);
  return (
    <Section id="stepper" title="Шаговик">
      <div className="kt-demo-row">
        <Stepper label="Каждые N недель" value={n} min={1} max={30} onChange={setN} />
        <Stepper label="Повторов" value={k} min={1} max={99} onChange={setK} format={(v) => `${v} раз`} />
        <Stepper label="Часов" value={s} min={0.5} max={4} step={0.5} onChange={setS} format={(v) => `${String(v).replace('.', ',')} ч`} />
      </div>
      <Out k="stepper" v={`${n}|${k}|${s}`} />
    </Section>
  );
}

function Sliders() {
  const [a, setA] = useState(45);
  const [b, setB] = useState(3);
  return (
    <Section id="slider" title="Ползунок">
      <div className="kt-demo-cap">
        Длительность <b>{a} мин</b>
      </div>
      <Slider label="Длительность" value={a} min={0} max={180} step={5} onChange={setA} format={(v) => `${v} мин`} />
      <div className="kt-demo-cap">
        Важность <b>{b}</b>
      </div>
      <Slider label="Важность" value={b} min={0} max={10} step={1} onChange={setB} />
      <Out k="slider" v={`${a}|${b}`} />
    </Section>
  );
}

const LISTS = [
  { id: 'in', label: 'Входящие', count: 4, color: '#8a909d' },
  { id: 'work', label: 'Работа', count: 12, color: '#f08a24' },
  { id: 'qadam', label: 'Qadam', count: 23, color: '#8e5cf0' },
  { id: 'me', label: 'Личное', count: 7, color: '#2fae57' },
  { id: 'fam', label: 'Семья и очень длинное название', count: 3, color: '#e2478c' },
] as const;
type ListId = (typeof LISTS)[number]['id'];
function TilesDemo() {
  const [v, setV] = useState<ListId>('work');
  const [added, setAdded] = useState(0);
  return (
    <Section id="tiles" title="Плитки">
      <Tiles label="Список" items={[...LISTS]} value={v} onChange={setV} onAdd={() => setAdded(added + 1)} addLabel="Новый список" />
      <Out k="tiles" v={`${v}|${added}`} />
    </Section>
  );
}

const CUR = ['KZT', 'USD', 'EUR', 'RUB', 'GBP', 'CNY', 'TRY', 'AED', 'UZS', 'KGS', 'JPY', 'CHF', 'CAD', 'AUD', 'INR', 'KRW', 'PLN', 'GEL'];
function Choices() {
  const [a, setA] = useState<'month' | 'week' | 'day' | 'year'>('month');
  const [b, setB] = useState<string | undefined>();
  const [c, setC] = useState('KZT');
  return (
    <Section id="choice" title="Выбор вместо select">
      <Choice
        label="Период"
        inline
        value={a}
        onChange={setA}
        options={[
          { value: 'day', label: 'День' },
          { value: 'week', label: 'Неделя', hint: 'с понедельника' },
          { value: 'month', label: 'Месяц' },
          { value: 'year', label: 'Год' },
        ]}
      />
      <Choice
        label="Счёт"
        value={b}
        onChange={setB}
        placeholder="Не выбран"
        options={[
          { value: 'kaspi', label: 'Kaspi Gold', hint: '124 500 ₸', icon: <Briefcase /> },
          { value: 'halyk', label: 'Halyk', hint: '8 200 ₸' },
          { value: 'cash', label: 'Наличные', hint: '15 000 ₸' },
        ]}
      />
      <Choice label="Валюта" title="Валюта счёта" value={c} onChange={setC} options={CUR.map((x) => ({ value: x, label: x }))} />
      <Out k="choice" v={`${a}|${b ?? ''}|${c}`} />
    </Section>
  );
}

function Ask() {
  return (
    <Section id="ask" title="Вопрос: дерево последствий">
      <h3 className="kt-demo-q">Удалить задачу?</h3>
      <AskTree
        root={{ icon: <CalendarBlank />, title: 'Подготовить питч для инвесторов', sub: 'Работа · завтра, 15:00' }}
        lose={['5 шагов, из них 2 готовы', 'Напоминание сегодня в 14:50']}
        keep={['6 связанных заметок останутся']}
      />
      <div className="kt-demo-row kt-demo-acts">
        <Button wide>Оставить</Button>
        <Button kind="danger" wide icon={<Trash />}>
          Удалить
        </Button>
      </div>
      <h3 className="kt-demo-q">Одно последствие</h3>
      <AskTree root={{ icon: <Note />, title: 'Заметка «Идеи»' }} lose={['30 дней можно вернуть из Корзины']} />
    </Section>
  );
}

/* ---------- страница ---------- */
export default function KitDemo() {
  const sys = matchMedia('(prefers-color-scheme: dark)');
  const [theme, setTheme] = useState<'light' | 'dark'>((qs.get('theme') as 'light' | 'dark' | null) ?? (sys.matches ? 'dark' : 'light'));
  const [accent, setAccent] = useState(qs.get('accent') ?? 'apple');
  useEffect(() => {
    if (qs.get('theme')) return;
    const on = () => setTheme(sys.matches ? 'dark' : 'light');
    sys.addEventListener('change', on);
    return () => sys.removeEventListener('change', on);
  }, [sys]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => applyAppearance({ accent, backdrop: 'plain' }), [accent]);
  // Escape закрывает верхнее окно — как в App.tsx
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && closeTopLayer()) e.preventDefault();
    };
    window.addEventListener('keydown', onEsc, true);
    return () => window.removeEventListener('keydown', onEsc, true);
  }, []);
  // раздел из адреса: после загрузки ленивых частей
  useEffect(() => {
    const go = () => document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' });
    const ts = [80, 600, 1500].map((ms) => setTimeout(go, ms));
    return () => ts.forEach(clearTimeout);
  }, []);

  return (
    <div className="kt-demo" data-kc-ready="">
      <header className="kt-demo-head">
        <h1>Набор</h1>
        <div className="kt-demo-acc" role="radiogroup" aria-label="Акцент">
          {[...ACCENTS].sort((x, y) => +!MAIN_ACCENTS.includes(x.id) - +!MAIN_ACCENTS.includes(y.id)).map((a) => (
            <button
              key={a.id}
              type="button"
              role="radio"
              aria-checked={a.id === accent}
              aria-label={a.id}
              data-accent={a.id}
              className={a.id === accent ? 'is-on' : undefined}
              style={{ background: theme === 'dark' ? a.dark ?? a.color : a.color }}
              onClick={() => setAccent(a.id)}
            />
          ))}
        </div>
        <button type="button" className="kt-demo-theme" data-theme-toggle="" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
          {theme === 'dark' ? 'Тёмная' : 'Светлая'}
        </button>
      </header>
      <main className="kt-demo-grid">
        <Buttons />
        <Chips />
        <Fields />
        <Switches />
        <Segments />
        <Steppers />
        <Sliders />
        <TilesDemo />
        <Choices />
        <Ask />
        {PARTS.map(({ id, title, C }) => (
          <Section key={id} id={id} title={title}>
            {C ? (
              <Guard name={title}>
                <Suspense fallback={<p className="kt-demo-note">Загрузка…</p>}>
                  <C />
                </Suspense>
              </Guard>
            ) : (
              <p className="kt-demo-note">Раздел ещё не готов</p>
            )}
          </Section>
        ))}
      </main>
    </div>
  );
}
